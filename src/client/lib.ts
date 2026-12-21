/** Small helpers: the sky, dates, photos and voice recording. */

// ---------- The sky where a friend is ----------
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
/** Hour, colour overhead, colour at the horizon. The overhead colour stays dark enough for white text. */
const SKY: [number, Rgb, Rgb][] = ([
  [0, "#0b1437", "#1f2c60"], [4.5, "#131c4a", "#3d3f7d"], [6, "#34508f", "#f0a184"], [7.5, "#2f6cb3", "#ffd9a0"],
  [10, "#1f6fbf", "#a9d8f5"], [15, "#1d69b5", "#a3d2f2"], [17.5, "#3a5a9f", "#ffc27d"], [18.75, "#3b3f83", "#f5836a"],
  [20, "#1c2359", "#7a4f8c"], [21.5, "#0e1840", "#2a3470"], [24, "#0b1437", "#1f2c60"],
] as [number, string, string][]).map(([h, a, b]) => [h, rgb(a), rgb(b)]);

const clocks = new Map<string, Intl.DateTimeFormat>();
export function hourIn(tz: string, at = new Date()): number {
  try {
    if (!clocks.has(tz)) clocks.set(tz, new Intl.DateTimeFormat("en", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }));
    const parts = clocks.get(tz)!.formatToParts(at);
    const read = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
    return read("hour") + read("minute") / 60;
  } catch { return at.getHours() + at.getMinutes() / 60; }
}
export function sky(hour: number) {
  const next = SKY.findIndex(([h]) => h > hour), [h0, a0, b0] = SKY[next - 1], [h1, a1, b1] = SKY[next], t = (hour - h0) / (h1 - h0);
  const mix = (x: Rgb, y: Rgb) => `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(" ")})`;
  const day = hour >= 6 && hour < 18.75;
  const travelled = day ? (hour - 6) / 12.75 : ((hour - 18.75 + 24) % 24) / 11.25;
  return { top: mix(a0, a1), low: mix(b0, b1), day, stars: hour < 5.5 || hour > 19.75, across: travelled, height: Math.sin(Math.PI * travelled) };
}
/** The time in the next day when it is between 8 in the morning and 10 at night for both. The current stretch wins, otherwise the longest one. */
export function bothAwake(a: string, b: string, now: number): { start: number; end: number } {
  const step = 1_800_000, first = Math.floor(now / step) * step, found: { start: number; end: number }[] = [];
  for (let i = 0; i < 48; i++) {
    const time = first + i * step, last = found.at(-1);
    if (![a, b].every(tz => { const hour = hourIn(tz, new Date(time)); return hour >= 8 && hour < 22; })) continue;
    if (last?.end === time) last.end += step; else found.push({ start: time, end: time + step });
  }
  if (found[0]?.start === first) return found[0];
  return found.reduce((best, next) => next.end - next.start > best.end - best.start ? next : best, found[0]);
}
/** The colour of the ring around a friend's photo. Night is light enough to see on a dark page. */
export function ringColour(tz: string) { const now = sky(hourIn(tz)); return now.stars ? "#7f8ddb" : now.low; }
export const clock = (tz: string) => {
  try { return new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date()); } catch { return ""; }
};
export const place = (tz: string) => tz === "UTC" ? "" : (tz.split("/").pop() ?? "").replace(/_/g, " ");

// ---------- Dates ----------
const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, options);
const TIME = format({ hour: "numeric", minute: "2-digit" }), WEEKDAY = format({ weekday: "long" }), DATE = format({ day: "numeric", month: "short" });
const FULL = format({ day: "numeric", month: "short", year: "numeric" });
export const timeOf = (at: number) => TIME.format(at);
export function dayOf(at: number): string {
  const midnight = new Date().setHours(0, 0, 0, 0), days = Math.ceil((midnight - at) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return WEEKDAY.format(at);
  return (new Date(at).getFullYear() === new Date().getFullYear() ? DATE : FULL).format(at);
}
export const shortTime = (at: number) => dayOf(at) === "Today" ? timeOf(at) : dayOf(at);
export function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return dayOf(at).toLowerCase() === "yesterday" ? "yesterday" : dayOf(at);
}
export const length = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// ---------- Photos ----------
/** Shrink a photo before sending. Redrawing it also removes hidden details such as where it was taken. */
export async function shrink(file: Blob, side: number, maxBytes: number, square = false) {
  let image: ImageBitmap;
  try { image = await createImageBitmap(file); } catch { throw new Error("This photo could not be opened. Try a JPEG or PNG."); }
  const crop = Math.min(image.width, image.height), sw = square ? crop : image.width, sh = square ? crop : image.height;
  for (let limit = side, quality = 0.84; limit > 100; limit *= 0.8, quality = Math.max(0.6, quality - 0.08)) {
    const scale = Math.min(1, limit / Math.max(sw, sh)), canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= maxBytes) {
      image.close();
      return { blob, w: canvas.width, h: canvas.height };
    }
  }
  throw new Error("This photo is too large to send.");
}

// ---------- Voice messages ----------
export async function record(): Promise<{ stop(): Promise<{ blob: Blob; seconds: number }>; cancel(): void; level(): number }> {
  if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error("This browser cannot record sound.");
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { throw new Error("Allow the microphone for this site to record a voice message."); }
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 }), parts: Blob[] = [], started = Date.now();
  const audio = new AudioContext(), meter = audio.createAnalyser(), samples = new Uint8Array(256);
  meter.fftSize = 256;
  audio.createMediaStreamSource(stream).connect(meter);
  recorder.ondataavailable = event => parts.push(event.data);
  recorder.start(500);
  const close = () => { stream.getTracks().forEach(t => t.stop()); audio.close().catch(() => {}); };
  return {
    level: () => {
      meter.getByteTimeDomainData(samples);
      return Math.min(1, samples.reduce((peak, v) => Math.max(peak, Math.abs(v - 128)), 0) / 70);
    },
    cancel: () => { recorder.onstop = null; recorder.stop(); close(); },
    stop: () => new Promise(done => {
      const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
      recorder.onstop = () => { close(); done({ blob: new Blob(parts, { type: recorder.mimeType }), seconds }); };
      recorder.stop();
    }),
  };
}
