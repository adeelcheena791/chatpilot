/** Password hashing and session tokens, using the Web Crypto API that Cloudflare and Node both have. */
const ROUNDS = 100_000; // the most that Cloudflare Workers allow

const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], pair => parseInt(pair, 16));

async function derive(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: rounds }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ROUNDS}$${hex(salt)}$${hex(await derive(password, salt, ROUNDS))}`;
}

/** When `stored` is null the same work is still done, so timing does not reveal which usernames exist. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const [, rounds, salt, expected] = (stored ?? `pbkdf2$${ROUNDS}$${"00".repeat(16)}$${"00".repeat(32)}`).split("$");
  const actual = await derive(password, unhex(salt), Number(rounds));
  const wanted = unhex(expected);
  let difference = actual.length ^ wanted.length;
  actual.forEach((byte, i) => { difference |= byte ^ wanted[i]; });
  return difference === 0 && stored !== null;
}

export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/** Only the hash of a session token is stored, so a leaked database cannot be used to log in. */
export async function hashToken(token: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));
}
