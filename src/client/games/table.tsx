/** What every game screen gets, whether the rules run on the server or on this phone, and the parts that all games share. */
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import type { GameId, Kind, Setup } from "../../shared/games/types.ts";
import type { User } from "../../shared/types.ts";
import { Avatar, Icon } from "../ui.tsx";

export interface Seat { id: string; name: string; user: User | null; kind: Kind; here: boolean }
export interface Table {
  game: GameId; seats: Seat[]; setup: Setup; state: any;
  /** This person's seat, or -1 when they only watch. On a shared phone it is whoever has the turn. */
  me: number;
  /** Several people play on this one phone. */
  shared: boolean;
  now(): number;
  move(data: object): void;
  /** Quick things that are not part of the rules, such as the position of a car. */
  live(data: object): void;
  onLive(listener: (from: string, data: any) => void): () => void;
}
/** Yellow, blue, green and red as on a Ludo board, and four more for larger rounds. */
export const COLOURS = ["#f2ab13", "#2f7de1", "#1c9a63", "#d93f5f", "#8250b4", "#e2702a", "#0f94a8", "#6f7687"];
/** The first name. "Player 2" and "Team 2" stay whole. */
export const first = (name: string) => /^\S+ \d$/.test(name) ? name : name.split(" ")[0];

/** Runs a piece of work again and again while the screen is shown. */
export function useTick(ms: number) {
  const tick = useSignal(0);
  useEffect(() => { const timer = setInterval(() => { tick.value++; }, ms); return () => clearInterval(timer); }, [ms]);
  return tick.value;
}
/** How much time is left, as a line that gets shorter. */
export function Timer({ until, total, now }: { until: number; total: number; now(): number }) {
  useTick(200);
  const left = Math.max(0, until - now());
  return <div class={`timer ${left < 6000 ? "soon" : ""}`} role="timer" aria-label={`${Math.ceil(left / 1000)} seconds left`}><i style={{ width: `${Math.min(100, left / total * 100)}%` }} /><span>{Math.ceil(left / 1000)}</span></div>;
}
/** Everyone at the table, with points and whose turn it is. */
export function Players({ table, turn, points, done, colours }: { table: Table; turn?: number; points?: (number | string)[]; done?: boolean[]; colours?: string[] }) {
  return (
    <ul class={`players n${Math.min(4, table.seats.length)}`}>{table.seats.map((seat, i) => (
      <li key={seat.id} class={`${turn === i ? "now" : ""} ${seat.kind === "left" ? "gone" : ""}`} style={{ "--seat": colours?.[i] ?? COLOURS[i] }}>
        <span class="seat-face">{seat.user ? <Avatar user={{ ...seat.user, online: false }} size={34} /> : <span class="seat-mark">{seat.kind === "bot" ? <Icon name="spark" size={18} /> : seat.name[0]}</span>}{done?.[i] && <i><Icon name="check" size={12} /></i>}</span>
        <span><strong>{!table.shared && table.me === i ? "You" : first(seat.name)}</strong>{table.setup.teams && <small>Team {i % 2 + 1}</small>}{seat.kind === "left" && <small>Left</small>}</span>{points && <b>{points[i]}</b>}
      </li>
    ))}</ul>
  );
}

/** Paper that falls once, for a good moment. */
export function Confetti() {
  const bits = useRef(Array.from({ length: 34 }, (_, i) => ({ left: Math.random() * 100, wait: Math.random() * .35, time: 1.1 + Math.random() * 1.1, turn: Math.random() * 900 - 450, drift: Math.random() * 120 - 60, colour: ["#ffc23d", "#2f7de1", "#1c9a63", "#d93f5f", "#fff"][i % 5] }))), over = useSignal(false);
  useEffect(() => { const timer = setTimeout(() => { over.value = true; }, 2700); return () => clearTimeout(timer); }, []);
  if (over.value || matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return <div class="confetti" aria-hidden="true">{bits.current.map((b, i) => <i key={i} style={{ left: `${b.left}%`, background: b.colour, "--turn": `${b.turn}deg`, "--drift": `${b.drift}px`, animationDelay: `${b.wait}s`, animationDuration: `${b.time}s` }} />)}</div>;
}

// ---------- Sounds, made in the browser, so there are no files to load ----------
let audio: AudioContext | null = null;
const air = () => { audio ??= new AudioContext(); if (audio.state === "suspended") audio.resume(); return audio; };
export const quiet = { on: localStorage.getItem("quiet") === "1", set(on: boolean) { this.on = on; localStorage.setItem("quiet", on ? "1" : "0"); } };
const SOUNDS = {
  tap: [[520, 0, .05]], step: [[640, 0, .04]], roll: [[190, 0, .04], [230, .07, .04], [180, .14, .04], [260, .21, .05]], six: [[523, 0, .09], [784, .09, .16]], hit: [[300, 0, .08], [200, .08, .1], [130, .17, .18]], home: [[523, 0, .1], [659, .1, .1], [784, .2, .2]],
  win: [[523, 0, .14], [659, .14, .14], [784, .28, .14], [1047, .42, .4]], lose: [[392, 0, .18], [330, .18, .3]], right: [[660, 0, .1], [990, .1, .18]], wrong: [[220, 0, .22]], turn: [[700, 0, .07], [880, .09, .1]], count: [[440, 0, .12]], go: [[880, 0, .4]], boost: [[400, 0, .08], [600, .07, .08], [900, .14, .16]], crash: [[110, 0, .25]],
  coin: [[988, 0, .06], [1319, .05, .14]], star: [[784, 0, .08], [988, .08, .08], [1319, .16, .26]], horn: [[370, 0, .28], [466, 0, .28]], fine: [[330, 0, .16], [262, .16, .28]], shield: [[440, 0, .1], [660, .08, .16]], done: [[659, 0, .1], [880, .1, .12], [1175, .22, .26]],
} satisfies Record<string, number[][]>;
export function sound(name: keyof typeof SOUNDS) {
  if (quiet.on || document.hidden) return;
  try {
    if (!air()) return;
    for (const [pitch, wait, length] of SOUNDS[name]) {
      const tone = audio!.createOscillator(), volume = audio!.createGain(), at = audio!.currentTime + wait;
      tone.type = name === "roll" || name === "crash" ? "square" : "triangle";
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0.09, at);
      volume.gain.exponentialRampToValueAtTime(0.001, at + length);
      tone.connect(volume).connect(audio!.destination);
      tone.start(at);
      tone.stop(at + length);
    }
  } catch { /* a browser without sound */ }
}
/** The sound of a motor, and a siren when asked. Silent until it is fed with numbers, and it must be stopped. */
export function motor() {
  let parts: { low: OscillatorNode; high: OscillatorNode; filter: BiquadFilterNode; volume: GainNode; siren: OscillatorNode; alarm: GainNode } | null = null;
  const make = () => {
    const a = air(), low = a.createOscillator(), high = a.createOscillator(), filter = a.createBiquadFilter(), volume = a.createGain(), siren = a.createOscillator(), alarm = a.createGain();
    low.type = "sawtooth"; high.type = "square"; siren.type = "triangle"; filter.type = "lowpass"; volume.gain.value = alarm.gain.value = 0;
    low.connect(filter); high.connect(filter); filter.connect(volume).connect(a.destination); siren.connect(alarm).connect(a.destination);
    low.start(); high.start(); siren.start();
    return { low, high, filter, volume, siren, alarm };
  };
  return {
    /** `speed` from 0 to about 1.4, `push` is how hard the motor works. */
    set(speed: number, push: number, police = 0) {
      try {
        if (quiet.on || document.hidden) { if (parts) parts.volume.gain.value = parts.alarm.gain.value = 0; return; }
        parts ??= make();
        const t = audio!.currentTime, gear = speed < .02 ? 0 : (speed * 4.2) % 1, pitch = 46 + speed * 62 + gear * 34;
        parts.low.frequency.setTargetAtTime(pitch, t, .05); parts.high.frequency.setTargetAtTime(pitch * .5, t, .05);
        parts.filter.frequency.setTargetAtTime(240 + speed * 520 + push * 420, t, .08); parts.volume.gain.setTargetAtTime(speed > .01 || push ? .022 + push * .02 : .008, t, .08);
        parts.siren.frequency.setTargetAtTime(Math.floor(t * 2) % 2 ? 700 : 930, t, .06); parts.alarm.gain.setTargetAtTime(police * .022, t, .1);
      } catch { /* a browser without sound */ }
    },
    stop() { try { for (const n of parts ? [parts.low, parts.high, parts.siren] : []) n.stop(); parts?.volume.disconnect(); parts?.alarm.disconnect(); } catch { /* already stopped */ } parts = null; },
  };
}
