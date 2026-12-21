/** Reads a heartbeat from a fingertip on the camera. With every beat a little more blood flows through the finger, and it
 *  lets a little less light through. The camera sees that, although the eye does not. Only colours come in here, never
 *  a picture, and everything happens on the phone. This is not a medical device. */
export interface Reading {
  finger: boolean;
  /** Beats a minute, once the rhythm is clear. Null until then, so a guess is never shown. */
  bpm: number | null;
  quality: number;
  /** When the newest beat was, in the time of the camera. Set only in the reading that found it. */
  beat: number | null;
  /** The line to draw, from -1 to 1. */
  wave: number;
}
const RATE = 30, LONG = 8, FIRST = 4, SLOWEST = 42, FASTEST = 190;
type Colour = [number, number, number];

/** Even steps in time, because a camera does not deliver its pictures at even times. */
function even(times: number[], values: number[], from: number, to: number): number[] {
  const out: number[] = [], count = Math.floor((to - from) / 1000 * RATE) + 1;
  let k = 0;
  for (let i = 0; i < count; i++) {
    const t = from + i * 1000 / RATE;
    while (k < times.length - 2 && times[k + 1] < t) k++;
    const part = Math.max(0, Math.min(1, (t - times[k]) / (times[k + 1] - times[k] || 1)));
    out.push(values[k] + (values[k + 1] - values[k]) * part);
  }
  return out;
}
/** Takes away slow changes and camera noise, so that only the beats stay. Less light means more blood, so the line is turned around. */
function clean(values: number[]): number[] {
  const half = Math.round(RATE * 0.5), n = values.length, sums = [0];
  for (const v of values) sums.push(sums[sums.length - 1] + v);
  const mean = (a: number, b: number) => { const i = Math.max(0, a), j = Math.min(n, b); return (sums[j] - sums[i]) / (j - i); };
  return values.map((_, i) => mean(i - half, i + half + 1) - mean(i - 2, i + 3));
}
const spread = (list: number[]) => { const mean = list.reduce((a, b) => a + b, 0) / list.length; return Math.sqrt(list.reduce((sum, v) => sum + (v - mean) ** 2, 0) / list.length); };
/** Compares the line with itself, a little later. The delay at which it fits best is the time between two beats. */
export function rhythm(line: number[]): { gap: number; quality: number } {
  const low = Math.floor(RATE * 60 / FASTEST), high = Math.ceil(RATE * 60 / SLOWEST), like: number[] = [];
  for (let lag = low - 1; lag <= high + 1; lag++) {
    let both = 0, a = 1e-12, b = 1e-12;
    for (let i = lag; i < line.length; i++) { both += line[i] * line[i - lag]; a += line[i] ** 2; b += line[i - lag] ** 2; }
    like.push(both / Math.sqrt(a * b));
  }
  let top = 0;
  for (let i = 1; i < like.length - 1; i++) if (like[i] > like[i - 1] && like[i] >= like[i + 1] && like[i] > top) top = like[i];
  // Two beats in a row fit as well as one, so the first good delay counts.
  for (let i = 1; i < like.length - 1; i++) if (like[i] > like[i - 1] && like[i] >= like[i + 1] && like[i] >= top * 0.86 && top > 0) {
    const bend = like[i - 1] - 2 * like[i] + like[i + 1], shift = bend ? (like[i - 1] - like[i + 1]) / (2 * bend) : 0;
    return { gap: (low - 1 + i + shift) / RATE * 1000, quality: like[i] };
  }
  return { gap: 0, quality: 0 };
}

export class Pulse {
  private times: number[] = [];
  private colours: [number[], number[], number[]] = [[], [], []];
  private channel = 0;
  private gap = 0;
  private quality = 0;
  private agree = 0;
  private checked = 0;
  private last = 0;
  private away = 0;
  reset(): void { this.times = []; this.colours = [[], [], []]; this.gap = this.quality = this.agree = this.last = this.checked = 0; }

  /** `rough` is how much the picture varies from place to place. A finger on the lens looks the same everywhere. */
  add(time: number, colour: Colour, rough: number): Reading {
    const [r, g, b] = colour, finger = r > 45 && r > g * 1.35 && r > b * 1.35 && rough < 45;
    if (!finger) {
      if (++this.away > 4) this.reset();
      return { finger: false, bpm: null, quality: 0, beat: null, wave: 0 };
    }
    this.away = 0;
    if (time <= (this.times.at(-1) ?? 0)) return { finger, bpm: this.bpm(), quality: this.quality, beat: null, wave: 0 };
    this.times.push(time);
    colour.forEach((v, i) => this.colours[i].push(v));
    while (this.times[0] < time - LONG * 1000) { this.times.shift(); for (const list of this.colours) list.shift(); }
    const start = this.times[0];
    if (time - start > FIRST * 1000 && time - this.checked > 450) { this.checked = time; this.check(start, time); }
    if (time - start < 1200) return { finger, bpm: null, quality: 0, beat: null, wave: 0 };
    const from = Math.max(start, time - 3500), line = clean(even(this.times, this.colours[this.channel], from, time)), size = spread(line) || 1;
    return { finger, bpm: this.bpm(), quality: this.quality, beat: this.bpm() ? this.find(line, from, size) : null, wave: Math.max(-1, Math.min(1, line[line.length - 1] / size / 2.6)) };
  }
  private bpm(): number | null { return this.agree >= 3 ? Math.round(60_000 / this.gap) : null; }

  private check(from: number, to: number): void {
    let best = { gap: 0, quality: 0 }, channel = this.channel;
    this.colours.forEach((values, i) => {
      const mean = values.reduce((a, b) => a + b, 0) / values.length, line = clean(even(this.times, values, from, to)), size = spread(line) / mean;
      // Too bright to change, too dark to trust, too flat to be a beat, or moved.
      if (mean > 251 || mean < 4 || size < 0.0004 || size > 0.09) return;
      const found = rhythm(line);
      if (found.quality > best.quality + (i === this.channel ? -0.05 : 0.05)) { best = found; channel = i; }
    });
    const good = best.quality > 0.5, same = good && this.gap > 0 && Math.abs(best.gap - this.gap) < this.gap * 0.14;
    this.quality = best.quality;
    this.channel = channel;
    if (same) { this.agree = Math.min(8, this.agree + 1); this.gap = this.gap * 0.6 + best.gap * 0.4; }
    else if (good && this.agree < 3) { this.gap = best.gap; this.agree = 1; }
    else this.agree = Math.max(0, this.agree - 1);
  }
  /** The newest top of the line that is old enough to be sure that it is the top. */
  private find(line: number[], from: number, size: number): number | null {
    const near = Math.max(3, Math.round(this.gap / 1000 * RATE * 0.32)), wait = Math.max(5, Math.round(near * 0.8));
    for (let i = line.length - 1 - wait; i > near; i--) {
      if (line[i] < size * 0.35 || line.slice(Math.max(0, i - near), i + wait + 1).some(v => v > line[i])) continue;
      const time = from + i * 1000 / RATE;
      if (time < this.last + this.gap * 0.6) return null;
      this.last = time;
      return time;
    }
    return null;
  }
}
