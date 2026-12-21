import { best, Illegal, type Base, type Rules, type Setup } from "./types.ts";
/** The road comes from one number, so it is the same on every phone and nothing else has to be sent. */
export interface Race extends Base { seed: number; startAt: number; times: (number | null)[] }
/** Metres and metres per second. Nobody is ever faster than BOOST, so the server can refuse impossible times. */
export const LENGTH = 3400, TOP = 62, BOOST = 92;
const LIMIT = 140_000;

export const random = (seed: number) => () => {
  seed = seed + 0x6d2b79f5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
export interface Thing { at: number; lane: number; kind: "rock" | "cone" | "boost" | "can" }
export const LANDS = ["city", "desert", "snow", "coast"] as const;
export interface Road {
  land: typeof LANDS[number]; things: Thing[];
  /** Every 200 metres: how much the road turns, and how high it is. */
  bends: number[]; hills: number[];
  /** The lane without an obstacle at each row of them. */
  free: { at: number; lane: number }[];
}
/** One lane is always free. */
export function road(seed: number): Road {
  const r = random(seed), things: Thing[] = [], free: Road["free"] = [], parts = Math.ceil(LENGTH / 200) + 4;
  for (let at = 150; at < LENGTH - 60; at += 36 + r() * 24) {
    const open = Math.floor(r() * 3) - 1, others = [-1, 0, 1].filter(l => l !== open);
    free.push({ at, lane: open });
    things.push({ at, lane: others[0], kind: r() < 0.5 ? "rock" : "cone" });
    if (r() < 0.45) things.push({ at, lane: others[1], kind: "cone" });
    const gift = r();
    if (gift < 0.2) things.push({ at: at + 4, lane: open, kind: "boost" });
    else if (gift < 0.55) for (const step of [0, 7, 14]) things.push({ at: at + step, lane: open, kind: "can" });
  }
  return { land: LANDS[seed % LANDS.length], things, free, bends: Array.from({ length: parts }, () => r() * 2 - 1), hills: Array.from({ length: parts }, (_, i) => i < 1 ? 0 : r() * 26) };
}
/** A smooth line through values that lie 200 metres apart. */
export function along(list: number[], d: number): number {
  const i = Math.max(0, Math.min(list.length - 2, Math.floor(d / 200))), t = Math.max(0, Math.min(1, d / 200 - i)), k = t * t * (3 - 2 * t);
  return list[i] * (1 - k) + list[i + 1] * k;
}

const roads = new Map<number, Road>();
function roadOf(seed: number): Road {
  let known = roads.get(seed);
  if (!known) { if (roads.size > 4) roads.clear(); roads.set(seed, known = road(seed)); }
  return known;
}
/** Where a computer car is after some time. Every phone works it out alone and gets the same answer. It drives around the obstacles. */
export function botAt(seed: number, seat: number, ms: number): { d: number; lane: number } {
  const r = random(seed + seat * 977), speed = 53 + r() * 7, phase = r() * 6, t = Math.max(0, ms / 1000);
  const d = Math.max(0, speed * (t - 1.6 * (1 - Math.exp(-t / 1.6))) + (Math.sin(t / 5 + phase) - Math.sin(phase)) * 9);
  const { free } = roadOf(seed), found = free.findIndex(f => f.at > d - 3), next = found < 0 ? free.length - 1 : found, lane = free[next].lane;
  const from = next ? free[next - 1].lane : [-1, 0, 1, 0][seat % 4], since = next ? free[next - 1].at : 0;
  return { d, lane: (seat - 1.5) * 0.16 + from + (lane - from) * Math.max(0, Math.min(1, (d - since - 4) / 16)) };
}
export function botTime(seed: number, seat: number): number { let t = 30_000; while (botAt(seed, seat, t).d < LENGTH) t += 50; return t; }

function finish(s: Race, setup: Setup) {
  const points = s.times.map((t, i) => setup.seats[i] === "left" || t === null ? 0 : Math.max(1, LIMIT - t));
  s.over = best(points, setup.teams, setup.seats);
  s.due = null;
}
const arrived = (s: Race, setup: Setup) => s.times.every((t, i) => t !== null || setup.seats[i] === "left");
export const race: Rules<Race> = {
  start(setup, now) {
    const seed = Math.floor(Math.random() * 1e9), startAt = now + 4500;
    return { over: null, seed, startAt, due: startAt + LIMIT, times: setup.seats.map((kind, i) => kind === "bot" ? botTime(seed, i) : null) };
  },
  move(s, seat, move, setup, now) {
    const time = Math.round(Number(move.time));
    if (s.times[seat] !== null) return;
    if (!(time > LENGTH / BOOST * 1000 && time < now - s.startAt + 2500)) throw new Illegal("That time is not possible.");
    s.times[seat] = time;
    if (arrived(s, setup)) finish(s, setup);
    else s.due = Math.min(s.due!, now + 30_000); // the last cars get half a minute
  },
  tick(s, setup) { finish(s, setup); },
  left(s, _, setup, now) { if (arrived(s, setup)) s.due = now; },
  view: s => s,
};
