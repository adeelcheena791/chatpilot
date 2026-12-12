import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { parseSuggestions } from "../src/server/ai.ts";
import { network } from "../src/server/hub.ts";
import { start } from "../src/server/node.ts";
import type { Push, Sync } from "../src/shared/types.ts";

let app: Awaited<ReturnType<typeof start>>, base: string;
const open = async () => { app = await start(0, ":memory:", { AI_OFF: "1" }); base = `http://localhost:${app.port}`; };
/** A new server with unused limits, because the tests sign in faster than real visitors may. */
const restart = () => { app.stop(); return open(); };
before(open);
after(() => app.stop());

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const post = (path: string, body: unknown, cookie = "", origin = base) => fetch(`${base}/api/${path}`, {
  method: "POST", headers: { Origin: origin, Cookie: cookie }, body: body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body),
});

class Person {
  username: string; cookie = ""; ws!: WebSocket; id = ""; events: Push[] = [];
  private n = 0; private waiting = new Map<number, (r: any) => void>();
  constructor(username: string) { this.username = username; }
  static async join(username: string) {
    const p = new Person(username);
    const response = await post("register", { username, name: username.toUpperCase(), password: "long enough", tz: "Asia/Shanghai" });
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
  assert.equal((await post("register", { username: "ACC_one", name: "x", password: "long enough" })).status, 409);
  assert.equal((await post("login", { username: "acc_one", password: "wrong password" })).status, 401);
  assert.equal((await post("login", { username: "nobody_here", password: "wrong password" })).status, 401);
  assert.equal((await post("login", { username: "acc_one", password: "long enough" })).status, 200);
  assert.equal((await post("login", { username: "acc_one", password: "long enough" }, "", "https://evil.example")).status, 403);
  assert.equal((await post("register", { username: "acc_two", name: "x", password: "short" })).status, 400);
  await post("logout", {}, p.cookie);
  assert.deepEqual(await (await fetch(`${base}/api/session`, { headers: { Cookie: p.cookie } })).json(), { loggedIn: false });
});

test("friends must accept before chatting, and messages are stored", async () => {
  const [a, b, c] = await Promise.all(["fr_a", "fr_b", "fr_c"].map(Person.join));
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
  assert.deepEqual(parseSuggestions('Sure:\n["a","b","c","d"]'), ["a", "b", "c"]);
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
