import { Illegal, pick, type Base, type Kind, type Rules, type Setup } from "./types.ts";
/** Position of a piece: -1 in the yard, 0 to 50 on the round track counted from its own start, 51 to 55 on the home path, 56 home. */
export interface Ludo extends Base {
  colours: number[]; pieces: number[][]; turn: number;
  /** The number to play now, and the last number rolled, which stays visible. */
  dice: number | null; face: number; rolled: number; sixes: number;
  ranks: number[]; missed: number[]; n: number;
  last: { n: number; seat: number; piece: number; from: number; to: number; hit: [seat: number, piece: number, from: number][]; /** What lay on the square, and where the rocket started. */ got?: Power; via?: number } | null;
  /** Special squares of the power game, the pieces that carry a shield, and what each player did. */
  power: { cell: number; kind: Power }[]; shields: boolean[][]; stats: { hits: number; sixes: number }[];
}
/** A rocket flies six squares further, a shield stops one hit, and a dice gives another roll. */
export type Power = "rocket" | "shield" | "dice";
export const HOME = 56;
const TURN = 25_000, SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
/** The square on the shared track, or null when only its owner can be there. */
const square = (colour: number, at: number) => at >= 0 && at <= 50 ? (at + colour * 13) % 52 : null;
export const isSafe = (cell: number) => SAFE.has(cell);
const bot = (kind: Kind) => kind !== "human";
const done = (s: Ludo, seat: number) => s.pieces[seat].every(p => p === HOME);
/** With a partner, someone who is finished helps the partner home. */
export const owner = (s: Ludo, setup: Setup, seat = s.turn) => setup.teams && done(s, seat) ? (seat + 2) % 4 : seat;

export function choices(s: Ludo, setup: Setup): number[] {
  const dice = s.dice;
  return dice === null ? [] : s.pieces[owner(s, setup)].flatMap((at, i) => at === HOME || (at < 0 ? dice !== 6 : at + dice > HOME) ? [] : [i]);
}

const friendly = (setup: Setup, a: number, b: number) => a === b || (setup.teams && a % 2 === b % 2);
function victims(s: Ludo, setup: Setup, seat: number, to: number): [number, number, number][] {
  const cell = square(s.colours[seat], to);
  if (cell === null || isSafe(cell)) return [];
  return s.pieces.flatMap((list, other) => friendly(setup, seat, other) ? [] : list.flatMap((at, i) => square(s.colours[other], at) === cell ? [[other, i, at] as [number, number, number]] : []));
}
/** Puts a new special square where nobody stands. */
function scatter(s: Ludo) {
  const kinds: Power[] = ["rocket", "shield", "dice", "rocket"], taken = new Set([...s.power.map(p => p.cell), ...s.pieces.flatMap((list, i) => list.map(at => square(s.colours[i], at)))]);
  while (s.power.length < 4) {
    const cell = Math.floor(Math.random() * 52);
    if (taken.has(cell) || isSafe(cell)) continue;
    taken.add(cell);
    s.power.push({ cell, kind: kinds.find(k => !s.power.some(p => p.kind === k)) ?? "rocket" });
  }
}

const wait = (s: Ludo, setup: Setup, now: number) => { s.due = now + (bot(setup.seats[s.turn]) ? 850 : s.missed[s.turn] > 1 ? 3000 : TURN); };

function next(s: Ludo, setup: Setup, now: number) {
  s.dice = null;
  s.sixes = 0;
  do s.turn = (s.turn + 1) % s.pieces.length; while (!setup.teams && done(s, s.turn));
  wait(s, setup, now);
}

function roll(s: Ludo, setup: Setup, now: number) {
  const dice = 1 + Math.floor(Math.random() * 6);
  s.dice = s.face = dice;
  s.rolled++;
  s.sixes = dice === 6 ? s.sixes + 1 : 0;
  if (dice === 6) s.stats[s.turn].sixes++;
  if (s.sixes === 3) { s.dice = null; s.due = now + 1200; return; } // three sixes in a row lose the turn
  const open = choices(s, setup), mine = s.pieces[owner(s, setup)];
  // With nothing to decide, the game goes on by itself after the dice was seen.
  if (open.every(i => mine[i] === mine[open[0]])) s.due = now + 1000; else wait(s, setup, now);
}

function go(s: Ludo, setup: Setup, piece: number, now: number) {
  const seat = owner(s, setup), from = s.pieces[seat][piece], dice = s.dice!;
  let to = from < 0 ? 0 : from + dice;
  const index = s.power.findIndex(p => p.cell === square(s.colours[seat], to)), got = s.power[index]?.kind, via = got === "rocket" ? to : undefined;
  if (index >= 0) s.power.splice(index, 1);
  if (got === "rocket") to = Math.min(50, to + 6);
  if (got === "shield") s.shields[seat][piece] = true;
  const met = victims(s, setup, seat, to), hit = met.filter(([other, i]) => !s.shields[other][i]);
  for (const [other, i] of met) s.shields[other][i] = false; // a shield breaks instead of the piece
  s.pieces[seat][piece] = to;
  if (to > 50) s.shields[seat][piece] = false;
  for (const [other, i] of hit) s.pieces[other][i] = -1;
  s.stats[s.turn].hits += hit.length;
  s.last = { n: ++s.n, seat, piece, from, to, hit, ...(got && { got }), ...(via !== undefined && { via }) };
  if (index >= 0) scatter(s);
  if (done(s, seat) && !s.ranks.includes(seat)) s.ranks.push(seat);
  const team = setup.teams ? [0, 1].find(t => done(s, t) && done(s, t + 2)) : undefined;
  if (team !== undefined || (!setup.teams && s.ranks.length >= s.pieces.length - 1)) {
    s.over = { winners: team !== undefined ? [team, team + 2] : [s.ranks[0]], points: s.pieces.map(list => list.filter(at => at === HOME).length) };
    s.due = null;
    return;
  }
  const again = dice === 6 || hit.length > 0 || to === HOME || got === "dice";
  if (again && (setup.teams || !done(s, s.turn))) { s.dice = null; wait(s, setup, now); } else next(s, setup, now);
}

function think(s: Ludo, setup: Setup): number {
  const seat = owner(s, setup), colour = s.colours[seat];
  /** How many opponents could reach this square with their next roll. */
  const danger = (at: number) => {
    const cell = square(colour, at);
    if (cell === null || isSafe(cell)) return 0;
    return s.pieces.flatMap((list, other) => friendly(setup, seat, other) ? [] : list.map(p => square(s.colours[other], p))).filter(c => c !== null && cell !== c && (cell - c + 52) % 52 < 7).length;
  };
  const worth = (i: number) => {
    const from = s.pieces[seat][i], to = from < 0 ? 0 : from + s.dice!;
    const gift = s.power.some(p => p.cell === square(colour, to)) ? 25 : 0;
    return gift + victims(s, setup, seat, to).filter(([other, k]) => !s.shields[other][k]).length * 60 + (to === HOME ? 50 : to > 50 && from <= 50 ? 30 : 0) + (from < 0 ? 35 : 0) + (danger(from) - danger(to)) * 14 + to / 5 + Math.random() * 4;
  };
  return choices(s, setup).map(i => ({ i, worth: worth(i) })).sort((a, b) => b.worth - a.worth)[0].i;
}

export const ludo: Rules<Ludo> = {
  start(setup, now) {
    const seats = setup.seats.length, pieces = setup.seats.map(() => Array(setup.short ? 2 : 4).fill(-1));
    if (setup.short) for (const list of pieces) list[0] = 0; // one piece is already out, so a short game starts at once
    const s: Ludo = { over: null, due: null, colours: seats === 2 ? [0, 2] : setup.seats.map((_, i) => i), pieces, turn: Math.floor(Math.random() * seats), dice: null, face: 6, rolled: 0, sixes: 0, ranks: [], missed: setup.seats.map(() => 0), last: null, n: 0,
      power: [], shields: pieces.map(list => list.map(() => false)), stats: setup.seats.map(() => ({ hits: 0, sixes: 0 })) };
    if (setup.power) scatter(s);
    wait(s, setup, now);
    return s;
  },
  move(s, seat, move, setup, now) {
    if (seat !== s.turn) throw new Illegal("It is not your turn.");
    if (move.type === "roll") {
      if (s.dice !== null || s.sixes === 3) throw new Illegal("You already rolled.");
      s.missed[seat] = 0;
      return roll(s, setup, now);
    }
    if (!choices(s, setup).includes(move.piece)) throw new Illegal("That piece cannot move now.");
    s.missed[seat] = 0;
    go(s, setup, move.piece, now);
  },
  tick(s, setup, now) {
    if (s.sixes === 3) return next(s, setup, now);
    if (s.dice === null) { if (!bot(setup.seats[s.turn])) s.missed[s.turn]++; return roll(s, setup, now); }
    const open = choices(s, setup);
    if (!open.length) return next(s, setup, now);
    go(s, setup, bot(setup.seats[s.turn]) ? think(s, setup) : pick(open), now);
  },
  left(s, seat, _, now) { if (s.turn === seat) s.due = now + 1000; },
  view: s => s,
};

/** Squares of the board, 15 by 15. The track starts where the first colour leaves its yard. */
const run = (x: number, y: number, dx: number, dy: number, n: number) => Array.from({ length: n }, (_, i): [number, number] => [x + dx * i, y + dy * i]);
export const TRACK: [number, number][] = [...run(1, 6, 1, 0, 5), ...run(6, 5, 0, -1, 6), [7, 0], ...run(8, 0, 0, 1, 6), ...run(9, 6, 1, 0, 6), [14, 7], ...run(14, 8, -1, 0, 6), ...run(8, 9, 0, 1, 6), [7, 14], ...run(6, 14, 0, -1, 6), ...run(5, 8, -1, 0, 6), [0, 7], [0, 6]];
export const LANES: [number, number][][] = [run(1, 7, 1, 0, 6), run(7, 1, 0, 1, 6), run(13, 7, -1, 0, 6), run(7, 13, 0, -1, 6)];
export const YARDS: [number, number][] = [[0, 0], [9, 0], [9, 9], [0, 9]];
export function spot(colour: number, at: number, piece: number): [number, number] {
  if (at < 0) return [YARDS[colour][0] + 1.5 + (piece % 2) * 2, YARDS[colour][1] + 1.5 + (piece >> 1) * 2];
  return at <= 50 ? TRACK[(at + colour * 13) % 52] : LANES[colour][at - 51];
}
