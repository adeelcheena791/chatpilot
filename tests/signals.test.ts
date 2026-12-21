import { measured, signs, type Report } from "../src/server/world.ts";
import type { Weather } from "../src/shared/types.ts";
/** Sound messages and the heartbeat, tested with the noise, echo and crooked clocks of real rooms and phones. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesOf, fit, Listener, NAME_MOST, protect, repair, secondsFor, TEXT_MOST, toSound, type AirMessage, type Heard } from "../src/shared/air.ts";
import { Pulse } from "../src/shared/pulse.ts";

function dice(seed: number) { return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const bell = (random: () => number) => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
interface Room { rate?: number; drift?: number; noise?: number; echo?: number; hum?: number; voice?: number; far?: number; seed?: number; stop?: number }
/** Plays a message in a room and returns what the microphone hears. */
function room(message: AirMessage, { rate = 48000, drift = 0, noise = 0, echo = 0, hum = 0, voice = 0, far = 0.1, seed = 1, stop = Infinity }: Room): Float32Array {
  const random = dice(seed), clear = toSound(message, rate * (1 + drift)), before = Math.round(rate * (0.4 + random() * 0.7)), out = new Float32Array(before + clear.length + rate);
  const paths: [number, number][] = [[0, 1], ...(echo ? Array.from({ length: 45 }, (): [number, number] => { const t = 0.002 + random() * 0.28; return [Math.round(t * rate), (random() < 0.5 ? -1 : 1) * echo * Math.exp(-t / 0.07) * (0.4 + random())]; }) : [])];
  for (const [late, size] of paths) for (let i = 0; i < clear.length && i < stop * rate; i++) if (before + i + late < out.length) out[before + i + late] += clear[i] * size * far;
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    low = low * 0.995 + bell(random) * 0.1;
    out[i] += noise * far * bell(random) + hum * far * Math.sin(2 * Math.PI * 2345 * t) + voice * far * (low + [1, 2, 3, 5, 8, 12].reduce((s, h) => s + Math.sin(2 * Math.PI * 170 * h * t + h) / h, 0) * Math.max(0, Math.sin(t * 9)));
  }
  return out;
}
function hear(sound: Float32Array, rate = 48000): Heard[] {
  const heard: Heard[] = [], ear = new Listener(rate, h => { if (h.type !== "hearing") heard.push(h); });
  for (let i = 0; i < sound.length; i += 2048) ear.push(sound.subarray(i, i + 2048));
  return heard;
}
const HELLO: AirMessage = { kind: "text", id: 40123, from: "Adeel", text: "Meet me at the library at 5 👋" };
const arrives = (message: AirMessage, conditions: Room) => { const heard = hear(room(message, conditions), conditions.rate); return heard.length === 1 && heard[0].type === "message" && JSON.stringify(heard[0].message) === JSON.stringify(message); };

test("broken bytes are repaired, and too many are noticed", () => {
  const random = dice(5);
  for (let round = 0; round < 300; round++) {
    const keep = 5 + Math.floor(random() * 140), size = Math.min(252, Math.ceil(keep / 0.6 / 6) * 6), data = Uint8Array.from({ length: keep }, () => random() * 256), code = protect(data, size), most = size - keep >> 1;
    const bad = round % 2 ? most : Math.floor(random() * most), spots = new Set<number>();
    while (spots.size < bad) spots.add(Math.floor(random() * size));
    for (const s of spots) code[s] ^= 1 + Math.floor(random() * 255);
    assert.deepEqual(repair(code, keep), data, `${bad} of ${size}`);
  }
  const code = protect(new Uint8Array(40).fill(7), 66);
  for (let i = 0; i < 40; i++) code[i] ^= i + 1;
  assert.equal(repair(code, 40), null);
});
test("sound: every script, the longest message, a profile, a game code and the short answer", () => {
  for (const text of ["hi", "کل شام پانچ بجے ملتے ہیں", "明天五点在图书馆见", "नमस्ते दोस्त", "x".repeat(TEXT_MOST)]) assert.ok(arrives({ ...HELLO, text }, {}), text);
  assert.ok(arrives({ kind: "profile", id: 1, from: "Sara", text: "sara_k" }, {}));
  assert.ok(arrives({ kind: "game", id: 65535, from: "李伟", text: "HBAFA" }, {}));
  assert.ok(arrives({ kind: "heard", id: 77, from: "", text: "" }, {}));
  assert.ok(secondsFor("Adeel", HELLO.text) < 5 && secondsFor("x".repeat(NAME_MOST), "x".repeat(TEXT_MOST)) < 9);
  assert.equal(fit("سلام👋🏽", 12), "سلام"); // never half a letter
  assert.ok(bytesOf(fit("明".repeat(99), TEXT_MOST)) <= TEXT_MOST);
});
test("sound: noise, echo, a humming machine, a voice, other sample rates and crooked clocks", () => {
  const worlds: Record<string, Room> = {
    "quiet and far": { far: 0.004, noise: 0.05 }, "noise as loud as the message": { noise: 0.3 }, echo: { echo: 0.35 }, "echo and noise": { echo: 0.3, noise: 0.15 }, "a hum at one pitch": { hum: 0.5, noise: 0.05 }, "someone talks": { voice: 0.25, noise: 0.05 },
    "44.1 kHz": { rate: 44100, noise: 0.1, echo: 0.2 }, "fast clock": { drift: 2e-4, noise: 0.1 }, "slow clock": { drift: -2e-4, echo: 0.2 },
  };
  for (const [name, world] of Object.entries(worlds)) {
    let good = 0;
    for (let seed = 1; seed <= 10; seed++) if (arrives(HELLO, { ...world, seed })) good++;
    assert.ok(good >= 9, `${name}: ${good} of 10`);
  }
});
test("sound: noise alone says nothing, and a broken message is never shown as if it were right", () => {
  const random = dice(9), rate = 48000;
  assert.deepEqual(hear(Float32Array.from({ length: rate * 40 }, () => 0.2 * bell(random))), []);
  const cut = hear(room(HELLO, { stop: 1.4, noise: 0.02 }));
  assert.ok(cut.every(h => h.type === "lost"));
  for (let seed = 1; seed <= 12; seed++) for (const h of hear(room(HELLO, { noise: 1.6, seed }))) if (h.type === "message") assert.deepEqual(h.message, HELLO);
});
test("sound: several messages after each other, also after a long silence", () => {
  const list = [1, 2, 3, 4, 5, 6].map(id => ({ ...HELLO, id, text: `number ${id}` })), gap = new Float32Array(48000 * 9), heard: number[] = [];
  const ear = new Listener(48000, h => { if (h.type === "message") heard.push(h.message.id); });
  for (const m of list) for (const sound of [room(m, { noise: 0.05, seed: m.id }), m.id === 3 ? gap : gap.subarray(0, 4000)]) for (let i = 0; i < sound.length; i += 1024) ear.push(sound.subarray(i, i + 1024));
  assert.deepEqual(heard, [1, 2, 3, 4, 5, 6]);
});

/** The colours a camera sees through a fingertip. */
function* finger(bpm: number, { seconds = 20, noise = 0.12, size = 1, drift = 6, fps = 30, seed = 3, full = false, uneven = 0.03 } = {}) {
  const random = dice(seed);
  let phase = 0, time = 1000;
  for (let i = 0; i < seconds * fps; i++) {
    const step = 1000 / fps * (0.8 + random() * 0.4);
    time += step;
    phase += step / 60_000 * bpm * (1 + uneven * Math.sin(time / 2600));
    const p = phase % 1, beat = Math.exp(-(((p - 0.18) / 0.09) ** 2)) + 0.35 * Math.exp(-(((p - 0.45) / 0.1) ** 2)), slow = drift * Math.sin(time / 4100), see = (v: number, part: number) => Math.min(255, v - beat * size * part + slow * part / 3 + noise * bell(random));
    yield { time, colour: [full ? 255 : see(206, 1.6), see(38, 1), see(22, 0.5)] as [number, number, number], phase };
  }
}
test("heartbeat: the right speed for slow and fast hearts, in bright and dark light", () => {
  for (const bpm of [48, 60, 72, 95, 130, 170]) for (const how of [{}, { full: true }, { noise: 0.25 }, { fps: 24 }, { drift: 14 }]) {
    const pulse = new Pulse(), beats: number[] = [];
    let shown: number | null = null, first = 0, phase = 0;
    for (const s of finger(bpm, how)) { const r = pulse.add(s.time, s.colour, 8); if (r.bpm) { first ||= s.time; shown = r.bpm; } if (r.beat) beats.push(r.beat); phase = s.phase; }
    const name = `${bpm} ${JSON.stringify(how)}`;
    assert.ok(shown && Math.abs(shown - bpm) <= Math.max(3, bpm * 0.05), `${name}: ${shown}`);
    assert.ok(first < 11_000, `${name}: first number after ${first} ms`);
    const gaps = beats.slice(1).map((b, i) => b - beats[i]), expected = (beats.at(-1)! - beats[0]) / 60_000 * bpm;
    assert.ok(Math.abs(gaps.length - expected) <= 2, `${name}: ${gaps.length} gaps, expected ${expected.toFixed(1)}`);
    assert.ok(phase > 0);
  }
});
test("heartbeat: no finger, a still red thing or a moving hand give no number", () => {
  const random = dice(4), run = (colour: (i: number) => [number, number, number], rough: number) => { const pulse = new Pulse(); let seen = 0; for (let i = 0; i < 900; i++) if (pulse.add(1000 + i * 33.3, colour(i), rough).bpm) seen++; return seen; };
  assert.equal(run(() => [120, 110, 100], 50), 0);
  assert.equal(run(() => [5, 3, 2], 1), 0);
  assert.ok(run(() => [200 + bell(random) * 0.15, 40 + bell(random) * 0.15, 20 + bell(random) * 0.15], 5) < 45);
  let at = 0;
  assert.ok(run(() => { at += bell(random) * 9; at *= 0.9; return [190 + at, 45 + at / 3, 25 + at / 4]; }, 20) < 45);
});

test("an airport report corrects the forecast", () => {
  const forecast: Weather = { temp: 17, feels: 16.7, code: 0, wind: 1, humid: 60, high: 19, low: 9, rain: 0, air: 179, at: 1000, station: null, sight: null };
  const report: Report = { lat: 31.5, lon: 74.4, obsTime: 1797748200, name: "Lahore/Iqbal Intl, PB, PK", temp: 15, dewp: 9, wspd: 2, visib: 1.24, wxString: "FU", cover: "CLR" };
  const w = measured(report, forecast)!;
  assert.deepEqual([w.temp, w.feels, w.code, w.humid, w.sight, w.station, w.at, w.high, w.air], [15, 14.7, 4, 67, 2, "Lahore Iqbal Intl", 1797748200000, 19, 179]);
  assert.equal(measured({ ...report, temp: 22, wxString: null, visib: "6+", cover: "OVC" }, forecast)!.high, 22);
  // The forecast says rain, but the airport sees none.
  assert.equal(measured({ ...report, wxString: null }, { ...forecast, code: 63 })!.code, 2);
  assert.equal(measured(report, null)!.feels, 15);
  assert.deepEqual(["-RA BR", "+SHRA", "TSRA", "-SN", "FG", "BR", "HZ", "VCSH", "", "+TSGR", "BLDU"].map(signs), [61, 82, 95, 71, 45, 10, 5, null, null, 96, 6]);
});
