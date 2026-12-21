/** Group calls. Each phone talks straight to every other one. The server keeps the list of who is there and passes on connection details. */
import type { Push, Talk, User } from "../shared/types.ts";
import type { Db } from "./db.ts";
import { id, UserError } from "./hub.ts";

export const TALK_MAX = 8;
/** The call of a game room is named after its code, and the call of a group after the group. */
export const roomTalk = (code: string) => `play-${code}`;
type Input = Record<string, unknown>;
interface Host {
  db: Db;
  push(users: string[], event: Push): void;
  user(id: string, viewer: string): User;
  online(user: string): boolean;
  limit(key: string, max: number, seconds: number, message?: string): void;
  /** Refuses people who do not belong in this call. */
  allow(user: string, talk: string): void;
  /** Everyone who sees this call, or nobody when its group or room is gone. */
  audience(talk: string): string[];
  started(user: string, talk: string): void;
}

export class Talks {
  private host: Host;
  constructor(host: Host) { this.host = host; }

  private rows(talk: string) {
    const all = this.host.db.all("SELECT * FROM talkers WHERE talk = ? ORDER BY joined", talk);
    return all.filter(row => this.host.online(row.user_id) || Date.now() - row.joined < 15_000);
  }
  view(talk: string, viewer: string): Talk {
    const rows = this.rows(talk);
    return { id: talk, since: rows[0]?.joined ?? 0, people: rows.map(r => ({ user: this.host.user(r.user_id, viewer), key: r.key, muted: !!r.muted, video: !!r.video })) };
  }
  private tell(talk: string): void {
    for (const user of this.host.audience(talk)) this.host.push([user], { ev: "talk", type: "state", talk: this.view(talk, user) });
  }
  of(user: string): string | null { return this.host.db.get("SELECT talk FROM talkers WHERE user_id = ?", user)?.talk ?? null; }
  /** Calls that are going on in these places. */
  open(user: string, talks: string[]): Talk[] { return talks.filter(talk => this.host.db.get("SELECT 1 FROM talkers WHERE talk = ?", talk)).map(talk => this.view(talk, user)).filter(t => t.people.length); }

  join(user: string, d: Input): Talk {
    const talk = id(d.id), key = id(d.key), { db } = this.host;
    this.host.allow(user, talk);
    this.host.limit(`talk:${user}`, 40, 300);
    const before = this.of(user);
    if (before && before !== talk) this.leave(user);
    const others = this.rows(talk).filter(r => r.user_id !== user);
    if (others.length >= TALK_MAX) throw new UserError(`This call is full. Up to ${TALK_MAX} people can talk together.`);
    db.run("INSERT INTO talkers (user_id, talk, key, muted, video, joined) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET talk = excluded.talk, key = excluded.key, muted = excluded.muted, video = excluded.video",
      user, talk, key, d.muted === true ? 1 : 0, d.video === true ? 1 : 0, Date.now());
    this.tell(talk);
    if (!others.length && before !== talk) this.host.started(user, talk);
    return this.view(talk, user);
  }
  set(user: string, d: Input): void {
    const talk = this.of(user);
    if (!talk) return;
    this.host.db.run("UPDATE talkers SET muted = ?, video = ? WHERE user_id = ?", d.muted === true ? 1 : 0, d.video === true ? 1 : 0, user);
    this.tell(talk);
  }
  leave(user: string, only?: string): void {
    const talk = this.of(user);
    if (!talk || (only && talk !== only)) return;
    this.host.db.run("DELETE FROM talkers WHERE user_id = ?", user);
    this.tell(talk);
    this.host.push([user], { ev: "talk", type: "state", talk: this.view(talk, user) });
  }
  /** Passes connection details to one other person in the same call. */
  signal(user: string, d: Input): void {
    const talk = this.of(user), to = id(d.to);
    if (!talk || this.of(to) !== talk) throw new UserError("That person left the call.", 404);
    if (JSON.stringify(d.data ?? null).length > 60_000) throw new UserError("Something in this request is not valid.");
    this.host.push([to], { ev: "talk", type: "signal", id: talk, from: user, key: id(d.key), toKey: id(d.toKey), data: d.data });
  }
  /** Ends the call of a place that no longer exists. */
  drop(talk: string): void { for (const { user_id } of this.host.db.all("SELECT user_id FROM talkers WHERE talk = ?", talk)) this.leave(user_id); }
  clean(): void { for (const { user_id } of this.host.db.all("SELECT user_id FROM talkers")) if (!this.host.online(user_id)) this.leave(user_id); }
}
