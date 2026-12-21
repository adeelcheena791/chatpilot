/** Notifications for closed apps. The push carries no text: the device wakes up and asks this server what is new. */
import type { Db } from "./db.ts";
import { UserError } from "./hub.ts";

const SITE = "https://chatpilot-app.pages.dev"; // push services want to know who is calling
/** Only real browser push services, so nobody can make this server call other addresses. */
const SERVICES = /^https:\/\/(fcm\.googleapis\.com|[\w-]+\.push\.services\.mozilla\.com|[\w-]+\.push\.apple\.com|[\w-]+(\.[\w-]+)?\.notify\.windows\.com)\//;
const base64 = (data: Uint8Array | string) => btoa(typeof data === "string" ? data : String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" } as const;

export class Pusher {
  private db: Db;
  private keys: Promise<{ sign: CryptoKey; open: string }> | null = null;
  constructor(db: Db) { this.db = db; }

  /** One key pair for this server, made the first time it is needed. */
  private load() {
    return this.keys ??= (async () => {
      const read = () => this.db.get("SELECT value FROM secrets WHERE name = 'push'")?.value as string | undefined;
      if (!read()) {
        const pair = await crypto.subtle.generateKey(ALGORITHM, true, ["sign", "verify"]) as CryptoKeyPair;
        this.db.run("INSERT OR IGNORE INTO secrets (name, value) VALUES ('push', ?)", JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)));
      }
      const { x, y, d } = JSON.parse(read()!), bytes = (part: string) => atob(part.replace(/-/g, "+").replace(/_/g, "/"));
      return {
        sign: await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y, d }, ALGORITHM, false, ["sign"]),
        open: base64(Uint8Array.from(`\x04${bytes(x)}${bytes(y)}`, c => c.charCodeAt(0))),
      };
    })();
  }
  async publicKey() { return (await this.load()).open; }

  save(user: string, session: string, endpoint: unknown) {
    if (typeof endpoint !== "string" || endpoint.length > 1000 || !SERVICES.test(endpoint)) throw new UserError("This browser's notifications are not supported.");
    this.db.run("INSERT OR REPLACE INTO pushes (endpoint, user_id, session, created) VALUES (?, ?, ?, ?)", endpoint, user, session, Date.now());
    this.db.run("DELETE FROM pushes WHERE user_id = ? AND endpoint NOT IN (SELECT endpoint FROM pushes WHERE user_id = ? ORDER BY created DESC LIMIT 8)", user, user);
  }
  forget(session: string) { this.db.run("DELETE FROM pushes WHERE session = ?", session); }

  async wake(user: string, urgent: boolean) {
    const places = this.db.all("SELECT endpoint FROM pushes WHERE user_id = ?", user);
    if (!places.length) return;
    const { sign, open } = await this.load();
    await Promise.allSettled(places.map(async ({ endpoint }) => {
      const claim = `${base64('{"typ":"JWT","alg":"ES256"}')}.${base64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43_200, sub: SITE }))}`;
      const proof = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, sign, new TextEncoder().encode(claim));
      const response = await fetch(endpoint, {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: `vapid t=${claim}.${base64(new Uint8Array(proof))}, k=${open}`, TTL: urgent ? "60" : "86400", Urgency: "high" },
      });
      if (response.status === 404 || response.status === 410) this.db.run("DELETE FROM pushes WHERE endpoint = ?", endpoint);
    }));
  }
}
