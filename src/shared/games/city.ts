/** Open City: a town on an island with traffic, people, jobs and police. Nobody is ever hurt here: people jump aside, and a chase ends with a fine.
 *  The town comes from one number and the traffic from the clock, so every phone shows the same without sending it. */
import { random } from "./race.ts";
import { best, Illegal, type Base, type Rules } from "./types.ts";

// ---------- The rules on the server ----------
export interface City extends Base {
  seed: number; startAt: number; endAt: number; coins: number[]; stars: number[];
  /** The golden star is in the same place for everyone. The first one there gets it, and then it moves. */
  star: { n: number; spot: number };
}
export const STAR = 50, ROADS = 9;
/** More than this is not possible in the time, so the server does not believe it. */
const most = (s: City, now: number) => 160 + Math.max(0, now - s.startAt) / 1000 * 5;
const somewhere = (not = -1): number => { for (;;) { const spot = Math.floor(Math.random() * ROADS * ROADS); if (spot !== not) return spot; } };
export const city: Rules<City> = {
  start(setup, now) {
    const startAt = now + 1500, endAt = startAt + (setup.short ? 5 : 15) * 60_000;
    return { over: null, due: endAt, seed: Math.floor(Math.random() * 1e9), startAt, endAt, coins: setup.seats.map(() => 0), stars: setup.seats.map(() => 0), star: { n: 0, spot: somewhere() } };
  },
  move(s, seat, move, _, now) {
    if (move.star !== undefined) {
      if (move.star !== s.star.n) return; // a friend was faster
      s.stars[seat]++;
      s.star = { n: s.star.n + 1, spot: somewhere(s.star.spot) };
      return;
    }
    const coins = Math.round(Number(move.coins));
    if (!(coins >= 0 && coins <= most(s, now))) throw new Illegal("That many coins are not possible.");
    s.coins[seat] = coins;
  },
  tick(s, setup) { s.over = best(s.coins.map((c, i) => c + s.stars[i] * STAR), setup.teams, setup.seats); s.due = null; },
  left() { /* the others drive on */ },
  view: s => s,
};

// ---------- The town ----------
/** Metres. Roads lie 64 metres apart, 14 wide, and each block has a pavement of 4 metres. */
export const PITCH = 64, HALF = 7, SIZE = PITCH * (ROADS - 1), BEACH = 46;
export interface Box { x0: number; z0: number; x1: number; z1: number; h: number }
export type BlockKind = "tall" | "shops" | "homes" | "park" | "plaza" | "parking" | "tower" | "dome";
export interface Block { i: number; j: number; kind: BlockKind; boxes: (Box & { tone: number; roof: "flat" | "gable" })[] }
/** A wedge to jump from. It rises towards `turn` (0 = +z, 1 = +x, 2 = -z, 3 = -x). */
export interface Ramp { x: number; z: number; turn: number }
export const RAMP = { long: 11, wide: 6.4, high: 2.7 };
export interface Spot { x: number; z: number }
export interface Parked extends Spot { h: number; kind: number }
export interface Town { seed: number; blocks: Block[]; ramps: Ramp[]; trees: (Spot & { size: number; palm: boolean })[]; parked: Parked[]; coins: Spot[]; stops: Spot[] }

/** Faster cars hold the road less well. */
export const CARS = [
  { name: "City car", top: 35, push: 11, turn: 2.2, grip: 7, long: 4.1, wide: 1.8 },
  { name: "Sports car", top: 50, push: 17, turn: 2.1, grip: 5.4, long: 4.3, wide: 1.9 },
  { name: "Van", top: 30, push: 8.5, turn: 1.8, grip: 8, long: 5, wide: 2 },
  { name: "Taxi", top: 38, push: 12, turn: 2.3, grip: 7.5, long: 4.3, wide: 1.8 },
  { name: "Buggy", top: 41, push: 15, turn: 2.6, grip: 4.2, long: 3.4, wide: 1.9 },
] as const;

export function town(seed: number): Town {
  const r = random(seed), blocks: Block[] = [], ramps: Ramp[] = [], trees: Town["trees"] = [], parked: Parked[] = [], coins: Spot[] = [], stops: Spot[] = [], n = ROADS - 1;
  // Special blocks first, so that every town has all of them.
  const special = new Map<number, BlockKind>(), order = Array.from({ length: n * n }, (_, i) => i).map(i => ({ i, r: r() })).sort((a, b) => a.r - b.r).map(o => o.i), middle = (i: number) => Math.hypot(i % n - 3.5, Math.floor(i / n) - 3.5);
  const take = (kind: BlockKind, count: number, fits: (i: number) => boolean = () => true) => { for (const i of order) if (count && !special.has(i) && fits(i)) { special.set(i, kind); count--; } };
  take("tower", 1, i => middle(i) < 1.2);
  take("dome", 1, i => middle(i) > 1.5 && middle(i) < 3.5);
  take("plaza", 5); take("park", 8); take("parking", 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const far = middle(j * n + i), kind = special.get(j * n + i) ?? (far < 2 ? "tall" : far < 3.4 ? "shops" : "homes"), x = i * PITCH + HALF + 4.5, z = j * PITCH + HALF + 4.5, w = PITCH - 2 * (HALF + 4.5), boxes: Block["boxes"] = [];
    const add = (a: number, b: number, c: number, d: number, h: number, roof: "flat" | "gable" = "flat") => { boxes.push({ x0: x + a * w, z0: z + b * w, x1: x + c * w, z1: z + d * w, h, tone: Math.floor(r() * 8), roof }); };
    if (kind === "tall") {
      if (r() < 0.4) add(0.08, 0.08, 0.92, 0.92, 34 + r() * 46);
      else for (const [a, b] of [[0, 0], [0.54, 0], [0, 0.54], [0.54, 0.54]]) add(a, b, a + 0.46, b + 0.46, 18 + r() * 40);
    } else if (kind === "shops") for (const [a, b] of [[0, 0], [0.36, 0], [0.72, 0], [0, 0.72], [0.36, 0.72], [0.72, 0.72], [0, 0.36], [0.72, 0.36]]) add(a, b, a + 0.28, b + 0.28, 7 + r() * 12);
    else if (kind === "homes") for (const [a, b] of [[0.04, 0.04], [0.6, 0.04], [0.04, 0.6], [0.6, 0.6]]) { add(a, b, a + 0.34, b + 0.3, 4 + r() * 2.5, "gable"); trees.push({ x: x + (a + 0.17) * w, z: z + (b + 0.42) * w, size: 0.8 + r() * 0.5, palm: false }); }
    else if (kind === "tower") add(0.36, 0.36, 0.64, 0.64, 24);
    else if (kind === "dome") add(0.2, 0.2, 0.8, 0.8, 11);
    else if (kind === "park") for (let k = 0; k < 13; k++) trees.push({ x: x + r() * w, z: z + r() * w, size: 0.9 + r() * 0.8, palm: false });
    else if (kind === "plaza") { const turn = Math.floor(r() * 4); ramps.push({ x: x + w * 0.5, z: z + w * 0.5, turn }); }
    else for (let k = 0; k < 8; k++) if (r() < 0.75) parked.push({ x: x + (k % 4 + 0.5) * w / 4, z: z + (k < 4 ? 0.2 : 0.8) * w, h: k < 4 ? 0 : Math.PI, kind: Math.floor(r() * CARS.length) });
    blocks.push({ i, j, kind, boxes });
  }
  // Cars at the kerb, rows of coins on the roads, and places at the pavement where people wait.
  for (let k = 0; k < 34; k++) { const road = Math.floor(r() * ROADS) * PITCH, at = (Math.floor(r() * n) + 0.25 + r() * 0.5) * PITCH, side = r() < 0.5 ? 1 : -1, along = r() < 0.5; parked.push({ x: along ? road + side * 5.7 : at, z: along ? at : road + side * 5.7, h: along ? side > 0 ? Math.PI : 0 : side > 0 ? Math.PI / 2 : -Math.PI / 2, kind: k % CARS.length }); }
  for (let k = 0; k < 26; k++) { const road = Math.floor(r() * ROADS) * PITCH, at = (Math.floor(r() * n) + 0.25) * PITCH, side = r() < 0.5 ? 2.6 : -2.6, along = r() < 0.5; for (let q = 0; q < 5; q++) coins.push(along ? { x: road + side, z: at + q * 7 } : { x: at + q * 7, z: road + side }); }
  for (const ramp of ramps) for (let q = 0; q < 3; q++) { const [dx, dz] = DIRS[ramp.turn]; coins.push({ x: ramp.x + dx * (11 + q * 4), z: ramp.z + dz * (11 + q * 4) }); }
  for (let j = 0; j < ROADS; j++) for (let i = 0; i < n; i++) if ((i + j) % 2 === 0) stops.push({ x: (i + 0.5) * PITCH, z: j * PITCH + (j === 0 ? HALF - 2 : 2 - HALF) });
  // Palms around the island, between the last road and the sea.
  for (let k = 0; k < 72; k++) { const at = (k % 18 + r() * 0.7) * SIZE / 18, out = 17 + r() * 13; trees.push({ ...[{ x: at, z: -out }, { x: at, z: SIZE + out }, { x: -out, z: at }, { x: SIZE + out, z: at }][k % 4], size: 0.9 + r() * 0.5, palm: true }); }
  return { seed, blocks, ramps, trees, parked, coins, stops };
}
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
export const crossing = (spot: number): Spot => ({ x: spot % ROADS * PITCH, z: Math.floor(spot / ROADS) * PITCH });

/** How high the ground is here. Only ramps are higher than zero. */
export function ground(t: Town, x: number, z: number): number {
  for (const ramp of t.ramps) {
    const [dx, dz] = DIRS[ramp.turn], ahead = (x - ramp.x) * dx + (z - ramp.z) * dz, side = Math.abs((x - ramp.x) * dz - (z - ramp.z) * dx);
    if (Math.abs(ahead) <= RAMP.long / 2 && side <= RAMP.wide / 2) return (ahead / RAMP.long + 0.5) * RAMP.high;
  }
  return 0;
}
const boxesNear = (t: Town, x: number, z: number) => { const i = Math.floor(x / PITCH), j = Math.floor(z / PITCH); return i < 0 || j < 0 || i >= ROADS - 1 || j >= ROADS - 1 ? [] : t.blocks[j * (ROADS - 1) + i].boxes; };
/** Keeps a circle out of the buildings. Returns the direction in which it was pushed, or null. */
export function pushOut(t: Town, p: Spot, size: number): Spot | null {
  let pushed: Spot | null = null;
  for (const b of boxesNear(t, p.x, p.z)) {
    const nx = Math.max(b.x0, Math.min(p.x, b.x1)), nz = Math.max(b.z0, Math.min(p.z, b.z1)), dx = p.x - nx, dz = p.z - nz, far = Math.hypot(dx, dz);
    if (far >= size) continue;
    if (far > 1e-6) pushed = { x: dx / far, z: dz / far };
    else { const ways: [number, number, number][] = [[p.x - b.x0, -1, 0], [b.x1 - p.x, 1, 0], [p.z - b.z0, 0, -1], [b.z1 - p.z, 0, 1]], [, x, z] = ways.sort((a, c) => a[0] - c[0])[0]; pushed = { x, z }; p.x = x < 0 ? b.x0 : x > 0 ? b.x1 : p.x; p.z = z < 0 ? b.z0 : z > 0 ? b.z1 : p.z; p.x += x * size; p.z += z * size; continue; }
    p.x = nx + pushed.x * size;
    p.z = nz + pushed.z * size;
  }
  return pushed;
}
const clear = (t: Town, a: Spot, b: Spot) => { const far = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(far / 3); for (let i = 1; i < steps; i++) { const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps; if (boxesNear(t, x, z).some(o => x > o.x0 - 1 && x < o.x1 + 1 && z > o.z0 - 1 && z < o.z1 + 1)) return false; } return true; };

// ---------- Traffic and people, from the clock ----------
/** Where something is after `s` metres on a rectangle with round corners. `right` is how it turns. */
export function onLoop(x0: number, z0: number, x1: number, z1: number, round: number, right: boolean, s: number): { x: number; z: number; h: number } {
  const w = x1 - x0 - 2 * round, d = z1 - z0 - 2 * round, arc = Math.PI * round / 2, total = 2 * (w + d) + 4 * arc;
  s = ((s % total) + total) % total;
  if (right) s = total - s;
  let x = 0, z = 0, h = 0, side = 0;
  for (; side < 4; side++) {
    const long = side % 2 ? d : w;
    if (s <= long) { [x, z, h] = side === 0 ? [x0 + round + s, z0, Math.PI / 2] : side === 1 ? [x1, z0 + round + s, 0] : side === 2 ? [x1 - round - s, z1, -Math.PI / 2] : [x0, z1 - round - s, Math.PI]; break; }
    s -= long;
    if (s <= arc) {
      const a = s / round, [cx, cz] = [[x1 - round, z0 + round], [x1 - round, z1 - round], [x0 + round, z1 - round], [x0 + round, z0 + round]][side], from = -Math.PI / 2 + side * Math.PI / 2 + a;
      x = cx + Math.cos(from) * round; z = cz + Math.sin(from) * round; h = Math.PI / 2 - side * Math.PI / 2 - a;
      break;
    }
    s -= arc;
  }
  if (side === 4) [x, z, h] = [x0 + round, z0, Math.PI / 2];
  return { x, z, h: right ? h + Math.PI : h };
}
export interface Mover { kind: number; tone: number; speed: number; start: number; loop: [number, number, number, number, number, boolean]; /** Seconds it lost because something stood in its way. Only known on this phone. */ late: number; /** A push after a crash, which fades. */ off: Spot & { turn: number; left: number }; dodge: number }
function movers(t: Town): { cars: Mover[]; people: Mover[] } {
  const r = random(t.seed + 11), rest = () => ({ late: 0, off: { x: 0, z: 0, turn: 0, left: 0 }, dodge: 0 });
  const cars = Array.from({ length: 26 }, (_, k): Mover => {
    const i0 = Math.floor(r() * (ROADS - 2)), j0 = Math.floor(r() * (ROADS - 2)), i1 = Math.min(ROADS - 1, i0 + 1 + Math.floor(r() * 4)), j1 = Math.min(ROADS - 1, j0 + 1 + Math.floor(r() * 4)), right = k % 2 === 0, lane = right ? 2.7 : -2.7;
    // Everyone drives on the right side of the road, so a loop that turns right lies inside.
    return { kind: [0, 2, 3, 0, 0, 1][k % 6], tone: Math.floor(r() * 8), speed: 8.5 + r() * 4, start: r() * 2000, loop: [i0 * PITCH + lane, j0 * PITCH + lane, i1 * PITCH - lane, j1 * PITCH - lane, 5, right], ...rest() };
  });
  const people = Array.from({ length: 64 }, (_, k): Mover => { const b = Math.floor(r() * t.blocks.length), x = t.blocks[b].i * PITCH, z = t.blocks[b].j * PITCH, off = HALF + 1.2 + r() * 1.8; return { kind: k % 4, tone: Math.floor(r() * 8), speed: 1.1 + r() * 0.8, start: r() * 400, loop: [x + off, z + off, x + PITCH - off, z + PITCH - off, 1, r() < 0.5], ...rest() }; });
  return { cars, people };
}
const placeOf = (m: Mover, clock: number) => { const p = onLoop(...m.loop, m.start + m.speed * (clock / 1000 - m.late)); return { x: p.x + m.off.x, z: p.z + m.off.z, h: p.h + m.off.turn }; };

// ---------- One player in the town ----------
export interface Control { /** -1 is left, 1 is right. */ steer: number; gas: number; brake: number; hand: boolean; /** Walking: where to, as seen by the camera, and how fast. */ walk: { x: number; z: number } }
export interface Job { kind: "ride" | "parcel" | "race"; to: Spot[]; i: number; /** Seconds left for this part. */ left: number; pay: number }
export interface Place { kind: Job["kind"]; spot: Spot }
interface Cop extends Spot { h: number; v: number; next: Spot | null }
export type News = { type: "coin" | "crash" | "splash" | "in" | "out" | "chase" | "safe" | "start" | "late" | "next" | "dodge" | "knock" } | { type: "fine" | "jump" | "done"; coins: number; seconds?: number };
const TOP_WALK = 6.5, DAMP = (rate: number, dt: number) => Math.exp(-rate * dt);
const turnTo = (from: number, to: number, most: number) => { const d = Math.atan2(Math.sin(to - from), Math.cos(to - from)); return from + Math.max(-most, Math.min(most, d)); };

/** Everything that happens on this phone. The drawing only reads it. */
export class Drive {
  readonly town: Town;
  readonly cars: Mover[]; readonly people: Mover[];
  /** Where the cars stand that people can take. */
  readonly parked: (Parked & { by: number | null })[];
  x: number; z: number; y = 0; h = 0; /** Forward and sideways speed. */ v = 0; side = 0; up = 0; air = 0;
  /** The index of the car this person drives, or -1 on foot. */
  car = -1;
  coins: number; heat = 0; cops: Cop[] = []; job: Job | null = null; places: Place[] = [];
  /** Distance walked, which moves the legs. */
  walked = 0;
  moving: { cars: ReturnType<typeof placeOf>[]; people: ReturnType<typeof placeOf>[] } = { cars: [], people: [] };
  private taken = new Map<number, number>(); private news: News[] = []; private held = 0; private calm = 0; private bump = 0; private r: () => number; private lastRoad: Spot;

  constructor(seed: number, seat = 0, coins = 0) {
    this.town = town(seed);
    Object.assign(this, movers(this.town));
    const made = movers(this.town);
    this.cars = made.cars; this.people = made.people;
    this.parked = this.town.parked.map(p => ({ ...p, by: null }));
    this.r = random(seed * 7 + seat * 131 + 3);
    this.coins = coins;
    // Friends start beside each other, next to the first cars at the kerb.
    const start = crossing(40);
    this.x = start.x + 8.6 + seat % 4 * 1.4; this.z = start.z + 13 + Math.floor(seat / 4) * 1.6; this.h = 0;
    this.parked[0] = { x: start.x + 5.7, z: start.z + 19, h: Math.PI, kind: 3, by: null };
    this.parked[1] = { x: start.x + 5.7, z: start.z + 26, h: Math.PI, kind: 1, by: null };
    this.parked[2] = { x: start.x + 5.7, z: start.z + 33, h: Math.PI, kind: 4, by: null };
    this.lastRoad = { x: start.x, z: start.z };
    for (const kind of ["ride", "ride", "ride", "ride", "parcel", "parcel", "race", "race"] as const) this.offer(kind);
  }
  private tell(news: News) { this.news.push(news); }
  /** What happened since the last question. */
  heard(): News[] { const all = this.news; this.news = []; return all; }
  private offer(kind: Job["kind"]) {
    const { stops } = this.town;
    for (let n = 0; n < 200; n++) {
      const spot = stops[Math.floor(this.r() * stops.length)];
      if (this.places.some(p => Math.hypot(p.spot.x - spot.x, p.spot.z - spot.z) < 70) || (n < 100 && Math.hypot(this.x - spot.x, this.z - spot.z) < 40)) continue;
      this.places.push({ kind, spot });
      return;
    }
  }
  get kind() { return this.car >= 0 ? this.parked[this.car].kind : -1; }
  get speed() { return Math.hypot(this.v, this.side); }
  /** The car this person could get into now. */
  nearCar(): number {
    let found = -1, far = 4.2;
    this.parked.forEach((p, i) => { const d = Math.hypot(p.x - this.x, p.z - this.z); if (p.by === null && d < far) { far = d; found = i; } });
    return found;
  }
  enter(i: number) {
    const p = this.parked[i];
    if (!p || p.by !== null || this.car >= 0) return;
    p.by = -1;
    Object.assign(this, { car: i, x: p.x, z: p.z, h: p.h, v: 0, side: 0, y: 0 });
    this.tell({ type: "in" });
  }
  exit(): Parked | null {
    if (this.car < 0 || this.speed > 6 || this.y > 0.5) return null;
    const p = this.parked[this.car];
    Object.assign(p, { x: this.x, z: this.z, h: this.h, by: null });
    this.car = -1; this.v = this.side = 0;
    // Step out to the left, or to the right when there is a wall.
    const out = { x: this.x + Math.cos(this.h) * 1.9, z: this.z - Math.sin(this.h) * 1.9 };
    if (pushOut(this.town, out, 0.5)) { out.x = this.x - Math.cos(this.h) * 1.9; out.z = this.z + Math.sin(this.h) * 1.9; pushOut(this.town, out, 0.5); }
    this.x = out.x; this.z = out.z;
    this.tell({ type: "out" });
    return p;
  }
  /** A friend drives this car now. */
  takenBy(i: number, seat: number) { const p = this.parked[i]; if (p && i !== this.car) p.by = seat; }
  /** A friend left a car somewhere. */
  moved(i: number, x: number, z: number, h: number) { const p = this.parked[i]; if (p && i !== this.car) Object.assign(p, { x, z, h, by: null }); }

  /** Moves everything on by `dt` seconds. `others` are the cars of friends. */
  step(dt: number, c: Control, clock: number, others: Spot[] = []) {
    const t = this.town, before = { x: this.x, z: this.z };
    if (this.car >= 0) this.roll(dt, c); else this.walk(dt, c);
    const impact = pushOut(t, this, this.car >= 0 ? 1.25 : 0.4), solid = this.car >= 0 ? 1 : 0;
    if (impact && solid) this.bounce(impact);
    if (this.y < 1.2) {
      for (const tree of t.trees) this.keepOff(tree, solid ? 1.5 : 0.7);
      for (const p of this.parked) if (p.by === null) this.keepOff(p, solid ? 2.4 : 1.5);
      for (const o of others) this.keepOff(o, solid ? 2.6 : 1.6);
    }
    // Off the beach is the sea.
    if (Math.min(this.x, this.z) < -BEACH || Math.max(this.x, this.z) > SIZE + BEACH) {
      Object.assign(this, { x: this.lastRoad.x, z: this.lastRoad.z, v: 0, side: 0, y: 0, up: 0 });
      this.coins = Math.max(0, this.coins - 5);
      this.tell({ type: "splash" });
    } else if (Math.abs(this.x - Math.round(this.x / PITCH) * PITCH) < HALF && this.x > -HALF && this.x < SIZE + HALF && this.z > -HALF && this.z < SIZE + HALF) this.lastRoad = { x: Math.round(this.x / PITCH) * PITCH, z: this.z };
    this.walked += Math.hypot(this.x - before.x, this.z - before.z);
    this.bump -= dt;
    this.traffic(dt, clock, others);
    this.collect(clock);
    this.work(dt);
    this.police(dt);
  }
  private walk(dt: number, c: Control) {
    const push = Math.min(1, Math.hypot(c.walk.x, c.walk.z)), want = push * TOP_WALK;
    this.v += (want - this.v) * Math.min(1, dt * 9);
    if (push > 0.05) this.h = turnTo(this.h, Math.atan2(c.walk.x, c.walk.z), dt * 11);
    this.x += Math.sin(this.h) * this.v * dt; this.z += Math.cos(this.h) * this.v * dt;
    this.y = ground(this.town, this.x, this.z); this.side = 0;
  }
  private roll(dt: number, c: Control) {
    const k = CARS[this.kind], low = this.y <= ground(this.town, this.x, this.z) + 0.05, sand = this.x < -HALF || this.z < -HALF || this.x > SIZE + HALF || this.z > SIZE + HALF, top = k.top * (sand ? 0.55 : 1), hand = c.hand && low;
    if (low) {
      if (c.gas) this.v += k.push * c.gas * dt * Math.max(0, 1 - this.v / top);
      if (c.brake) this.v = this.v > 0.3 ? Math.max(0, this.v - 24 * c.brake * dt) : Math.max(-9, this.v - 8 * c.brake * dt);
      this.v *= DAMP((c.gas ? 0.05 : 0.45) + (hand ? 1.1 : 0) + (this.v > top ? 1.4 : 0), dt);
      const bend = Math.max(-1, Math.min(1, this.v / 7)) * k.turn / (1 + Math.abs(this.v) / 26) * (hand ? 1.5 : 1), turn = -c.steer * bend * dt;
      // The car points somewhere new, but it still slides the old way for a moment.
      const { v, side } = this;
      this.h += turn;
      this.v = v * Math.cos(turn) - side * Math.sin(turn);
      this.side = (v * Math.sin(turn) + side * Math.cos(turn)) * DAMP(hand ? 1.6 : k.grip, dt);
    }
    const sin = Math.sin(this.h), cos = Math.cos(this.h), from = ground(this.town, this.x, this.z), x = this.x + (sin * this.v - cos * this.side) * dt, z = this.z + (cos * this.v + sin * this.side) * dt, to = ground(this.town, x, z);
    if (to - this.y > 0.9) { this.bounce({ x: -sin * Math.sign(this.v), z: -cos * Math.sign(this.v) }); return; } // the high end of a ramp is a wall
    this.x = x; this.z = z;
    if (low && to >= from - 0.02) { this.up = (to - from) / dt; this.y = to; this.air = 0; return; }
    if (low) this.up = Math.max(this.up, 0);
    this.up -= 17 * dt; this.y += this.up * dt; this.air += dt;
    if (this.y <= to) {
      this.y = to; this.up = 0;
      if (this.air > 0.55) { const coins = Math.round(this.air * 8); this.coins += coins; this.tell({ type: "jump", coins, seconds: this.air }); }
      this.air = 0;
    }
  }
  /** Takes away the speed that goes into a wall. */
  private bounce(n: Spot) {
    const sin = Math.sin(this.h), cos = Math.cos(this.h), vx = sin * this.v - cos * this.side, vz = cos * this.v + sin * this.side, into = vx * n.x + vz * n.z;
    if (into >= 0) return;
    const x = vx - 1.25 * into * n.x, z = vz - 1.25 * into * n.z;
    this.v = (x * sin + z * cos) * 0.92; this.side = (-x * cos + z * sin) * 0.6;
    if (into < -6 && this.bump <= 0) { this.bump = 0.6; this.tell({ type: "crash" }); }
  }
  private keepOff(o: Spot, size: number) {
    const dx = this.x - o.x, dz = this.z - o.z;
    if (Math.abs(dx) >= size || Math.abs(dz) >= size) return;
    const far = Math.hypot(dx, dz);
    if (far >= size || far < 0.01) return;
    this.x = o.x + dx / far * size; this.z = o.z + dz / far * size;
    if (this.car >= 0) this.bounce({ x: dx / far, z: dz / far });
  }
  private traffic(dt: number, clock: number, others: Spot[]) {
    const here = this.car >= 0, fast = this.speed;
    this.moving.cars = this.cars.map(m => {
      const at = placeOf(m, clock), dx = this.x - at.x, dz = this.z - at.z, ahead = dx * Math.sin(at.h) + dz * Math.cos(at.h), side = Math.abs(dx * Math.cos(at.h) - dz * Math.sin(at.h));
      if (m.off.left > 0) {
        m.off.left -= dt; m.late += dt;
        const back = m.off.left < 1 ? DAMP(5, dt) : 1;
        m.off.x *= back; m.off.z *= back; m.off.turn *= back;
        if (m.off.left <= 0) m.off = { x: 0, z: 0, turn: 0, left: 0 };
      } else if ((ahead > 0 && ahead < 8.5 && side < 2.3) || others.some(o => { const ox = o.x - at.x, oz = o.z - at.z, a = ox * Math.sin(at.h) + oz * Math.cos(at.h); return a > 0 && a < 8.5 && Math.abs(ox * Math.cos(at.h) - oz * Math.sin(at.h)) < 2.3; })) m.late += dt;
      const far = Math.hypot(dx, dz);
      if (here && this.y < 1.4 && far < 2.7) {
        const nx = far > 0.01 ? dx / far : 1, nz = far > 0.01 ? dz / far : 0;
        this.x = at.x + nx * 2.7; this.z = at.z + nz * 2.7;
        if (fast > 5 && this.bump <= 0) {
          m.off = { x: m.off.x - nx * Math.min(3, fast * 0.12), z: m.off.z - nz * Math.min(3, fast * 0.12), turn: (this.r() - 0.5) * Math.min(1.6, fast * 0.05), left: 3 };
          this.bounce({ x: nx, z: nz }); this.bump = 0.8; this.v *= 0.6;
          this.tell({ type: "knock" });
          if (fast > 11) this.wanted(1);
        } else this.bounce({ x: nx, z: nz });
      }
      return placeOf(m, clock);
    });
    this.moving.people = this.people.map(m => {
      const at = placeOf(m, clock), dx = at.x - this.x, dz = at.z - this.z, near = here && Math.hypot(dx, dz) < 3.5 + fast * 0.28 && fast > 3;
      const was = m.dodge;
      m.dodge = Math.max(0, Math.min(1, m.dodge + (near ? dt * 5 : -dt * 1.2)));
      if (near && was === 0) this.tell({ type: "dodge" });
      if (m.dodge > 0) {
        // Away from the car, and always to the side, so the car never reaches them.
        const cos = Math.cos(this.h), sin = Math.sin(this.h), side = dx * cos - dz * sin >= 0 ? 1 : -1, jump = m.dodge * 3.4;
        at.x += cos * side * jump; at.z -= sin * side * jump;
        pushOut(this.town, at, 0.4);
        // Between a car and a wall there is always a last step backwards.
        const x = at.x - this.x, z = at.z - this.z, far = Math.hypot(x, z) || 1;
        if (here && far < 2.6) { at.x = this.x + x / far * 2.6; at.z = this.z + z / far * 2.6; }
      }
      return at;
    });
  }
  private collect(clock: number) {
    this.town.coins.forEach((coin, i) => {
      if (Math.abs(coin.x - this.x) > 2.3 || Math.abs(coin.z - this.z) > 2.3 || this.y > 4 || !this.coinThere(i, clock)) return;
      this.taken.set(i, clock);
      this.coins++;
      this.tell({ type: "coin" });
    });
  }
  /** A coin comes back 40 seconds after it was taken. */
  coinThere(i: number, clock: number) { const at = this.taken.get(i); return at === undefined || clock - at > 40_000; }

  // ----- Jobs -----
  private far = (s: Spot) => Math.hypot(s.x - this.x, s.z - this.z);
  private somewhere(from: Spot, least: number): Spot {
    const { stops } = this.town;
    for (let n = 0; ; n++) { const s = stops[Math.floor(this.r() * stops.length)]; if (Math.hypot(s.x - from.x, s.z - from.z) > least - n * 2) return s; }
  }
  private timeFor(a: Spot, b: Spot, speed: number, extra: number) { return Math.round((Math.abs(a.x - b.x) + Math.abs(a.z - b.z)) / speed + extra); }
  private work(dt: number) {
    const { job } = this;
    if (!job) {
      if (this.car < 0) return;
      const i = this.places.findIndex(p => this.far(p.spot) < 8);
      if (i < 0 || this.speed > 4) return;
      const { kind, spot } = this.places[i], count = kind === "ride" ? 1 : kind === "parcel" ? 3 : 6, to: Spot[] = [];
      for (let n = 0, from = spot; n < count; n++) to.push(from = this.somewhere(from, kind === "ride" ? 190 : kind === "parcel" ? 110 : 90));
      const long = [spot, ...to].slice(1).reduce((sum, s, n) => sum + Math.abs(s.x - [spot, ...to][n].x) + Math.abs(s.z - [spot, ...to][n].z), 0);
      this.job = { kind, to, i: 0, left: this.timeFor(spot, to[0], kind === "race" ? 17 : 12.5, kind === "race" ? 7 : 12), pay: Math.round(10 + long / (kind === "race" ? 14 : 16)) };
      this.places.splice(i, 1);
      this.offer(kind);
      this.tell({ type: "start" });
      return;
    }
    job.left -= dt;
    if (job.left <= 0) { this.job = null; this.tell({ type: "late" }); return; }
    const goal = job.to[job.i];
    if (this.car < 0 || this.far(goal) > (job.kind === "race" ? 11 : 8) || (job.kind !== "race" && this.speed > 5)) return;
    const spare = job.left;
    if (++job.i < job.to.length) { job.left = this.timeFor(goal, job.to[job.i], job.kind === "race" ? 17 : 12.5, job.kind === "race" ? 5 : 9) + Math.min(6, spare * 0.5); this.tell({ type: "next" }); return; }
    const coins = job.pay + Math.round(Math.min(15, spare * 0.6));
    this.coins += coins;
    this.job = null;
    this.tell({ type: "done", coins });
  }
  giveUp() { this.job = null; }

  // ----- Police -----
  private wanted(more: number) {
    if (this.heat === 0) this.tell({ type: "chase" });
    this.heat = Math.min(3, this.heat + more);
    this.calm = 0;
    while (this.cops.length < [0, 1, 2, 4][this.heat]) {
      // They come from a crossing that is near, but not in sight.
      const near = Array.from({ length: ROADS * ROADS }, (_, i) => crossing(i)).filter(s => this.far(s) > 75 && this.far(s) < 150 && !this.cops.some(c => Math.hypot(c.x - s.x, c.z - s.z) < 20)), s = near[Math.floor(this.r() * near.length)] ?? crossing(0);
      this.cops.push({ ...s, h: Math.atan2(this.x - s.x, this.z - s.z), v: 12, next: null });
    }
  }
  private police(dt: number) {
    if (!this.heat) return;
    let nearest = Infinity;
    for (const c of this.cops) {
      const far = this.far(c);
      nearest = Math.min(nearest, far);
      let goal: Spot = this;
      if (far > 12 && !clear(this.town, c, this)) {
        // Around the corners: always to the crossing that brings the car closer.
        const at = { x: Math.round(c.x / PITCH), z: Math.round(c.z / PITCH) };
        if (!c.next || Math.hypot(c.next.x - c.x, c.next.z - c.z) < 7) {
          const options = [[0, 0], ...DIRS].map(([dx, dz]) => ({ x: at.x + dx, z: at.z + dz })).filter(n => n.x >= 0 && n.z >= 0 && n.x < ROADS && n.z < ROADS).map(n => ({ x: n.x * PITCH, z: n.z * PITCH })).filter(n => Math.hypot(n.x - c.x, n.z - c.z) > 7);
          c.next = options.sort((a, b) => Math.abs(a.x - this.x) + Math.abs(a.z - this.z) - Math.abs(b.x - this.x) - Math.abs(b.z - this.z))[0];
        }
        goal = c.next;
      } else c.next = null;
      const want = Math.atan2(goal.x - c.x, goal.z - c.z), off = Math.abs(Math.atan2(Math.sin(want - c.h), Math.cos(want - c.h))), top = far < 9 ? Math.max(6, this.speed) : 25 + this.heat * 2.2;
      c.h = turnTo(c.h, want, dt * 3.4);
      c.v += (top * (off > 0.7 ? 0.35 : 1) - c.v) * Math.min(1, dt * 1.7);
      c.x += Math.sin(c.h) * c.v * dt; c.z += Math.cos(c.h) * c.v * dt;
      if (pushOut(this.town, c, 1.2)) { c.v *= DAMP(3, dt); c.next = null; }
      for (const o of this.cops) if (o !== c) { const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz); if (d < 3 && d > 0.01) { c.x += dx / d * (3 - d) / 2; c.z += dz / d * (3 - d) / 2; } }
      if (far < 2.9 && far > 0.01) { const nx = (this.x - c.x) / far, nz = (this.z - c.z) / far; c.x = this.x - nx * 2.9; c.z = this.z - nz * 2.9; c.v *= 0.5; if (this.car >= 0) this.v *= DAMP(1.2, dt); }
    }
    this.held = nearest < 7 && this.speed < 4 ? this.held + dt : 0;
    this.calm = nearest > 62 ? this.calm + dt : Math.max(0, this.calm - dt);
    if (this.held > 1.8) {
      const coins = Math.min(this.coins, 10 * this.heat + Math.round(this.coins * 0.08));
      this.coins -= coins; this.heat = 0; this.cops = []; this.held = 0; this.job = null;
      this.tell({ type: "fine", coins });
    } else if (this.calm > 6) {
      this.calm = 0; this.heat--; this.cops.length = Math.min(this.cops.length, [0, 1, 2, 4][this.heat]);
      if (!this.heat) { this.coins += 10; this.tell({ type: "safe" }); }
    }
  }
  /** From 0 to 1: how close the police are to a fine. */
  get caught() { return Math.min(1, this.held / 1.8); }
}
