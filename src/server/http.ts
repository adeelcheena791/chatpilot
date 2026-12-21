/** The HTTP side of the app, shared by the Cloudflare and Node servers. */
import { Hub, network, UserError, type Scope } from "./hub.ts";

export interface HttpEnv { TURN_KEY_ID?: string; TURN_KEY_API_TOKEN?: string }
const MAX_UPLOAD = 2_000_000;

export function cookieToken(request: Request): string | undefined {
  return request.headers.get("Cookie")?.match(/(?:^|;\s*)chatpilot=([0-9a-f]{64})/)?.[1];
}
/** Browsers always say which site a request comes from. Other sites may not use a visitor's login. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  try { return !!origin && new URL(origin).host === new URL(request.url).host; } catch { return false; }
}
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

async function readBody(request: Request, max: number): Promise<Uint8Array> {
  const tooLarge = () => new UserError("That file is too large.", 413);
  if (Number(request.headers.get("Content-Length") ?? 0) > max) throw tooLarge();
  const parts: Uint8Array[] = [];
  let size = 0;
  if (request.body) for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > max) throw tooLarge();
    parts.push(part);
  }
  const whole = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { whole.set(part, offset); offset += part.length; }
  return whole;
}
async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = JSON.parse(new TextDecoder().decode(await readBody(request, 20_000)));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch (error) { if (error instanceof UserError) throw error; }
  throw new UserError("Something in this request is not valid.");
}

/** Servers that help two browsers find each other. A relay is added when its key is configured. */
async function iceServers(env: HttpEnv) {
  const basic = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return { iceServers: basic, relay: false };
  try {
    const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: "POST", headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 7200 }), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const data: any = await response.json();
    return { iceServers: data.iceServers, relay: true };
  } catch (error) {
    console.error("relay unavailable", error);
    return { iceServers: basic, relay: false };
  }
}

export async function handleApi(request: Request, hub: Hub, env: HttpEnv, ip: string): Promise<Response> {
  const url = new URL(request.url), path = url.pathname.slice("/api/".length), post = request.method === "POST";
  const secure = url.protocol === "https:" ? "; Secure" : "";
  const cookie = (value: string, age: number) => ({ "Set-Cookie": `chatpilot=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}` });
  try {
    if (path === "health") return json({ status: "ok" });
    if (post && !sameOrigin(request)) throw new UserError("This request came from another site.", 403);
    if (post && (path === "register" || path === "login" || path === "guest")) {
      const token = await hub[path]({ ...await readJson(request), agent: request.headers.get("User-Agent") }, ip);
      return json({ ok: true }, 200, cookie(token, 60 * 86_400));
    }
    const session = await hub.session(cookieToken(request));
    if (post && path === "places") return json(await hub.places(await readJson(request), session?.user ?? network(ip)));
    if (path === "session") return json({ loggedIn: !!session });
    if (!session) return json({ error: "Log in first." }, 401);
    if (post && path === "logout") {
      hub.logout(session.session);
      return json({ ok: true }, 200, cookie("", 0));
    }
    if (post && path === "upload") {
      return json({ id: hub.upload(session.user, url.searchParams.get("scope") as Scope, await readBody(request, MAX_UPLOAD)) });
    }
    if (post && path === "suggest") return json(await hub.suggest(session.user, await readJson(request)));
    if (path === "alerts") return json(hub.alerts(session.user));
    if (path === "ice") {
      if (!hub.inCall(session.user)) throw new UserError("You are not in a call.", 403);
      hub.limit(`ice:${session.user}`, 40, 3600);
      return json(await iceServers(env));
    }
    if (path.startsWith("play/photo/")) {
      hub.limit(`photo:${session.user}`, 60, 300);
      const photo = await hub.arcade.photo(session.user, Number(path.split("/")[3]));
      if (!photo) return json({ error: "That round has not started." }, 404);
      return new Response(photo.data as BodyInit, { headers: { "Content-Type": photo.type, "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff" } });
    }
    if (path.startsWith("media/")) {
      const file = hub.media(session.user, path.slice(6));
      if (!file) return json({ error: "That file is gone." }, 404);
      return new Response(file.data as BodyInit, { headers: {
        "Content-Type": file.type, "Cache-Control": "private, max-age=2592000, immutable",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
      } });
    }
    return json({ error: "Not found." }, 404);
  } catch (error) {
    if (error instanceof UserError) return json({ error: error.message }, error.status);
    console.error("request failed", path, error);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}
