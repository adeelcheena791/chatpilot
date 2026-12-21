/** Runs the app on a normal computer or server with Node 24 or newer. */
import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type { Db } from "./db.ts";
import { cookieToken, handleApi, sameOrigin } from "./http.ts";
import { Hub, type Sockets } from "./hub.ts";

export function openDatabase(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  return {
    all: (sql, ...params) => db.prepare(sql).all(...params) as any,
    get: (sql, ...params) => db.prepare(sql).get(...params) as any,
    run: (sql, ...params) => { if (params.length) db.prepare(sql).run(...params); else db.exec(sql); },
    tx: work => {
      db.exec("BEGIN");
      try { const result = work(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

export async function start(port: number, database: string, env: Record<string, string | undefined> = process.env) {
  const tags = new Map<string, Set<WebSocket>>();
  const sockets: Sockets = {
    send: (tag, text) => tags.get(tag)?.forEach(ws => ws.send(text)),
    count: tag => tags.get(tag)?.size ?? 0,
    close: (tag, code = 4001) => tags.get(tag)?.forEach(ws => ws.close(code)),
    wakeAt: at => { next = Math.min(at, next ?? at); clearTimeout(alarm); alarm = setTimeout(wake, Math.max(1000, next - Date.now())); },
  };
  let alarm: NodeJS.Timeout | undefined, next: number | null = null;
  const wake = () => { next = null; const due = hub.deliver(); if (due) sockets.wakeAt(due); };
  const hub = new Hub(openDatabase(database), sockets, env, work => { work.catch(console.error); });
  wake();
  const root = join(import.meta.dirname, "../../dist");
  // The same security headers that Cloudflare reads from this file.
  const rules = (await readFile(join(import.meta.dirname, "../../public/_headers"), "utf8")).split(/^\/(?!\*)/m)[0];
  const security = Object.fromEntries([...rules.matchAll(/^\s+([\w-]+): (.+?)\r?$/gm)].map(m => [m[1], m[2]]));
  const toRequest = (req: IncomingMessage) => {
    const body = req.method === "POST" ? { method: "POST", body: Readable.toWeb(req), duplex: "half" } : {};
    return new Request(`http://${req.headers.host}${req.url}`, { headers: req.headers as Record<string, string>, ...body } as RequestInit);
  };

  const server = createServer(async (req, res) => {
    try {
      const request = toRequest(req), path = decodeURIComponent(new URL(request.url).pathname);
      let response: Response;
      if (path.startsWith("/api/")) response = await handleApi(request, hub, env, req.socket.remoteAddress ?? "unknown");
      else {
        const asset = extname(path) ? path : "/index.html";
        try {
          response = new Response(await readFile(join(root, normalize(asset))), { headers: { ...security, "Content-Type": TYPES[extname(asset)] ?? "application/octet-stream" } });
        } catch { response = new Response("Not found", { status: 404 }); }
      }
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.writeHead(400).end(); }
  });

  const upgrader = new WebSocketServer({ noServer: true, maxPayload: 100_000 });
  server.on("upgrade", async (req, socket, head) => { try {
    const request = toRequest(req);
    if (new URL(request.url).pathname !== "/api/socket" || !sameOrigin(request)) return socket.destroy();
    const session = await hub.session(cookieToken(request));
    upgrader.handleUpgrade(req, socket, head, ws => {
      if (!session) return ws.close(4001, "logged out");
      const mine = [session.user, `s:${session.session}`];
      for (const tag of mine) tags.set(tag, (tags.get(tag) ?? new Set()).add(ws));
      hub.connected(session.user);
      ws.on("message", async raw => {
        const line = raw.toString();
        if (line === "ping") return ws.send("pong");
        const reply = await hub.receive(session.user, session.session, line);
        if (reply) ws.send(reply);
      });
      ws.on("error", () => ws.terminate());
      ws.on("close", () => {
        for (const tag of mine) {
          tags.get(tag)?.delete(ws);
          if (!tags.get(tag)?.size) tags.delete(tag);
        }
        hub.disconnected(session.user);
      });
    });
  } catch { socket.destroy(); } });
  const cleaner = setInterval(() => hub.clean(), 6 * 3_600_000);
  await new Promise<void>(done => server.listen(port, done));
  return { hub, port: (server.address() as { port: number }).port, stop: () => {
    clearInterval(cleaner);
    clearTimeout(alarm);
    for (const ws of upgrader.clients) ws.terminate();
    server.close();
  } };
}

if (import.meta.main) {
  const { port } = await start(Number(process.env.PORT ?? 3000), process.env.DATABASE ?? "chatpilot.db");
  console.log(`ChatPilot is running at http://localhost:${port}`);
}
