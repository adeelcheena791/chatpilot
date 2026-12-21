/** Messages by sound to the phones in the same room. Works without internet and without an account. */
import { signal, useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { bytesOf, fit, Listener, NAME_MOST, secondsFor, TEXT_MOST, toSound, type AirKind, type AirMessage, type Heard } from "../shared/air.ts";
import { info } from "../shared/games/types.ts";
import { timeOf } from "./lib.ts";
import { room } from "./play.ts";
import { ask, friends, go, me, online, problem, say } from "./store.ts";
import { Field, Icon, IconButton } from "./ui.tsx";

type State = "playing" | "waiting" | "heard" | "silent" | "sent";
interface Entry extends AirMessage { own: boolean; at: number; state?: State }
/** Kept only until the app is closed. */
const entries = signal<Entry[]>([]);
const ears = signal<"off" | "asking" | "on">("off"), incoming = signal(-1), speaking = signal(false);
const patch = (id: number, change: Partial<Entry>) => { entries.value = entries.value.map(e => e.own && e.id === id ? { ...e, ...change } : e); };

// ---------- Microphone and speaker ----------
let audio: AudioContext | null = null, stream: MediaStream | null = null, look: AnalyserNode | null = null, listener: Listener | null = null, turn = 0, refused = false;
async function speaker(): Promise<AudioContext> {
  if (!audio) {
    audio = new AudioContext();
    look = audio.createAnalyser();
    look.fftSize = 2048;
    look.smoothingTimeConstant = 0.2;
  }
  if (audio.state !== "running") await audio.resume();
  return audio;
}
async function listen(): Promise<void> {
  if (ears.value !== "off") return;
  const mine = ++turn;
  ears.value = "asking";
  try {
    const context = await speaker();
    if (!navigator.mediaDevices || !context.audioWorklet) throw new Error("This browser cannot listen. You can still send.");
    // The filters for phone calls would remove the tones.
    const sound = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .catch(() => { refused = true; throw new Error("Allow the microphone for this site to receive messages. You can still send."); });
    const drop = () => sound.getTracks().forEach(t => t.stop());
    if (mine !== turn) return drop();
    try { await context.audioWorklet.addModule("/ear.js"); } catch { drop(); throw new Error("Listening could not start. Try again."); }
    if (mine !== turn) return drop();
    stream = sound;
    listener = new Listener(context.sampleRate, heard);
    const ear = new AudioWorkletNode(context, "ear", { numberOfOutputs: 0 }), from = context.createMediaStreamSource(sound);
    ear.port.onmessage = e => { if (!speaking.peek() && mine === turn) listener?.push(e.data); };
    from.connect(ear);
    from.connect(look!);
    sound.getTracks()[0].onended = quiet;
    refused = false;
    ears.value = "on";
  } catch (error) {
    if (mine !== turn) return;
    ears.value = "off";
    throw error;
  }
}
function quiet() {
  turn++;
  stream?.getTracks().forEach(t => t.stop());
  audio?.close().catch(() => {});
  stream = listener = audio = look = null;
  ears.value = "off";
  incoming.value = -1;
  speaking.value = false;
}
/** Plays a message. The own microphone is ignored meanwhile. */
async function play(message: AirMessage): Promise<void> {
  speaking.value = true;
  incoming.value = -1;
  try {
    const context = await speaker(), sound = toSound(message, context.sampleRate), buffer = context.createBuffer(1, sound.length, context.sampleRate), source = context.createBufferSource();
    buffer.getChannelData(0).set(sound);
    source.buffer = buffer;
    source.connect(context.destination);
    source.connect(look!);
    await new Promise<void>(done => { source.onended = () => done(); setTimeout(done, buffer.duration * 1000 + 1500); source.start(); });
    await new Promise(done => setTimeout(done, 120)); // the last echo
    listener?.reset();
  } finally { speaking.value = false; }
}

// ---------- Messages ----------
function heard(sound: Heard) {
  if (sound.type === "hearing") { incoming.value = sound.part; return; }
  incoming.value = -1;
  if (sound.type === "lost") return say("A message came, but it was not clear. Move closer and ask to send it again.");
  const { message } = sound;
  if (message.kind === "heard") return patch(message.id, { state: "heard" });
  // Only what a username or a room code can look like becomes a button.
  if ((message.kind === "profile" && !/^\w{3,20}$/.test(message.text)) || (message.kind === "game" && !/^[A-Z]{5}( \w+)?$/.test(message.text))) return;
  if (!entries.value.some(e => !e.own && e.id === message.id && e.from === message.from && e.text === message.text)) {
    entries.value = [...entries.value, { ...message, own: false, at: Date.now() }].slice(-60);
    navigator.vibrate?.(60);
  }
  // The pause differs, so that two phones rarely answer at once.
  setTimeout(() => { if (ears.peek() === "on" && !speaking.peek() && !listener?.busy) play({ kind: "heard", id: message.id, from: "", text: "" }).catch(() => {}); }, 300 + Math.random() * 900);
}
async function deliver(message: AirMessage) {
  if (speaking.value || ears.value === "asking") return;
  const { id } = message;
  if (entries.value.some(e => e.own && e.id === id)) patch(id, { state: "playing" });
  else entries.value = [...entries.value, { ...message, own: true, at: Date.now(), state: "playing" as const }].slice(-60);
  try {
    if (!refused) await listen().catch(problem); // to hear the answer
    await play(message);
    patch(id, { state: ears.value === "on" ? "waiting" : "sent" });
    setTimeout(() => { if (entries.value.find(e => e.own && e.id === id)?.state === "waiting") patch(id, { state: "silent" }); }, 4500);
  } catch { patch(id, { state: "silent" }); problem(new Error("The sound could not be played. Try again.")); }
}
const STATES: Record<State, string> = { playing: "playing", waiting: "waiting for an answer", heard: "heard by a phone nearby", silent: "no answer. Turn up the volume or move closer.", sent: "played" };

/** The sound as a picture that moves along. A message shows up as rows of yellow dots. */
function Picture() {
  const ref = useRef<HTMLCanvasElement>(null), moving = ears.value === "on" || speaking.value;
  useEffect(() => {
    const canvas = ref.current!, paper = canvas.getContext("2d")!, dense = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * dense);
    canvas.height = Math.round(canvas.clientHeight * dense);
    paper.fillStyle = "#0b1438";
    paper.fillRect(0, 0, canvas.width, canvas.height);
    if (!moving) return;
    let frame = 0, last = 0, levels = new Uint8Array(0);
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (!look || !audio || now - last < 30) return;
      last = now;
      if (levels.length !== look.frequencyBinCount) levels = new Uint8Array(look.frequencyBinCount);
      look.getByteFrequencyData(levels);
      const step = Math.round(3 * dense), { width, height } = canvas, rows = 100, bin = audio.sampleRate / look.fftSize;
      paper.drawImage(canvas, -step, 0);
      paper.fillStyle = "#0b1438";
      paper.fillRect(width - step, 0, step, height);
      for (let i = 0; i < rows; i++) {
        const level = Math.max(0, levels[Math.round((1350 + i * 47.6) / bin)] / 255 - 0.3) / 0.6;
        if (level < 0.06) continue;
        paper.fillStyle = level > 0.5 ? `rgb(255 194 61 / ${Math.min(1, level)})` : `rgb(92 138 230 / ${level * 1.6})`;
        paper.fillRect(width - step, height - (i + 1) * height / rows, step, Math.ceil(height / rows));
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [moving]);
  return <canvas ref={ref} aria-hidden="true" />;
}

export function Near() {
  const text = useSignal(""), name = useSignal(localStorage.getItem("near-name") ?? ""), end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = () => { if (!document.hidden) audio?.resume().catch(() => {}); };
    document.addEventListener("visibilitychange", back);
    return () => { document.removeEventListener("visibilitychange", back); quiet(); };
  }, []);
  useEffect(() => { if (entries.value.length) end.current?.scrollIntoView({ block: "nearest" }); }, [entries.value.length]);
  const from = fit((me.value?.name ?? name.value).trim(), NAME_MOST), words = text.value.trim(), left = TEXT_MOST - bytesOf(words), on = ears.value === "on";
  const busy = speaking.value || ears.value === "asking";
  const create = (kind: AirKind, value: string) => deliver({ kind, id: crypto.getRandomValues(new Uint16Array(1))[0], from, text: value });
  const submit = () => {
    if (!words || busy) return;
    if (!from) return problem(new Error("Write your name first."));
    if (left < 0) return problem(new Error("This message is too long to send by sound."));
    if (!me.value) localStorage.setItem("near-name", name.value.trim());
    create("text", words);
    text.value = "";
  };
  const what = (e: Entry) => {
    if (e.kind === "profile") return e.own ? `Your username, @${e.text}` : `Add me on ChatPilot: @${e.text}`;
    if (e.kind !== "game") return e.text;
    const [code, game] = e.text.split(" ");
    return `${e.own ? "Invitation to" : "Let's play"} ${info(game ?? "")?.name ?? "a game"}, code ${code}`;
  };
  return (
    <div class="page near">
      <header class="page-top"><IconButton icon="back" label="Back" onClick={() => go(me.value ? "/people" : "/")} /><h1>Sound messages</h1></header>
      <section class="near-ear">
        <Picture />
        <div><p role="status"><strong>{speaking.value ? "Sending by sound" : incoming.value >= 0 ? `Receiving, ${Math.round(incoming.value * 100)}%` : on ? "Listening" : "Your phone can talk to the phone beside it"}</strong>
          <small>{on || speaking.value ? "Yellow dots are the letters of a message" : "Text travels as short tones. No internet, Wi-Fi or Bluetooth is needed."}</small></p>
          <button type="button" class={on ? "plain" : "primary"} disabled={ears.value === "asking"} onClick={() => { if (on) quiet(); else listen().catch(problem); }}><Icon name={on ? "micoff" : "mic"} size={20} /> {on ? "Stop" : "Start listening"}</button></div>
      </section>
      {!entries.value.length && <ol class="near-steps"><li>Open this page on both phones and tap Start listening.</li><li>Turn the volume up and keep the phones within about a metre.</li><li>Write something short and send it.</li></ol>}
      <ul class="near-list" aria-live="polite">{entries.value.map(e => (
        <li key={`${e.own}${e.id}${e.at}`} class={e.own ? "own" : ""}>
          {!e.own && <small><bdi>{e.from}</bdi></small>}
          <p dir="auto">{what(e)}</p>
          {!e.own && e.kind === "profile" && (!me.value ? <button type="button" class="primary" onClick={() => go(`/u/${e.text}`)}>Open profile</button>
            : friends.value.some(f => f.username === e.text) ? <small>You are friends already. </small>
            : me.value.username !== e.text && <button type="button" class="primary" disabled={!online.value} onClick={() => ask("request", { username: e.text }).then(() => say(`Request sent to @${e.text}`), problem)}>{online.value ? "Add friend" : "Add when you are online"}</button>)}
          {!e.own && e.kind === "game" && <button type="button" class="primary" onClick={() => go(`/play/${e.text.slice(0, 5)}`)}>Join the game</button>}
          <small>{timeOf(e.at)}{e.state && `, ${STATES[e.state]}`} {(e.state === "silent" || e.state === "sent") && <button type="button" class="link" disabled={busy} onClick={() => deliver({ kind: e.kind, id: e.id, from: e.from, text: e.text })}>Send again</button>}</small>
        </li>))}</ul>
      <div ref={end} />
      <form class="near-write" onSubmit={e => { e.preventDefault(); submit(); }}>
        {!me.value && <Field label="Your name" value={name.value} maxLength={20} autoComplete="name" onInput={e => { name.value = e.currentTarget.value; }} />}
        <label class="field"><span>Message</span><textarea rows={2} dir="auto" value={text.value} onInput={e => { text.value = e.currentTarget.value; }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } }} />
          <small class={left < 0 ? "bad" : ""}>{left < 0 ? "Too long. Make it shorter" : words ? `Takes ${Math.ceil(secondsFor(from, words))} seconds to play` : "Any language, up to about 120 English letters"}</small></label>
        <div class="buttons start">
          <button type="submit" class="primary" disabled={!words || left < 0 || busy}><Icon name="sound" size={20} /> Send by sound</button>
          {me.value && !me.value.guest && <button type="button" class="plain" disabled={busy} onClick={() => create("profile", me.value!.username)}>Share my username</button>}
          {room.value && <button type="button" class="plain" disabled={busy} onClick={() => create("game", `${room.value!.code} ${room.value!.game}`)}>Invite to my game</button>}
        </div>
        <p class="fine">Every phone that listens nearby receives it, and anyone can write any name, so do not send secrets. Nothing goes to a server, and the messages disappear when you close the app.</p>
      </form>
    </div>
  );
}
