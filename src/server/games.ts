/** Game rooms. The server rolls the dice, keeps the cards and the right answers, and lets computer players move. */
import { Illegal, info, RULES, shuffle, TOPICS, type GameId, type Info, type Setup, type TopicId } from "../shared/games/index.ts";
import { PLACES } from "../shared/games/places.ts";
import type { Push, Room, Score, User } from "../shared/types.ts";
import type { Db } from "./db.ts";
import { id, UserError } from "./hub.ts";
import type { Quizmaster } from "./quiz.ts";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ".replace(/[IO]/g, ""), CODE = /^[A-Z]{5}$/;
const SAVE_EVERY = 5000, PEOPLE_MAX = 12, HOUR = 3_600_000;
const BOTS = ["Comet", "Nova", "Orbit", "Luna", "Rocket", "Saturn", "Pixel"];
type Input = Record<string, unknown>;
/** `bot` holds the name of a computer player. */
interface Person { id: string; bot?: string }
interface Stored { code: string; game: GameId; host: string; chatId: string | null; teams: boolean; short: boolean; topic?: TopicId; power?: boolean; people: Person[]; seats: Person[]; setup: Setup | null; state: any; loading: boolean }
interface Live { room: Stored; saved: number; timer?: ReturnType<typeof setTimeout>; saver?: ReturnType<typeof setTimeout> }
interface Host {
  db: Db;
  push(users: string[], event: Push): void;
  user(id: string, viewer: string): User;
  lang(user: string): string;
  online(user: string): boolean;
  friends(user: string): string[];
  limit(key: string, max: number, seconds: number, message?: string): void;
  /** Sends an invitation to a chat where this person may write. */
  invite(user: string, chatId: string, game: GameId, code: string): void;
  entered(code: string, user: string): void;
  /** Called when someone leaves a room, or when the whole room closes. */
  left(code: string, user: string | null): void;
  quiz: Quizmaster;
}

/** A timer that does not keep a stopped Node server alive. Cloudflare returns a plain number. */
function after(ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  (timer as { unref?(): void }).unref?.();
  return timer;
}
const cancel = (timer?: ReturnType<typeof setTimeout>) => { if (timer !== undefined) clearTimeout(timer); };

export class Arcade {
  private host: Host;
  private live = new Map<string, Live>();
  constructor(host: Host) { this.host = host; }

  // ---------- Keeping rooms ----------
  private find(code: string): Live | null {
    const known = this.live.get(code);
    if (known) return known;
    const row = this.host.db.get("SELECT data FROM games WHERE code = ?", code);
    if (!row) return null;
    const live: Live = { room: JSON.parse(row.data), saved: Date.now() };
    if (!info(live.room.game)) { this.forget(code); return null; } // a game that the app no longer has
    live.room.loading = false;
    this.live.set(code, live);
    return live;
  }
  /** Saves at most every few seconds, because a fast game would otherwise use up the free database writes. */
  private save(live: Live, now = false): void {
    if (!now && Date.now() - live.saved < SAVE_EVERY) {
      live.saver ??= after(SAVE_EVERY, () => this.save(live, true));
      return;
    }
    cancel(live.saver);
    live.saver = undefined;
    live.saved = Date.now();
    if (this.live.get(live.room.code) === live) this.host.db.run("INSERT OR REPLACE INTO games (code, data, updated) VALUES (?, ?, ?)", live.room.code, JSON.stringify(live.room), live.saved);
  }
  private close(live: Live): void {
    const { code } = live.room;
    cancel(live.timer);
    cancel(live.saver);
    this.live.delete(code);
    this.forget(code);
    this.host.left(code, null);
  }
  private forget(code: string): void {
    this.host.db.run("DELETE FROM games WHERE code = ?", code);
    this.host.db.run("DELETE FROM game_people WHERE code = ?", code);
  }
  codeOf(user: string): string | null {
    const code = this.host.db.get("SELECT code FROM game_people WHERE user_id = ?", user)?.code as string | undefined;
    return code && this.find(code) ? code : null;
  }
  humans(code: string): string[] { return this.find(code)?.room.people.filter(p => !p.bot).map(p => p.id) ?? []; }
  private mine(user: string): Live {
    const code = this.codeOf(user), live = code ? this.find(code) : null;
    if (!live) throw new UserError("This game is over.", 404);
    return live;
  }
  private asHost(user: string): Live {
    const live = this.mine(user);
    if (live.room.host !== user) throw new UserError("Only the person who started the room can do that.", 403);
    return live;
  }
  private playing(room: Stored): boolean { return !!room.state && !room.state.over; }

  // ---------- What each person sees ----------
  private stateFor(room: Stored, user: string) {
    if (!room.state) return null;
    const state: any = RULES[room.game].view(room.state, room.seats.findIndex(p => p.id === user), this.host.lang(user));
    if (state.page) state.file = this.host.quiz.files.get(state.page) ?? null;
    return state;
  }
  private view(live: Live, user: string): Room {
    const { room } = live, person = (p: Person) => p.bot ? { id: p.id, name: p.bot, user: null, here: true } : { id: p.id, name: "", user: this.host.user(p.id, user), here: this.host.online(p.id) };
    return {
      code: room.code, game: room.game, host: room.host, chatId: room.chatId, teams: room.teams, short: room.short, topic: room.topic ?? "mix", power: !!room.power, loading: room.loading, people: room.people.map(person),
      seats: room.seats.map(p => ({ ...person(p), kind: p.bot ? "bot" as const : room.people.some(q => q.id === p.id) ? "human" as const : "left" as const })), state: this.stateFor(room, user), now: Date.now(),
    };
  }
  private tell(live: Live): void { for (const user of this.humans(live.room.code)) this.host.push([user], { ev: "game", room: this.view(live, user) }); }
  private tellState(live: Live): void { for (const user of this.humans(live.room.code)) this.host.push([user], { ev: "game_state", code: live.room.code, state: this.stateFor(live.room, user), now: Date.now() }); }

  // ---------- Time ----------
  /** Waits for the next moment at which something happens by itself. After a restart, the next visitor starts this again. */
  private arm(live: Live): void {
    cancel(live.timer);
    live.timer = undefined;
    const { room } = live;
    if (!this.playing(room) || room.state.due === null) return;
    live.timer = after(Math.max(0, room.state.due - Date.now()), () => {
      live.timer = undefined;
      if (this.live.get(room.code) !== live || !this.playing(room)) return;
      if (!this.humans(room.code).some(u => this.host.online(u))) return; // everyone is gone, so the game rests
      try { (RULES as any)[room.game].tick(room.state, room.setup, Date.now()); } catch (error) { console.error("game stopped", room.game, error); return this.stop(live); }
      this.after(live);
    });
  }
  private after(live: Live): void {
    const { room } = live, over = room.state.over;
    if (over) this.record(room);
    this.save(live, !!over);
    this.tellState(live);
    this.arm(live);
  }
  private stop(live: Live): void {
    Object.assign(live.room, { state: null, setup: null, seats: [] });
    this.save(live, true);
    this.tell(live);
  }
  /** Games between at least two people count for the table of wins. */
  private record(room: Stored): void {
    const people = room.seats.flatMap((p, seat) => !p.bot && room.people.some(q => q.id === p.id) ? [{ id: p.id, won: room.state.over.winners.includes(seat) ? 1 : 0 }] : []);
    if (people.length < 2) return;
    for (const { id, won } of people) this.host.db.run("INSERT INTO wins (user_id, game, played, won) VALUES (?, ?, 1, ?) ON CONFLICT(user_id, game) DO UPDATE SET played = played + 1, won = won + ?", id, room.game, won, won);
  }

  // ---------- Entering and leaving ----------
  private enter(live: Live, user: string): void {
    const before = this.codeOf(user);
    if (before && before !== live.room.code) this.leave(user);
    if (live.room.people.some(p => p.id === user)) return;
    live.room.people.push({ id: user });
    this.host.db.run("INSERT OR REPLACE INTO game_people (user_id, code) VALUES (?, ?)", user, live.room.code);
  }
  open(user: string, d: Input): Room {
    const game = this.online(d.game);
    this.host.limit(`game_new:${user}`, 20, 600, "You opened many games. Wait a few minutes and try again.");
    let code: string;
    do code = [...crypto.getRandomValues(new Uint8Array(5))].map(n => LETTERS[n % LETTERS.length]).join(""); while (this.find(code));
    const live: Live = { room: { code, game: game.id, host: user, chatId: null, teams: false, short: !!game.short, people: [], seats: [], setup: null, state: null, loading: false }, saved: 0 };
    if (d.chatId) { this.host.invite(user, id(d.chatId), game.id, code); live.room.chatId = id(d.chatId); }
    this.live.set(code, live);
    this.enter(live, user);
    this.save(live, true);
    return this.view(live, user);
  }
  private online(game: unknown): Info {
    const found = info(String(game));
    if (!found) throw new UserError("That game is not here.");
    return found;
  }
  join(user: string, d: Input): Room {
    const code = String(d.code ?? "").trim().toUpperCase();
    if (!CODE.test(code)) throw new UserError("A game code has five letters.");
    this.host.limit(`game_join:${user}`, 30, 300, "Too many tries. Wait a few minutes.");
    const live = this.find(code);
    if (!live) throw new UserError("No game has this code. It may be over.", 404);
    if (!live.room.people.some(p => p.id === user)) {
      // A friend takes the place of a computer player while the game has not started.
      const { max } = info(live.room.game)!, bot = live.room.people.findLastIndex(p => p.bot);
      if (!this.playing(live.room) && live.room.people.length >= max && bot >= 0) live.room.people.splice(bot, 1);
      if (live.room.people.length >= PEOPLE_MAX) throw new UserError("This game is full.");
      this.enter(live, user);
      this.save(live, true);
      this.tell(live);
      this.host.entered(code, user);
    }
    return this.get(user);
  }
  /** The room as it is now. Also wakes a game that rested while everyone was away. */
  get(user: string): Room {
    const live = this.mine(user);
    if (!live.timer) this.arm(live);
    return this.view(live, user);
  }
  leave(user: string): void {
    const code = this.codeOf(user), live = code ? this.find(code) : null;
    if (!live) return;
    const { room } = live, seat = room.seats.findIndex(p => p.id === user);
    room.people = room.people.filter(p => p.id !== user);
    this.host.db.run("DELETE FROM game_people WHERE user_id = ?", user);
    this.host.push([user], { ev: "game_gone", code: room.code });
    this.host.left(room.code, user);
    const [first] = this.humans(room.code);
    if (!first) return this.close(live);
    if (room.host === user) room.host = first;
    if (seat >= 0 && this.playing(room)) {
      room.setup!.seats[seat] = "left"; // the computer plays on, or the others go on without this person
      if (!room.setup!.seats.includes("human")) return this.stop(live);
      (RULES as any)[room.game].left(room.state, seat, room.setup, Date.now());
      this.arm(live);
    }
    this.save(live, true);
    this.tell(live);
  }

  // ---------- Before the game ----------
  set(user: string, d: Input): void {
    const live = this.asHost(user), { room } = live;
    if (this.playing(room) || room.loading) throw new UserError("The game is running.");
    if (d.game !== undefined && d.game !== room.game) {
      const game = this.online(d.game);
      Object.assign(room, { game: game.id, state: null, setup: null, seats: [], teams: room.teams && game.teams, short: !!game.short });
      if (!game.bots) room.people = room.people.filter(p => !p.bot);
    }
    const game = info(room.game)!;
    if (typeof d.teams === "boolean") room.teams = d.teams && game.teams;
    if (typeof d.short === "boolean") room.short = d.short && !!game.short;
    if (typeof d.power === "boolean") room.power = d.power && game.id === "ludo";
    if (TOPICS.some(([topic]) => topic === d.topic)) room.topic = d.topic as TopicId;
    if (d.mix === true) room.people = shuffle(room.people);
    if (d.bot === true) {
      if (!game.bots) throw new UserError("This game has no computer players.");
      if (room.people.length >= game.max) throw new UserError("Every place is taken.");
      const name = BOTS.find(b => !room.people.some(p => p.bot === b))!;
      room.people.push({ id: `bot-${name}`, bot: name });
    }
    if (d.lobby === true) Object.assign(room, { state: null, setup: null, seats: [] });
    if (typeof d.remove === "string" && d.remove !== user) {
      if (room.people.some(p => p.id === d.remove && !p.bot)) return this.leave(d.remove);
      room.people = room.people.filter(p => p.id !== d.remove);
    }
    this.save(live, true);
    this.tell(live);
  }
  async start(user: string): Promise<void> {
    const live = this.asHost(user), { room } = live, game = info(room.game)!;
    if (this.playing(room) || room.loading) return;
    const seats = room.people.slice(0, game.max);
    if (seats.length < game.min) throw new UserError(game.bots ? "Invite someone or add a computer player." : "Two people are needed. Invite someone.");
    if (room.teams && (seats.length < 4 || seats.length % 2)) throw new UserError(`Teams need ${game.max === 4 ? "four" : "four, six or eight"} players.${game.bots ? " Add a computer player." : ""}`);
    this.host.limit(`game_start:${user}`, 30, 600);
    let more: unknown;
    if (room.game === "quiz") {
      room.loading = true;
      this.tell(live);
      try { more = await this.host.quiz.questions(seats.filter(p => !p.bot).map(p => this.host.lang(p.id)), room.topic, room.short ? 7 : 12); } finally { room.loading = false; }
      if (this.live.get(room.code) !== live) return; // everyone left while the questions were prepared
    }
    room.seats = seats;
    room.setup = { seats: seats.map(p => p.bot ? "bot" : room.people.some(q => q.id === p.id) ? "human" : "left"), teams: room.teams, short: room.short, topic: room.topic, power: room.power };
    room.state = (RULES as any)[room.game].start(room.setup, Date.now(), more);
    this.save(live, true);
    this.tell(live);
    this.arm(live);
  }

  // ---------- During the game ----------
  move(user: string, d: Input): void {
    const live = this.mine(user), { room } = live, seat = room.seats.findIndex(p => p.id === user);
    if (!this.playing(room)) throw new UserError("This game is over.", 404);
    if (seat < 0) throw new UserError("You are watching this one. You can play in the next game.");
    try { (RULES as any)[room.game].move(room.state, seat, d.move && typeof d.move === "object" ? d.move : {}, room.setup, Date.now()); } catch (error) {
      if (error instanceof Illegal) throw new UserError(error.message);
      throw error;
    }
    this.after(live);
  }
  /** Positions of cars and little greetings. They are passed on and not saved. */
  pass(user: string, d: Input): void {
    const live = this.mine(user), { room } = live;
    if (JSON.stringify(d.data ?? null).length > 4000) throw new UserError("Something in this request is not valid.");
    this.host.push(this.humans(room.code).filter(u => u !== user), { ev: "game_live", code: room.code, from: user, data: d.data });
  }
  /** Asks a chat to join this room. */
  ask(user: string, d: Input): void {
    const { room } = this.mine(user);
    this.host.limit(`game_ask:${user}`, 12, 300, "You sent many invitations. Wait a few minutes.");
    this.host.invite(user, id(d.chatId), room.game, room.code);
  }
  /** The photo of the running question, or of the next one while the answer is on screen, so nobody waits for it. */
  async photo(user: string, round: number): Promise<{ type: string; data: Uint8Array } | null> {
    const { room } = this.mine(user), { state } = room;
    if (room.game !== "quiz" || !state || !(round >= 0 && round <= state.i + (state.phase === "show" ? 1 : 0))) return null;
    const place = state.questions[round]?.photo;
    return place === undefined ? null : this.host.quiz.photo(PLACES[place].page);
  }
  scores(user: string): Score[] {
    return [user, ...this.host.friends(user)].flatMap(person => {
      const rows = this.host.db.all("SELECT game, played, won FROM wins WHERE user_id = ?", person).filter(r => info(r.game)), played = rows.reduce((n, r) => n + r.played, 0);
      return played ? [{ user: this.host.user(person, user), played, won: rows.reduce((n, r) => n + r.won, 0), best: rows.sort((a, b) => b.won - a.won)[0].game }] : [];
    }).sort((a, b) => b.won - a.won || a.played - b.played);
  }
  clean(now: number): void {
    for (const { code } of this.host.db.all("SELECT code FROM games WHERE updated < ?", now - 6 * HOUR)) {
      const live = this.find(code)!, people = this.humans(code);
      if (now - live.saved < 6 * HOUR && this.live.has(code) && people.some(u => this.host.online(u)) && this.playing(live.room)) continue;
      this.host.push(people, { ev: "game_gone", code });
      this.close(live);
    }
  }
}
