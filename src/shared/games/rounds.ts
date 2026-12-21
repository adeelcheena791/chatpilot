/** World Quiz: everyone answers the same question at the same time. */
import { PLACES } from "./places.ts";
import { best, Illegal, type Base, type Rules, type Setup } from "./types.ts";

/** `photo` is the number of a landmark whose photo belongs to the question. */
export interface Question { q: string; a: string[]; right: number; topic: string; photo?: number }
export type Words = Pick<Question, "q" | "a">;
export interface Quiz extends Base {
  i: number; phase: "ask" | "show"; from: number; end: number; points: number[]; gained: number[]; botsAt: (number | null)[];
  questions: Question[]; /** The same questions in the players' languages. */ tr: Record<string, (Words | null)[]>;
  answers: ({ choice: number; at: number } | null)[];
  /** Right answers in a row, and in the whole game. */
  streaks: number[]; rights: number[];
  /** The round in which each player removed two wrong answers, and which ones. Once per game. */
  halves: ({ i: number; hide: number[] } | null)[];
}
export interface QuizView extends Base, Words {
  i: number; of: number; phase: "ask" | "show"; from: number; end: number; points: number[]; gained: number[]; answered: boolean[]; topic: string; original: string | null; right: number | null; answers: (number | null)[];
  photo: boolean; /** The Wikipedia page of the place, after the answer, and the name of the photo there. */ page: string | null; file?: string | null; last: boolean; streaks: number[]; rights: number[]; hide: number[]; halfLeft: boolean;
}
export const ASK = 22_000, STREAK = 100;
const everyone = (s: Quiz, { seats }: Setup) => seats.every((k, i) => k === "left" || s.answers[i] !== null);
const soonest = (s: Quiz) => Math.min(s.end, ...s.botsAt.filter(t => t !== null));
function ask(s: Quiz, { seats }: Setup, now: number) {
  Object.assign(s, { phase: "ask", from: now, end: now + ASK, answers: seats.map(() => null), gained: seats.map(() => 0), botsAt: seats.map(k => k === "bot" ? now + ASK * (0.2 + Math.random() * 0.6) : null) });
  s.due = soonest(s);
}
function solve(s: Quiz, now: number) {
  const { right } = s.questions[s.i], twice = s.i === s.questions.length - 1 ? 2 : 1;
  s.answers.forEach((a, i) => {
    const good = a?.choice === right;
    s.streaks[i] = good ? s.streaks[i] + 1 : 0;
    if (good) s.rights[i]++;
    s.gained[i] = good ? (Math.round(500 + 500 * Math.max(0, 1 - (a!.at - s.from) / ASK)) + Math.min(3, s.streaks[i] - 1) * STREAK) * twice : 0;
    s.points[i] += s.gained[i];
  });
  s.phase = "show";
  s.due = now + 5500;
}
export const quiz: Rules<Quiz> = {
  start(setup, now, more: Pick<Quiz, "questions" | "tr">) {
    const zero = () => setup.seats.map(() => 0), s = { over: null, due: null, i: 0, points: zero(), streaks: zero(), rights: zero(), halves: setup.seats.map(() => null), ...more } as unknown as Quiz;
    ask(s, setup, now + 1500);
    return s;
  },
  move(s, seat, move, setup, now) {
    if (s.phase !== "ask") throw new Illegal("Too late for this one.");
    if (move.half) {
      if (s.halves[seat]) throw new Illegal("You already used this.");
      if (s.answers[seat]) return;
      const { right } = s.questions[s.i], wrong = [0, 1, 2, 3].filter(k => k !== right), keep = Math.floor(Math.random() * 3);
      s.halves[seat] = { i: s.i, hide: wrong.filter((_, k) => k !== keep) };
      return;
    }
    if (![0, 1, 2, 3].includes(move.choice)) throw new Illegal("Choose an answer.");
    s.answers[seat] ??= { choice: move.choice, at: now };
    if (everyone(s, setup)) solve(s, now);
  },
  tick(s, setup, now) {
    if (s.phase === "show") {
      if (s.i + 1 < s.questions.length) { s.i++; return ask(s, setup, now); }
      s.over = best(s.points, setup.teams, setup.seats);
      s.due = null;
      return;
    }
    const { right } = s.questions[s.i];
    s.botsAt.forEach((at, i) => { if (at !== null && at <= now) { s.answers[i] = { choice: Math.random() < 0.55 ? right : (right + 1 + Math.floor(Math.random() * 3)) % 4, at }; s.botsAt[i] = null; } });
    if (now >= s.end || everyone(s, setup)) solve(s, now); else s.due = soonest(s);
  },
  left(s, _, setup, now) { if (s.phase === "ask" && everyone(s, setup)) s.due = now; },
  view(s, seat, lang): QuizView {
    const question = s.questions[s.i], own = s.tr[lang]?.[s.i], open = s.phase === "show", half = s.halves[seat];
    return {
      over: s.over, due: s.due, i: s.i, of: s.questions.length, phase: s.phase, from: s.from, end: s.end, points: s.points, gained: s.gained, answered: s.answers.map(a => a !== null), streaks: s.streaks, rights: s.rights,
      topic: question.topic, q: own?.q ?? question.q, a: own?.a ?? question.a, original: own ? question.q : null, photo: question.photo !== undefined, page: open && question.photo !== undefined ? PLACES[question.photo].page : null, last: s.i === s.questions.length - 1,
      right: open ? question.right : null, answers: s.answers.map((a, i) => open || i === seat ? a?.choice ?? null : null), hide: !open && half?.i === s.i ? half.hide : [], halfLeft: seat >= 0 && !half,
    };
  },
};
