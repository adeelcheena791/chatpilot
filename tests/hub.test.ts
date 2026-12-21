import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { genderOf, parseSuggestions } from "../src/server/ai.ts";
import { network } from "../src/server/hub.ts";
import { checked } from "../src/server/translate.ts";
import { magneticTurn } from "../src/server/world.ts";
import { closest, needsTranslation } from "../src/shared/languages.ts";
import { start } from "../src/server/node.ts";
import { bothAwake } from "../src/client/lib.ts";
import { asksForMoney, callCode, looksLike } from "../src/shared/safety.ts";
import { bearing, distance, exact, follow, heightOf, moonAt, moonLight, nextSunrise, sameMoon, sunHeight, turnBetween } from "../src/shared/sky.ts";
import type { Push, Sync } from "../src/shared/types.ts";

let app: Awaited<ReturnType<typeof start>>, base: string;
const open = async (env: object = { AI_OFF: "1" }) => { app = await start(0, ":memory:", env as Record<string, string>); base = `http://localhost:${app.port}`; };
/** A new server with unused limits, because the tests sign in faster than real visitors may. */
const restart = (env?: object) => { app.stop(); return open(env); };
const CITY = { name: "Zhengzhou", region: "Henan, China", lat: 34.75778, lon: 113.64861 };
before(() => open());
after(() => app.stop());

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const post = (path: string, body: unknown, cookie = "", origin = base) => fetch(`${base}/api/${path}`, {
  method: "POST", headers: { Origin: origin, Cookie: cookie }, body: body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body),
});

class Person {
  username: string; cookie = ""; ws!: WebSocket; id = ""; events: Push[] = [];
  private n = 0; private waiting = new Map<number, (r: any) => void>();
  constructor(username: string) { this.username = username; }
  static async join(username: string, more: object = {}) {
    const p = new Person(username);
    const response = await post("register", { username, name: username.toUpperCase(), password: "long enough", tz: "Asia/Shanghai", place: CITY, ...more });
    assert.equal(response.status, 200, await response.clone().text());
    p.cookie = response.headers.get("set-cookie")!.split(";")[0];
    await p.connect();
    p.id = (await p.ask<Sync>("sync")).me.id;
    return p;
  }
  async connect() {
    this.ws = new WebSocket(`${base.replace("http", "ws")}/api/socket`, { headers: { Cookie: this.cookie, Origin: base } });
    this.ws.on("message", raw => {
      const data = JSON.parse(raw.toString());
      if ("n" in data) this.waiting.get(data.n)?.(data); else this.events.push(data);
    });
    await new Promise((ok, no) => { this.ws.on("open", ok); this.ws.on("error", no); });
  }
  raw(op: string, data: unknown = {}): Promise<{ ok: boolean; data: any; error: string }> {
    const n = ++this.n;
    return new Promise(done => { this.waiting.set(n, done); this.ws.send(JSON.stringify({ n, op, data })); });
  }
  async ask<T = any>(op: string, data: unknown = {}): Promise<T> {
    const reply = await this.raw(op, data);
    assert.ok(reply.ok, `${op}: ${reply.error}`);
    return reply.data;
  }
  async refused(op: string, data: unknown, pattern: RegExp) {
    const reply = await this.raw(op, data);
    assert.equal(reply.ok, false, `${op} should have been refused`);
    assert.match(reply.error, pattern);
  }
  async event(match: (e: any) => boolean) {
    for (let i = 0; i < 100; i++) {
      const found = this.events.find(match);
      if (found) return found as any;
      await new Promise(r => setTimeout(r, 10));
    }
    assert.fail("event did not arrive");
  }
}
async function friends(a: Person, b: Person): Promise<string> {
  await a.ask("request", { username: b.username });
  await b.ask("respond", { userId: a.id, accept: true });
  return (await a.ask("open", { userId: b.id })).id;
}
const say = (chatId: string, text: string, extra = {}) => ({ id: crypto.randomUUID(), chatId, text, ...extra });

test("accounts: register, login, wrong password, duplicate name, other sites", async () => {
  const p = await Person.join("acc_one");
  assert.equal((await post("register", { username: "ACC_one", name: "x", password: "long enough", place: CITY })).status, 409);
  assert.equal((await post("login", { username: "acc_one", password: "wrong password" })).status, 401);
  assert.equal((await post("login", { username: "nobody_here", password: "wrong password" })).status, 401);
  assert.equal((await post("login", { username: "acc_one", password: "long enough" })).status, 200);
  assert.equal((await post("login", { username: "acc_one", password: "long enough" }, "", "https://evil.example")).status, 403);
  assert.equal((await post("register", { username: "acc_two", name: "x", password: "short" })).status, 400);
  await post("logout", {}, p.cookie);
  assert.deepEqual(await (await fetch(`${base}/api/session`, { headers: { Cookie: p.cookie } })).json(), { loggedIn: false });
});

test("friends must accept before chatting, and messages are stored", async () => {
  const [a, b, c] = await Promise.all(["fr_a", "fr_b", "fr_c"].map(name => Person.join(name)));
  await a.ask("request", { username: "@FR_B" });
  await a.refused("respond", { userId: b.id, accept: true }, /no longer there/);
  await a.refused("open", { userId: b.id }, /only message friends/);
  await b.ask("respond", { userId: a.id, accept: true });
  const chat = (await a.ask("open", { userId: b.id })).id;
  const message = say(chat, "  hello <b>there</b> ");
  await a.ask("send", message);
  await a.ask("send", message); // a resend after a lost connection
  assert.equal((await b.event(e => e.ev === "message" && e.message.chatId === chat)).message.text, "hello <b>there</b>");
  assert.equal((await b.ask("messages", { chatId: chat })).messages.length, 1);
  await c.refused("messages", { chatId: chat }, /not in this chat/);
  await c.refused("send", say(chat, "hi"), /not in this chat/);
});

test("an offline friend receives messages later, with read receipts", async () => {
  const a = await Person.join("off_a"), b = await Person.join("off_b"), chat = await friends(a, b);
  b.ws.close();
  await a.event(e => e.ev === "presence" && e.userId === b.id && !e.online);
  await a.ask("send", say(chat, "read this later"));
  await b.connect();
  const found = (await b.ask<Sync>("sync")).chats.find(c => c.id === chat)!;
  assert.equal(found.last!.text, "read this later");
  await b.ask("read", { chatId: chat, seq: found.lastSeq });
  await a.event(e => e.ev === "read" && e.userId === b.id && e.seq === found.lastSeq);
});

test("only the author can edit or delete; reactions toggle", async () => {
  const a = await Person.join("ed_a"), b = await Person.join("ed_b"), chat = await friends(a, b);
  const { id } = await a.ask("send", say(chat, "first"));
  await b.refused("edit", { messageId: id, text: "hacked" }, /your own/);
  await b.refused("delete", { messageId: id }, /your own/);
  await a.ask("edit", { messageId: id, text: "second" });
  await b.ask("react", { messageId: id, emoji: "👍" });
  let [m] = (await b.ask("messages", { chatId: chat })).messages;
  assert.deepEqual([m.text, m.edited, m.reactions], ["second", true, { "👍": [b.id] }]);
  await a.ask("delete", { messageId: id });
  [m] = (await b.ask("messages", { chatId: chat })).messages;
  assert.deepEqual([m.text, m.deleted, m.reactions], ["", true, {}]);
});

test("photos are private to the chat and fake files are refused", async () => {
  const a = await Person.join("ph_a"), b = await Person.join("ph_b"), c = await Person.join("ph_c"), chat = await friends(a, b);
  const get = (p: Person, id: string) => fetch(`${base}/api/media/${id}`, { headers: { Cookie: p.cookie } });
  assert.equal((await post("upload?scope=chat", new TextEncoder().encode("<script>alert(1)</script>"), a.cookie)).status, 415);
  assert.equal((await post("upload?scope=chat", PNG)).status, 401);
  const { id } = await (await post("upload?scope=chat", PNG, a.cookie)).json() as { id: string };
  assert.equal((await get(b, id)).status, 404);
  await b.refused("send", say(chat, "", { kind: "photo", media: id }), /upload was not found/);
  const sent = await a.ask("send", say(chat, "", { kind: "photo", media: id, meta: { w: 10, h: 20 } }));
  const seen = await get(b, id);
  assert.equal(seen.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await seen.arrayBuffer()), PNG);
  assert.equal((await get(c, id)).status, 404);
  await a.ask("delete", { messageId: sent.id });
  assert.equal((await get(b, id)).status, 404);
});

test("moments are visible to friends only", async () => {
  const a = await Person.join("mo_a"), b = await Person.join("mo_b"), c = await Person.join("mo_c");
  await friends(a, b);
  await friends(a, c);
  await a.ask("moment", { text: "sunrise" });
  const [moment] = (await b.ask("moments")).moments;
  await b.ask("like", { momentId: moment.id, on: true });
  await b.ask("comment", { momentId: moment.id, text: "nice" });
  assert.equal((await a.ask("moments")).moments[0].comments.length, 1);
  assert.equal((await c.ask("moments")).moments[0].comments.length, 0); // c does not know b
  await b.refused("moment_delete", { momentId: moment.id }, /your own/);
  await a.ask("unfriend", { userId: b.id });
  assert.equal((await b.ask("moments")).moments.length, 0);
  await b.refused("like", { momentId: moment.id, on: true }, /gone/);
});

test("blocking stops messages, requests and presence", async () => {
  const a = await Person.join("bl_a"), b = await Person.join("bl_b"), chat = await friends(a, b);
  await b.ask("block", { userId: a.id });
  await a.refused("send", say(chat, "hello?"), /only message friends/);
  await a.refused("request", { username: "bl_b" }, /Nobody/);
  const seen = (await a.ask<Sync>("sync")).chats.find(c => c.id === chat)!.members.find(m => m.user.id === b.id)!.user;
  assert.deepEqual([seen.online, seen.lastSeen], [false, 0]);
});

test("groups: only friends can be added and new members do not see old messages", async () => {
  const a = await Person.join("gr_a"), b = await Person.join("gr_b"), c = await Person.join("gr_c");
  await friends(a, b);
  await a.refused("group", { name: "Trip", members: [b.id, c.id] }, /your friends/);
  const { id: chatId } = await a.ask("group", { name: "Trip", members: [b.id] });
  await b.ask("send", say(chatId, "old secret"));
  await friends(a, c);
  await a.ask("group_add", { chatId, members: [c.id] });
  const seen = (await c.ask("messages", { chatId })).messages;
  assert.ok(seen.length === 1 && seen[0].kind === "system");
  await a.ask("group_leave", { chatId });
  assert.notEqual((await b.ask<Sync>("sync")).chats.find(x => x.id === chatId)!.owner, a.id);
});

test("calls ring, connect and leave a record", async () => {
  const a = await Person.join("ca_a"), b = await Person.join("ca_b"), c = await Person.join("ca_c"), chat = await friends(a, b);
  const callId = crypto.randomUUID();
  assert.deepEqual(await a.ask("call_start", { chatId: chat, callId, video: true }), { reachable: true });
  assert.equal((await b.event(e => e.type === "ring")).from.id, a.id);
  await c.refused("call", { callId, type: "signal", data: {} }, /ended/);
  await b.ask("call", { callId, type: "accept" });
  await a.event(e => e.type === "accept");
  await a.ask("call", { callId, type: "signal", data: { sdp: "x" } });
  assert.deepEqual((await b.event(e => e.type === "signal")).data, { sdp: "x" });
  await b.ask("call", { callId, type: "end" });
  await a.event(e => e.type === "end");
  assert.equal((await a.event(e => e.ev === "message" && e.message.kind === "call")).message.meta.result, "answered");
});

test("chat keeps working when the AI is down", async () => {
  const a = await Person.join("ai_a"), b = await Person.join("ai_b"), chat = await friends(a, b);
  const reply = await (await post("suggest", { chatId: chat, tone: "formal" }, a.cookie)).json() as { ai: boolean; suggestions: string[] };
  assert.equal(reply.ai, false);
  assert.equal(reply.suggestions.length, 3);
  const pilot = (await a.ask<Sync>("sync")).chats.find(c => c.members.some(m => m.user.bot))!;
  await a.ask("send", say(pilot.id, "hello"));
  await a.event(e => e.ev === "message" && e.message.chatId === pilot.id && e.message.from === "pilot");
});

test("guests can claim an account, and deleting an account removes its data", async () => {
  const response = await post("guest", { tz: "Not/AZone" }), g = new Person("claimed");
  g.cookie = response.headers.get("set-cookie")!.split(";")[0];
  await g.connect();
  g.id = (await g.ask("claim", { username: "claimed", name: "Claimed", password: "long enough" })).id;
  const a = await Person.join("de_a"), chat = await friends(a, g);
  await a.refused("leave", { password: "nope" }, /not right/);
  await a.ask("leave", { password: "long enough" });
  assert.ok(!(await g.ask<Sync>("sync")).chats.some(c => c.id === chat));
  assert.equal((await post("login", { username: "de_a", password: "long enough" })).status, 401);
});

test("cleaning removes old guests but keeps real accounts", async () => {
  await post("guest", {});
  const keep = await Person.join("keeper");
  assert.equal((await keep.ask("search", { query: "guest" })).length, 1);
  app.hub.clean(Date.now() + 3 * 86_400_000);
  assert.equal((await keep.ask("search", { query: "guest" })).length, 0);
  assert.equal((await post("login", { username: "acc_one", password: "long enough" })).status, 200);
});

test("model output is checked before it is used", () => {
  assert.deepEqual(parseSuggestions('Sure:\n["a","b","c","d"]').map(s => s.text), ["a", "b", "c"]);
  const list = (...texts: string[]) => JSON.stringify(texts.map(text => ({ label: "Say yes", text })));
  // Says the same twice, has a gap, or is in another writing: all of these are left out.
  assert.deepEqual(parseSuggestions(list("Yes, I will come on Saturday.", "Yes, I will come Saturday!", "What time do we meet?", "Ask [name] about it"), "Are you coming on Saturday?").map(s => s.text), ["Yes, I will come on Saturday.", "What time do we meet?"]);
  assert.equal(parseSuggestions(list("我要吃炒饭", "我要吃面条", "你们点了什么？"), "你想吃什么？").length, 3);
  assert.deepEqual(["main bhej doonga", "main kar sakti hoon", "میں آ رہا ہوں", "kal milte hain", "I have a huge yoga mat"].map(genderOf), ["masculine", "feminine", "masculine", "", ""]);
  assert.throws(() => parseSuggestions(list("Yes, gladly.", "What time?", "بالکل"), "你明天来吗？"));
  assert.equal(parseSuggestions(list("ME: \"Sure, why not\"", "When?"), "")[0].text, "Sure, why not");
  assert.throws(() => parseSuggestions("I cannot help"));
  assert.throws(() => parseSuggestions('["only one"]'));
});

test("people who join a group later never receive older messages", async () => {
  const a = await Person.join("nm_a"), b = await Person.join("nm_b"), c = await Person.join("nm_c");
  await friends(a, b);
  await friends(a, c);
  const { id: chatId } = await a.ask("group", { name: "Trip", members: [b.id] });
  const { id: media } = await (await post("upload?scope=chat", PNG, b.cookie)).json() as { id: string };
  const old = await b.ask("send", say(chatId, "old secret", { kind: "photo", media }));
  await a.ask("group_add", { chatId, members: [c.id] });
  await a.ask("react", { messageId: old.id, emoji: "👍" });
  await b.event(e => e.ev === "message_update");
  await c.ask("sync");
  assert.ok(!c.events.some(e => e.ev === "message_update"));
  assert.equal((await fetch(`${base}/api/media/${media}`, { headers: { Cookie: c.cookie } })).status, 404);
  assert.equal((await fetch(`${base}/api/media/${media}`, { headers: { Cookie: a.cookie } })).status, 200);
});

test("a blocked person cannot reach the other person in any way", async () => {
  const a = await Person.join("bb_a"), b = await Person.join("bb_b"), chat = await friends(a, b), callId = crypto.randomUUID();
  const mine = await b.ask("send", say(chat, "hello")), theirs = await a.ask("send", say(chat, "hi"));
  await b.ask("call_start", { chatId: chat, callId, video: false });
  await a.ask("block", { userId: b.id });
  await b.event(e => e.type === "end");
  a.events.length = b.events.length = 0;
  await b.refused("edit", { messageId: mine.id, text: "new abuse" }, /only message friends/);
  await b.refused("react", { messageId: theirs.id, emoji: "👍" }, /only message friends/);
  await b.refused("typing", { chatId: chat }, /only message friends/);
  await b.refused("call", { callId, type: "signal", data: {} }, /ended/);
  await a.ask("read", { chatId: chat, seq: 99 });
  await b.ask("sync");
  assert.deepEqual([a.events.filter(e => e.ev !== "read"), b.events], [[], []]);
});

test("changing the password stops other devices, even ones that ignore the goodbye", async () => {
  await restart();
  const a = await Person.join("pw_a"), other = new Person("pw_a");
  other.cookie = (await post("login", { username: "pw_a", password: "long enough" })).headers.get("set-cookie")!.split(";")[0];
  const { session } = (await app.hub.session(other.cookie.split("=")[1]))!;
  await a.ask("password", { current: "long enough", password: "even longer" });
  assert.match((await app.hub.receive(a.id, session, JSON.stringify({ n: 1, op: "sync" })))!, /logged out/);
  assert.equal((await post("login", { username: "pw_a", password: "long enough" })).status, 401);
});

test("limits: guests, floods and IPv6 neighbours", async () => {
  await restart();
  assert.equal(network("2001:db8:1:2::9"), network("2001:db8:1:2:aaaa::1"));
  assert.notEqual(network("2001:db8:1:2::9"), network("2001:db8:1:3::9"));
  assert.equal(network("203.0.113.7"), "203.0.113.7");
  const attempts = await Promise.all(Array.from({ length: 60 }, (_, i) => post("login", { username: `nobody_${i % 20}`, password: "wrong password" })));
  assert.ok(attempts.some(r => r.status === 429), "password checks are limited");
  await restart();
  const a = await Person.join("fl_a");
  const closed = new Promise<number>(done => a.ws.on("close", done));
  for (let i = 0; i < 700; i++) a.ws.send("not json");
  assert.equal(await closed, 1008);
  assert.equal((await fetch(`${base}/api/ice`, { headers: { Cookie: a.cookie } })).status, 403);
});

test("two friends who call each other at the same moment share one call", async () => {
  await restart();
  const a = await Person.join("gl_a"), b = await Person.join("gl_b"), chat = await friends(a, b), first = crypto.randomUUID();
  await a.ask("call_start", { chatId: chat, callId: first, video: false });
  assert.deepEqual(await b.ask("call_start", { chatId: chat, callId: crypto.randomUUID(), video: false }), { reachable: true, answer: first });
  await b.ask("call", { callId: first, type: "accept" });
  await a.event(e => e.ev === "call" && e.type === "accept");
});

test("search finds names in any alphabet and treats symbols as text", async () => {
  const a = await Person.join("se_a");
  assert.equal((await a.ask("search", { query: "SE_A" })).length, 0); // never yourself
  await Person.join("se_b");
  assert.equal((await a.ask("search", { query: "SE_B" })).length, 1);
  assert.equal((await a.ask("search", { query: "%" })).length, 0);
  assert.deepEqual(await a.ask("search", { query: "\u4e2d".repeat(40) }), []);
});

test("ringing stops when the caller's connection is lost", async () => {
  const a = await Person.join("lo_a"), b = await Person.join("lo_b"), chat = await friends(a, b);
  await a.ask("call_start", { chatId: chat, callId: crypto.randomUUID(), video: false });
  a.ws.terminate();
  await new Promise(done => setTimeout(done, 8500));
  assert.ok(b.events.some(e => e.ev === "call" && e.type === "end"));
  assert.ok(b.events.some(e => e.ev === "message" && e.message.meta?.result === "missed"));
});

test("sky maths: distance, direction and sunrise match known values", () => {
  const karachi = { lat: 24.86, lon: 67.01 }, shanghai = { lat: 31.23, lon: 121.47 }, london = { lat: 51.5, lon: 0 };
  assert.ok(Math.abs(distance(karachi, shanghai) / 1000 - 5280) < 60, String(distance(karachi, shanghai)));
  assert.ok(Math.abs(bearing({ lat: 0, lon: 0 }, { lat: 0, lon: 10 }) - 90) < 0.1);
  assert.equal(turnBetween(350, 10), 20);
  // Published sunrise in London on 21 June 2026 is 04:43 in local summer time, so 03:43 UTC.
  const rise = nextSunrise(london, Date.UTC(2026, 5, 21, 0))!;
  assert.ok(Math.abs(rise - Date.UTC(2026, 5, 21, 3, 43)) < 3 * 60_000, new Date(rise).toISOString());
  assert.equal(nextSunrise({ lat: 85, lon: 0 }, Date.UTC(2026, 11, 21)), null);
  assert.ok(sunHeight(shanghai, Date.UTC(2026, 11, 19, 4)) > 30 && sunHeight(shanghai, Date.UTC(2026, 11, 19, 16)) < -50);
});

test("money requests are noticed and normal talk is not", () => {
  for (const line of ["Please send me money, it's urgent", "can you transfer 5000 rs to my bank account", "I need $200 today", "bhai paisay bhejo jaldi", "yaar 5000 rupay udhar chahiye",
    "jazzcash pe bhej do", "buy me a gift card", "share the OTP you got", "借我点钱", "能转我500吗", "مجھے پیسے بھیج دو"]) assert.ok(asksForMoney(line), line);
  for (const line of ["I sent the money yesterday, thanks", "How are you?", "paise mil gaye shukriya", "Did you get the money?", "never send money to strangers", "I need more time", "send me the photos", "give me 5 minutes",
    "Pay attention in class", "see you at 1500", "转发给我看看"]) assert.ok(!asksForMoney(line), line);
  assert.equal(looksLike("Ahmed Khan"), looksLike("\u0410hm\u0435d  KHAN"));
  assert.notEqual(looksLike("Ahmed"), looksLike("Ahmad"));
});

test("finding a friend: nothing is shared before a yes, and nothing is kept after", async () => {
  await restart();
  const a = await Person.join("fi_a"), b = await Person.join("fi_b"), c = await Person.join("fi_c");
  await a.refused("find_start", { userId: b.id }, /only find friends/);
  await friends(a, b);
  await friends(a, c);
  const find = await a.ask("find_start", { userId: b.id });
  assert.equal(find.live, false);
  await a.refused("find_move", { findId: find.id, lat: 1, lon: 1, acc: 5 }, /has ended/);
  await a.refused("find_accept", { findId: find.id, minutes: 15 }, /friend has to accept/);
  await c.refused("find_accept", { findId: find.id, minutes: 15 }, /has ended/);
  await c.refused("find_start", { userId: a.id }, /busy/);
  assert.equal((await b.event(e => e.ev === "find" && e.type === "state")).find.peer.id, a.id);
  await b.ask("find_stop", { findId: find.id });
  assert.equal((await a.event(e => e.ev === "find" && e.type === "end")).why, "declined");

  const second = await a.ask("find_start", { userId: b.id });
  const live = await b.ask("find_accept", { findId: second.id, minutes: 15 });
  assert.ok(live.live && live.expires - Date.now() <= 15 * 60_000);
  await a.ask("find_move", { findId: second.id, lat: 34.8171234, lon: 113.5351234, acc: 8 });
  assert.equal((await b.event(e => e.ev === "find" && e.type === "spot")).lat, 34.8171234);
  await c.refused("find_move", { findId: second.id, lat: 1, lon: 1, acc: 5 }, /has ended/);
  assert.ok(!c.events.some(e => e.ev === "find"));
  const db = (app.hub as any).db, dump = () => JSON.stringify(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t: any) => db.all(`SELECT * FROM ${t.name}`)));
  assert.ok(!dump().includes("34.817"), "a live position was written to the database");
  await b.ask("find_move", { findId: second.id, lat: 34.8172, lon: 113.5352, acc: 200 });
  assert.ok(!b.events.some(e => e.ev === "find" && e.type === "end" && e.why === "arrived"), "a poor signal must not count as arriving");
  await b.ask("find_move", { findId: second.id, lat: 34.8171500, lon: 113.5351500, acc: 8 });
  await a.event(e => e.ev === "find" && e.type === "end" && e.why === "arrived");
  assert.equal(db.all("SELECT * FROM finds").length, 0);
  assert.ok(!dump().includes("34.817"));
  await a.refused("find_move", { findId: second.id, lat: 1, lon: 1, acc: 5 }, /has ended/);

  const third = await a.ask("find_start", { userId: b.id });
  await b.ask("find_accept", { findId: third.id, minutes: 60 });
  db.run("UPDATE finds SET expires = ? WHERE id = ?", Date.now() - 1, third.id);
  await a.refused("find_move", { findId: third.id, lat: 1, lon: 1, acc: 5 }, /has ended/);
  await b.event(e => e.ev === "find" && e.type === "end" && e.why === "expired");
  const fourth = await a.ask("find_start", { userId: b.id });
  await b.ask("find_accept", { findId: fourth.id, minutes: 15 });
  await b.ask("block", { userId: a.id });
  await a.event(e => e.ev === "find" && e.type === "end" && e.id === fourth.id);
  await a.refused("find_start", { userId: b.id }, /only find friends/);
});

test("the beam locks only when both friends point at each other", async () => {
  const a = await Person.join("be_a"), b = await Person.join("be_b");
  await friends(a, b);
  const here = { name: "Lahore", lat: 31.5, lon: 74.3 }, there = { name: "Zhengzhou", lat: 34.8, lon: 113.6 };
  await a.ask("profile", { place: here });
  await b.ask("profile", { place: there });
  assert.equal((await a.ask<Sync>("sync")).friends.find(f => f.id === b.id)!.place!.name, "Zhengzhou");
  const to = bearing(here, there), back = bearing(there, here);
  await a.ask("aim", { userId: b.id, heading: to });
  await b.event(e => e.ev === "beam" && e.on);
  await b.ask("aim", { userId: a.id, heading: back + 60 });
  assert.ok(!a.events.some(e => e.ev === "beam_lock"));
  await b.ask("aim", { userId: a.id, heading: back - 10 });
  await a.event(e => e.ev === "beam_lock");
  await b.event(e => e.ev === "beam_lock");
});

test("a login on a new device tells friends once", async () => {
  const a = await Person.join("de_a"), b = await Person.join("de_b"), chat = await friends(a, b);
  await a.ask("sync", { device: "laptop-1" });
  const login = (device?: string) => post("login", { username: "de_a", password: "long enough", device });
  const notices = async () => (await b.ask("messages", { chatId: chat })).messages.filter((m: any) => m.kind === "system").length;
  assert.equal((await login("phone-1")).status, 200);
  assert.equal(await notices(), 1);
  const seen = (await b.ask<Sync>("sync")).chats.find(c => c.id === chat)!;
  assert.equal(seen.members.find(m => m.user.id === b.id)!.read, seen.lastSeq);
  await login("phone-1");
  assert.equal(await notices(), 1);
  await login();
  assert.equal(await notices(), 2);
  const devices = await a.ask("devices");
  assert.ok(devices.length >= 3);
  const phone = devices.find((d: any) => !d.here);
  assert.equal((await a.ask("device_remove", { device: phone.id })).some((d: any) => d.id === phone.id), false);
});

test("a sunrise message waits, can be cancelled, and arrives once", async () => {
  await restart();
  const a = await Person.join("su_a"), b = await Person.join("su_b"), chat = await friends(a, b);
  await a.ask("later", { chatId: chat, id: "sun-1", text: "Good morning!" });
  await a.ask("later", { chatId: chat, id: "sun-1", text: "Good morning!" });
  await a.ask("later", { chatId: chat, id: "sun-2", text: "Cancel me" });
  let waiting = (await a.ask<Sync>("sync")).later;
  assert.equal(waiting.length, 2);
  assert.ok(waiting[0].due > Date.now() && waiting[0].due < Date.now() + 36 * 3_600_000);
  assert.equal((await b.ask<Sync>("sync")).later.length, 0);
  await a.ask("later_cancel", { id: "sun-2" });
  await b.ask("send", say(chat, "unread for a"));
  app.hub.deliver(waiting[0].due + 1000);
  app.hub.deliver(waiting[0].due + 1000);
  const got = (await b.ask("messages", { chatId: chat })).messages;
  assert.deepEqual(got.map((m: any) => m.text), ["unread for a", "Good morning!"]);
  assert.equal(got[1].meta.sunrise, true);
  const mine = (await a.ask<Sync>("sync")).chats.find(c => c.id === chat)!;
  assert.ok(mine.members.find(m => m.user.id === a.id)!.read < mine.lastSeq, "the friend's message must stay unread");
});

test("a woken device learns what is new, and only real push services are accepted", async () => {
  const a = await Person.join("pu_a"), b = await Person.join("pu_b"), chat = await friends(a, b);
  await a.refused("push_on", { endpoint: "https://example.com/x" }, /not supported/);
  await a.refused("push_on", { endpoint: "https://fcm.googleapis.com.evil.com/x" }, /not supported/);
  await a.ask("push_on", { endpoint: "https://fcm.googleapis.com/fcm/send/test" });
  assert.equal(Buffer.from(await a.ask("push_key"), "base64url").length, 65);
  await a.ask("push_off");
  await b.ask("send", say(chat, "wake up"));
  const alert = await (await fetch(`${base}/api/alerts`, { headers: { Cookie: a.cookie } })).json() as any;
  assert.deepEqual(alert, { title: "PU_B", body: "wake up", to: `/c/${chat}` });
  assert.equal((await fetch(`${base}/api/alerts`)).status, 401);
});

test("route following, call codes and call times", async () => {
  // 1 km east, then 1 km north.
  const line = [[0, 0], [0, 0.009], [0.009, 0.009]], at = follow({ lat: 0.0001, lon: 0.0045 }, line);
  assert.ok(Math.abs(at.off - 11) < 1 && Math.abs(at.left - 1501) < 5 && Math.abs(at.ahead.lat) < 1e-6 && at.ahead.lon > 0.0045, JSON.stringify(at));
  const corner = follow({ lat: 0, lon: 0.0089 }, line);
  assert.ok(corner.ahead.lat > 0.0001, "near a corner the arrow must turn with the path");
  assert.equal(await callCode("x", ["AA:BB", "cc:dd"]), await callCode("x", ["CC:DD", "aa:bb"]));
  assert.notEqual(await callCode("x", ["AA:BB", "cc:dd"]), await callCode("x", ["AA:BB", "cc:de"]));
  const now = Date.UTC(2026, 11, 19, 16, 10), { start, end } = bothAwake("Asia/Shanghai", "Asia/Karachi", now); // 00:10 in Shanghai
  assert.equal(new Date(start).toISOString(), "2026-12-20T03:00:00.000Z");
  assert.equal(new Date(end).toISOString(), "2026-12-20T14:00:00.000Z");
  for (let a = -11; a <= 12; a++) for (let hour = 0; hour < 24; hour++) assert.ok(bothAwake("UTC", `Etc/GMT${a > 0 ? "-" : "+"}${Math.abs(a)}`, Date.UTC(2026, 0, 1, hour)));
});

// ---------- City, address and weather ----------
test("joining needs a city, and an address stays private until it is shared", async () => {
  await restart();
  const bare = await post("register", { username: "no_city", name: "N", password: "long enough", tz: "Asia/Shanghai" });
  assert.equal(bare.status, 400);
  assert.match(await bare.text(), /city/);
  const home = { address: "1 Secret Road, Lahore", lat: 31.5204, lon: 74.3587 };
  const a = await Person.join("ho_a", { home, lang: "ur", place: { name: "Lahore", region: "Punjab, Pakistan", lat: 31.558, lon: 74.35071 } }), b = await Person.join("ho_b", { lang: "zh" }), c = await Person.join("ho_c");
  await friends(a, b);
  const me = (await a.ask<Sync>("sync")).me;
  assert.deepEqual([me.place?.name, me.lang, me.home, me.homeFor], ["Lahore", "ur", home, []]);
  assert.ok(Math.abs(me.north - 2.2) < 0.5);
  assert.ok(!JSON.stringify(await b.ask("sync")).includes("Secret"));

  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => String(url).startsWith(base) ? real(url, init) : new Response("down", { status: 500 })) as typeof fetch; // weather is down
  try {
    const cities = await (await post("places", { kind: "city", query: "lahore" })).json() as { name: string }[];
    assert.equal(cities[0].name, "Lahore"); // joining still works when both city services are down
    const here = await (await post("places", { lat: 31.588, lon: 74.3107 })).json() as any;
    assert.deepEqual([here.city.name, here.address.lat], ["Lahore", 31.588]);
    const before = await b.ask("look", { userId: a.id });
    assert.deepEqual([before.theirs.kind, before.weather], ["city", [null, null]]);
    await a.ask("home_share", { userId: b.id, on: true });
    const shared = await b.ask("look", { userId: a.id });
    assert.deepEqual([shared.theirs.kind, shared.theirs.lat, shared.theirs.name], ["home", home.lat, "Lahore"]);
    await c.refused("look", { userId: a.id }, /only do this with friends/);
    await a.refused("home_share", { userId: c.id, on: true }, /only share this with friends/);
    // A new address needs a new yes.
    await a.ask("home", { home: { ...home, address: "2 New Road", lat: 31.6 } });
    assert.equal((await b.ask("look", { userId: a.id })).theirs.kind, "city");
    await a.ask("home_share", { userId: b.id, on: true });
    await a.ask("unfriend", { userId: b.id });
    await friends(a, b);
    assert.equal((await b.ask("look", { userId: a.id })).theirs.kind, "city");
    await a.ask("home", { home: null });
    assert.equal((await a.ask<Sync>("sync")).me.home, null);
  } finally { globalThis.fetch = real; }
});

test("weather is loaded once for friends in the same place", async () => {
  await restart();
  const a = await Person.join("we_a"), b = await Person.join("we_b"), real = globalThis.fetch;
  await friends(a, b);
  let calls = 0;
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith(base)) return real(url, init);
    calls++;
    return Response.json(String(url).includes("air-quality") ? { current: { us_aqi: 42 } } : { current: { temperature_2m: 21.4, apparent_temperature: 20, relative_humidity_2m: 40, weather_code: 3, wind_speed_10m: 9 }, daily: { temperature_2m_max: [25], temperature_2m_min: [12], precipitation_probability_max: [10] } });
  }) as typeof fetch;
  try {
    const found = await a.ask("look", { userId: b.id }), skies = await b.ask("skies");
    assert.deepEqual([found.weather[1].temp, found.weather[1].air, found.weather[0].high], [21.4, 42, 25]);
    assert.deepEqual(Object.keys(skies).sort(), [a.id, b.id].sort());
    assert.equal(calls, 3); // the forecast, the air and the airports
  } finally { globalThis.fetch = real; }
});

test("exact distance, compass correction and the moon", () => {
  const flinders = { lat: -(37 + 57 / 60 + 3.7203 / 3600), lon: 144 + 25 / 60 + 29.5244 / 3600 }, buninyong = { lat: -(37 + 39 / 60 + 10.1561 / 3600), lon: 143 + 55 / 60 + 35.3839 / 3600 };
  const line = exact(flinders, buninyong); // the published example for this method
  assert.ok(Math.abs(line.metres - 54_972.271) < 0.01 && Math.abs(line.way - 306.86816) < 0.0001);
  assert.equal(exact(flinders, flinders).metres, 0);
  assert.ok(Math.abs(exact({ lat: 0, lon: 0 }, { lat: 0.2, lon: 179.9 }).metres - 19_990_000) < 60_000);
  assert.ok(Math.abs(magneticTurn({ lat: 40.7, lon: -74 }) + 12.5) < 1);
  assert.ok(moonLight(Date.parse("2025-03-14T06:55Z")) > 0.99 && moonLight(Date.parse("2025-03-29T10:58Z")) < 0.01);
  const lahore = { lat: 31.5, lon: 74.3 }, zhengzhou = { lat: 34.8, lon: 113.6 }, together = sameMoon(lahore, zhengzhou, Date.parse("2026-12-19T06:00Z"))!;
  for (const place of [lahore, zhengzhou]) assert.ok(heightOf(moonAt(together.start), place) > 5 && sunHeight(place, together.start) < -3);
});

// ---------- Translation ----------
test("which messages need a translation", () => {
  const cases: [string, string, string, boolean][] = [["hello", "en", "zh", true], ["你好", "en", "zh", false], ["ok bro", "ur", "ur", false], ["yaar kal milte", "ur", "en", true], ["😀 12", "ur", "zh", false], ["https://a.com/b", "en", "zh", false], ["你好", "en", "en", true], ["hello", "en", "", false]];
  for (const [text, from, to, wanted] of cases) assert.equal(needsTranslation(text, from, to), wanted, `${text} ${from} ${to}`);
  assert.deepEqual([closest(["zh-HK"]), closest(["xx", "ur-PK"]), closest(["zh-CN"])], ["zh-TW", "ur", "zh"]);
});
test("a translation that lost something is refused", () => {
  assert.equal(checked("明天10:30见 https://a.com/x", "see you at 10:30 https://a.com/x", "zh"), "明天10:30见 https://a.com/x");
  assert.equal(checked("کل ۱۰:۳۰ بجے", "kal 10:30 bajay", "ur"), "کل ۱۰:۳۰ بجے");
  assert.equal(checked("12000元", "12,000 yuan", "zh"), "12000元");
  for (const [answer, text] of [["明天见", "see you at 10:30"], ["看这个", "look https://a.com"], ["你好", "hi @sara_1"], ["I am fine thanks", "main theek hoon yaar shukriya"], ["", "hi"], ["好".repeat(200), "ok"]]) assert.throws(() => checked(answer, text, "zh"), /refused/, text);
});
/** Stands in for the AI: it answers with a fixed Chinese or English sentence and keeps what it was asked. */
function fakeAi(answer: (text: string, system: string) => string = (text, system) => system.includes("into English") ? `english ${text.match(/\d+/g)?.join(" ") ?? ""}` : `中文 ${text.match(/\d+/g)?.join(" ") ?? ""}`) {
  const asked: string[] = [];
  return { asked, AI: { run: async (_: string, input: any) => {
    if (input.audio) return { text: "kal milte hain" };
    const user = input.messages.at(-1).content;
    asked.push(user);
    return { choices: [{ message: { content: answer(user.split("MESSAGE TO TRANSLATE\n")[1], input.messages[0].content) } }] };
  } } };
}
test("friends read messages in their own language", async () => {
  const ai = fakeAi();
  await restart({ AI: ai.AI });
  const a = await Person.join("tr_a", { lang: "en" }), b = await Person.join("tr_b", { lang: "zh" }), chatId = await friends(a, b);
  const sent = await a.ask("send", say(chatId, "see you at 10"));
  assert.deepEqual((await b.event(e => e.ev === "message" && e.message.id === sent.id)).message.waiting, ["zh"]);
  const done = (await b.event(e => e.ev === "message_update" && e.message.tr?.zh)).message;
  assert.deepEqual([done.text, done.tr.zh, done.waiting], ["see you at 10", "中文 10", undefined]);
  // The answer uses the earlier message to understand it, and a friend's own language is left alone.
  await b.ask("send", say(chatId, "好的"));
  assert.ok((await a.event(e => e.ev === "message_update" && e.message.tr?.en)).message.tr.en.startsWith("english"));
  assert.match(ai.asked.at(-1)!, /FRIEND: see you at 10/);
  const count = ai.asked.length;
  await a.ask("send", say(chatId, "😀"));
  await a.ask("send", say(chatId, "你好"));
  assert.equal(ai.asked.length, count);

  await a.ask("edit", { messageId: sent.id, text: "see you at 11" });
  await b.event(e => e.ev === "message_update" && e.message.tr?.zh === "中文 11");
  assert.deepEqual(await a.ask("preview", { chatId, text: "at 12" }), { text: "中文 12", back: "english 12" });
  await a.ask("delete", { messageId: sent.id });
  assert.equal(app.hub["db"].get("SELECT COUNT(*) AS n FROM translations WHERE message_id = ?", sent.id)!.n, 0);

  const bot = (await a.ask<Sync>("sync")).chats.find(c => c.members.some(m => m.user.bot))!, before = ai.asked.filter(t => t.includes("MESSAGE TO")).length;
  await a.ask("send", say(bot.id, "hello pilot"));
  assert.equal(ai.asked.filter(t => t.includes("MESSAGE TO")).length, before);
});
test("a bad translation is never shown, and can be asked for again", async () => {
  let good = false;
  await restart({ AI: fakeAi(() => good ? "10点见" : "再见").AI });
  const a = await Person.join("tb_a", { lang: "en" }), b = await Person.join("tb_b", { lang: "zh" }), c = await Person.join("tb_c", { lang: "zh" }), chatId = await friends(a, b);
  const sent = await a.ask("send", say(chatId, "see you at 10"));
  const update = (await b.event(e => e.ev === "message_update" && e.message.id === sent.id)).message;
  assert.deepEqual([update.tr, update.waiting, update.text], [undefined, undefined, "see you at 10"]);
  good = true;
  await c.refused("translate", { messageId: sent.id }, /./);
  await b.ask("translate", { messageId: sent.id });
  assert.equal((await b.event(e => e.ev === "message_update" && e.message.tr?.zh)).message.tr.zh, "10点见");
});
test("voice messages become text", async () => {
  await restart({ AI: fakeAi().AI });
  const a = await Person.join("vo_a", { lang: "ur" }), b = await Person.join("vo_b", { lang: "zh" }), chatId = await friends(a, b);
  const upload = await post("upload?scope=chat", Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]), a.cookie), { id } = await upload.json() as { id: string };
  const sent = await a.ask("send", { id: crypto.randomUUID(), chatId, kind: "voice", media: id, meta: { seconds: 3 } });
  await b.ask("hear", { messageId: sent.id });
  const heard = (await b.event(e => e.ev === "message_update" && e.message.tr?.zh)).message;
  assert.equal(heard.tr.said, "kal milte hain");
  const text = await a.ask("send", say(chatId, "x"));
  await b.refused("hear", { messageId: text.id }, /Only voice/);
});

// ---------- Sealed messages ----------
test("sealed messages stay closed until their time", async () => {
  await restart();
  const a = await Person.join("se_a"), b = await Person.join("se_b"), chatId = await friends(a, b), at = Date.now() + 60_000;
  await a.refused("send", say(chatId, "x", { seal: { at: Date.now() - 1 } }), /future/);
  const sent = await a.ask("send", say(chatId, "happy birthday", { seal: { at } }));
  assert.deepEqual([sent.text, sent.meta.seal.at], ["", at]);
  for (const p of [a, b]) assert.ok(!JSON.stringify([p.events, await p.ask("sync"), await p.ask("messages", { chatId })]).includes("happy birthday"));
  await a.refused("edit", { messageId: sent.id, text: "y" }, /cannot be changed/);
  await b.refused("translate", { messageId: sent.id }, /gone/);
  await b.refused("unseal", { messageId: sent.id, lat: 1, lon: 1, acc: 5 }, /already open or gone/);
  assert.equal(app.hub.deliver(at - 1000), at);
  app.hub.deliver(at);
  const opened = (await b.event(e => e.ev === "message_update" && e.message.id === sent.id)).message;
  assert.deepEqual([opened.text, opened.meta.opened], ["happy birthday", true]);
});
test("a message sealed at a place opens only there, and never shows where it is", async () => {
  await restart();
  const a = await Person.join("sp_a"), b = await Person.join("sp_b"), c = await Person.join("sp_c"), chatId = await friends(a, b), spot = { lat: 31.5881, lon: 74.3107 };
  const sent = await a.ask("send", say(chatId, "look up", { seal: { hint: "The big gate", ...spot } }));
  assert.ok(!JSON.stringify([b.events, await b.ask("messages", { chatId })]).includes("74.31"));
  await c.refused("unseal", { messageId: sent.id, ...spot, acc: 5 }, /./);
  await a.refused("unseal", { messageId: sent.id, ...spot, acc: 5 }, /Only your friend/);
  await b.refused("unseal", { messageId: sent.id, ...spot, acc: 900 }, /not exact enough/);
  const far = await b.ask("unseal", { messageId: sent.id, lat: spot.lat - 0.01, lon: spot.lon, acc: 10 });
  assert.equal(far.way, "north");
  assert.ok(Math.abs(far.metres - 1110) < 10);
  assert.equal(await b.ask("unseal", { messageId: sent.id, lat: spot.lat + 0.0002, lon: spot.lon, acc: 10 }), null);
  assert.equal((await b.event(e => e.ev === "message_update" && e.message.text === "look up")).message.meta.opened, true);
});

test("game rooms: invite, join by code, computer players, secrets, leaving and the table of wins", async () => {
  await restart();
  const [ana, ben] = [await Person.join("gana"), await Person.join("gben")], chat = await friends(ana, ben), stranger = await Person.join("gstranger");
  const room = await ana.ask("game_open", { game: "ludo", chatId: chat });
  assert.match(room.code, /^[A-Z]{5}$/);
  const invitation = (await ben.event(e => e.ev === "message" && e.message.kind === "game")).message;
  assert.deepEqual(invitation.meta, { game: "ludo", code: room.code });
  await ana.refused("game_start", {}, /Invite someone/);
  await stranger.refused("game_join", { code: "ABC" }, /five letters/);
  await stranger.refused("game_join", { code: "ZZZZZ" }, /No game has this code/);
  await stranger.refused("game_move", { move: { type: "roll" } }, /over/);
  // The code may be typed in small letters, and people who are not friends see no city or status.
  const joined = await ben.ask("game_join", { code: room.code.toLowerCase() });
  assert.equal(joined.people.length, 2);
  const guest = await stranger.ask("game_join", { code: room.code });
  assert.equal(guest.people[0].user.place, null);
  await ben.refused("game_start", {}, /Only the person/);
  await ana.ask("game_set", { bot: true, teams: true });
  await ana.refused("game_set", { bot: true }, /Every place/);
  await ana.ask("game_start");
  let state = (await ana.ask("game_get"));
  assert.deepEqual(state.seats.map((s: any) => s.kind), ["human", "human", "human", "bot"]);
  assert.ok(state.state.due > state.now);
  const everyone = [ana, ben, stranger], turn = state.state.turn;
  if (turn < 3) {
    await everyone[(turn + 1) % 3].refused("game_move", { move: { type: "roll" } }, /not your turn/);
    await everyone[turn].ask("game_move", { move: { type: "roll" } });
    await ben.event(e => e.ev === "game_state" && e.state.rolled === 1);
  }
  // Someone leaves in the middle, and the computer plays on for them.
  await stranger.ask("game_leave");
  await stranger.event(e => e.ev === "game_gone");
  state = await ana.ask("game_get");
  assert.deepEqual([state.seats[2].kind, state.people.length], ["left", 3]);
  assert.equal((await ben.ask<Sync>("sync")).room, room.code);

  // Open City: the first one at the golden star gets it, and nobody can claim impossible riches.
  await ana.refused("game_set", { game: "city" }, /running/);
  await ana.ask("game_leave");
  assert.equal((await ben.ask("game_get")).host, ben.id);
  await ana.refused("game_open", { game: "four" }, /not here/); // removed from the app
  const second = await ana.ask("game_open", { game: "city" });
  await ben.ask("game_join", { code: second.code });
  await ana.refused("game_set", { bot: true }, /no computer players/);
  await ana.ask("game_start");
  const { state: town } = await ana.ask("game_get");
  await ben.ask("game_live", { data: { city: [1, 0, 2, 0, 5, 0, -1] } });
  assert.deepEqual((await ana.event(e => e.ev === "game_live")).data.city.slice(0, 3), [1, 0, 2]);
  await ana.ask("game_move", { move: { star: 0 } });
  await ben.ask("game_move", { move: { star: 0 } }); // a moment too late
  await ben.ask("game_move", { move: { coins: 40 } });
  await ben.refused("game_move", { move: { coins: 90_000 } }, /not possible/);
  const { state: later } = await ben.ask("game_get");
  assert.deepEqual([later.stars, later.coins, later.star.n, later.star.spot !== town.star.spot], [[1, 0], [0, 40], 1, true]);

  // A race to the end, with the same people, counts for the table of wins.
  await ana.ask("game_leave");
  const track = await ana.ask("game_open", { game: "race" }), players = [ana, ben], real = Date.now;
  await ben.ask("game_join", { code: track.code });
  await ana.ask("game_start");
  try {
    Date.now = () => real() + 90_000;
    await ana.ask("game_move", { move: { time: 61_000 } });
    await ben.ask("game_move", { move: { time: 60_000 } });
  } finally { Date.now = real; }
  const { state: end } = await ben.ask("game_get");
  assert.deepEqual(end.over.winners, [1]);
  const scores = await ana.ask("game_scores");
  assert.deepEqual(scores.map((s: any) => [s.user.id, s.played, s.won]), [[players[1].id, 1, 1], [players[0].id, 1, 0]]);
  await ana.refused("game_move", { move: { time: 1 } }, /over/);

  // The quiz works without any outside service, and nobody receives the right answer early.
  await ben.ask("game_leave");
  const third = await ana.ask("game_open", { game: "quiz" });
  await ana.ask("game_set", { topic: "words" });
  await ana.ask("game_start");
  const quiz = await ana.ask("game_get");
  assert.deepEqual([quiz.code, quiz.state.of, quiz.state.a.length, quiz.state.right], [third.code, 7, 4, null]);
  await ana.ask("game_move", { move: { choice: 0 } });
  const { right } = (await ana.event(e => e.ev === "game_state" && e.state.phase === "show" && e.state.topic)).state;
  assert.ok([0, 1, 2, 3].includes(right));
  // The last person leaves, so the room is gone.
  await ana.ask("game_leave");
  await ben.refused("game_join", { code: third.code }, /No game/);
});

test("group calls: only members, signals reach one phone, and leaving is seen by everyone", async () => {
  await restart();
  const [ana, ben, cem, out] = [await Person.join("tana"), await Person.join("tben"), await Person.join("tcem"), await Person.join("tout")];
  for (const p of [ben, cem]) await friends(ana, p);
  const direct = (await ana.ask("open", { userId: ben.id })).id, group = (await ana.ask("group", { name: "Trip", userIds: [ben.id, cem.id], members: [ben.id, cem.id] })).id;
  await out.refused("talk_join", { id: group, key: "k-out" }, /not in this chat/);
  await ana.refused("talk_join", { id: direct, key: "k-ana" }, /groups/);
  assert.equal((await fetch(`${base}/api/ice`, { headers: { Cookie: ana.cookie } })).status, 403);
  await ana.ask("talk_join", { id: group, key: "k-ana" });
  assert.equal((await fetch(`${base}/api/ice`, { headers: { Cookie: ana.cookie } })).status, 200);
  await ben.event(e => e.ev === "talk" && e.type === "ring" && e.id === group);
  await ben.event(e => e.ev === "message" && e.message.text === "started a group call");
  const there = await ben.ask("talk_join", { id: group, key: "k-ben", video: true });
  assert.deepEqual(there.people.map((p: any) => [p.user.id, p.video]), [[ana.id, false], [ben.id, true]]);
  await ana.ask("talk_signal", { to: ben.id, key: "k-ana", toKey: "k-ben", data: { hello: 1 } });
  assert.equal((await ben.event(e => e.ev === "talk" && e.type === "signal")).data.hello, 1);
  assert.equal(cem.events.some((e: any) => e.type === "signal"), false);
  await ana.refused("talk_signal", { to: cem.id, key: "k-ana", toKey: "x", data: {} }, /left the call/);
  assert.equal((await cem.ask<Sync>("sync")).talks[0].people.length, 2);
  await ana.ask("group_leave", { chatId: group });
  await cem.event(e => e.ev === "talk" && e.type === "state" && e.talk.people.length === 1);
  // A game room has its own call for the people inside.
  const room = await ana.ask("game_open", { game: "ludo" });
  await ben.refused("talk_join", { id: `play-${room.code}`, key: "k2" }, /over/);
  await ben.ask("game_join", { code: room.code });
  await ben.ask("talk_join", { id: `play-${room.code}`, key: "k2" });
  await cem.event(e => e.ev === "talk" && e.type === "state" && e.talk.people.length === 0);
  await ben.ask("game_leave");
  await ana.event(e => e.ev === "talk" && e.type === "state" && e.talk.id === `play-${room.code}` && e.talk.people.length === 0);
});
test("heartbeat: live beats reach only the friend, and a recorded one is a message with sensible values", async () => {
  await restart();
  const [ana, ben, out] = [await Person.join("hana"), await Person.join("hben"), await Person.join("hout")];
  await friends(ana, ben);
  const chat = (await ana.ask("open", { userId: ben.id })).id;
  await ana.ask("pulse", { userId: ben.id, bpm: 72, at: 1234 });
  const live = await ben.event(e => e.ev === "pulse");
  assert.deepEqual([live.userId, live.bpm, live.at], [ana.id, 72, 1234]);
  await ana.ask("pulse", { userId: ben.id, bpm: null });
  await ben.event(e => e.ev === "pulse" && e.bpm === null);
  await out.refused("pulse", { userId: ben.id, bpm: 72, at: 1 }, /friends/);
  for (const bpm of [5, 900, 72.5, "x"]) await ana.refused("pulse", { userId: ben.id, bpm, at: 1 }, /not valid/);
  const gaps = [830, 845, 820];
  const sent = await ana.ask("send", { id: crypto.randomUUID(), chatId: chat, kind: "pulse", text: "", meta: { bpm: 72, gaps, extra: "no" } });
  assert.deepEqual(sent.meta, { bpm: 72, gaps });
  await ben.event(e => e.ev === "message" && e.message.kind === "pulse" && e.message.meta.gaps.length === 3);
  for (const meta of [null, { bpm: 72 }, { bpm: 72, gaps: [] }, { bpm: 72, gaps: [5] }, { bpm: 72, gaps: Array(25).fill(800) }]) await ana.refused("send", { id: crypto.randomUUID(), chatId: chat, kind: "pulse", text: "", meta }, /not valid/);
  await ana.ask("delete", { messageId: sent.id });
});
