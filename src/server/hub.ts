/** All chat rules live here. Nothing in this file knows whether it runs on Cloudflare or on Node. */
import { language, needsTranslation } from "../shared/languages.ts";
import { bearing, distance, nextSunrise, wind } from "../shared/sky.ts";
import type { Address, Chat, Device, Later, Look, Me, Message, MessageKind, Moment, Place, Push, Seal, Spot, Sync, Tone, User, Weather } from "../shared/types.ts";
import { zonePlace } from "../shared/zones.ts";
import { botReply, polish, suggestReplies, type AiEnv } from "./ai.ts";
import { checkPassword, hashPassword, hashToken, newToken } from "./auth.ts";
import { SCHEMA, upgrade, type Db } from "./db.ts";
import { Finder } from "./find.ts";
import { Arcade } from "./games.ts";
import { Pusher } from "./push.ts";
import { Quizmaster } from "./quiz.ts";
import { roomTalk, Talks } from "./talk.ts";
import { transcribe, translate } from "./translate.ts";
import { magneticTurn, point, World } from "./world.ts";

/** A problem the visitor can understand and fix. Its message is shown on screen. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Open browser connections, grouped by a tag: the user's id, or "s:" plus the session. */
export interface Sockets {
  send(tag: string, text: string): void;
  count(tag: string): number;
  close(tag: string, code?: number): void;
  /** Call `deliver` at this time. */
  wakeAt(at: number): void;
}

const DAY = 86_400_000;
const SESSION_DAYS = 60;
const REGISTER_LIMIT = 40; // schools, offices and phone networks share one address
const MB = 1024 * 1024;
const USER_BYTES = 30 * MB, GUEST_BYTES = 5 * MB;
const TOTAL_BYTES = 800 * MB; // one free Durable Object may hold as little as 1 GB, and text needs room too
/** What one person may do in a day, so that nobody can use up the free plan for everyone. */
const DAILY = { send: 3000, read: 6000, search: 200, suggest: 40, bot: 60, translate: 400, hear: 20 }, GUEST_DAILY = { send: 400, read: 1500, search: 60, suggest: 10, bot: 15, translate: 60, hear: 5 };
/** Shared by everyone, so that the free daily AI allowance lasts until midnight. */
const AI_PER_DAY = 400, TRANSLATIONS_PER_DAY = 2500, HEARD_PER_DAY = 60;
const RESTING = "Translation reached today's free limit. It starts again at midnight UTC.";
const OPEN_WITHIN = 60;
const MEDIA_LIMITS = { avatar: 300_000, chat: 1_800_000, moment: 1_200_000 };
const EMOJI = ["❤️", "👍", "😂", "😮", "😢", "🙏"];
const BOT_ID = "pilot";
const USERNAME = /^[a-z0-9_]{3,20}$/;

type Row = Record<string, any>;
type Input = Record<string, unknown>;
export type Scope = keyof typeof MEDIA_LIMITS;

function text(value: unknown, max: number, label: string, required = true): string {
  const clean = typeof value === "string" ? value.replace(/\u0000/g, "").trim() : "";
  if (required && !clean) throw new UserError(`${label} is empty.`);
  if (clean.length > max) throw new UserError(`${label} is too long. The limit is ${max} characters.`);
  return clean;
}
export function id(value: unknown): string {
  if (typeof value !== "string" || !/^[\w-]{1,64}$/.test(value)) throw new UserError("Something in this request is not valid.");
  return value;
}
function timezone(value: unknown): string {
  try {
    if (typeof value === "string" && value.length < 64) {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return value;
    }
  } catch { /* not a real time zone */ }
  return "UTC";
}

function displayName(value: unknown): string {
  const name = text(value, 40, "Name").replace(/\s+/g, " ");
  if (name.toLowerCase() === "pilot") throw new UserError("That name belongs to the AI companion. Choose another one.");
  return name;
}
/** A short name for a device, such as "Android, Chrome", taken from what its browser says. */
function deviceLabel(agent: unknown): string {
  const a = String(agent ?? ""), find = (list: [RegExp, string][]) => list.find(([rule]) => rule.test(a))?.[1];
  const system = find([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "Linux"]]) ?? "Unknown device";
  const browser = find([[/Edg/, "Edge"], [/SamsungBrowser/, "Samsung Internet"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]);
  return browser ? `${system}, ${browser}` : system;
}
/** One home has a whole block of IPv6 addresses, so all of them count as one visitor. */
export function network(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail] = ip.split("::"), left = head.split(":").filter(Boolean), right = (tail ?? "").split(":").filter(Boolean);
  const whole = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return whole.slice(0, 4).map(part => part.replace(/^0+(?=.)/, "")).join(":");
}

/** Check the first bytes of a file, because the browser's claim about its type cannot be trusted. */
export function sniff(data: Uint8Array): string | null {
  const at = (offset: number, ascii: string) => [...ascii].every((c, i) => data[offset + i] === c.charCodeAt(0));
  if (data[0] === 0xff && data[1] === 0xd8) return "image/jpeg";
  if (at(1, "PNG")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) return "audio/webm";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(4, "ftyp")) return "audio/mp4";
  return null;
}

/** A recorded heartbeat, with only the values that a heart can have. */
function readPulse(raw: unknown): { bpm: number; gaps: number[] } {
  const { bpm, gaps } = (raw ?? {}) as Input;
  const fits = (value: unknown, low: number, high: number) => Number.isInteger(value) && Number(value) >= low && Number(value) <= high;
  if (!fits(bpm, 35, 210) || !Array.isArray(gaps) || !gaps.length || gaps.length > 24 || !gaps.every(gap => fits(gap, 200, 2000))) throw new UserError("That heartbeat is not valid.");
  return { bpm: Number(bpm), gaps };
}

export class Hub {
  private db: Db;
  private sockets: Sockets;
  private env: AiEnv;
  private later: (work: Promise<unknown>) => void;
  private buckets = new Map<string, { count: number; reset: number }>();
  private days = new Map<string, { day: number; used: number }>();
  private finder: Finder;
  private pusher: Pusher;
  private world: World;
  private talks: Talks;
  readonly arcade: Arcade;
  /** Messages that are being translated right now, with the languages. */
  private translating = new Map<string, Set<string>>();

  constructor(db: Db, sockets: Sockets, env: AiEnv, later: (work: Promise<unknown>) => void) {
    this.db = db;
    this.sockets = sockets;
    this.env = env;
    this.later = later;
    db.run(SCHEMA);
    upgrade(db);
    this.world = new World({ limit: (...a) => this.limit(...a), spend: (...a) => this.spend(...a) });
    this.pusher = new Pusher(db);
    this.finder = new Finder({
      db, push: (users, event) => this.push(users, event), user: person => this.view(this.user(person)), friends: (a, b) => this.areFriends(a, b),
      limit: (...a) => this.limit(...a), spend: (...a) => this.spend(...a), alert: person => this.alert(person, true),
    });
    const shared = {
      db, push: (users: string[], event: Push) => this.push(users, event), user: (person: string, viewer: string) => this.view(this.user(person), person === viewer || this.areFriends(person, viewer)),
      online: (person: string) => this.sockets.count(person) > 0, limit: (...a: Parameters<Hub["limit"]>) => this.limit(...a),
    };
    this.arcade = new Arcade({
      ...shared, lang: person => this.user(person).lang, friends: person => this.friendIds(person),
      invite: (user, chatId, game, code) => {
        const chat = this.mustBeAbleToWrite(user, chatId), members = this.memberIds(chat.id);
        if (members.includes(BOT_ID)) throw new UserError("Pilot does not play yet. Add a computer player instead.");
        this.deliverTo(members, this.db.tx(() => this.insertMessage(chat.id, user, crypto.randomUUID(), "game", "", { meta: { game, code } })));
      },
      entered: (code, user) => { for (const talk of this.talks.open(user, [roomTalk(code)])) this.push([user], { ev: "talk", type: "state", talk }); },
      left: (code, user) => { if (user) this.talks.leave(user, roomTalk(code)); else this.talks.drop(roomTalk(code)); },
      quiz: new Quizmaster({ db, env, later, spend: (...a) => this.spend(...a) }),
    });
    this.talks = new Talks({
      ...shared,
      allow: (user, talk) => {
        if (talk.startsWith("play-")) { if (this.arcade.codeOf(user) !== talk.slice(5)) throw new UserError("This game is over.", 404); }
        else if (this.mustBeAbleToWrite(user, talk).kind !== "group") throw new UserError("Group calls work in groups.");
      },
      audience: talk => talk.startsWith("play-") ? this.arcade.humans(talk.slice(5)) : this.memberIds(talk),
      started: (user, talk) => {
        if (talk.startsWith("play-")) return;
        this.announce(talk, user, "started a group call");
        for (const other of this.memberIds(talk)) if (other !== user && !this.blockedEitherWay(user, other)) {
          this.push([other], { ev: "talk", type: "ring", id: talk, from: shared.user(user, other) });
          this.alert(other, true);
        }
      },
    });
    if (!db.get("SELECT 1 FROM users WHERE id = ?", BOT_ID)) {
      db.run("INSERT INTO users (id, username, name, bio, status, bot, created, last_seen) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
        BOT_ID, "pilot", "Pilot", "The AI that lives in ChatPilot. Ask me anything.", "Always awake", Date.now(), Date.now());
    }
  }

  /** Allow `max` actions per `seconds` for one key. Kept in memory only. */
  limit(key: string, max: number, seconds: number, message = "You are going too fast. Wait a moment and try again."): void {
    const now = Date.now();
    if (this.buckets.size > 10_000) for (const [old, { reset }] of this.buckets) if (reset < now) this.buckets.delete(old);
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.reset < now) this.buckets.set(key, { count: 1, reset: now + seconds * 1000 });
    else if (++bucket.count > max) throw new UserError(message, 429);
  }

  /** Count something for a day. The total is saved every `step` times, because each save costs a database write. */
  private spend(name: string, max: number, step: number): boolean {
    const day = Math.floor(Date.now() / DAY);
    let entry = this.days.get(name);
    if (entry?.day !== day) {
      const saved = this.db.get("SELECT used FROM daily WHERE name = ? AND day = ?", name, day);
      if (this.days.size > 20_000) this.days.clear();
      this.days.set(name, entry = { day, used: saved?.used ?? 0 });
    }
    if (entry.used >= max) return false;
    if (++entry.used % step === 0) this.db.run("INSERT OR REPLACE INTO daily (name, day, used) VALUES (?, ?, ?)", name, day, entry.used);
    return true;
  }
  private allowance(user: string, kind: keyof typeof DAILY, step: number): boolean {
    const guest = this.db.get("SELECT guest FROM users WHERE id = ?", user)?.guest;
    return this.spend(`${kind}:${user}`, (guest ? GUEST_DAILY : DAILY)[kind], step);
  }
  private perDay(user: string, kind: "send" | "read" | "search"): void {
    if (!this.allowance(user, kind, kind === "search" ? 5 : 25)) throw new UserError("You reached today's limit. It resets at midnight UTC.", 403);
  }
  /** New accounts from one network in a day. Saved, because the limits in memory start again when the app was idle. */
  private newVisitor(ip: string): void {
    if (!this.spend(`new:${ip}`, 200, 1)) throw new UserError("Too many new accounts from this network today. Try again tomorrow.", 429);
  }
  /** Hashing a password holds up everyone else for a moment, so only a few may run in each second. */
  private beforeHashing(): void {
    this.limit("hashing", 40, 10, "Many people are signing in right now. Try again in a few seconds.");
  }

  // ---------- Accounts ----------
  async register(input: Input, ip: string): Promise<string> {
    ip = network(ip);
    this.limit(`register:${ip}`, REGISTER_LIMIT, 3600, "Too many new accounts from this network. Try again in an hour.");
    const username = text(input.username, 20, "Username").toLowerCase();
    if (!USERNAME.test(username) || username.startsWith("guest_")) throw new UserError("A username needs 3 to 20 letters, numbers or underscores.");
    const name = displayName(input.name);
    const password = this.newPassword(input.password), place = this.readPlace(input.place), home = input.home ? this.readHome(input.home) : null;
    if (this.db.get("SELECT 1 FROM users WHERE username = ?", username)) throw new UserError("That username is taken. Try another one.", 409);
    this.newVisitor(ip);
    this.beforeHashing();
    const pass = await hashPassword(password);
    // Checked again because another visitor may have taken the name while the password was hashed.
    if (this.db.get("SELECT 1 FROM users WHERE username = ?", username)) throw new UserError("That username is taken. Try another one.", 409);
    const user = this.createUser({ username, name, pass, tz: timezone(input.tz), guest: 0, lang: language(String(input.lang))?.code ?? "" });
    this.savePlace(user, place);
    if (home) this.saveHome(user, home);
    return this.startSession(user, input);
  }

  async guest(input: Input, ip: string): Promise<string> {
    // A whole class may scan the same code for a game.
    this.limit(`guest:${network(ip)}`, REGISTER_LIMIT, 3600, "Too many guest visits from this network. Create an account instead.");
    this.newVisitor(network(ip));
    let number: number;
    do number = crypto.getRandomValues(new Uint32Array(1))[0] % 900_000 + 100_000;
    while (this.db.get("SELECT 1 FROM users WHERE username = ?", `guest_${number}`));
    const user = this.createUser({ username: `guest_${number}`, name: input.name ? displayName(input.name) : `Guest ${number}`, pass: null, tz: timezone(input.tz), guest: 1, lang: language(String(input.lang))?.code ?? "" });
    return this.startSession(user, input);
  }

  private newPassword(value: unknown): string {
    if (typeof value !== "string" || value.length < 8) throw new UserError("Use a password with at least 8 characters.");
    if (value.length > 200) throw new UserError("That password is too long.");
    return value;
  }

  private createUser(u: { username: string; name: string; pass: string | null; tz: string; guest: number; lang: string }): string {
    const user = crypto.randomUUID(), now = Date.now();
    this.db.tx(() => {
      this.db.run("INSERT INTO users (id, username, name, pass, tz, guest, created, last_seen, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        user, u.username, u.name, u.pass, u.tz, u.guest, now, now, u.lang);
      this.befriend(user, BOT_ID);
      const chat = this.directChat(user, BOT_ID);
      this.insertMessage(chat, BOT_ID, crypto.randomUUID(), "text",
        `Hi ${u.name}, I'm Pilot. I'm an AI, so you can practise here while your friends join. Say hello, or ask me how something works.`);
    });
    return user;
  }

  async login(input: Input, ip: string): Promise<string> {
    ip = network(ip);
    const username = text(input.username, 20, "Username").toLowerCase();
    const slow = "Too many login attempts. Wait 15 minutes and try again.";
    this.limit(`login:${ip}`, 40, 900, slow);
    this.limit(`login:${ip}:${username}`, 8, 900, slow);
    const row = this.db.get("SELECT id, pass FROM users WHERE username = ? AND bot = 0", username);
    const wrong = `wrong:${row?.id}`, day = Math.floor(Date.now() / DAY);
    const misses = row ? this.db.get("SELECT used FROM daily WHERE name = ? AND day = ?", wrong, day)?.used ?? 0 : 0;
    if (misses >= 100) throw new UserError("Too many wrong passwords for this account today. Try again tomorrow.", 429);
    this.beforeHashing();
    const right = await checkPassword(String(input.password ?? "").slice(0, 200), row?.pass ?? null);
    if (!right && row) this.spend(wrong, 100, 1);
    // Read again, because the password may have been changed while this one was checked.
    if (!right || this.db.get("SELECT pass FROM users WHERE id = ?", row!.id)?.pass !== row!.pass) throw new UserError("That username or password is not right.", 401);
    return this.startSession(row!.id, input);
  }

  private async startSession(user: string, input: Input): Promise<string> {
    const token = newToken(), session = await hashToken(token);
    // A device that does not say who it is counts as new.
    const device = await hashToken(typeof input.device === "string" && input.device.length < 100 ? input.device : newToken());
    this.db.run("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)", session, user, Date.now() + SESSION_DAYS * DAY);
    const known = this.db.get("SELECT COUNT(*) AS n, MAX(device = ?) AS same FROM devices WHERE user_id = ?", device, user)!;
    this.link(user, session, device, deviceLabel(input.agent));
    if (known.n && !known.same && this.spend(`device:${user}`, 5, 1)) this.warnFriends(user);
    return token;
  }

  // ---------- Devices ----------
  private link(user: string, session: string, device: string, label: string) {
    const now = Date.now();
    this.db.run("INSERT OR REPLACE INTO session_devices (session, user_id, device) VALUES (?, ?, ?)", session, user, device);
    this.db.run("INSERT INTO devices (user_id, device, label, first, last) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, device) DO UPDATE SET last = ?, label = ?", user, device, label, now, now, now, label);
  }
  /** A line in each one-to-one chat. If an account was stolen, friends can notice it there. */
  private warnFriends(user: string) {
    const chats = this.db.all("SELECT c.id, c.last_seq FROM members m JOIN chats c ON c.id = m.chat_id AND c.kind = 'direct' WHERE m.user_id = ?", user);
    for (const chat of chats) {
      const other = this.memberIds(chat.id).find(u => u !== user);
      if (!other || other === BOT_ID || !this.areFriends(user, other)) continue;
      const read = this.db.get("SELECT read_seq FROM members WHERE chat_id = ? AND user_id = ?", chat.id, other)!.read_seq;
      this.announce(chat.id, user, "logged in on a new device");
      // Quiet on purpose: no unread number when everything else was already read.
      if (read === chat.last_seq) this.db.run("UPDATE members SET read_seq = ? WHERE chat_id = ? AND user_id = ?", read + 1, chat.id, other);
      this.pushChat(chat.id);
    }
  }
  private devices(user: string, session: string): Device[] {
    const here = this.db.get("SELECT device FROM session_devices WHERE session = ?", session)?.device;
    return this.db.all("SELECT * FROM devices WHERE user_id = ? ORDER BY last DESC LIMIT 30", user).map(r => ({ id: r.device, label: r.label, first: r.first, last: r.last, here: r.device === here }));
  }
  private removeDevice(user: string, device: string, session: string): Device[] {
    for (const row of this.db.all("SELECT session FROM session_devices WHERE user_id = ? AND device = ?", user, device)) if (row.session !== session) this.logout(row.session);
    this.db.run("DELETE FROM devices WHERE user_id = ? AND device = ?", user, device);
    return this.devices(user, session);
  }

  async session(token: string | undefined): Promise<{ user: string; session: string } | null> {
    if (!token || token.length > 100) return null;
    const session = await hashToken(token);
    const row = this.db.get("SELECT user_id, expires FROM sessions WHERE token = ?", session);
    return row && row.expires > Date.now() ? { user: row.user_id, session } : null;
  }

  logout(session: string): void {
    this.db.run("DELETE FROM sessions WHERE token = ?", session);
    this.db.run("DELETE FROM session_devices WHERE session = ?", session);
    this.pusher.forget(session);
    this.sockets.close(`s:${session}`);
  }

  // ---------- Connections ----------
  connected(user: string): void {
    this.db.run("UPDATE users SET last_seen = ? WHERE id = ?", Date.now(), user);
    if (this.sockets.count(user) === 1) this.presence(user, true);
  }
  disconnected(user: string): void {
    if (this.sockets.count(user) > 0) return;
    this.db.run("UPDATE users SET last_seen = ? WHERE id = ?", Date.now(), user);
    this.presence(user, false);
    // Stop the ringing and leave a group call when the person is gone. The wait covers a short break in the connection.
    if (!this.db.get("SELECT 1 FROM calls WHERE caller = ? AND state = 'ringing'", user) && !this.talks.of(user)) return;
    this.later(new Promise<void>(done => setTimeout(() => {
      if (this.sockets.count(user) === 0) { this.endRinging(user, 0); this.talks.leave(user); }
      done();
    }, 8000)));
  }
  private presence(user: string, online: boolean): void {
    this.push(this.contacts(user), { ev: "presence", userId: user, online, lastSeen: Date.now() });
  }
  private push(users: Iterable<string>, event: Push): void {
    const line = JSON.stringify(event);
    for (const user of users) if (user !== BOT_ID) this.sockets.send(user, line);
  }

  /** Run one request from a browser connection and return the line to send back. */
  async receive(user: string, session: string, line: string): Promise<string | null> {
    // Counted first, so a flood of messages never reaches the database.
    try { this.limit(`op:${user}`, 300, 30); } catch {
      try { this.limit(`flood:${user}`, 200, 30); } catch { this.sockets.close(`s:${session}`, 1008); return null; }
      try { return JSON.stringify({ n: JSON.parse(line).n, ok: false, status: 429, error: "You are going too fast. Wait a moment and try again." }); } catch { return null; }
    }
    let request: { n?: unknown; op?: unknown; data?: unknown };
    try { request = JSON.parse(line); } catch { return null; }
    const { n, op } = request ?? {};
    const data = (request?.data && typeof request.data === "object" ? request.data : {}) as Input;
    try {
      if (!this.db.get("SELECT 1 FROM sessions WHERE token = ? AND user_id = ? AND expires > ?", session, user, Date.now())) {
        this.sockets.close(`s:${session}`);
        throw new UserError("You are logged out. Log in again.", 401);
      }
      if (["sync", "messages", "moments", "moment_get"].includes(String(op))) this.perDay(user, "read");
      const handler = typeof op === "string" && Object.hasOwn(this.ops, op) ? this.ops[op] : null;
      if (!handler) throw new UserError("This version of the app is out of date. Reload the page.");
      return JSON.stringify({ n, ok: true, data: (await handler(user, data, session)) ?? null });
    } catch (error) {
      if (!(error instanceof UserError)) console.error("request failed", op, error);
      return JSON.stringify({ n, ok: false, status: error instanceof UserError ? error.status : 500, error: error instanceof UserError ? error.message : "Something went wrong. Try again." });
    }
  }

  private ops: Record<string, (user: string, data: Input, session: string) => unknown> = {
    sync: (user, d, session) => this.sync(user, d, session),
    look: (user, d) => this.look(user, id(d.userId)),
    skies: user => this.skies(user),
    forecast: async (user, d) => {
      const person = id(d.userId);
      if (person !== user && !this.areFriends(user, person)) throw new UserError("You can only do this with friends.", 403);
      this.limit(`forecast:${user}`, 40, 60);
      const place = this.placeOf(this.user(person));
      return place ? (await this.world.weather([place]))[0] : null;
    },
    home: (user, d) => this.setHome(user, d),
    home_share: (user, d) => this.shareHome(user, id(d.userId), d.on === true),
    translate: (user, d) => this.translateAgain(user, id(d.messageId)),
    preview: (user, d) => this.previewTranslation(user, d),
    hear: (user, d) => this.hear(user, id(d.messageId)),
    unseal: (user, d) => this.unseal(user, d),
    compare: (user, d) => this.compare(user, id(d.userId)),
    devices: (user, _, session) => this.devices(user, session),
    device_remove: (user, d, session) => this.removeDevice(user, id(d.device), session),
    push_key: () => this.pusher.publicKey(),
    push_on: (user, d, session) => this.pusher.save(user, session, d.endpoint),
    push_off: (_, __, session) => this.pusher.forget(session),
    later: (user, d) => this.sendLater(user, d),
    later_cancel: (user, d) => { this.db.run("DELETE FROM later WHERE id = ? AND user_id = ?", id(d.id), user); this.pushLater(user); },
    aim: (user, d) => this.finder.aim(user, d),
    pulse: (user, d) => this.pulse(user, d),
    find_start: (user, d) => this.finder.start(user, d),
    find_accept: (user, d) => this.finder.accept(user, d),
    find_stop: (user, d) => this.finder.stop(user, d),
    find_move: (user, d) => this.finder.move(user, d),
    find_route: (user, d) => this.finder.route(user, d),
    find_meet: (user, d) => this.finder.meet(user, d),
    search: (user, d) => this.search(user, d),
    request: (user, d) => this.request(user, d),
    respond: (user, d) => this.respond(user, id(d.userId), d.accept === true),
    cancel: (user, d) => {
      const to = id(d.userId);
      if (!this.db.get("SELECT 1 FROM requests WHERE from_id = ? AND to_id = ?", user, to)) return;
      this.db.run("DELETE FROM requests WHERE from_id = ? AND to_id = ?", user, to);
      this.pushPeople(user, to);
    },
    unfriend: (user, d) => this.unfriend(user, id(d.userId)),
    block: (user, d) => this.block(user, id(d.userId)),
    unblock: (user, d) => { this.db.run("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?", user, id(d.userId)); return this.me(user); },
    open: (user, d) => this.open(user, id(d.userId)),
    group: (user, d) => this.createGroup(user, d),
    group_add: (user, d) => this.addToGroup(user, d),
    group_leave: (user, d) => this.leaveGroup(user, id(d.chatId)),
    messages: (user, d) => this.history(user, d),
    send: (user, d) => this.send(user, d),
    edit: (user, d) => this.edit(user, d),
    delete: (user, d) => this.remove(user, id(d.messageId)),
    react: (user, d) => this.react(user, d),
    read: (user, d) => this.read(user, d),
    typing: (user, d) => {
      const chat = this.mustBeAbleToWrite(user, id(d.chatId));
      this.push(this.memberIds(chat.id).filter(u => u !== user), { ev: "typing", chatId: chat.id, userId: user });
    },
    profile: (user, d) => this.updateProfile(user, d),
    password: (user, d, session) => this.changePassword(user, d, session),
    claim: (user, d) => this.claim(user, d),
    leave: (user, d) => this.deleteAccount(user, d),
    moments: (user, d) => this.moments(user, d),
    moment_get: (user, d) => { this.limit(`moment_get:${user}`, 120, 60); return this.momentView(this.visibleMoment(user, id(d.momentId)), user); },
    moment: (user, d) => this.postMoment(user, d),
    moment_delete: (user, d) => this.deleteMoment(user, id(d.momentId)),
    like: (user, d) => this.like(user, d),
    comment: (user, d) => this.comment(user, d),
    comment_delete: (user, d) => this.deleteComment(user, id(d.commentId)),
    talk_join: (user, d) => this.talks.join(user, d),
    talk_leave: user => this.talks.leave(user),
    talk_set: (user, d) => this.talks.set(user, d),
    talk_signal: (user, d) => this.talks.signal(user, d),
    game_open: (user, d) => this.arcade.open(user, d),
    game_join: (user, d) => this.arcade.join(user, d),
    game_get: user => this.arcade.get(user),
    game_set: (user, d) => this.arcade.set(user, d),
    game_start: user => this.arcade.start(user),
    game_move: (user, d) => this.arcade.move(user, d),
    game_live: (user, d) => this.arcade.pass(user, d),
    game_ask: (user, d) => this.arcade.ask(user, d),
    game_leave: user => this.arcade.leave(user),
    game_scores: user => this.arcade.scores(user),
    call_start: (user, d) => this.callStart(user, d),
    call: (user, d) => this.callUpdate(user, d),
  };

  // ---------- People ----------
  private view(row: Row, close = true): User {
    const bot = !!row.bot;
    return {
      id: row.id, username: row.username, name: row.name, bio: row.bio, avatar: row.avatar, bot,
      // Presence, status and local time are private to friends and people in the same chat.
      status: close ? row.status : "", tz: close ? row.tz : "UTC", place: close && !bot ? this.placeOf(row) : null,
      online: bot || (close && this.sockets.count(row.id) > 0), lastSeen: close ? row.last_seen : 0, lang: close ? row.lang : "",
    };
  }
  private placeOf(row: Row): Place | null {
    const chosen = this.db.get<Place>("SELECT name, lat, lon, region FROM places WHERE user_id = ?", row.id);
    if (chosen) return { name: chosen.name, lat: chosen.lat, lon: chosen.lon, region: chosen.region };
    const zone = zonePlace(row.tz);
    return zone && { name: row.tz.split("/").pop()!.replace(/_/g, " "), lat: zone[0], lon: zone[1], guess: true };
  }
  /** Search for a city or an address, or name the place at a position. Visitors need this before they have an account. */
  async places(d: Input, who: string) {
    this.limit(`places:${who}`, 60, 300, "That is a lot of searching. Wait a few minutes and try again.");
    if (d.lat !== undefined) return this.world.around(point(d));
    return d.kind === "address" ? this.world.addresses(text(d.query, 160, "Address")) : this.world.cities(text(d.query, 60, "City"));
  }
  private readPlace(value: unknown): Place {
    if (!value || typeof value !== "object") throw new UserError("Choose your city from the list.");
    const d = value as Input, { lat, lon } = point(d), blur = (n: number) => Math.round(n * 100) / 100;
    return { name: text(d.name, 60, "City"), region: text(d.region, 100, "Region", false), lat: blur(lat), lon: blur(lon) };
  }
  private readHome(value: unknown): Address {
    const d = (value && typeof value === "object" ? value : {}) as Input;
    return { address: text(d.address, 200, "Address"), ...point(d) };
  }
  private savePlace(user: string, p: Place) { this.db.run("INSERT OR REPLACE INTO places (user_id, name, lat, lon, region) VALUES (?, ?, ?, ?, ?)", user, p.name, p.lat, p.lon, p.region ?? ""); }
  private saveHome(user: string, h: Address) { this.db.run("INSERT OR REPLACE INTO homes (user_id, address, lat, lon) VALUES (?, ?, ?, ?)", user, h.address, h.lat, h.lon); }
  private setHome(user: string, d: Input): Me {
    this.limit(`profile:${user}`, 30, 300);
    const old = this.db.get("SELECT lat, lon FROM homes WHERE user_id = ?", user);
    if (d.home === null) for (const table of ["homes", "home_shares"]) this.db.run(`DELETE FROM ${table} WHERE user_id = ?`, user);
    else {
      const home = this.readHome(d.home);
      this.saveHome(user, home);
      // A yes was given for the old address, so it does not count for a new one.
      if (old && distance({ lat: old.lat, lon: old.lon }, home) > 100) this.db.run("DELETE FROM home_shares WHERE user_id = ?", user);
    }
    return this.me(user);
  }
  private shareHome(user: string, friend: string, on: boolean): Me {
    if (!this.areFriends(user, friend) || friend === BOT_ID) throw new UserError("You can only share this with friends.", 403);
    if (on && !this.db.get("SELECT 1 FROM homes WHERE user_id = ?", user)) throw new UserError("Add your address first.");
    if (on) this.db.run("INSERT OR IGNORE INTO home_shares (user_id, friend_id) VALUES (?, ?)", user, friend);
    else this.db.run("DELETE FROM home_shares WHERE user_id = ? AND friend_id = ?", user, friend);
    this.push([friend], { ev: "user", user: this.view(this.user(user)) }); // an open SkyBeam loads the new distance
    return this.me(user);
  }
  /** The most exact place of `owner` that `viewer` may use. */
  private spotOf(owner: string, viewer: string): Spot | null {
    if (owner === viewer || this.db.get("SELECT 1 FROM home_shares WHERE user_id = ? AND friend_id = ?", owner, viewer)) {
      const home = this.db.get("SELECT * FROM homes WHERE user_id = ?", owner);
      if (home) return { name: owner === viewer ? home.address : this.placeOf(this.user(owner))?.name ?? "", lat: home.lat, lon: home.lon, kind: "home" };
    }
    const place = this.placeOf(this.user(owner));
    return place && { name: place.name, lat: place.lat, lon: place.lon, kind: place.guess ? "zone" : "city" };
  }
  private async look(user: string, other: string): Promise<Look> {
    if (!this.areFriends(user, other) || other === BOT_ID) throw new UserError("You can only do this with friends.", 403);
    this.limit(`look:${user}`, 60, 60);
    const mine = this.spotOf(user, user), theirs = this.spotOf(other, user), known = [mine, theirs].filter(s => s !== null), found = await this.world.weather(known);
    const weather = (spot: Spot | null) => spot ? found[known.indexOf(spot)] : null;
    return { mine, theirs, weather: [weather(mine), weather(theirs)], shared: !!this.db.get("SELECT 1 FROM home_shares WHERE user_id = ? AND friend_id = ?", user, other) };
  }
  /** The weather where each friend is. */
  private async skies(user: string): Promise<Record<string, Weather>> {
    this.limit(`skies:${user}`, 20, 300);
    const people = [user, ...this.friendIds(user)].filter(u => u !== BOT_ID).slice(0, 60).map(u => ({ id: u, place: this.placeOf(this.user(u)) })).filter(p => p.place);
    const found = await this.world.weather(people.map(p => p.place!));
    // The hours and days are left out here, because this list goes out often.
    return Object.fromEntries(people.flatMap((p, i) => found[i] ? [[p.id, { ...found[i], hours: undefined, days: undefined }]] : []));
  }
  /** Facts that help someone tell a friend from a copy of that friend. */
  private compare(user: string, other: string) {
    this.limit(`compare:${user}`, 40, 60);
    const mutual = this.db.get("SELECT COUNT(*) AS n FROM friends a JOIN friends b ON a.b = b.b WHERE a.a = ? AND b.a = ? AND a.b != ?", user, other, BOT_ID)!.n;
    return { joined: this.user(other).created, since: this.db.get("SELECT created FROM friends WHERE a = ? AND b = ?", user, other)?.created ?? null, mutual };
  }
  private user(userId: string): Row {
    const row = this.db.get("SELECT * FROM users WHERE id = ?", userId);
    if (!row) throw new UserError("That person was not found.", 404);
    return row;
  }
  private areFriends(a: string, b: string) { return !!this.db.get("SELECT 1 FROM friends WHERE a = ? AND b = ?", a, b); }
  private blockedEitherWay(a: string, b: string) {
    return !!this.db.get("SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)", a, b, b, a);
  }
  private friendIds(user: string): string[] {
    return this.db.all("SELECT b FROM friends WHERE a = ?", user).map(r => r.b);
  }
  /** Friends plus everyone who shares a group. */
  private contacts(user: string): Set<string> {
    const shared = this.db.all(
      `SELECT DISTINCT o.user_id AS id FROM members m JOIN chats c ON c.id = m.chat_id AND c.kind = 'group'
       JOIN members o ON o.chat_id = m.chat_id WHERE m.user_id = ? AND o.user_id != ?`, user, user);
    const all = new Set<string>([...this.friendIds(user), ...shared.map(r => r.id)]);
    for (const r of this.db.all("SELECT blocked_id AS id FROM blocks WHERE user_id = ? UNION SELECT user_id FROM blocks WHERE blocked_id = ?", user, user)) all.delete(r.id);
    return all;
  }
  private me(user: string): Me {
    const row = this.user(user);
    const blocked = this.db.all("SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?", user);
    const home = this.db.get("SELECT address, lat, lon FROM homes WHERE user_id = ?", user), place = this.placeOf(row);
    return { ...this.view(row), guest: !!row.guest, blocked: blocked.map(r => this.view(r, false)), home: home ? { address: home.address, lat: home.lat, lon: home.lon } : null,
      homeFor: this.db.all("SELECT friend_id FROM home_shares WHERE user_id = ?", user).map(r => r.friend_id), north: place ? magneticTurn(place) : 0 };
  }
  private people(user: string) {
    return {
      friends: this.db.all("SELECT u.* FROM friends f JOIN users u ON u.id = f.b WHERE f.a = ? ORDER BY u.name COLLATE NOCASE", user).map(r => this.view(r)),
      incoming: this.db.all("SELECT u.* FROM requests q JOIN users u ON u.id = q.from_id WHERE q.to_id = ? ORDER BY q.created DESC", user).map(r => this.view(r, false)),
      outgoing: this.db.all("SELECT u.* FROM requests q JOIN users u ON u.id = q.to_id WHERE q.from_id = ? ORDER BY q.created DESC", user).map(r => this.view(r, false)),
    };
  }
  private pushPeople(...users: string[]) {
    for (const user of users) if (user !== BOT_ID) this.push([user], { ev: "people", ...this.people(user) });
  }
  private async sync(user: string, d: Input, session: string): Promise<Sync> {
    this.endRinging(user, 60_000);
    // People who were logged in before devices were counted are added without a notice.
    if (typeof d.device === "string" && d.device.length < 100 && !this.db.get("SELECT 1 FROM session_devices WHERE session = ?", session)) {
      this.link(user, session, await hashToken(d.device), deviceLabel(d.agent));
    }
    const chats = this.db.all("SELECT c.* FROM members m JOIN chats c ON c.id = m.chat_id WHERE m.user_id = ?", user);
    const room = this.arcade.codeOf(user);
    return { me: this.me(user), ...this.people(user), chats: chats.map(c => this.chatView(c, user)), find: this.finder.current(user), later: this.laterList(user),
      talks: this.talks.open(user, [...chats.filter(c => c.kind === "group").map(c => c.id), ...(room ? [roomTalk(room)] : [])]), room };
  }

  // ---------- Notifications while the app is closed ----------
  private alert(user: string, urgent = false) {
    if (user === BOT_ID || (!urgent && this.sockets.count(user) > 0)) return;
    try { this.limit(`alert:${user}`, 20, 60); } catch { return; }
    this.later(this.pusher.wake(user, urgent));
  }
  /** What a device that was woken up should show. */
  alerts(user: string): { title: string; body: string; to: string } | null {
    const call = this.db.get("SELECT c.chat_id, c.video, u.name FROM calls c JOIN users u ON u.id = c.caller WHERE c.callee = ? AND c.state = 'ringing' AND c.created > ?", user, Date.now() - 60_000);
    if (call) return { title: call.name, body: call.video ? "Incoming video call" : "Incoming voice call", to: `/c/${call.chat_id}` };
    const talk = this.db.get(`SELECT t.talk, u.name, c.name AS chat FROM talkers t JOIN members m ON m.chat_id = t.talk AND m.user_id = ? JOIN chats c ON c.id = t.talk JOIN users u ON u.id = t.user_id
      WHERE t.user_id != ? AND t.joined > ? ORDER BY t.joined DESC LIMIT 1`, user, user, Date.now() - 60_000);
    if (talk) return { title: talk.chat, body: `${talk.name} started a group call`, to: `/c/${talk.talk}` };
    const seeker = this.finder.asking(user);
    if (seeker) return { title: this.user(seeker).name, body: "Wants to find you. Open ChatPilot to answer.", to: `/c/${this.directChat(user, seeker)}` };
    const m = this.db.get(
      `SELECT m.*, u.name, c.kind AS chat_kind, c.name AS chat_name FROM members p JOIN messages m ON m.chat_id = p.chat_id AND m.seq > p.read_seq JOIN chats c ON c.id = p.chat_id
       JOIN users u ON u.id = m.user_id WHERE p.user_id = ? AND m.user_id != ? AND m.kind != 'system' AND m.deleted = 0 ORDER BY m.created DESC LIMIT 1`, user, user);
    const asked = this.db.get("SELECT u.name, q.created FROM requests q JOIN users u ON u.id = q.from_id WHERE q.to_id = ? ORDER BY q.created DESC LIMIT 1", user);
    if (asked && (!m || asked.created > m.created)) return { title: asked.name, body: "Wants to be friends", to: "/people" };
    if (!m) return null;
    if (m.meta && this.sealed(JSON.parse(m.meta))) return { title: m.name, body: "Sent you a sealed message", to: `/c/${m.chat_id}` };
    const mine = this.db.get("SELECT t.text FROM translations t JOIN users u ON u.lang = t.lang WHERE u.id = ? AND t.message_id = ?", user, m.id)?.text;
    const what = mine || m.text || ({ photo: "Photo", voice: "Voice message", call: "Missed call", game: "Wants to play a game with you", pulse: "Sent you a heartbeat" } as Record<string, string>)[m.kind] || "New message";
    return { title: m.chat_kind === "group" ? `${m.name} in ${m.chat_name}` : m.name, body: what.slice(0, 120), to: `/c/${m.chat_id}` };
  }

  private search(user: string, d: Input): User[] {
    this.limit(`search:${user}`, 40, 60);
    this.perDay(user, "search");
    const query = text(d.query, 40, "Search").toLowerCase().replace(/^@/, "");
    return this.db.all(
      `SELECT * FROM users WHERE bot = 0 AND id != ? AND (substr(username, 1, length(?)) = ? OR substr(name, 1, length(?)) = ? COLLATE NOCASE)
       AND id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?) ORDER BY username = ? DESC, guest, username LIMIT 20`,
      user, query, query, query, query, user, query).map(r => this.view(r, this.areFriends(user, r.id)));
  }

  private request(user: string, d: Input) {
    this.limit(`request:${user}`, 30, 3600, "You sent many friend requests. Try again in an hour.");
    const username = text(d.username, 21, "Username").toLowerCase().replace(/^@/, "");
    const target = this.db.get("SELECT id FROM users WHERE username = ? AND bot = 0", username)?.id;
    if (!target || this.db.get("SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?", target, user)) throw new UserError("Nobody has that username.", 404);
    if (target === user) throw new UserError("That is your own username.");
    if (this.areFriends(user, target)) throw new UserError("You are already friends.");
    if (this.blockedEitherWay(user, target)) throw new UserError("You blocked this person. Unblock them on your profile page first.");
    if (this.db.get("SELECT 1 FROM requests WHERE from_id = ? AND to_id = ?", target, user)) return this.respond(user, target, true);
    this.db.run("INSERT OR IGNORE INTO requests (from_id, to_id, created) VALUES (?, ?, ?)", user, target, Date.now());
    this.pushPeople(user, target);
    this.alert(target);
  }
  private respond(user: string, from: string, accept: boolean) {
    if (!this.db.get("SELECT 1 FROM requests WHERE from_id = ? AND to_id = ?", from, user)) throw new UserError("That request is no longer there.", 404);
    this.db.tx(() => {
      this.db.run("DELETE FROM requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)", from, user, user, from);
      if (accept) {
        this.befriend(user, from);
        this.directChat(user, from);
      }
    });
    this.pushPeople(user, from);
    if (accept) this.pushChat(this.directChat(user, from));
  }
  private befriend(a: string, b: string) {
    for (const [x, y] of [[a, b], [b, a]]) this.db.run("INSERT OR IGNORE INTO friends (a, b, created) VALUES (?, ?, ?)", x, y, Date.now());
  }
  private unfriend(user: string, other: string) {
    if (other === BOT_ID) throw new UserError("Pilot stays with you, but you can ignore it.");
    if (!this.areFriends(user, other)) return;
    this.db.run("DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)", user, other, other, user);
    this.stopSharing(user, other);
    this.dropCalls(user, other);
    this.finder.drop(user, other);
    this.pushPeople(user, other);
  }
  private stopSharing(a: string, b: string) { this.db.run("DELETE FROM home_shares WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)", a, b, b, a); }
  private block(user: string, other: string): Me {
    if (other === BOT_ID || other === user) throw new UserError("You cannot block this account.");
    this.user(other);
    this.db.tx(() => {
      this.db.run("INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)", user, other);
      this.db.run("DELETE FROM requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)", user, other, other, user);
      this.db.run("DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)", user, other, other, user);
      this.stopSharing(user, other);
    });
    this.dropCalls(user, other);
    this.finder.drop(user, other);
    this.pushPeople(user, other);
    return this.me(user);
  }

  // ---------- Chats ----------
  private memberIds(chatId: string): string[] {
    return this.db.all("SELECT user_id FROM members WHERE chat_id = ?", chatId).map(r => r.user_id);
  }
  private mustBeMember(user: string, chatId: string): Row {
    const chat = this.db.get("SELECT c.*, m.since, m.read_seq FROM chats c JOIN members m ON m.chat_id = c.id WHERE c.id = ? AND m.user_id = ?", chatId, user);
    if (!chat) throw new UserError("You are not in this chat.", 404);
    return chat;
  }
  /** Membership, plus the rule that one-to-one chats need a current friendship. */
  private mustBeAbleToWrite(user: string, chatId: string): Row {
    const chat = this.mustBeMember(user, chatId);
    if (chat.kind === "direct") {
      const other = this.memberIds(chatId).find(u => u !== user);
      if (!other) throw new UserError("This person deleted their account.");
      if (this.blockedEitherWay(user, other) || !this.areFriends(user, other)) throw new UserError("You can only message friends. Send a friend request first.", 403);
    }
    return chat;
  }
  private directChat(a: string, b: string): string {
    const pair = [a, b].sort().join(":");
    const found = this.db.get("SELECT id FROM chats WHERE pair = ?", pair);
    if (found) return found.id;
    const chat = crypto.randomUUID();
    this.db.run("INSERT INTO chats (id, kind, pair, created) VALUES (?, 'direct', ?, ?)", chat, pair, Date.now());
    for (const user of [a, b]) this.db.run("INSERT INTO members (chat_id, user_id) VALUES (?, ?)", chat, user);
    return chat;
  }
  private chatView(chat: Row, viewer: string): Chat {
    const members = this.db.all("SELECT u.*, m.read_seq FROM members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ?", chat.id);
    const since = this.db.get("SELECT since FROM members WHERE chat_id = ? AND user_id = ?", chat.id, viewer)?.since ?? 0;
    const last = this.db.get("SELECT * FROM messages WHERE chat_id = ? AND seq > ? ORDER BY seq DESC LIMIT 1", chat.id, since);
    // After an unfriend or block the old chat stays readable, but no longer shows presence or status.
    const close = (person: string) => person === viewer || (chat.kind === "group" ? !this.blockedEitherWay(viewer, person) : this.areFriends(viewer, person));
    return {
      id: chat.id, kind: chat.kind, name: chat.name, owner: chat.owner, created: chat.created, lastSeq: chat.last_seq,
      members: members.map(m => ({ user: this.view(m, close(m.id)), read: m.read_seq })), last: last ? this.messageView(last) : null,
    };
  }
  private pushChat(chatId: string) {
    const chat = this.db.get("SELECT * FROM chats WHERE id = ?", chatId)!;
    for (const user of this.memberIds(chatId)) this.push([user], { ev: "chat", chat: this.chatView(chat, user) });
  }
  private open(user: string, other: string): Chat {
    if (!this.areFriends(user, other)) throw new UserError("You can only message friends. Send a friend request first.", 403);
    const chat = this.directChat(user, other);
    return this.chatView(this.db.get("SELECT * FROM chats WHERE id = ?", chat)!, user);
  }
  private friendList(user: string, value: unknown, max: number): string[] {
    const ids = [...new Set((Array.isArray(value) ? value : []).map(id))].filter(u => u !== user && u !== BOT_ID);
    if (!ids.length) throw new UserError("Choose at least one friend.");
    if (ids.length > max) throw new UserError("A group can have up to 50 people.");
    if (ids.some(other => !this.areFriends(user, other))) throw new UserError("You can only add your friends to a group.", 403);
    return ids;
  }
  private createGroup(user: string, d: Input): Chat {
    this.limit(`group:${user}`, 10, 3600, "You made many groups. Try again in an hour.");
    const name = text(d.name, 50, "Group name"), others = this.friendList(user, d.members, 49), chat = crypto.randomUUID();
    this.db.tx(() => {
      this.db.run("INSERT INTO chats (id, kind, name, owner, created) VALUES (?, 'group', ?, ?, ?)", chat, name, user, Date.now());
      for (const member of [user, ...others]) this.db.run("INSERT INTO members (chat_id, user_id) VALUES (?, ?)", chat, member);
      this.insertMessage(chat, user, crypto.randomUUID(), "system", "created the group");
    });
    this.pushChat(chat);
    return this.chatView(this.db.get("SELECT * FROM chats WHERE id = ?", chat)!, user);
  }
  private addToGroup(user: string, d: Input) {
    const chat = this.mustBeMember(user, id(d.chatId));
    if (chat.kind !== "group") throw new UserError("People can only be added to groups.");
    const current = this.memberIds(chat.id);
    const added = this.friendList(user, d.members, 50 - current.length).filter(u => !current.includes(u));
    if (!added.length) return;
    if (added.some(person => current.some(member => this.blockedEitherWay(person, member)))) throw new UserError("Someone you chose cannot join this group.", 403);
    this.db.tx(() => {
      // New members see messages from now on, not the older conversation.
      for (const member of added) this.db.run("DELETE FROM left_groups WHERE user_id = ? AND chat_id = ?", member, chat.id);
      for (const member of added) this.db.run("INSERT INTO members (chat_id, user_id, since, read_seq) VALUES (?, ?, ?, ?)", chat.id, member, chat.last_seq, chat.last_seq);
    });
    this.announce(chat.id, user, `added ${added.map(u => this.user(u).name).join(", ")}`);
    this.pushChat(chat.id);
  }
  private leaveGroup(user: string, chatId: string) {
    const chat = this.mustBeMember(user, chatId);
    if (chat.kind !== "group") throw new UserError("You can only leave groups.");
    this.announce(chatId, user, "left the group");
    this.db.run("DELETE FROM members WHERE chat_id = ? AND user_id = ?", chatId, user);
    this.db.run("INSERT OR IGNORE INTO left_groups (user_id, chat_id) VALUES (?, ?)", user, chatId);
    this.talks.leave(user, chatId);
    this.push([user], { ev: "chat_removed", chatId });
    const rest = this.memberIds(chatId);
    if (!rest.length) this.dropChat(chatId);
    else {
      if (chat.owner === user) this.db.run("UPDATE chats SET owner = ? WHERE id = ?", rest[0], chatId);
      this.pushChat(chatId);
    }
  }
  private dropChat(chatId: string) {
    this.db.tx(() => {
      this.dropMedia("scope = 'chat' AND ref = ?", chatId);
      for (const table of ["reactions", "translations", "seals"]) this.db.run(`DELETE FROM ${table} WHERE message_id IN (SELECT id FROM messages WHERE chat_id = ?)`, chatId);
      for (const table of ["messages", "members", "calls", "left_groups", "later"]) this.db.run(`DELETE FROM ${table} WHERE chat_id = ?`, chatId);
      this.db.run("DELETE FROM chats WHERE id = ?", chatId);
    });
  }

  // ---------- Messages ----------
  private messageView(row: Row): Message {
    const reactions: Record<string, string[]> = {};
    if (!row.deleted) {
      for (const r of this.db.all("SELECT user_id, emoji FROM reactions WHERE message_id = ?", row.id)) (reactions[r.emoji] ??= []).push(r.user_id);
    }
    const meta: Message["meta"] = row.meta && !row.deleted ? JSON.parse(row.meta) : null, closed = row.deleted || this.sealed(meta);
    const tr = closed ? [] : this.db.all("SELECT lang, text FROM translations WHERE message_id = ?", row.id), waiting = this.translating.get(row.id);
    return {
      id: row.id, chatId: row.chat_id, seq: row.seq, from: row.user_id, kind: row.kind, at: row.created, ...(tr.length && { tr: Object.fromEntries(tr.map(t => [t.lang, t.text])) }), ...(waiting?.size && { waiting: [...waiting] }),
      text: closed ? "" : row.text, media: row.deleted ? null : row.media, replyTo: row.reply_to,
      meta, edited: !!row.edited, deleted: !!row.deleted, reactions,
    };
  }
  /** A sealed message is closed for both people, so its words never leave the server before it opens. */
  private sealed(meta: Message["meta"]) { return !!meta?.seal && !meta.opened; }
  private insertMessage(chatId: string, user: string, messageId: string, kind: MessageKind, body: string,
    extra: { media?: string | null; replyTo?: string | null; meta?: Message["meta"] } = {}): Message {
    const seq = this.db.get("SELECT last_seq FROM chats WHERE id = ?", chatId)!.last_seq + 1;
    this.db.run(
      "INSERT INTO messages (chat_id, seq, id, user_id, kind, text, media, reply_to, meta, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      chatId, seq, messageId, user, kind, body, extra.media ?? null, extra.replyTo ?? null, extra.meta ? JSON.stringify(extra.meta) : null, Date.now());
    this.db.run("UPDATE chats SET last_seq = ? WHERE id = ?", seq, chatId);
    if (!extra.meta?.sunrise) this.db.run("UPDATE members SET read_seq = ? WHERE chat_id = ? AND user_id = ?", seq, chatId, user);
    return this.messageView(this.db.get("SELECT * FROM messages WHERE id = ?", messageId)!);
  }
  private announce(chatId: string, user: string, body: string) {
    const message = this.db.tx(() => this.insertMessage(chatId, user, crypto.randomUUID(), "system", body));
    this.push(this.memberIds(chatId), { ev: "message", message });
  }

  private send(user: string, d: Input): Message {
    this.limit(`send:${user}`, 40, 10);
    const chat = this.mustBeAbleToWrite(user, id(d.chatId)), messageId = id(d.id);
    // The browser picks the id and may resend after a lost connection, so a repeat returns the saved message.
    const existing = this.db.get("SELECT * FROM messages WHERE id = ?", messageId);
    if (existing) {
      if (existing.user_id !== user || existing.chat_id !== chat.id) throw new UserError("Something in this request is not valid.");
      return this.messageView(existing);
    }
    this.perDay(user, "send");
    const kind = d.kind === "photo" || d.kind === "voice" || d.kind === "pulse" ? d.kind : "text", seal = d.seal ? this.readSeal(d.seal) : null;
    if (seal && (kind !== "text" || chat.kind !== "direct" || this.memberIds(chat.id).includes(BOT_ID))) throw new UserError("Sealed messages work between two friends.");
    const body = text(d.text, 4000, "Message", kind === "text");
    let replyTo: string | null = null;
    if (d.replyTo) {
      const target = this.db.get("SELECT id FROM messages WHERE id = ? AND chat_id = ? AND seq > ?", id(d.replyTo), chat.id, chat.since);
      replyTo = target?.id ?? null;
    }
    const message = this.db.tx(() => {
      let media: string | null = null, meta: Message["meta"] = null;
      if (kind === "pulse") meta = readPulse(d.meta);
      else if (kind !== "text") {
        media = this.claimMedia(user, d.media, "chat", chat.id, kind === "photo" ? "image/" : "audio/");
        const number = (v: unknown, max: number) => Math.min(max, Math.max(1, Math.round(Number(v)) || 1));
        const raw = (d.meta ?? {}) as Input;
        meta = kind === "photo" ? { w: number(raw.w, 4000), h: number(raw.h, 4000) } : { seconds: number(raw.seconds, 600) };
      }
      if (seal) {
        meta = { seal: seal.at ? { at: seal.at } : { hint: seal.hint } };
        this.db.run("INSERT INTO seals (message_id, at, lat, lon) VALUES (?, ?, ?, ?)", messageId, seal.at ?? null, seal.spot?.lat ?? null, seal.spot?.lon ?? null);
      }
      return this.insertMessage(chat.id, user, messageId, kind, body, { media, replyTo, meta });
    });
    if (seal?.at) this.sockets.wakeAt(seal.at);
    const members = this.memberIds(chat.id);
    this.deliverTo(members, message);
    if (chat.kind === "direct" && members.includes(BOT_ID)) this.later(this.answerAsBot(chat.id, user));
    return message;
  }

  /** Send a saved message to everyone in the chat, then each translation as soon as it is ready. */
  private deliverTo(members: string[], message: Message) {
    const langs = this.translateFor(message, members);
    this.push(members, { ev: "message", message: langs.length ? { ...message, waiting: langs } : message });
    for (const member of members) if (member !== message.from && !langs.includes(this.db.get("SELECT lang FROM users WHERE id = ?", member)?.lang)) this.alert(member);
  }

  // ---------- Every reader gets the message in their own language ----------
  /** Start translating for the members who read another language, and return those languages. */
  private translateFor(message: Message, members: string[]): string[] {
    if (!message.text || members.includes(BOT_ID) || !["text", "photo"].includes(message.kind)) return [];
    const from = this.db.get("SELECT lang FROM users WHERE id = ?", message.from)?.lang ?? "";
    const langs = [...new Set(members.filter(m => m !== message.from).map(m => this.user(m).lang as string))].filter(lang => needsTranslation(message.text, from, lang)).slice(0, 5);
    if (!langs.length || !this.mayTranslate(message.from, message.text, langs.length)) return [];
    this.translating.set(message.id, new Set(langs));
    this.later(this.translateInto(message.id, langs).then(() => {
      for (const member of members) if (member !== message.from && langs.includes(this.db.get("SELECT lang FROM users WHERE id = ?", member)?.lang)) this.alert(member);
    }));
    return langs;
  }
  /** Long messages cost the AI more, so they count several times. */
  private mayTranslate(user: string, body: string, times = 1): boolean {
    for (let i = Math.ceil(body.length / 600) * times; i > 0; i--) if (!this.allowance(user, "translate", 5) || !this.spend("translate", TRANSLATIONS_PER_DAY, 10)) return false;
    return true;
  }
  /** A few earlier messages, so that a short answer such as "no" can be understood. */
  private before(chatId: string, seq: number, writer: string): string[] {
    return this.db.all("SELECT user_id, text, meta FROM messages WHERE chat_id = ? AND seq < ? AND kind = 'text' AND deleted = 0 ORDER BY seq DESC LIMIT 4", chatId, seq)
      .filter(m => !this.sealed(m.meta && JSON.parse(m.meta))).slice(0, 3).reverse().map(m => `${m.user_id === writer ? "WRITER" : "FRIEND"}: ${m.text.slice(0, 200).replace(/\s+/g, " ")}`);
  }
  /** Resolves to false when a language could not be done. Then people see the original text. */
  private async translateInto(messageId: string, langs: string[]): Promise<boolean> {
    const row = this.db.get("SELECT * FROM messages WHERE id = ?", messageId);
    if (!row) return false;
    const said = this.db.get("SELECT text FROM translations WHERE message_id = ? AND lang = 'said'", messageId)?.text, body: string = said ?? row.text;
    const done = await Promise.all(langs.map(async lang => {
      const result = await translate(this.env, body, lang, this.before(row.chat_id, row.seq, row.user_id)).catch(error => { console.warn("not translated", lang, error.message); return null; });
      const now = this.db.get("SELECT text, deleted FROM messages WHERE id = ?", messageId);
      if (!now || now.deleted || now.text !== row.text) return true; // edited or deleted meanwhile, and the edit has its own translation
      if (result) this.db.run("INSERT OR REPLACE INTO translations (message_id, lang, text) VALUES (?, ?, ?)", messageId, lang, result);
      const open = this.translating.get(messageId);
      open?.delete(lang);
      if (!open?.size) this.translating.delete(messageId);
      this.pushUpdate(messageId);
      return !!result;
    }));
    return done.every(Boolean);
  }
  private readable(user: string, messageId: string): Row {
    const row = this.db.get("SELECT * FROM messages WHERE id = ? AND deleted = 0", messageId);
    if (!row || row.seq <= this.mustBeMember(user, row.chat_id).since || this.sealed(row.meta && JSON.parse(row.meta))) throw new UserError("That message is gone.", 404);
    return row;
  }
  /** One message on request, for example an older one. */
  private async translateAgain(user: string, messageId: string) {
    this.limit(`translate:${user}`, 30, 60);
    const row = this.readable(user, messageId), lang = this.user(user).lang, words = row.text || this.db.get("SELECT text FROM translations WHERE message_id = ? AND lang = 'said'", messageId)?.text;
    if (!lang) throw new UserError("Choose your language on the Me page first.");
    if (!words) throw new UserError("There is nothing to translate in this message.");
    if (!this.mayTranslate(user, words)) throw new UserError(RESTING, 429);
    if (!await this.translateInto(messageId, [lang])) throw new UserError("This could not be translated safely, so you see the original. Try again in a moment.");
  }
  /** Shows the writer what the friend will read, and what that means in the writer's own language. */
  private async previewTranslation(user: string, d: Input): Promise<{ text: string; back: string | null }> {
    this.limit(`translate:${user}`, 30, 60);
    const chat = this.mustBeAbleToWrite(user, id(d.chatId)), body = text(d.text, 2000, "Message"), other = this.memberIds(chat.id).find(u => u !== user), mine = this.user(user).lang || "en";
    const lang = chat.kind === "direct" && other ? this.user(other).lang : "";
    if (!lang) throw new UserError("Your friend has not chosen a language yet.");
    if (!this.mayTranslate(user, body, 2)) throw new UserError(RESTING, 429);
    const result = await translate(this.env, body, lang, this.before(chat.id, Number.MAX_SAFE_INTEGER, user)).catch(() => { throw new UserError("The translator is busy. Your friend gets the original text, and can tap Translate later."); });
    return { text: result, back: await translate(this.env, result, mine).catch(() => null) };
  }
  /** The words of a voice message, and their translation for the person who asked. */
  private async hear(user: string, messageId: string) {
    this.limit(`hear:${user}`, 10, 60);
    const row = this.readable(user, messageId), lang: string = this.user(user).lang;
    if (row.kind !== "voice") throw new UserError("Only voice messages can be turned into text.");
    let said = this.db.get("SELECT text FROM translations WHERE message_id = ? AND lang = 'said'", messageId)?.text;
    if (said === undefined) {
      if ((JSON.parse(row.meta ?? "{}").seconds ?? 0) > 120) throw new UserError("Voice messages up to 2 minutes can be turned into text.");
      if (!this.allowance(user, "hear", 1) || !this.spend("hear", HEARD_PER_DAY, 1)) throw new UserError("Voice to text reached today's free limit. It starts again at midnight UTC.", 429);
      said = await transcribe(this.env, this.db.get("SELECT data FROM media WHERE id = ?", row.media)!.data).catch(() => { throw new UserError("The voice message could not be turned into text. Try again in a moment."); });
      if (!said) throw new UserError("No words were heard in this voice message.");
      this.readable(user, messageId);
      this.db.run("INSERT OR REPLACE INTO translations (message_id, lang, text) VALUES (?, 'said', ?)", messageId, said);
      this.pushUpdate(messageId);
    }
    const from = this.user(row.user_id).lang;
    if (lang && needsTranslation(said!, from === lang ? "" : from, lang) && this.mayTranslate(user, said!)) await this.translateInto(messageId, [lang]);
  }

  // ---------- Sealed messages ----------
  private readSeal(value: unknown): { at?: number; hint?: string; spot?: { lat: number; lon: number } } {
    const d = (value && typeof value === "object" ? value : {}) as Input;
    if (d.at !== undefined) {
      const at = Number(d.at), wait = at - Date.now();
      if (!Number.isSafeInteger(at) || wait < 30_000) throw new UserError("Choose a time in the future.");
      if (wait > 10 * 366 * DAY) throw new UserError("Choose a time within the next ten years.");
      return { at };
    }
    return { hint: text(d.hint, 80, "The hint"), spot: point(d) };
  }
  private openSeal(messageId: string) {
    this.db.run("DELETE FROM seals WHERE message_id = ?", messageId);
    const row = this.db.get("SELECT * FROM messages WHERE id = ? AND deleted = 0", messageId);
    if (!row) return;
    this.db.run("UPDATE messages SET meta = ? WHERE id = ?", JSON.stringify({ ...JSON.parse(row.meta), opened: true }), messageId);
    const message = this.messageView({ ...row, meta: JSON.stringify({ ...JSON.parse(row.meta), opened: true }) }), members = this.memberIds(row.chat_id);
    this.translateFor(message, members);
    this.pushUpdate(messageId);
    for (const member of members) if (member !== row.user_id) this.alert(member);
  }
  /** The friend stands somewhere. The answer says how far away the right place is, but never where it is on a map. */
  private unseal(user: string, d: Input): { metres: number; way: string } | null {
    this.limit(`unseal:${user}`, 20, 120, "Walk a little first, then try again.");
    const messageId = id(d.messageId), row = this.db.get("SELECT * FROM messages WHERE id = ? AND deleted = 0", messageId), seal = this.db.get("SELECT * FROM seals WHERE message_id = ?", messageId);
    if (!row || !seal || seal.lat === null) throw new UserError("This message is already open or gone.", 404);
    this.mustBeMember(user, row.chat_id);
    if (row.user_id === user) throw new UserError("Only your friend can open this one.", 403);
    const here = point(d), there = { lat: seal.lat, lon: seal.lon }, far = distance(here, there);
    if ((Number(d.acc) || 9999) > 150) throw new UserError("Your position is not exact enough yet. Try again outside.");
    if (far > OPEN_WITHIN) return { metres: Math.round(far / 10) * 10, way: wind(bearing(here, there)) };
    this.openSeal(messageId);
    return null;
  }

  // ---------- Messages that wait for a friend's sunrise ----------
  private laterList(user: string): Later[] {
    return this.db.all("SELECT * FROM later WHERE user_id = ? ORDER BY due", user).map(r => ({ id: r.id, chatId: r.chat_id, text: r.text, due: r.due }));
  }
  private pushLater(user: string) { this.push([user], { ev: "later", later: this.laterList(user) }); }
  private sendLater(user: string, d: Input) {
    this.limit(`send:${user}`, 40, 10);
    const chat = this.mustBeAbleToWrite(user, id(d.chatId)), messageId = id(d.id), other = this.memberIds(chat.id).find(u => u !== user);
    if (chat.kind !== "direct" || !other || other === BOT_ID) throw new UserError("Sunrise messages work between two friends.");
    if (this.db.get("SELECT 1 FROM later WHERE id = ? UNION SELECT 1 FROM messages WHERE id = ?", messageId, messageId)) return this.pushLater(user);
    if (this.laterList(user).length >= 20) throw new UserError("You already have 20 messages waiting for sunrise.");
    this.perDay(user, "send");
    const body = text(d.text, 4000, "Message"), place = this.placeOf(this.user(other));
    const due = place && nextSunrise(place, Date.now());
    if (!due) throw new UserError("There is no sunrise there in the next day.");
    this.db.run("INSERT INTO later (id, chat_id, user_id, text, due, created) VALUES (?, ?, ?, ?, ?, ?)", messageId, chat.id, user, body, due, Date.now());
    this.sockets.wakeAt(due);
    this.pushLater(user);
  }
  /** Send what is due, and return the time of the next one. */
  deliver(now = Date.now()): number | null {
    for (const row of this.db.all("SELECT * FROM later WHERE due <= ? ORDER BY due LIMIT 200", now)) {
      this.db.run("DELETE FROM later WHERE id = ?", row.id);
      try {
        this.mustBeAbleToWrite(row.user_id, row.chat_id);
        const message = this.db.tx(() => this.insertMessage(row.chat_id, row.user_id, row.id, "text", row.text, { meta: { sunrise: true } }));
        this.deliverTo(this.memberIds(row.chat_id), message);
      } catch (error) { if (!(error instanceof UserError)) console.error("sunrise message failed", error); } // no longer friends
      this.pushLater(row.user_id);
    }
    for (const row of this.db.all("SELECT message_id FROM seals WHERE at <= ? LIMIT 200", now)) this.openSeal(row.message_id);
    return this.db.get("SELECT MIN(due) AS due FROM (SELECT MIN(due) AS due FROM later UNION ALL SELECT MIN(at) FROM seals)")?.due ?? null;
  }

  private async answerAsBot(chatId: string, user: string) {
    const env = this.allowance(user, "bot", 1) && this.spend("ai", AI_PER_DAY, 5) ? this.env : { AI_OFF: "1" };
    this.push([user], { ev: "read", chatId, userId: BOT_ID, seq: this.db.get("SELECT last_seq FROM chats WHERE id = ?", chatId)!.last_seq });
    this.push([user], { ev: "typing", chatId, userId: BOT_ID });
    const history = this.db.all("SELECT user_id, kind, text FROM messages WHERE chat_id = ? AND deleted = 0 AND kind != 'system' ORDER BY seq DESC LIMIT 14", chatId)
      .reverse().map(m => ({ mine: m.user_id === BOT_ID, text: m.text || `[${m.kind}]` }));
    const reply = await botReply(env, this.user(user).name, history);
    if (!this.db.get("SELECT 1 FROM chats WHERE id = ?", chatId)) return; // the account was deleted meanwhile
    const message = this.db.tx(() => this.insertMessage(chatId, BOT_ID, crypto.randomUUID(), "text", reply));
    this.push([user], { ev: "message", message });
  }

  private history(user: string, d: Input): { messages: Message[]; more: boolean } {
    const chat = this.mustBeMember(user, id(d.chatId)), size = 40;
    const before = Number.isSafeInteger(d.before) ? Number(d.before) : Number.MAX_SAFE_INTEGER;
    const rows = this.db.all("SELECT * FROM messages WHERE chat_id = ? AND seq < ? AND seq > ? ORDER BY seq DESC LIMIT ?", chat.id, before, chat.since, size + 1);
    return { messages: rows.slice(0, size).reverse().map(r => this.messageView(r)), more: rows.length > size };
  }
  private ownMessage(user: string, messageId: string): Row {
    const row = this.db.get("SELECT * FROM messages WHERE id = ?", messageId);
    if (!row || row.user_id !== user || row.deleted || !["text", "photo", "voice", "pulse"].includes(row.kind)) throw new UserError("You can only change your own messages.", 403);
    return row;
  }
  private pushUpdate(messageId: string): void {
    const row = this.db.get("SELECT * FROM messages WHERE id = ?", messageId)!;
    // People who joined a group later must not receive messages from before they joined.
    const allowed = this.db.all("SELECT user_id FROM members WHERE chat_id = ? AND since < ?", row.chat_id, row.seq).map(r => r.user_id);
    this.push(allowed, { ev: "message_update", message: this.messageView(row) });
  }
  private edit(user: string, d: Input) {
    const row = this.ownMessage(user, id(d.messageId));
    this.mustBeAbleToWrite(user, row.chat_id);
    if (row.kind !== "text") throw new UserError("Only text messages can be edited.");
    if (this.sealed(row.meta && JSON.parse(row.meta))) throw new UserError("A sealed message cannot be changed. You can delete it.");
    this.db.run("UPDATE messages SET text = ?, edited = 1 WHERE id = ?", text(d.text, 4000, "Message"), row.id);
    this.db.run("DELETE FROM translations WHERE message_id = ?", row.id);
    this.translating.delete(row.id);
    this.translateFor(this.messageView({ ...row, text: this.db.get("SELECT text FROM messages WHERE id = ?", row.id)!.text }), this.memberIds(row.chat_id));
    this.pushUpdate(row.id);
  }
  private remove(user: string, messageId: string) {
    const row = this.ownMessage(user, messageId);
    this.mustBeMember(user, row.chat_id);
    this.db.tx(() => {
      this.db.run("UPDATE messages SET text = '', media = NULL, meta = NULL, deleted = 1 WHERE id = ?", row.id);
      for (const table of ["reactions", "translations", "seals"]) this.db.run(`DELETE FROM ${table} WHERE message_id = ?`, row.id);
      if (row.media) this.dropMedia("id = ?", row.media);
    });
    this.pushUpdate(row.id);
  }
  /** Passes one heartbeat on to a friend. It is never stored. */
  private pulse(user: string, d: Input) {
    const friend = id(d.userId), bpm = d.bpm === null ? null : Number(d.bpm), at = Number(d.at ?? 0);
    if (!this.areFriends(user, friend)) throw new UserError("You can only share this with friends.", 403);
    if ((bpm !== null && !(Number.isInteger(bpm) && bpm >= 35 && bpm <= 210)) || !Number.isFinite(at)) throw new UserError("That heartbeat is not valid.");
    this.limit(`pulse:${user}`, 130, 30);
    this.push([friend], { ev: "pulse", userId: user, bpm, at });
  }
  private react(user: string, d: Input) {
    const row = this.db.get("SELECT * FROM messages WHERE id = ? AND deleted = 0", id(d.messageId));
    if (!row) throw new UserError("That message is gone.", 404);
    const chat = this.mustBeAbleToWrite(user, row.chat_id);
    if (row.seq <= chat.since) throw new UserError("That message is gone.", 404);
    const current = this.db.get("SELECT emoji FROM reactions WHERE message_id = ? AND user_id = ?", row.id, user)?.emoji;
    if (!EMOJI.includes(String(d.emoji))) throw new UserError("That reaction is not available.");
    if (current === d.emoji) this.db.run("DELETE FROM reactions WHERE message_id = ? AND user_id = ?", row.id, user);
    else this.db.run("INSERT OR REPLACE INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", row.id, user, String(d.emoji));
    this.pushUpdate(row.id);
  }
  private read(user: string, d: Input) {
    const chat = this.mustBeMember(user, id(d.chatId));
    const seq = Math.min(chat.last_seq, Number.isSafeInteger(d.seq) ? Number(d.seq) : 0);
    if (seq <= chat.read_seq) return;
    this.db.run("UPDATE members SET read_seq = ? WHERE chat_id = ? AND user_id = ?", seq, chat.id, user);
    const told = this.memberIds(chat.id).filter(u => u === user || (chat.kind === "group" ? !this.blockedEitherWay(user, u) : this.areFriends(user, u)));
    this.push(told, { ev: "read", chatId: chat.id, userId: user, seq });
  }

  async suggest(user: string, d: Input) {
    this.limit(`suggest:${user}`, 12, 60, "That is a lot of suggestions. Wait a minute and try again.");
    const chat = this.mustBeMember(user, id(d.chatId));
    const tone: Tone = ["friendly", "funny", "caring", "formal"].includes(String(d.tone)) ? d.tone as Tone : "friendly";
    const env = this.allowance(user, "suggest", 1) && this.spend("ai", AI_PER_DAY, 5) ? this.env : { AI_OFF: "1" };
    const draft = String(d.draft ?? "").trim().slice(0, 1000);
    // Older versions of the app expect plain texts, so the labels travel beside them.
    const send = ({ suggestions, ai }: { suggestions: { label: string; text: string }[]; ai: boolean }) => ({ suggestions: suggestions.map(s => s.text), labels: suggestions.map(s => s.label), ai });
    if (draft) return send(await polish(env, draft, tone));
    const rows = this.db.all("SELECT m.user_id, m.kind, m.text, m.meta FROM messages m WHERE m.chat_id = ? AND m.seq > ? AND m.deleted = 0 AND m.kind != 'system' ORDER BY m.seq DESC LIMIT 12", chat.id, chat.since).filter(m => !this.sealed(m.meta && JSON.parse(m.meta)));
    // Names are replaced, and each message stays on one line so it cannot pretend to be written by someone else.
    const friends = [...new Set(rows.map(m => m.user_id).filter(u => u !== user))];
    const who = (person: string) => person === user ? "ME" : friends.length > 1 ? `FRIEND ${friends.indexOf(person) + 1}` : "FRIEND";
    const transcript = rows.reverse().map(m => `${who(m.user_id)}: ${m.text.slice(0, 500).replace(/\s+/g, " ") || `[${m.kind}]`}`).join("\n");
    const newest = rows.at(-1), last = newest && newest.user_id !== user ? String(newest.text).slice(0, 500) || "?" : "";
    const time = new Intl.DateTimeFormat("en", { weekday: "long", hour: "numeric", minute: "2-digit", timeZone: this.user(user).tz || "UTC" }).format(new Date());
    // With translation on, everyone writes in their own language, and the friend receives theirs.
    const own = rows.findLast(m => m.user_id === user && String(m.text).split(/\s+/).length > 2)?.text as string | undefined, mine = language(this.user(user).lang);
    const voice = !mine ? {} : own ? { lang: "the language and writing that ME uses in ME's own newest message, even when the others write in another language", like: own.slice(0, 300) } : { lang: mine.ask, like: "" };
    return send(await suggestReplies(env, { transcript, last, time, ...voice, own: this.db.all("SELECT text FROM messages WHERE chat_id = ? AND user_id = ? AND seq > ? AND deleted = 0 AND kind = 'text' ORDER BY seq DESC LIMIT 100", chat.id, user, chat.since).map(m => m.text).join("\n") }, tone));
  }

  // ---------- Photos and voice messages ----------
  upload(user: string, scope: Scope, data: Uint8Array): string {
    this.limit(`upload:${user}`, 40, 300, "You uploaded a lot at once. Wait a few minutes and try again.");
    if (!Object.hasOwn(MEDIA_LIMITS, scope)) throw new UserError("Something in this request is not valid.");
    if (data.length > MEDIA_LIMITS[scope]) throw new UserError("That file is too large.", 413);
    const type = sniff(data);
    if (!type || (scope !== "chat" && !type.startsWith("image/"))) throw new UserError("That file type is not supported. Use a JPEG, PNG or WebP photo.", 415);
    const used = this.db.get("SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE owner = ?", user)!.n;
    if (used + data.length > (this.user(user).guest ? GUEST_BYTES : USER_BYTES)) throw new UserError("Your storage is full. Delete some photos or voice messages first.", 413);
    const total = this.db.get("SELECT value FROM stats WHERE name = 'media'")?.value ?? 0;
    if (total + data.length > TOTAL_BYTES) throw new UserError("ChatPilot's free storage is full. Text messages still work.", 507);
    const media = crypto.randomUUID();
    this.db.tx(() => {
      this.db.run("INSERT INTO media (id, owner, scope, type, size, data, created) VALUES (?, ?, ?, ?, ?, ?, ?)", media, user, scope, type, data.length, data, Date.now());
      this.countBytes(data.length);
    });
    return media;
  }
  private countBytes(change: number) {
    this.db.run("INSERT INTO stats (name, value) VALUES ('media', ?) ON CONFLICT(name) DO UPDATE SET value = MAX(0, value + ?)", Math.max(0, change), change);
  }
  /** Attach an uploaded file to a chat, moment or profile. Each upload can be used once, by its owner. */
  private claimMedia(user: string, value: unknown, scope: Scope, ref: string, type: string): string {
    const row = this.db.get("SELECT id, type FROM media WHERE id = ? AND owner = ? AND scope = ? AND ref IS NULL", id(value), user, scope);
    if (!row || !row.type.startsWith(type)) throw new UserError("The upload was not found. Add the file again.");
    this.db.run("UPDATE media SET ref = ? WHERE id = ?", ref, row.id);
    return row.id;
  }
  private dropMedia(where: string, ...params: (string | number)[]) {
    const size = this.db.get(`SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE ${where}`, ...params)!.n;
    if (!size) return;
    this.db.run(`DELETE FROM media WHERE ${where}`, ...params);
    this.countBytes(-size);
  }
  media(user: string, mediaId: string): { type: string; data: Uint8Array } | null {
    const row = this.db.get("SELECT owner, scope, ref, type, data FROM media WHERE id = ?", id(mediaId));
    if (!row) return null;
    const allowed = row.owner === user || row.scope === "avatar"
      || (row.scope === "chat" && row.ref && this.db.get(
        "SELECT 1 FROM messages m JOIN members p ON p.chat_id = m.chat_id AND p.user_id = ? WHERE m.media = ? AND m.seq > p.since", user, mediaId))
      || (row.scope === "moment" && row.ref && this.areFriends(user, row.owner));
    return allowed ? { type: row.type, data: row.data } : null;
  }

  // ---------- Profile ----------
  private updateProfile(user: string, d: Input): Me {
    this.limit(`profile:${user}`, 30, 300);
    this.db.tx(() => {
      const set = (column: "name" | "bio" | "status" | "tz" | "avatar", value: string | null) => this.db.run(`UPDATE users SET ${column} = ? WHERE id = ?`, value, user);
      if (d.name !== undefined) set("name", displayName(d.name));
      if (d.bio !== undefined) set("bio", text(d.bio, 160, "About you", false));
      if (d.status !== undefined) set("status", text(d.status, 60, "Status", false));
      if (d.tz !== undefined) set("tz", timezone(d.tz));
      if (d.lang !== undefined) this.db.run("UPDATE users SET lang = ? WHERE id = ?", language(String(d.lang))?.code ?? "", user);
      if (d.place !== undefined) this.savePlace(user, this.readPlace(d.place));
      if (d.avatar !== undefined) {
        const media = d.avatar === null ? null : this.claimMedia(user, d.avatar, "avatar", user, "image/");
        this.dropMedia("owner = ? AND scope = 'avatar' AND ref IS NOT NULL AND id != ?", user, media ?? "");
        set("avatar", media);
      }
    });
    this.push([user, ...this.contacts(user)], { ev: "user", user: this.view(this.user(user)) });
    return this.me(user);
  }
  private async changePassword(user: string, d: Input, session: string) {
    this.limit(`password:${user}`, 8, 900, "Too many attempts. Wait 15 minutes and try again.");
    this.beforeHashing();
    if (!await checkPassword(String(d.current ?? "").slice(0, 200), this.user(user).pass)) throw new UserError("Your current password is not right.", 401);
    const pass = await hashPassword(this.newPassword(d.password));
    if (!this.db.get("SELECT 1 FROM sessions WHERE token = ?", session)) throw new UserError("You are logged out. Log in again.", 401);
    this.db.run("UPDATE users SET pass = ? WHERE id = ?", pass, user);
    for (const { token } of this.db.all("SELECT token FROM sessions WHERE user_id = ? AND token != ?", user, session)) this.logout(token);
  }
  /** Turn a guest into a normal account, keeping its chats. */
  private async claim(user: string, d: Input): Promise<Me> {
    if (!this.user(user).guest) throw new UserError("This account already has a password.");
    const username = text(d.username, 20, "Username").toLowerCase();
    if (!USERNAME.test(username) || username.startsWith("guest_")) throw new UserError("A username needs 3 to 20 letters, numbers or underscores.");
    this.limit(`password:${user}`, 8, 900, "Too many attempts. Wait 15 minutes and try again.");
    const name = displayName(d.name), password = this.newPassword(d.password);
    if (this.db.get("SELECT 1 FROM users WHERE username = ? AND id != ?", username, user)) throw new UserError("That username is taken. Try another one.", 409);
    this.beforeHashing();
    const pass = await hashPassword(password);
    if (!this.user(user).guest) throw new UserError("This account already has a password.");
    if (this.db.get("SELECT 1 FROM users WHERE username = ? AND id != ?", username, user)) throw new UserError("That username is taken. Try another one.", 409);
    this.db.run("UPDATE users SET username = ?, name = ?, pass = ?, guest = 0 WHERE id = ?", username, name, pass, user);
    this.push(this.contacts(user), { ev: "user", user: this.view(this.user(user)) });
    this.push([user], { ev: "me", me: this.me(user) });
    return this.me(user);
  }
  private async deleteAccount(user: string, d: Input) {
    this.limit(`password:${user}`, 8, 900, "Too many attempts. Wait 15 minutes and try again.");
    const row = this.user(user);
    this.beforeHashing();
    if (!row.guest && !await checkPassword(String(d.password ?? "").slice(0, 200), row.pass)) throw new UserError("That password is not right.", 401);
    this.erase(user);
  }
  private erase(user: string) {
    this.finder.drop(user);
    this.talks.leave(user);
    this.arcade.leave(user);
    const contacts = [...this.contacts(user)];
    const chats = this.db.all("SELECT c.id, c.kind, c.owner FROM members m JOIN chats c ON c.id = m.chat_id WHERE m.user_id = ?", user);
    for (const chat of chats) {
      const rest = this.memberIds(chat.id).filter(u => u !== user);
      if (chat.kind === "direct" || !rest.length) {
        this.dropChat(chat.id);
        this.push(rest, { ev: "chat_removed", chatId: chat.id });
      } else {
        this.announce(chat.id, user, "left the group");
        if (chat.owner === user) this.db.run("UPDATE chats SET owner = ? WHERE id = ?", rest[0], chat.id);
        this.db.run("UPDATE messages SET text = '', media = NULL, meta = NULL, deleted = 1 WHERE chat_id = ? AND user_id = ? AND kind != 'system'", chat.id, user);
        this.push(rest, { ev: "erased", chatId: chat.id, userId: user });
      }
    }
    // Groups this person left earlier still hold their messages.
    for (const { chat_id } of this.db.all("SELECT chat_id FROM left_groups WHERE user_id = ?", user)) {
      this.db.run("UPDATE messages SET text = '', media = NULL, meta = NULL, deleted = 1 WHERE chat_id = ? AND user_id = ? AND kind != 'system'", chat_id, user);
      this.push(this.memberIds(chat_id), { ev: "erased", chatId: chat_id, userId: user });
    }
    this.db.tx(() => {
      this.dropMedia("owner = ?", user);
      for (const table of ["likes", "comments"]) {
        this.db.run(`DELETE FROM ${table} WHERE user_id = ? OR moment_id IN (SELECT id FROM moments WHERE user_id = ?)`, user, user);
      }
      for (const table of ["moments", "members", "reactions", "sessions", "left_groups", "places", "homes", "home_shares", "later", "devices", "session_devices", "pushes", "wins"]) this.db.run(`DELETE FROM ${table} WHERE user_id = ?`, user);
      this.db.run("DELETE FROM home_shares WHERE friend_id = ?", user);
      for (const table of ["translations", "seals"]) this.db.run(`DELETE FROM ${table} WHERE message_id IN (SELECT id FROM messages WHERE deleted = 1 AND user_id = ?)`, user);
      for (const friend of this.friendIds(user)) this.db.run("DELETE FROM friends WHERE a = ? AND b = ?", friend, user);
      this.db.run("DELETE FROM friends WHERE a = ?", user);
      this.db.run("DELETE FROM requests WHERE from_id = ? OR to_id = ?", user, user);
      this.db.run("DELETE FROM blocks WHERE user_id = ? OR blocked_id = ?", user, user);
      this.db.run("DELETE FROM users WHERE id = ?", user);
    });
    this.pushPeople(...contacts);
    for (const { id: chatId, kind } of chats) if (kind === "group" && this.db.get("SELECT 1 FROM chats WHERE id = ?", chatId)) this.pushChat(chatId);
    this.later(new Promise<void>(done => setTimeout(() => { this.sockets.close(user); done(); }, 300)));
  }

  // ---------- Moments ----------
  private momentAudience(owner: string) { return [owner, ...this.friendIds(owner)]; }
  private visibleMoment(user: string, momentId: string): Row {
    const row = this.db.get("SELECT * FROM moments WHERE id = ?", momentId);
    if (!row || (row.user_id !== user && !this.areFriends(user, row.user_id))) throw new UserError("That moment is gone.", 404);
    return row;
  }
  private moments(user: string, d: Input): { moments: Moment[]; more: boolean } {
    this.limit(`moments:${user}`, 40, 60);
    const before = Number.isSafeInteger(d.before) ? Number(d.before) : Number.MAX_SAFE_INTEGER, size = 15;
    const only = d.userId ? id(d.userId) : null;
    const rows = this.db.all(
      `SELECT * FROM moments WHERE created < ? AND (user_id = ? OR user_id IN (SELECT b FROM friends WHERE a = ?)) ${only ? "AND user_id = ?" : ""} ORDER BY created DESC LIMIT ?`,
      before, user, user, ...(only ? [only] : []), size + 1);
    const known = new Set([user, ...this.friendIds(user)]);
    return { moments: rows.slice(0, size).map(row => this.momentView(row, user, known)), more: rows.length > size };
  }
  private momentView(row: Row, user: string, known = new Set([user, ...this.friendIds(user)])): Moment {
      // Likes and comments are shown only from people this viewer is friends with, as in a private feed.
      const visible = (person: string) => row.user_id === user || person === row.user_id || known.has(person);
      return {
        id: row.id, user: this.view(this.user(row.user_id)), text: row.text, photos: JSON.parse(row.photos), at: row.created,
        likes: this.db.all("SELECT user_id FROM likes WHERE moment_id = ?", row.id).map(r => r.user_id).filter(visible),
        comments: this.db.all("SELECT c.id AS comment_id, c.text, c.created AS at, u.* FROM comments c JOIN users u ON u.id = c.user_id WHERE c.moment_id = ? ORDER BY c.created LIMIT 100", row.id)
          .filter(r => visible(r.id)).map(r => ({ id: r.comment_id, text: r.text, at: r.at, user: this.view(r, known.has(r.id)) })),
      };
  }
  private postMoment(user: string, d: Input) {
    this.limit(`moment:${user}`, 20, 3600, "You posted many moments. Try again in an hour.");
    const photos = Array.isArray(d.photos) ? d.photos.slice(0, 4) : [];
    const body = text(d.text, 1000, "Moment", photos.length === 0), moment = crypto.randomUUID();
    this.db.tx(() => {
      const saved = photos.map(photo => this.claimMedia(user, photo, "moment", moment, "image/"));
      this.db.run("INSERT INTO moments (id, user_id, text, photos, created) VALUES (?, ?, ?, ?, ?)", moment, user, body, JSON.stringify(saved),
        Math.max(Date.now(), (this.db.get("SELECT MAX(created) AS at FROM moments")?.at ?? 0) + 1)); // never the same time twice, so paging misses none
    });
    this.push(this.momentAudience(user), { ev: "moments" });
  }
  private deleteMoment(user: string, momentId: string) {
    const row = this.visibleMoment(user, momentId);
    if (row.user_id !== user) throw new UserError("You can only delete your own moments.", 403);
    this.db.tx(() => {
      this.dropMedia("scope = 'moment' AND ref = ?", momentId);
      for (const table of ["likes", "comments"]) this.db.run(`DELETE FROM ${table} WHERE moment_id = ?`, momentId);
      this.db.run("DELETE FROM moments WHERE id = ?", momentId);
    });
    this.push(this.momentAudience(user), { ev: "moments", momentId });
  }
  private like(user: string, d: Input) {
    const row = this.visibleMoment(user, id(d.momentId));
    if (d.on === true) this.db.run("INSERT OR IGNORE INTO likes (moment_id, user_id) VALUES (?, ?)", row.id, user);
    else this.db.run("DELETE FROM likes WHERE moment_id = ? AND user_id = ?", row.id, user);
    this.push(this.momentAudience(row.user_id), { ev: "moments", momentId: row.id });
  }
  private comment(user: string, d: Input) {
    this.limit(`comment:${user}`, 30, 60);
    const row = this.visibleMoment(user, id(d.momentId));
    this.db.run("INSERT INTO comments (id, moment_id, user_id, text, created) VALUES (?, ?, ?, ?, ?)", crypto.randomUUID(), row.id, user, text(d.text, 500, "Comment"), Date.now());
    this.push(this.momentAudience(row.user_id), { ev: "moments", momentId: row.id });
  }
  private deleteComment(user: string, commentId: string) {
    const row = this.db.get("SELECT c.user_id, c.moment_id, m.user_id AS owner FROM comments c JOIN moments m ON m.id = c.moment_id WHERE c.id = ?", commentId);
    if (!row || (row.user_id !== user && row.owner !== user)) throw new UserError("You can only delete your own comments.", 403);
    this.db.run("DELETE FROM comments WHERE id = ?", commentId);
    this.push(this.momentAudience(row.owner), { ev: "moments", momentId: row.moment_id });
  }

  // ---------- Calls ----------
  // Sound and video travel directly between the two browsers. The server only passes on who is calling
  // and the connection details each browser needs.
  private callStart(user: string, d: Input): { reachable: boolean; answer?: string } {
    this.limit(`call:${user}`, 20, 300, "You started many calls. Wait a few minutes and try again.");
    const chat = this.mustBeAbleToWrite(user, id(d.chatId)), callId = id(d.callId);
    const callee = this.memberIds(chat.id).find(u => u !== user);
    if (chat.kind !== "direct" || !callee || callee === BOT_ID) throw new UserError("Calls work between two friends.");
    this.endRinging(user, 60_000);
    // Both friends pressed call at the same moment, so this person simply answers the call that came first.
    const crossing = this.db.get("SELECT id FROM calls WHERE caller = ? AND callee = ? AND state = 'ringing' ORDER BY created LIMIT 1", callee, user);
    if (crossing) return { reachable: true, answer: crossing.id };
    if (this.db.get("SELECT 1 FROM calls WHERE id = ?", callId)) throw new UserError("Something in this request is not valid.");
    this.db.run("INSERT INTO calls (id, chat_id, caller, callee, video, state, created) VALUES (?, ?, ?, ?, ?, 'ringing', ?)", callId, chat.id, user, callee, d.video === true ? 1 : 0, Date.now());
    this.push([callee], { ev: "call", type: "ring", callId, chatId: chat.id, from: this.view(this.user(user)), video: d.video === true });
    this.alert(callee, true);
    return { reachable: this.sockets.count(callee) > 0 };
  }
  inCall(user: string): boolean {
    return !!this.talks.of(user) || !!this.db.get("SELECT 1 FROM calls WHERE caller = ? OR callee = ?", user, user);
  }
  /** End calls that nobody answered, for example because the caller's connection was lost. */
  private endRinging(user: string, olderThan: number) {
    for (const call of this.db.all("SELECT * FROM calls WHERE (caller = ? OR (callee = ? AND ? > 0)) AND state = 'ringing' AND created <= ?", user, user, olderThan, Date.now() - olderThan)) {
      this.push([call.caller, call.callee], { ev: "call", type: "end", callId: call.id });
      this.endCall(call, "missed");
    }
  }
  /** End any call between two people who are no longer friends. */
  private dropCalls(a: string, b: string) {
    for (const call of this.db.all("SELECT id FROM calls WHERE (caller = ? AND callee = ?) OR (caller = ? AND callee = ?)", a, b, b, a)) {
      this.db.run("DELETE FROM calls WHERE id = ?", call.id);
      this.push([a, b], { ev: "call", type: "end", callId: call.id });
    }
  }
  private callUpdate(user: string, d: Input) {
    const call = this.db.get("SELECT * FROM calls WHERE id = ? AND (caller = ? OR callee = ?)", id(d.callId), user, user);
    if (!call) throw new UserError("That call has ended.", 404);
    const other = user === call.caller ? call.callee : call.caller;
    if (d.type === "signal") {
      if (JSON.stringify(d.data ?? null).length > 60_000) throw new UserError("Something in this request is not valid.");
      this.push([other], { ev: "call", type: "signal", callId: call.id, data: d.data });
    } else if (d.type === "accept" && user === call.callee) {
      if (call.state !== "ringing") throw new UserError("That call has ended.", 404);
      this.db.run("UPDATE calls SET state = 'active', answered = ? WHERE id = ?", Date.now(), call.id);
      this.push([other], { ev: "call", type: "accept", callId: call.id });
      this.push([user], { ev: "call", type: "taken", callId: call.id }); // stop ringing on the person's other devices
    } else if (d.type === "busy" && user === call.callee) {
      this.push([other], { ev: "call", type: "busy", callId: call.id });
      this.endCall(call, "missed");
    } else if (d.type === "end") {
      const declined = call.state === "ringing" && user === call.callee;
      this.push([other], { ev: "call", type: declined ? "decline" : "end", callId: call.id });
      this.push([user], { ev: "call", type: "end", callId: call.id });
      this.endCall(call, call.state === "active" ? "answered" : declined ? "declined" : "missed");
    }
  }
  private endCall(call: Row, result: "answered" | "missed" | "declined") {
    const seconds = call.answered ? Math.round((Date.now() - call.answered) / 1000) : 0;
    const message = this.db.tx(() => {
      this.db.run("DELETE FROM calls WHERE id = ?", call.id);
      return this.insertMessage(call.chat_id, call.caller, crypto.randomUUID(), "call", "", { meta: { video: !!call.video, result, seconds } });
    });
    this.push(this.memberIds(call.chat_id), { ev: "message", message });
  }

  // ---------- Housekeeping, every few hours ----------
  clean(now = Date.now()) {
    this.db.run("DELETE FROM sessions WHERE expires < ?", now);
    for (const table of ["session_devices", "pushes"]) this.db.run(`DELETE FROM ${table} WHERE session NOT IN (SELECT token FROM sessions)`);
    this.finder.clean(now);
    this.talks.clean();
    this.arcade.clean(now);
    this.db.run("DELETE FROM calls WHERE created < ?", now - DAY / 2);
    this.db.run("DELETE FROM daily WHERE day < ?", Math.floor(now / DAY));
    this.dropMedia("ref IS NULL AND created < ?", now - DAY);
    for (const guest of this.db.all("SELECT id FROM users WHERE guest = 1 AND last_seen < ? LIMIT 100", now - 2 * DAY)) {
      if (this.sockets.count(guest.id) === 0) this.erase(guest.id);
    }
  }
}
