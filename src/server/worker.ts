/** Runs the app on Cloudflare: one Durable Object holds the database and every open connection. */
import { DurableObject } from "cloudflare:workers";
import type { AiEnv } from "./ai.ts";
import type { Db, Value } from "./db.ts";
import { cookieToken, handleApi, sameOrigin, type HttpEnv } from "./http.ts";
import { Hub } from "./hub.ts";

interface Env extends AiEnv, HttpEnv { CHAT: DurableObjectNamespace<ChatServer> }
const CLEAN_EVERY = 6 * 3_600_000;
const QUIET = 100_000; // the browser checks in every 30 seconds, so this much silence means it is gone

function database(storage: DurableObjectStorage): Db {
  const all = (sql: string, ...params: Value[]): any[] =>
    storage.sql.exec(sql, ...params.map(p => p instanceof Uint8Array ? p.slice().buffer : p)).toArray().map(row => {
      const plain: Record<string, unknown> = row;
      for (const key in plain) if (plain[key] instanceof ArrayBuffer) plain[key] = new Uint8Array(plain[key] as ArrayBuffer);
      return plain;
    });
  return { all, get: (sql, ...p) => all(sql, ...p)[0], run: (sql, ...p) => { all(sql, ...p); }, tx: work => storage.transactionSync(work) };
}

export class ChatServer extends DurableObject<Env> {
  private hub: Hub;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const open = (tag: string) => ctx.getWebSockets(tag).filter(ws => ws.readyState === WebSocket.OPEN);
    this.hub = new Hub(database(ctx.storage), {
      send: (tag, text) => { for (const ws of open(tag)) try { ws.send(text); } catch { /* closing */ } },
      count: tag => open(tag).filter(ws => {
        const seen = ctx.getWebSocketAutoResponseTimestamp(ws);
        return !seen || Date.now() - seen.getTime() < QUIET;
      }).length,
      close: (tag, code = 4001) => { for (const ws of open(tag)) ws.close(code, code === 4001 ? "logged out" : "too many messages"); },
      wakeAt: at => ctx.waitUntil((async () => {
        const next = await ctx.storage.getAlarm();
        if (next === null || at < next) await ctx.storage.setAlarm(at);
      })()),
    }, env, work => ctx.waitUntil(work));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      if (await ctx.storage.getAlarm() === null) await ctx.storage.setAlarm(Date.now() + CLEAN_EVERY);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    if (new URL(request.url).pathname !== "/api/socket") return handleApi(request, this.hub, this.env, ip);
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    if (!sameOrigin(request)) return new Response("Wrong site", { status: 403 });
    const session = await this.hub.session(cookieToken(request));
    const { 0: client, 1: server } = new WebSocketPair();
    if (!session) {
      server.accept();
      server.close(4001, "logged out");
    } else {
      this.ctx.acceptWebSocket(server, [session.user, `s:${session.session}`]);
      this.hub.connected(session.user);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, line: string | ArrayBuffer) {
    if (typeof line !== "string" || line.length > 100_000) return ws.close(1009, "too large");
    const [user, session] = this.ctx.getTags(ws);
    const reply = await this.hub.receive(user, session.slice(2), line);
    if (reply) try { ws.send(reply); } catch { /* the browser left before the answer */ }
  }
  async webSocketClose(ws: WebSocket) {
    try { ws.close(1000); } catch { /* already closed */ }
    this.hub.disconnected(this.ctx.getTags(ws)[0]);
  }
  async webSocketError(ws: WebSocket) { await this.webSocketClose(ws); }

  async alarm() {
    // Cleaning runs every few hours. The same alarm also wakes the server for messages that wait for a sunrise.
    const now = Date.now(), cleaned = await this.ctx.storage.get<number>("cleaned") ?? 0, clean = now - cleaned >= CLEAN_EVERY - 60_000;
    if (clean) { this.hub.clean(); await this.ctx.storage.put("cleaned", now); }
    const due = this.hub.deliver(), next = (clean ? now : cleaned) + CLEAN_EVERY;
    await this.ctx.storage.setAlarm(Math.max(now + 1000, due ? Math.min(due, next) : next));
  }
}

export default {
  fetch: (request: Request, env: Env) => env.CHAT.get(env.CHAT.idFromName("main")).fetch(request),
} satisfies ExportedHandler<Env>;
