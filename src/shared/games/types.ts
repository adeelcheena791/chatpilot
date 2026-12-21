/** Every game is a small set of rules without any drawing or network code. The server runs them for friends who are
 *  apart, and the phone runs the same rules itself when people share one phone or play without internet. */
export type GameId = "ludo" | "race" | "city" | "quiz";
export type Kind = "human" | "bot" | "left";
export type TopicId = "mix" | "world" | "science" | "animals" | "history" | "sport" | "tech" | "words" | "photos";
export const TOPICS: [TopicId, string][] = [["mix", "A bit of everything"], ["world", "Countries and cities"], ["photos", "Famous places"], ["words", "Words of the world"], ["science", "Science"], ["animals", "Animals"], ["history", "History"], ["sport", "Sport"], ["tech", "Computers and maths"]];
/** `short` picks the quick version of a game. `power` adds special squares to Ludo. */
export interface Setup { seats: Kind[]; teams: boolean; short: boolean; topic?: TopicId; power?: boolean }
export interface Over { winners: number[]; points: number[] }
export interface Base { over: Over | null; /** When something happens by itself, such as a bot's move or the end of a turn. */ due: number | null }
export interface Rules<S extends Base> {
  start(setup: Setup, now: number, more?: any): S;
  move(state: S, seat: number, move: any, setup: Setup, now: number): void;
  tick(state: S, setup: Setup, now: number): void;
  /** Someone left for good. Their seat is already marked, so this only has to make sure that nobody waits for them. */
  left(state: S, seat: number, setup: Setup, now: number): void;
  /** What this seat may see. Cards, words and right answers stay on the server. */
  view(state: S, seat: number, lang: string): unknown;
}
export interface Info { id: GameId; name: string; text: string; min: number; max: number; teams: boolean; bots: boolean; /** Can be played together on one phone. */ local: boolean; /** Can be played by one person without internet. */ alone: boolean; short?: string; /** The text beside the switch when it is off. */ long?: string }
export const GAMES: Info[] = [
  { id: "city", name: "Open City", text: "A whole city to drive in, together. Give rides, race, jump, and stay ahead of the police.", min: 1, max: 8, teams: false, bots: false, local: false, alone: true, short: "Quick round of 5 minutes", long: "A round takes 15 minutes" },
  { id: "race", name: "Sky Race", text: "Four cars on one road, live. Fill your nitro, then use it at the right moment.", min: 2, max: 4, teams: true, bots: true, local: false, alone: true },
  { id: "ludo", name: "Ludo", text: "The classic, for two to four. Everyone alone, or two against two.", min: 2, max: 4, teams: true, bots: true, local: true, alone: false, short: "Short game with two pieces each", long: "Full game with four pieces each" },
  { id: "quiz", name: "World Quiz", text: "The same questions for everyone, each in their own language.", min: 1, max: 8, teams: true, bots: true, local: false, alone: true, short: "Quick quiz with 7 questions", long: "Long quiz with 12 questions" },
];
export const info = (id: string) => GAMES.find(g => g.id === id);
/** A mistake the player can see. */
export class Illegal extends Error {}
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
export function shuffle<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/** The highest total wins. In a team game the points of both partners count together. */
export function best(points: number[], teams: boolean, seats: Kind[]): Over {
  const total = points.map((p, i) => teams ? points.reduce((sum, q, j) => j % 2 === i % 2 ? sum + q : sum, 0) : p);
  const top = Math.max(...total.filter((_, i) => seats[i] !== "left"));
  return { winners: total.flatMap((t, i) => t === top && top > 0 && seats[i] !== "left" ? [i] : []), points };
}
