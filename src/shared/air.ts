/** Text as sound, from one phone to the phones beside it. No internet, no pairing and no AI: only signal processing.
 *
 *  A message starts with a short rising whistle that marks the exact start. Then come steps of 96 ms. In each step six
 *  tones play together, each one of 16 possible pitches, so a step carries 3 bytes. Reed-Solomon codes, the ones that
 *  also protect CDs and QR codes, repair what noise and echo destroy, and a checksum makes sure that a damaged message
 *  is never shown. */
export type AirKind = "text" | "profile" | "game" | "heard";
export interface AirMessage { kind: AirKind; id: number; from: string; text: string }
const KINDS: AirKind[] = ["text", "profile", "game", "heard"];
const STEP = 0.096, WINDOW = 2048 / 48000, WHISTLE = 0.16, GAP = 0.04, LOW = 1500, SPACING = 46.875, GROUPS = 6, TONES = 16;
const HEAD = 5, HEAD_SIZE = 12, MOST = 151;

// ---------- Reed-Solomon over GF(256) ----------
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 0x11d : 0); }
const mul = (a: number, b: number) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
const inverse = (a: number) => EXP[255 - LOG[a]];
export function protect(data: Uint8Array, size: number): Uint8Array {
  const parity = size - data.length;
  let maker = [1];
  for (let i = 0; i < parity; i++) {
    const next = new Array(maker.length + 1).fill(0);
    maker.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    maker = next;
  }
  const out = new Uint8Array(size);
  out.set(data);
  const rest = new Uint8Array(size);
  rest.set(data);
  for (let i = 0; i < data.length; i++) if (rest[i]) { const c = rest[i]; for (let j = 0; j < maker.length; j++) rest[i + j] ^= mul(maker[j], c); }
  out.set(rest.subarray(data.length), data.length);
  return out;
}
/** Repairs up to half as many wrong bytes as there are extra ones. Null when too much is broken. */
export function repair(code: Uint8Array, keep: number): Uint8Array | null {
  const size = code.length, parity = size - keep, at = (poly: number[], x: number) => poly.reduceRight((sum, c) => mul(sum, x) ^ c, 0);
  const check = (bytes: Uint8Array) => Array.from({ length: parity }, (_, i) => bytes.reduce((sum, b) => mul(sum, EXP[i]) ^ b, 0));
  const signs = check(code);
  if (signs.every(s => !s)) return code.slice(0, keep);
  // Berlekamp-Massey finds the polynomial whose roots tell where the errors are. Lowest power first.
  let where = [1], before = [1], count = 0, shift = 1, old = 1;
  for (let n = 0; n < parity; n++) {
    let wrong = signs[n];
    for (let i = 1; i <= count; i++) wrong ^= mul(where[i] ?? 0, signs[n - i]);
    if (!wrong) { shift++; continue; }
    const last = where, factor = mul(wrong, inverse(old)), next = [...where];
    before.forEach((c, i) => { next[i + shift] = (next[i + shift] ?? 0) ^ mul(factor, c); });
    for (let i = 0; i < next.length; i++) next[i] ??= 0;
    where = next;
    if (2 * count <= n) { count = n + 1 - count; before = last; old = wrong; shift = 1; } else shift++;
  }
  if (count * 2 > parity) return null;
  const spots: number[] = [];
  for (let i = 0; i < size; i++) if (at(where, EXP[(255 - i) % 255]) === 0) spots.push(i); // counted from the last byte
  if (spots.length !== count) return null;
  const sizes = new Array(parity).fill(0);
  for (let i = 0; i < parity; i++) for (let j = 0; j <= i; j++) sizes[i] ^= mul(signs[j], where[i - j] ?? 0);
  const slope = where.slice(1).map((c, i) => i % 2 ? 0 : c), fixed = code.slice();
  for (const spot of spots) {
    const back = EXP[(255 - spot) % 255], below = at(slope, back);
    if (!below) return null;
    fixed[size - 1 - spot] ^= mul(EXP[spot], mul(at(sizes, back), inverse(below)));
  }
  return check(fixed).every(s => !s) ? fixed.slice(0, keep) : null;
}
function sum16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const b of bytes) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1 ^ 0x1021) & 0xffff : crc << 1 & 0xffff; }
  return crc;
}
/** Mixes the bytes, so that the same pitch does not repeat and its echo is not heard as the next step. */
const mix = (bytes: Uint8Array) => { let x = 0x5a; return bytes.map(b => { x = (x * 141 + 61) & 255; return b ^ x ^ x >> 3; }); };

// ---------- Text to sound ----------
const utf = new TextEncoder();
export const bytesOf = (text: string) => utf.encode(text).length;
/** Cuts at a whole letter. */
export function fit(text: string, most: number): string {
  let out = "", used = 0;
  for (const { segment } of new Intl.Segmenter().segment(text)) { used += bytesOf(segment); if (used > most) break; out += segment; }
  return out;
}
export const NAME_MOST = 20, TEXT_MOST = MOST - NAME_MOST - 3;
const sizeFor = (length: number) => Math.max(12, Math.ceil(length / 0.6 / 6) * 6);
export const secondsFor = (name: string, text: string) => WHISTLE + GAP + STEP * (HEAD_SIZE + sizeFor(1 + Math.min(NAME_MOST, bytesOf(name)) + bytesOf(text) + 2)) / 3;

function symbols(message: AirMessage): number[][] {
  const name = utf.encode(fit(message.from, NAME_MOST)), text = utf.encode(fit(message.text, TEXT_MOST)), bare = message.kind === "heard";
  const body = new Uint8Array(bare ? 0 : 1 + name.length + text.length + 2);
  if (!bare) {
    body[0] = name.length;
    body.set(name, 1);
    body.set(text, 1 + name.length);
    const check = sum16(body.subarray(0, -2));
    body.set([check >> 8, check & 255], body.length - 2);
  }
  const head = new Uint8Array([KINDS.indexOf(message.kind), body.length, message.id >> 8 & 255, message.id & 255, 0]);
  head[4] = sum16(head.subarray(0, 4)) & 255;
  const out: number[][] = [];
  for (const block of bare ? [protect(head, HEAD_SIZE)] : [protect(head, HEAD_SIZE), protect(body, sizeFor(body.length))]) {
    const bytes = mix(block);
    // Both halves of a byte use the same group of pitches, so a steady noise in one group breaks only every sixth byte.
    for (let i = 0; i < bytes.length; i += 6) out.push([...bytes.subarray(i, i + 6)].map(b => b >> 4), [...bytes.subarray(i, i + 6)].map(b => b & 15));
  }
  return out;
}
const whistle = (rate: number) => {
  const length = Math.round(WHISTLE * rate), from = 1300, to = 6000;
  return Float32Array.from({ length }, (_, n) => { const t = n / rate, edge = Math.min(1, n / (rate * 0.006), (length - n) / (rate * 0.006)); return edge * Math.sin(2 * Math.PI * (from * t + (to - from) * t * t / (2 * WHISTLE))); });
};
export function toSound(message: AirMessage, rate: number): Float32Array {
  const steps = symbols(message), start = Math.round((WHISTLE + GAP) * rate), out = new Float32Array(Math.round(start + (steps.length * STEP + 0.05) * rate)), ramp = rate * 0.005;
  whistle(rate).forEach((v, i) => { out[i] = v * 0.85; });
  steps.forEach((step, k) => {
    const a = start + Math.round(k * STEP * rate), b = start + Math.round((k + 1) * STEP * rate);
    step.forEach((tone, g) => {
      const turn = 2 * Math.PI * (LOW + (g * TONES + tone) * SPACING) / rate, phase = g * g * 0.9 + k;
      for (let n = a; n < b; n++) out[n] += 0.16 * Math.min(1, (n - a) / ramp, (b - n) / ramp) * Math.sin(turn * (n - a) + phase);
    });
  });
  return out;
}

// ---------- Sound to text ----------
function fft(re: Float64Array, im: Float64Array, back = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, angle = (back ? 2 : -2) * Math.PI / size, stepR = Math.cos(angle), stepI = Math.sin(angle);
    for (let i = 0; i < n; i += size) {
      let wr = 1, wi = 0;
      for (let k = i; k < i + half; k++) {
        const r = re[k + half] * wr - im[k + half] * wi, m = re[k + half] * wi + im[k + half] * wr;
        re[k + half] = re[k] - r; im[k + half] = im[k] - m; re[k] += r; im[k] += m;
        [wr, wi] = [wr * stepR - wi * stepI, wr * stepI + wi * stepR];
      }
    }
  }
  if (back) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
export type Heard = { type: "message"; message: AirMessage; quality: number } | { type: "hearing"; part: number } | { type: "lost" };
/** Give it the microphone piece by piece, and it calls back when it hears something. */
export class Listener {
  private rate: number;
  private tell: (heard: Heard) => void;
  private sound: Float32Array;
  private size = 0;
  private scan = 0;
  private mark: Float32Array;
  private markR: Float64Array;
  private markI: Float64Array;
  private markPower: number;
  private shape: Float64Array;
  /** The message that is being heard now. */
  private now: { data: number; calm: Float64Array; head: { kind: AirKind; length: number; id: number } | null } | null = null;
  private past = [0, 0, 0, 0, 0, 0, 0, 0];
  private high: number[];

  constructor(rate: number, tell: (heard: Heard) => void) {
    this.rate = rate;
    this.tell = tell;
    this.sound = new Float32Array(Math.round(rate * 16));
    this.mark = whistle(rate);
    let n = 1;
    while (n < this.mark.length * 2) n <<= 1;
    this.markR = new Float64Array(n);
    this.markI = new Float64Array(n);
    this.markR.set(this.mark);
    fft(this.markR, this.markI);
    this.markPower = this.mark.reduce((sum, v) => sum + v * v, 0);
    const length = Math.round(WINDOW * rate);
    this.shape = Float64Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / length));
    // A filter that removes rumble and most of a voice, which would hide the whistle.
    const w = 2 * Math.PI * 1100 / rate, alpha = Math.sin(w) / Math.SQRT2, c = Math.cos(w), a0 = 1 + alpha;
    this.high = [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - alpha) / a0];
  }
  /** True while a message is arriving. */
  get busy(): boolean { return this.now !== null; }
  reset(): void { this.size = this.scan = 0; this.now = null; }

  push(piece: Float32Array): void {
    const [b0, b1, b2, a1, a2] = this.high, p = this.past;
    if (this.size + piece.length > this.sound.length) {
      // Keeps what is still needed and a little before it.
      const keep = Math.max(0, (this.now ? this.now.data : this.scan) - Math.round(this.rate * 0.6)), by = Math.max(keep, this.size + piece.length - this.sound.length);
      this.sound.copyWithin(0, by, this.size);
      this.size -= by;
      this.scan = Math.max(0, this.scan - by);
      if (this.now) this.now.data -= by;
    }
    for (const x of piece) {
      const y = b0 * x + b1 * p[0] + b2 * p[1] - a1 * p[2] - a2 * p[3];
      p[1] = p[0]; p[0] = x; p[3] = p[2]; p[2] = y;
      const z = b0 * y + b1 * p[4] + b2 * p[5] - a1 * p[6] - a2 * p[7];
      p[5] = p[4]; p[4] = y; p[7] = p[6]; p[6] = z;
      this.sound[this.size++] = z;
    }
    while (this.now ? this.read() : this.search());
  }

  /** Looks for the whistle by comparing it with every moment of the sound at once. */
  private search(): boolean {
    const n = this.markR.length, m = this.mark.length, span = n - m;
    if (this.size < this.scan + n) return false;
    const re = new Float64Array(n), im = new Float64Array(n), from = this.scan;
    for (let i = 0; i < n; i++) re[i] = this.sound[from + i];
    const power = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) power[i + 1] = power[i] + re[i] * re[i];
    fft(re, im);
    for (let i = 0; i < n; i++) { const r = re[i] * this.markR[i] + im[i] * this.markI[i], q = im[i] * this.markR[i] - re[i] * this.markI[i]; re[i] = r; im[i] = q; }
    fft(re, im, true);
    let best = -1, top = 0;
    const close = Math.round(this.rate * 0.06);
    for (let i = 0; i < span && (best < 0 || i < best + close); i++) {
      const like = Math.abs(re[i]) / Math.sqrt(this.markPower * (power[i + m] - power[i]) + 1e-12);
      if (like > 0.15 && like > top) { top = like; best = i; }
    }
    if (best < 0) { this.scan += span; return true; }
    if (best > span - close && best > close) { this.scan += best - close; return true; } // a better match may follow
    const start = from + best;
    this.scan = start + close; // where to go on when this was something else
    const before = Math.max(0, start - Math.round(0.15 * this.rate)), calm = new Float64Array(GROUPS * TONES), room = start - before;
    if (room >= this.shape.length) for (const at of [before, start - this.shape.length]) this.pitches(at).forEach((v, i) => { calm[i] += v / 2; });
    this.now = { data: start + Math.round((WHISTLE + GAP) * this.rate), calm, head: null };
    return true;
  }
  /** How strong each of the 96 pitches is in one step. */
  private pitches(at: number): Float64Array {
    const out = new Float64Array(GROUPS * TONES), { shape, sound } = this, length = shape.length;
    for (let t = 0; t < out.length; t++) {
      const k = 2 * Math.cos(2 * Math.PI * (LOW + t * SPACING) / this.rate);
      let a = 0, b = 0;
      for (let i = 0; i < length; i++) { const c = sound[at + i] * shape[i] + k * a - b; b = a; a = c; }
      out[t] = a * a + b * b - k * a * b;
    }
    return out;
  }
  private bytes(first: number, count: number): { bytes: Uint8Array; quality: number } {
    const { data, calm } = this.now!, raw = new Uint8Array(count), late = (STEP - WINDOW) * 0.62;
    let sure = 0;
    for (let k = 0; k < count / 3; k++) {
      const power = this.pitches(data + Math.round(((first + k) * STEP + late) * this.rate));
      for (let g = 0; g < GROUPS; g++) {
        const group = power.subarray(g * TONES, (g + 1) * TONES), mean = group.reduce((a, b) => a + b, 0) / TONES + 1e-15;
        let best = 0, top = -1, next = -1;
        // Compared with the room before the message, so that a fan or a humming lamp is not taken for a tone.
        for (let i = 0; i < TONES; i++) { const v = group[i] / (calm[g * TONES + i] + mean * 0.05); if (v > top) { next = top; top = v; best = i; } else if (v > next) next = v; }
        sure += 1 - next / top;
        raw[(k >> 1) * 6 + g] |= k % 2 ? best : best << 4;
      }
    }
    return { bytes: mix(raw), quality: sure / (count * 2) };
  }
  private read(): boolean {
    const now = this.now!, steps = Math.floor((this.size - now.data) / this.rate / STEP), headSteps = HEAD_SIZE / 3;
    if (steps < headSteps) return false;
    if (!now.head) {
      const head = repair(this.bytes(0, HEAD_SIZE).bytes, HEAD);
      if (!head || head[0] >= KINDS.length || (sum16(head.subarray(0, 4)) & 255) !== head[4] || head[1] > MOST || (head[1] < 3) !== (KINDS[head[0]] === "heard")) { this.now = null; return true; }
      now.head = { kind: KINDS[head[0]], length: head[1], id: head[2] << 8 | head[3] };
      if (now.head.kind === "heard") return this.done(headSteps, { type: "message", message: { kind: "heard", id: now.head.id, from: "", text: "" }, quality: 1 });
    }
    const { kind, length, id } = now.head, size = sizeFor(length);
    if (steps < headSteps + size / 3) { this.tell({ type: "hearing", part: Math.min(1, (steps - headSteps) * 3 / size) }); return false; }
    const { bytes, quality } = this.bytes(headSteps, size), body = repair(bytes, length), name = body?.[0] ?? 0;
    if (!body || sum16(body.subarray(0, -2)) !== (body[length - 2] << 8 | body[length - 1]) || name > length - 3) return this.done(headSteps + size / 3, { type: "lost" });
    const words = new TextDecoder();
    return this.done(headSteps + size / 3, { type: "message", message: { kind, id, from: words.decode(body.subarray(1, 1 + name)), text: words.decode(body.subarray(1 + name, -2)) }, quality });
  }
  private done(steps: number, heard: Heard): true {
    this.scan = this.now!.data + Math.round((steps * STEP - 0.02) * this.rate);
    this.now = null;
    this.tell(heard);
    return true;
  }
}
