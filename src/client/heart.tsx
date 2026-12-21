/** Share a real heartbeat. The camera reads it from a fingertip, and the friend sees and feels every beat. */
import { signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { Pulse, type Reading } from "../shared/pulse.ts";
import type { Chat, User } from "../shared/types.ts";
import { ask, onPush, online, problem, say, send } from "./store.ts";
import { Icon, Modal } from "./ui.tsx";

/** Friends who share their heartbeat right now, with their beats a minute. */
export const hearts = signal<Record<string, number>>({});
const followers = new Set<(user: string) => void>(), timers = new Map<string, number>(), ahead = new Map<string, number>();
const gone = (user: string) => { clearTimeout(timers.get(user)); ahead.delete(user); const { [user]: _, ...rest } = hearts.value; hearts.value = rest; };
onPush(push => {
  if (push.ev !== "pulse") return;
  const { userId, bpm, at } = push;
  if (!bpm) return gone(userId);
  clearTimeout(timers.get(userId));
  timers.set(userId, window.setTimeout(() => gone(userId), 7000));
  if (hearts.value[userId] !== bpm) hearts.value = { ...hearts.value, [userId]: bpm };
  // The internet delivers unevenly. A short, steady delay keeps the real rhythm.
  const offset = Math.min(ahead.get(userId) ?? Infinity, Date.now() - at);
  ahead.set(userId, offset);
  setTimeout(() => followers.forEach(f => f(userId)), Math.max(0, Math.min(700, at + offset + 220 - Date.now())));
});

// ---------- What a beat looks, sounds and feels like ----------
let audio: AudioContext | null = null;
/** Must be called in a tap, or the browser stays silent. */
const wake = () => { audio ??= new AudioContext(); audio.resume().catch(() => {}); };
function thump(shake: boolean) {
  if (shake) navigator.vibrate?.([55, 95, 35]);
  if (audio?.state !== "running") return;
  for (const [late, size] of [[0, 0.5], [0.15, 0.3]]) {
    const start = audio.currentTime + late, tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.setValueAtTime(120, start);
    tone.frequency.exponentialRampToValueAtTime(48, start + 0.1);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(size, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.16);
  }
}
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const beat = (heart: Element | null) => heart?.animate(calm() ? [{ opacity: 1 }, { opacity: 0.6, offset: 0.3 }, { opacity: 1 }]
  : [{ transform: "scale(1)" }, { transform: "scale(1.2)", offset: 0.16 }, { transform: "scale(1.04)", offset: 0.36 }, { transform: "scale(1.12)", offset: 0.5 }, { transform: "scale(1)" }], { duration: 380, easing: "ease-out" });
const Heart = ({ of, size }: { of: { current: SVGSVGElement | null }; size: number }) => (
  <svg ref={of} class="heart" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.500S3 15.200 3 8.900A4.900 4.900 0 0 1 12 6.200a4.900 4.900 0 0 1 9 2.700c0 6.300-9 11.600-9 11.600z" /></svg>
);

// ---------- The camera ----------
async function finger(video: HTMLVideoElement, tell: (reading: Reading) => void, lost: () => void): Promise<() => void> {
  if (!navigator.mediaDevices) throw new Error("This browser cannot use the camera.");
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } } })
    .catch(error => { throw new Error(error.name === "NotAllowedError" ? "Allow the camera for this site to read your pulse." : "The camera cannot be used now. Another app or a call may be using it."); });
  const track = stream.getVideoTracks()[0], canvas = document.createElement("canvas"), pulse = new Pulse();
  let on = true, light = 0;
  const stop = () => { on = false; clearTimeout(light); track.onended = null; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  track.onended = () => { stop(); lost(); };
  canvas.width = 48;
  canvas.height = 36;
  const paper = canvas.getContext("2d", { willReadFrequently: true })!;
  const frame = (time: number) => {
    if (!on) return;
    paper.drawImage(video, 0, 0, 48, 36);
    const { data } = paper.getImageData(0, 0, 48, 36), count = data.length / 4;
    let r = 0, g = 0, b = 0, square = 0;
    for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; square += data[i] ** 2; }
    r /= count;
    tell(pulse.add(time, [r, g / count, b / count], Math.sqrt(Math.max(0, square / count - r * r))));
    next();
  };
  const next = () => { if (!on) return; if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(frame); else requestAnimationFrame(frame); };
  video.srcObject = stream;
  try { await video.play(); } catch { stop(); throw new Error("The camera did not start. Try again."); }
  // Most Android phones can switch the light on from a website. It helps a lot, but daylight works too.
  const shine = () => { if (on && (track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] }).catch(() => {}); };
  shine();
  light = window.setTimeout(shine, 900);
  next();
  return stop;
}

export function HeartSheet({ chat, user, onClose }: { chat: Chat; user: User; onClose(): void }) {
  const phase = useSignal<"off" | "starting" | "on">("off"), covered = useSignal(false), bpm = useSignal<number | null>(null), since = useRef(0), slow = useSignal(false), ready = useSignal(false);
  const box = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), line = useRef<HTMLCanvasElement>(null), mine = useRef<SVGSVGElement>(null), theirs = useRef<SVGSVGElement>(null);
  const stop = useRef<(() => void) | null>(null), closed = useRef(false), told = useRef(false), beats = useRef<number[]>([]), waves = useRef<number[]>([]);
  const theirBpm = hearts.value[user.id], on = phase.value === "on", apart = bpm.value && theirBpm ? Math.abs(bpm.value - theirBpm) : null;
  const tellEnd = () => { if (told.current) ask("pulse", { userId: user.id, bpm: null }).catch(() => {}); told.current = false; };
  const end = () => {
    stop.current?.();
    stop.current = null;
    tellEnd();
    beats.current = [];
    waves.current = [];
    bpm.value = null;
    covered.value = ready.value = slow.value = false;
    phase.value = "off";
  };
  useEffect(() => {
    const follow = (id: string) => { if (id === user.id) { beat(theirs.current); thump(!stop.current); } }; // shaking this phone would disturb its own reading
    const hidden = () => { if (document.hidden && stop.current) end(); };
    followers.add(follow);
    document.addEventListener("visibilitychange", hidden);
    return () => { closed.current = true; followers.delete(follow); document.removeEventListener("visibilitychange", hidden); end(); };
  }, []);
  useEffect(() => {
    if (!on) return;
    let lock: WakeLockSentinel | null = null, done = false;
    navigator.wakeLock?.request("screen").then(l => { if (done) l.release(); else lock = l; }, () => {});
    return () => { done = true; lock?.release().catch(() => {}); };
  }, [on]);

  const draw = (wave: number) => {
    const canvas = line.current, list = waves.current;
    list.push(wave);
    if (list.length > 130) list.shift();
    if (!canvas?.clientWidth) return;
    const dense = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * dense), h = Math.round(canvas.clientHeight * dense), paper = canvas.getContext("2d")!;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    paper.clearRect(0, 0, w, h);
    paper.strokeStyle = "#ffc23d";
    paper.lineWidth = 3 * dense;
    paper.lineJoin = "round";
    paper.beginPath();
    list.forEach((v, i) => paper.lineTo(w - (list.length - 1 - i) * w / 129, h / 2 - v * h * 0.42));
    paper.stroke();
  };
  const took = (reading: Reading) => {
    if (reading.finger !== covered.value) { covered.value = reading.finger; since.current = Date.now(); }
    if (!reading.finger && beats.current.length) { beats.current = []; ready.value = false; tellEnd(); }
    slow.value = reading.finger && !reading.bpm && Date.now() - since.current > 14_000;
    bpm.value = reading.bpm;
    draw(reading.wave);
    if (!reading.beat || !reading.bpm) return;
    beat(mine.current);
    const at = Math.round(reading.beat), last = beats.current.at(-1);
    // A missing beat would be a wrong rhythm, so the recording starts again after one.
    if (last && at - last > 1800) beats.current = [];
    beats.current = [...beats.current, at].slice(-21);
    ready.value = beats.current.length > 8;
    if (online.value) { told.current = true; ask("pulse", { userId: user.id, bpm: reading.bpm, at }).catch(() => {}); }
  };
  const start = async () => {
    if (phase.value !== "off") return;
    wake();
    phase.value = "starting";
    try {
      const halt = await finger(video.current!, took, () => { end(); say("The camera was stopped"); });
      if (closed.current) return halt();
      stop.current = halt;
      phase.value = "on";
    } catch (error) { if (!closed.current) { phase.value = "off"; problem(error); } }
  };
  const keep = () => {
    const list = beats.current, gaps = list.slice(1).map((time, i) => time - list[i]);
    if (!gaps.length) return;
    send(chat.id, { kind: "pulse", meta: { bpm: Math.round(60_000 * gaps.length / (list.at(-1)! - list[0])), gaps } });
    box.current?.closest("dialog")?.close();
  };
  const help = phase.value === "starting" ? "Starting the camera…"
    : !on ? (theirBpm ? `This is ${user.name}'s real heartbeat, right now.` : `Your camera sees your pulse in your fingertip. ${user.name} then sees and hears each beat, and feels it on most Android phones.`)
    : !covered.value ? "Cover the back camera and its light with one fingertip, until the ring is green."
    : slow.value ? "Press more lightly, keep still, and try a brighter place." : !bpm.value ? "Hold still. Finding your rhythm…"
    : !online.value ? "You are offline, so nobody receives this now." : user.online ? `${user.name} can follow your heart in this chat now.` : `${user.name} is not here now. Send it as a message for later.`;
  return (
    <Modal title="Heartbeat" onClose={onClose} class="heart-sheet">
      <div ref={box} class="heart-stage">
        {theirBpm && <figure><Heart of={theirs} size={on ? 80 : 132} /><figcaption><strong>{theirBpm}</strong><small>{user.name}, beats a minute</small></figcaption></figure>}
        {(on || !theirBpm) && <figure class="mine"><Heart of={mine} size={theirBpm ? 80 : 132} /><figcaption><strong>{bpm.value ?? "–"}</strong><small>You, beats a minute</small></figcaption></figure>}
      </div>
      {apart !== null && <p class="heart-both">{apart <= 3 ? "Your hearts beat at almost the same speed" : `${apart} beats a minute apart`}</p>}
      <div class={`heart-read ${on ? "" : "off"}`}><video ref={video} class={covered.value ? "covered" : ""} playsInline muted aria-hidden="true" /><canvas ref={line} aria-hidden="true" /></div>
      <p role="status" class="heart-help">{help}</p>
      <div class="buttons">
        {on ? <><button type="button" class="plain" onClick={end}>Stop</button><button type="button" class="primary" disabled={!ready.value} onClick={keep}>Send as a message</button></>
          : <button type="button" class="primary" disabled={phase.value === "starting"} onClick={start}>{theirBpm ? "Add my heartbeat" : "Start"}</button>}
      </div>
      <p class="fine">The camera picture never leaves your phone. Only the beats are sent, and they are stored only if you send them as a message. This is for fun and not a medical device.</p>
    </Modal>
  );
}

/** A heartbeat that was sent as a message. It plays again with its real rhythm. */
export function HeartNote({ bpm, gaps, own }: { bpm: number; gaps: number[]; own: boolean }) {
  const heart = useRef<SVGSVGElement>(null), timer = useRef(0), playing = useSignal(false);
  const halt = () => { clearTimeout(timer.current); playing.value = false; };
  useEffect(() => halt, []);
  const play = () => {
    if (playing.value) return halt();
    wake();
    playing.value = true;
    const step = (i: number) => {
      beat(heart.current);
      thump(true);
      if (i < gaps.length) timer.current = window.setTimeout(step, gaps[i], i + 1); else playing.value = false;
    };
    timer.current = window.setTimeout(step, 150, 0);
  };
  return <button type="button" class="heart-note" onClick={play}><Heart of={heart} size={46} /><span><strong>{bpm} beats a minute</strong><small>{playing.value ? "Tap to stop" : own ? "Your heartbeat" : "Tap to feel it"}</small></span></button>;
}
/** Shown in a chat while the friend shares their heartbeat. */
export const HeartBeside = ({ user, onOpen }: { user: User; onOpen(): void }) => hearts.value[user.id]
  ? <button type="button" class="beamed" onClick={() => { wake(); onOpen(); }}><Icon name="heart" size={20} /> {user.name} is sharing their heartbeat. Feel it</button> : null;
