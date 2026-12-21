import { best } from "../src/shared/games/types.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { RULES, type Kind, type Setup } from "../src/shared/games/index.ts";
import { choices, HOME, LANES, ludo, TRACK } from "../src/shared/games/ludo.ts";
import { CARS, crossing, Drive, HALF, PITCH, pushOut, town, type Control } from "../src/shared/games/city.ts";
import { ownQuiz } from "../src/shared/games/questions.ts";
import { BOOST, botAt, botTime, LENGTH, road } from "../src/shared/games/race.ts";

const seats = (n: number, kind: Kind = "bot"): Kind[] => Array(n).fill(kind);
const questions = Array.from({ length: 7 }, (_, i) => ({ q: `Question ${i}`, a: ["a", "b", "c", "d"], right: 1, topic: "Test" }));
/** Lets time pass until the game is over. */
function playOut(id: keyof typeof RULES, setup: Setup) {
  const rules = RULES[id], s = rules.start(setup, 0, { questions, tr: {} });
  let now = 0, steps = 0;
  while (!s.over) {
    assert.ok(s.due !== null && s.due >= now, `${id} waits for something`);
    now = s.due;
    rules.tick(s, setup, now);
    assert.ok(++steps < 5000, `${id} ends`);
  }
  return { s, minutes: now / 60_000 };
}

test("every game comes to an end by itself, alone and in teams", () => {
  for (const [id, n, teams, short] of [["ludo", 4, false, false], ["ludo", 4, true, false], ["ludo", 3, false, true], ["ludo", 2, false, true], ["quiz", 8, false, false], ["quiz", 4, true, false], ["race", 4, true, false], ["city", 8, false, true]] as const)
    for (let i = 0; i < 12; i++) {
      const { s } = playOut(id, { seats: seats(n), teams, short, power: i % 2 === 1 });
      assert.ok((s.over.winners.length >= 1 || s.over.points.every((p: number) => p === 0)) && s.over.points.length === n);
    }
  // People who do nothing do not block the others either.
  for (const id of ["ludo", "quiz", "race", "city"] as const) playOut(id, { seats: seats(2, "human"), teams: false, short: true });
});

test("ludo: a six brings a piece out, an opponent is sent back, safe squares protect, and home needs the exact number", () => {
  assert.equal(TRACK.length, 52);
  assert.equal(new Set(TRACK.map(String)).size, 52);
  assert.ok(LANES.every(l => l.length === 6));
  const setup: Setup = { seats: seats(2, "human"), teams: false, short: false };
  const at = (mine: number[], theirs: number[], dice: number) => ({ ...ludo.start(setup, 0), pieces: [mine, theirs], turn: 0, dice, sixes: dice === 6 ? 1 : 0 });
  let s = at([-1, -1, -1, -1], [-1, -1, -1, -1], 5);
  assert.deepEqual(choices(s, setup), []);
  s = at([-1, -1, -1, -1], [-1, -1, -1, -1], 6);
  ludo.move(s, 0, { piece: 2 }, setup, 1000);
  assert.deepEqual([s.pieces[0][2], s.turn, s.dice], [0, 0, null]); // and roll again
  // Two players sit opposite, so their tracks are 26 squares apart.
  s = at([1, -1, -1, -1], [30, -1, -1, -1], 3);
  ludo.move(s, 0, { piece: 0 }, setup, 1000);
  assert.deepEqual([s.pieces[0][0], s.pieces[1][0], s.turn], [4, -1, 0]);
  s = at([5, -1, -1, -1], [34, -1, -1, -1], 3);
  ludo.move(s, 0, { piece: 0 }, setup, 1000);
  assert.deepEqual([s.pieces[0][0], s.pieces[1][0], s.turn], [8, 34, 1]);
  assert.deepEqual(choices(at([HOME - 2, HOME - 4, HOME, 3], [-1, -1, -1, -1], 3), setup), [1, 3]);
  assert.throws(() => ludo.move(s, 0, { type: "roll" }, setup, 1000), /not your turn/);
});

test("ludo with power squares: a rocket jumps ahead, a shield stops one hit, a dice rolls again", () => {
  const setup: Setup = { seats: seats(2, "human"), teams: false, short: false, power: true }, fresh = ludo.start(setup, 0);
  assert.ok(fresh.power.length >= 3 && fresh.power.every(p => p.cell % 13 !== 0));
  const at = (mine: number, theirs: number, dice: number, power: typeof fresh.power, shields = [[false, false, false, false], [false, false, false, false]]) => ({ ...ludo.start(setup, 0), pieces: [[mine, -1, -1, -1], [theirs, -1, -1, -1]], shields, power, turn: 0, dice, sixes: 0 });
  let s = at(1, -1, 2, [{ cell: 3, kind: "rocket" }]);
  ludo.move(s, 0, { piece: 0 }, setup, 1000);
  assert.deepEqual([s.pieces[0][0], s.last!.via], [9, 3]);
  s = at(1, -1, 2, [{ cell: 3, kind: "shield" }]);
  ludo.move(s, 0, { piece: 0 }, setup, 1000);
  assert.equal(s.shields[0][0], true);
  s = at(1, -1, 2, [{ cell: 3, kind: "dice" }]);
  ludo.move(s, 0, { piece: 0 }, setup, 1000);
  assert.deepEqual([s.turn, s.dice], [0, null]);
  s = at(1, 30, 3, [], [[false, false, false, false], [true, false, false, false]]);
  ludo.move(s, 0, { piece: 0 }, setup, 1000);
  assert.deepEqual([s.pieces[1][0], s.shields[1][0]], [30, false]); // saved once
});

test("quiz: answers stay on the server, streaks and the double last question count, and half removes two wrong ones", () => {
  const setup: Setup = { seats: seats(3, "human"), teams: false, short: true }, see = (s: any, seat: number, lang = "en") => RULES.quiz.view(s, seat, lang) as any;
  const quiz = RULES.quiz.start(setup, 0, { questions, tr: { ur: questions.map(() => ({ q: "سوال", a: ["ا", "ب", "ج", "د"] })) } });
  RULES.quiz.move(quiz, 1, { choice: 1 }, setup, 2000);
  assert.deepEqual([see(quiz, 0).right, see(quiz, 0).answers, see(quiz, 0).answered, "questions" in see(quiz, 0)], [null, [null, null, null], [false, true, false], false]);
  assert.deepEqual([see(quiz, 0, "ur").q, see(quiz, 0, "ur").original], ["سوال", "Question 0"]);
  RULES.quiz.move(quiz, 0, { half: true }, setup, 2000);
  assert.ok(see(quiz, 0).hide.length === 2 && !see(quiz, 0).hide.includes(1) && see(quiz, 1).hide.length === 0);
  assert.throws(() => RULES.quiz.move(quiz, 0, { half: true }, setup, 2000), /already/);
  // The first player is always right, the second only in the last round.
  while (!quiz.over) {
    if (quiz.phase === "ask") { const now = quiz.from; for (const [seat, choice] of [[0, 1], [1, quiz.i === 6 ? 1 : 0], [2, 0]]) RULES.quiz.move(quiz, seat, { choice }, setup, now); }
    RULES.quiz.tick(quiz, setup, quiz.due!);
  }
  assert.deepEqual([quiz.rights[0], quiz.points[0] > 7 * 1000 + 1000, quiz.over.winners], [7, true, [0]]);
});

test("quiz without internet: every topic has good questions in the player's language", () => {
  for (const topic of ["mix", "world", "science", "words", "tech"] as const) for (const lang of ["en", "ur", "zh", "fr"]) {
    const { questions, tr } = ownQuiz(topic, 12, lang);
    assert.equal(questions.length, 12);
    assert.equal(new Set(questions.map(q => q.q)).size, 12, topic);
    for (const q of questions) assert.ok(new Set(q.a).size === 4 && q.right >= 0 && q.right < 4, q.q);
    if (topic === "words" && lang === "ur") assert.ok(tr.ur.every(t => t && /[\u0600-\u06ff]/.test(t.q)));
  }
});

const REST: Control = { steer: 0, gas: 0, brake: 0, hand: false, walk: { x: 0, z: 0 } };
test("open city: every friend gets the same town, and nothing stands inside a house", () => {
  assert.deepEqual(town(7), town(7));
  for (let seed = 1; seed < 40; seed++) {
    const t = town(seed);
    assert.deepEqual([t.ramps.length, t.blocks.filter(b => b.kind === "tower").length, t.blocks.length], [5, 1, 64]);
    for (const place of [...t.parked, ...t.coins, ...t.stops]) assert.equal(pushOut(t, { ...place }, 0.9), null);
    const a = new Drive(seed), b = new Drive(seed, 3);
    a.step(0.02, REST, 5000); b.step(0.02, REST, 5000);
    assert.deepEqual(a.moving.cars, b.moving.cars);
    assert.ok(a.nearCar() >= 0 || Math.hypot(a.parked[0].x - a.x, a.parked[0].z - a.z) < 9, "a car waits at the start");
  }
});
test("open city: people are never touched, however fast and wild someone drives", () => {
  let least = Infinity, jumps = 0;
  for (let seed = 1; seed < 6; seed++) {
    const d = new Drive(seed);
    d.enter(1);
    for (let i = 0; i < 4000; i++) {
      d.step(1 / 60, { ...REST, gas: 1, steer: Math.sin(i / 50), brake: i % 400 < 60 ? 1 : 0 }, i * 16.7);
      if (d.speed > 3) for (const p of d.moving.people) least = Math.min(least, Math.hypot(p.x - d.x, p.z - d.z));
      for (const n of d.heard()) if (n.type === "dodge") jumps++;
      assert.ok([d.x, d.y, d.z, d.v, d.side].every(Number.isFinite) && d.speed < 60);
    }
  }
  assert.ok(least > 2.2 && jumps > 1, `${least} ${jumps}`);
});
test("open city: a taxi ride pays, the police give a fine, and the sea costs coins", () => {
  const d = new Drive(4);
  d.enter(1);
  assert.equal(CARS[d.kind].name, "Sports car");
  const ride = d.places.find(p => p.kind === "ride")!.spot, heard: string[] = [], stop = (x: number, z: number) => { Object.assign(d, { x, z, v: 0, side: 0 }); d.step(1 / 60, REST, 0); heard.push(...d.heard().map(n => n.type)); };
  stop(ride.x, ride.z);
  assert.equal(d.job?.kind, "ride");
  const before = d.coins;
  stop(d.job!.to[0].x, d.job!.to[0].z);
  assert.ok(d.job === null && d.coins >= before + 20 && heard.includes("done"));
  // Too fast into other cars brings the police. Who stands still is stopped.
  for (let i = 0; i < 4000 && !d.heat; i++) { const [car] = d.moving.cars; Object.assign(d, { x: car.x, z: car.z - 2, h: 0, v: 20, side: 0 }); d.step(1 / 60, REST, i * 400); }
  assert.ok(d.heat > 0 && d.cops.length > 0);
  const rich = d.coins;
  Object.assign(d, { ...crossing(20), v: 0, side: 0 });
  for (let i = 0; i < 60 * 60 && d.heat; i++) { d.step(1 / 60, REST, 0); heard.push(...d.heard().map(n => n.type)); }
  assert.ok(heard.includes("fine") && d.coins < rich && d.cops.length === 0);
  const dry = d.coins;
  stop(-80, 100);
  assert.ok(heard.includes("splash") && d.coins === Math.max(0, dry - 5) && d.x > -HALF - 1 && d.x < PITCH * 8 + HALF);
});

test("race: the same road for everyone, always one free lane, and no impossible times", () => {
  assert.deepEqual(road(42), road(42));
  for (let seed = 0; seed < 50; seed++) {
    const { things } = road(seed);
    for (const t of things) assert.ok(things.filter(o => o.at === t.at && (o.kind === "rock" || o.kind === "cone")).length < 3);
    // The computer cars find the free lane.
    for (let ms = 0, before = 0; ms < 90_000; ms += 20) { const b = botAt(seed, 1, ms); for (const t of things) if ((t.kind === "rock" || t.kind === "cone") && t.at > before && t.at <= b.d) assert.ok(Math.abs(t.lane - b.lane) > 0.5, `${seed} ${t.at}`); before = b.d; }
    assert.ok(botTime(seed, 1) > LENGTH / BOOST * 1000);
  }
  const setup: Setup = { seats: ["human", "human"], teams: false, short: false }, s = RULES.race.start(setup, 0);
  assert.throws(() => RULES.race.move(s, 0, { time: 5000 }, setup, 60_000), /not possible/);
  assert.throws(() => RULES.race.move(s, 0, { time: 50_000 }, setup, 20_000), /not possible/);
  RULES.race.move(s, 0, { time: 48_000 }, setup, 53_000);
  RULES.race.move(s, 1, { time: 47_000 }, setup, 54_000);
  assert.deepEqual(s.over.winners, [1]);
});

test("nobody wins a game in which nobody scored", () => {
  assert.deepEqual(best([0, 0, 0], false, ["human", "human", "bot"] as any).winners, []);
  assert.deepEqual(best([0, 5, 5], false, ["human", "human", "bot"] as any).winners, [1, 2]);
});
