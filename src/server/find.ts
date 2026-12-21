/** SkyBeam: pointing at a far friend, and walking to a near one. Exact positions are passed on and never saved. */
import type { Find, Push, Route, User } from "../shared/types.ts";
import { bearing, distance, turnBetween, type Point } from "../shared/sky.ts";
import type { Db } from "./db.ts";
import { id, UserError } from "./hub.ts";
import { point } from "./world.ts";

const ANSWER_TIME = 5 * 60_000, LOCK_ANGLE = 15, FRESH = 4000, WALKING = 50_000, ROUTES_PER_DAY = 3000;
const ROUTER = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/";
type Row = Record<string, any>;
type Input = Record<string, unknown>;
interface Host {
  db: Db;
  push(users: string[], event: Push): void;
  user(id: string): User;
  friends(a: string, b: string): boolean;
  limit(key: string, max: number, seconds: number, message?: string): void;
  spend(name: string, max: number, step: number): boolean;
  alert(user: string): void;
}

export class Finder {
  private host: Host;
  // Held in memory only. If the server restarts, the next update from each phone fills these again.
  private spots = new Map<string, Point & { acc: number; at: number }>();
  private aims = new Map<string, { to: string; heading: number; at: number; locked: number }>();
  constructor(host: Host) { this.host = host; }

  // ---------- Pointing at a far friend ----------
  aim(user: string, d: Input): void {
    const other = id(d.userId);
    if (!this.host.friends(user, other)) throw new UserError("You can only point at friends.", 403);
    if (d.heading === null) {
      this.aims.delete(user);
      return this.host.push([other], { ev: "beam", userId: user, on: false });
    }
    const heading = Number(d.heading), now = Date.now();
    if (d.heading === undefined || !Number.isFinite(heading)) throw new UserError("That direction is not valid.");
    this.host.limit(`aim:${user}`, 60, 30);
    if (this.aims.size > 5000) this.aims.clear();
    const mine = { to: other, heading, at: now, locked: this.aims.get(user)?.locked ?? 0 };
    this.aims.set(user, mine);
    this.host.push([other], { ev: "beam", userId: user, on: true });
    const theirs = this.aims.get(other), from = this.host.user(user).place, to = this.host.user(other).place;
    if (!theirs || theirs.to !== user || now - theirs.at > FRESH || !from || !to || now - mine.locked < 15_000) return;
    if (Math.abs(turnBetween(heading, bearing(from, to))) > LOCK_ANGLE || Math.abs(turnBetween(theirs.heading, bearing(to, from))) > LOCK_ANGLE) return;
    mine.locked = theirs.locked = now;
    this.host.push([user], { ev: "beam_lock", userId: other });
    this.host.push([other], { ev: "beam_lock", userId: user });
  }

  // ---------- Walking to a near friend ----------
  private view(row: Row, viewer: string): Find {
    return {
      id: row.id, role: row.seeker === viewer ? "seeker" : "sharer", peer: this.host.user(row.seeker === viewer ? row.sharer : row.seeker),
      live: !!row.started, started: row.started ?? 0, expires: row.expires,
    };
  }
  private rows(user: string): Row[] {
    const all = this.host.db.all("SELECT * FROM finds WHERE seeker = ? OR sharer = ?", user, user), now = Date.now();
    for (const row of all) if (row.expires <= now) this.end(row, "expired");
    return all.filter(row => row.expires > now);
  }
  current(user: string): Find | null {
    const [row] = this.rows(user);
    return row ? this.view(row, user) : null;
  }
  /** The person waiting for this user's answer. */
  asking(user: string): string | null { return this.rows(user).find(r => r.sharer === user && !r.started)?.seeker ?? null; }

  start(user: string, d: Input): Find {
    const other = id(d.userId);
    if (!this.host.friends(user, other)) throw new UserError("You can only find friends.", 403);
    const person = this.host.user(other);
    if (person.bot) throw new UserError("Pilot lives in the cloud, so there is nowhere to walk to.");
    if (this.rows(user).length) throw new UserError("You are already finding someone. Stop that first.");
    if (this.rows(other).length) throw new UserError(`${person.name} is busy finding someone else.`);
    this.host.limit(`find:${user}:${other}`, 4, 3600, `You asked ${person.name} several times. Try again in an hour.`);
    this.host.limit(`find:${user}`, 12, 3600, "You sent many requests. Try again in an hour.");
    const now = Date.now(), find = crypto.randomUUID();
    this.host.db.run("INSERT INTO finds (id, seeker, sharer, created, expires) VALUES (?, ?, ?, ?, ?)", find, user, other, now, now + ANSWER_TIME);
    const row = this.host.db.get("SELECT * FROM finds WHERE id = ?", find)!;
    this.host.push([other], { ev: "find", type: "state", find: this.view(row, other) });
    this.host.alert(other);
    return this.view(row, user);
  }
  private open(user: string, d: Input, live = true): Row {
    const find = id(d.findId), row = this.rows(user).find(r => r.id === find);
    if (!row || (live && !row.started)) throw new UserError("Location sharing has ended.", 404);
    return row;
  }
  accept(user: string, d: Input): Find {
    const row = this.open(user, d, false), now = Date.now();
    if (row.sharer !== user) throw new UserError("Your friend has to accept this.", 403);
    if (!row.started) this.host.db.run("UPDATE finds SET started = ?, expires = ? WHERE id = ?", now, now + (d.minutes === 60 ? 60 : 15) * 60_000, row.id);
    const live = this.host.db.get("SELECT * FROM finds WHERE id = ?", row.id)!;
    for (const person of [row.seeker, user]) this.host.push([person], { ev: "find", type: "state", find: this.view(live, person) });
    return this.view(live, user);
  }
  stop(user: string, d: Input): void {
    const row = this.open(user, d, false);
    this.end(row, !row.started && row.sharer === user ? "declined" : "stopped");
  }
  /** Delete everything about this search. Nothing is kept as history. */
  private end(row: Row, why: "declined" | "stopped" | "expired" | "arrived"): void {
    this.host.db.run("DELETE FROM finds WHERE id = ?", row.id);
    this.spots.delete(row.seeker);
    this.spots.delete(row.sharer);
    const seconds = row.started ? Math.round((Date.now() - row.started) / 1000) : 0;
    this.host.push([row.seeker, row.sharer], { ev: "find", type: "end", id: row.id, why, seconds });
  }
  /** Stop when two people are no longer friends, or when an account is deleted. */
  drop(a: string, b?: string): void {
    for (const row of this.rows(a)) if (!b || row.seeker === b || row.sharer === b) this.end(row, "stopped");
  }
  clean(now: number): void { for (const row of this.host.db.all("SELECT * FROM finds WHERE expires <= ?", now)) this.end(row, "expired"); }

  move(user: string, d: Input): void {
    this.host.limit(`move:${user}`, 40, 30);
    const row = this.open(user, d), other = row.seeker === user ? row.sharer : row.seeker, acc = Math.min(5000, Math.max(1, Number(d.acc) || 5000));
    const here = { ...point(d), acc, at: Date.now() };
    this.spots.set(user, here);
    this.host.push([other], { ev: "find", type: "spot", id: row.id, lat: here.lat, lon: here.lon, acc });
    const there = this.spots.get(other);
    // Both positions must be fresh and good enough, or a poor signal could announce an arrival that did not happen.
    if (there && here.at - there.at < 20_000 && acc <= 30 && there.acc <= 30 && distance(here, there) <= 12) this.end(row, "arrived");
  }

  /** A walking route along real paths. Null when the free map service has none, and the phone then shows a straight direction. */
  async route(user: string, d: Input): Promise<Route | null> {
    this.open(user, d);
    this.host.limit(`route:${user}`, 12, 60);
    const read = (value: unknown) => point((value && typeof value === "object" ? value : {}) as Input);
    return this.walk(read(d.from), read(d.to));
  }
  private async walk(from: Point, to: Point): Promise<Route | null> {
    if (distance(from, to) > WALKING || !this.host.spend("routes", ROUTES_PER_DAY, 5)) return null;
    const place = (p: Point) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;
    try {
      this.host.limit("routes", 50, 60); // the map service asks for at most one request per second
      const response = await fetch(`${ROUTER}${place(from)};${place(to)}?overview=full&geometries=geojson`, { headers: { "User-Agent": "chatpilot-web" }, signal: AbortSignal.timeout(9000) });
      const data: any = await response.json(), best = data.routes?.[0];
      // When the nearest path is far away, the route would start in the wrong place.
      if (!best || data.waypoints.some((w: any) => w.distance > 250)) return null;
      return { line: best.geometry.coordinates.map(([lon, lat]: number[]) => [lat, lon]), metres: best.distance, seconds: best.duration };
    } catch { return null; }
  }

  /** Once both friends ask to meet, the middle of the walk between them is suggested. */
  async meet(user: string, d: Input): Promise<void> {
    const row = this.open(user, d), other = row.seeker === user ? row.sharer : row.seeker;
    this.host.limit(`meet:${row.id}`, 10, 600);
    if (row.meet !== other) {
      this.host.db.run("UPDATE finds SET meet = ? WHERE id = ?", user, row.id);
      return this.host.push([other], { ev: "find", type: "meet_ask", id: row.id });
    }
    const a = this.spots.get(user), b = this.spots.get(other);
    if (!a || !b) throw new UserError("Waiting for both positions. Try again in a moment.");
    const route = await this.walk(a, b), line = route && route.line.length > 1 ? route.line : [[a.lat, a.lon], [b.lat, b.lon]];
    const steps = line.slice(1).map((p, i) => distance({ lat: line[i][0], lon: line[i][1] }, { lat: p[0], lon: p[1] }));
    let left = steps.reduce((sum, s) => sum + s, 0) / 2, i = 0;
    while (i < steps.length - 1 && left > steps[i]) left -= steps[i++];
    const part = steps[i] ? left / steps[i] : 0, middle = [0, 1].map(k => line[i][k] + (line[i + 1][k] - line[i][k]) * part);
    if (!this.host.db.get("SELECT 1 FROM finds WHERE id = ?", row.id)) return; // stopped while the route was loading
    this.host.db.run("UPDATE finds SET meet = NULL WHERE id = ?", row.id);
    this.host.push([user, other], { ev: "find", type: "meet", id: row.id, lat: middle[0], lon: middle[1], minutes: route ? Math.max(1, Math.round(route.seconds / 120)) : null });
  }
}
