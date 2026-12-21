/** Voice and video calls. Sound and picture go straight from one browser to the other. */
import { effect, signal } from "@preact/signals";
import { callCode } from "../shared/safety.ts";
import type { Chat, Push, User } from "../shared/types.ts";
import { ask, http, notify, Offline, onCall, online, otherPerson, problem, say } from "./store.ts";

export interface Call {
  id: string; peer: User; video: boolean;
  phase: "calling" | "ringing" | "connecting" | "active" | "ended";
  note: string; since: number; muted: boolean; camera: boolean; sharing: boolean; peerCamera: boolean;
  /** Equal on both phones when nobody sits between them. */
  code?: string;
}
export const call = signal<Call | null>(null);
/** True while the call is only a bar at the top, so that people can chat or play during it. */
export const callSmall = signal(false);
/** A group call also uses the microphone. Set by talk.ts. */
export const otherCall = { active: () => false };
export const localStream = signal<MediaStream | null>(null);
export const remoteStream = signal<MediaStream | null>(null);

let pc: RTCPeerConnection | null = null, polite = false, waitingCandidates: RTCIceCandidateInit[] = [], early: any[] = [];
let timer = 0, ringer: { stop(): void } | null = null, wakeLock: { release(): Promise<void> } | null = null;

/** False once this call was hung up or replaced, even while its last screen is still fading out. */
const alive = (id: string) => call.value?.id === id && call.value.phase !== "ended";
const stop = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

const patch = (change: Partial<Call>) => { if (call.value) call.value = { ...call.value, ...change }; };
const tell = (type: string, data?: unknown) => ask("call", { callId: call.value?.id, type, data });
const signalPeer = (data: unknown) => { tell("signal", data).catch(() => {}); };

/** A soft two-note tone made in the browser, so there is no sound file to load. */
function ring(incoming: boolean) {
  ringer?.stop();
  const audio = new AudioContext();
  const play = () => {
    const notes = incoming ? [659, 880, 659, 880] : [440];
    notes.forEach((frequency, i) => {
      const tone = audio.createOscillator(), volume = audio.createGain(), at = audio.currentTime + i * 0.22, length = incoming ? 0.2 : 0.9;
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(incoming ? 0.14 : 0.05, at + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.001, at + length);
      tone.connect(volume).connect(audio.destination);
      tone.start(at);
      tone.stop(at + length);
    });
    if (incoming) navigator.vibrate?.([200, 120, 200]);
  };
  play();
  const repeat = setInterval(play, 2600);
  ringer = { stop: () => { clearInterval(repeat); audio.close(); navigator.vibrate?.(0); ringer = null; } };
}

export async function getMedia(video: boolean): Promise<MediaStream> {
  if (!navigator.mediaDevices) throw new Error("This browser cannot make calls. Try the newest Chrome, Edge, Firefox or Safari.");
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: video && { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } });
  } catch (error) {
    const name = (error as Error).name;
    if (video && (name === "NotFoundError" || name === "NotReadableError")) {
      say("No camera was found, so this is a voice call.");
      return getMedia(false);
    }
    if (name === "NotAllowedError") throw new Error(`Allow the microphone${video ? " and camera" : ""} for this site, then call again.`);
    throw new Error("No working microphone was found.");
  }
}

async function prepare() {
  const { iceServers } = await http<{ iceServers: RTCIceServer[] }>("ice").catch(() => ({ iceServers: [] }));
  if (!call.value || call.value.phase === "ended") return;
  const connection = pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" });
  const remote = new MediaStream();
  remoteStream.value = remote;
  connection.ontrack = ({ track }) => {
    remote.addTrack(track);
    remoteStream.value = new MediaStream(remote.getTracks());
  };
  connection.onicecandidate = ({ candidate }) => { if (candidate) signalPeer({ candidate: candidate.toJSON() }); };
  connection.onconnectionstatechange = () => {
    const state = connection.connectionState;
    if (state === "connected") {
      clearTimeout(timer);
      patch({ phase: "active", note: "", since: call.value?.since || Date.now() });
      const keys = [connection.localDescription, connection.remoteDescription].map(d => d?.sdp.match(/a=fingerprint:\S+ (\S+)/)?.[1] ?? "");
      if (call.value && keys.every(Boolean)) { const { id } = call.value; callCode(id, keys).then(code => { if (alive(id)) patch({ code }); }); }
      navigator.wakeLock?.request("screen").then(lock => { wakeLock = lock; }, () => {});
    } else if (state === "disconnected" || state === "failed") {
      patch({ note: "Reconnecting" });
      if (state === "failed" && !polite) offer(true).catch(() => {});
      clearTimeout(timer);
      timer = window.setTimeout(() => hangUp("The call was lost because the connection dropped."), 20_000);
    }
  };
  for (const data of early.splice(0)) await handleSignal(data);
}

async function offer(restart = false) {
  if (!pc) return;
  if (!pc.getTransceivers().length) {
    // Both a sound and a picture channel are opened, so a camera can be switched on later without a new setup.
    pc.addTransceiver(localStream.value!.getAudioTracks()[0], { direction: "sendrecv" });
    pc.addTransceiver(localStream.value!.getVideoTracks()[0] ?? "video", { direction: "sendrecv" });
  }
  await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }));
  signalPeer({ description: pc.localDescription });
}

async function handleSignal(data: any) {
  if (!pc) { early.push(data); return; }
  if (data.description) {
    await pc.setRemoteDescription(data.description);
    for (const candidate of waitingCandidates.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
    if (data.description.type === "offer") {
      const [audio, video] = pc.getTransceivers();
      audio.direction = video.direction = "sendrecv";
      await audio.sender.replaceTrack(localStream.value?.getAudioTracks()[0] ?? null);
      await video.sender.replaceTrack(localStream.value?.getVideoTracks()[0] ?? null);
      await pc.setLocalDescription(await pc.createAnswer());
      signalPeer({ description: pc.localDescription });
    }
    signalPeer({ camera: call.value?.camera });
  } else if (data.candidate) {
    if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
    else waitingCandidates.push(data.candidate);
  } else if (typeof data.camera === "boolean") patch({ peerCamera: data.camera });
}

export async function startCall(chat: Chat, video: boolean) {
  const peer = otherPerson(chat);
  if (!peer || call.value) return;
  if (otherCall.active()) return say("Leave the group call first.", true);
  callSmall.value = false;
  polite = false;
  const id = crypto.randomUUID();
  call.value = { id, peer, video, phase: "calling", note: "", since: 0, muted: false, camera: video, sharing: false, peerCamera: video };
  try {
    const stream = await getMedia(video);
    if (!alive(id)) return stop(stream);
    localStream.value = stream;
    patch({ camera: stream.getVideoTracks().length > 0 });
    const { reachable, answer: theirs } = await ask<{ reachable: boolean; answer?: string }>("call_start", { chatId: chat.id, callId: id, video });
    if (!alive(id)) return theirs ? undefined : end(id);
    if (theirs) {
      polite = true;
      patch({ id: theirs, phase: "connecting" });
      return await accept(theirs);
    }
    if (!reachable) patch({ note: `${peer.name} is offline and will see a missed call` });
    ring(false);
    timer = window.setTimeout(() => hangUp(`${peer.name} did not answer.`), reachable ? 45_000 : 8000);
  } catch (error) {
    if (alive(id)) finish("");
    problem(error);
  }
}

/** Tell the server that this person takes the call, and wait for the other side to send its sound and picture. */
async function accept(id: string) {
  try {
    await prepare();
    if (!alive(id)) return;
    await tell("accept");
  } catch (error) {
    // Another tab may have answered already, so do not end the call there.
    if (alive(id)) { if (error instanceof Offline) hangUp("The connection dropped."); else finish("This call was answered on another device or has ended."); }
    return;
  }
  if (!alive(id) || call.value!.phase === "active") return;
  clearTimeout(timer);
  timer = window.setTimeout(() => hangUp("The call could not connect. One of the networks may be blocking calls."), 30_000);
}

export async function answer() {
  const current = call.value;
  if (current?.phase !== "ringing") return;
  ringer?.stop();
  clearTimeout(timer);
  patch({ phase: "connecting" });
  try {
    const stream = await getMedia(current.video);
    if (!alive(current.id)) return stop(stream);
    localStream.value = stream;
    patch({ camera: stream.getVideoTracks().length > 0 });
  } catch (error) {
    if (alive(current.id)) hangUp("");
    return problem(error);
  }
  await accept(current.id);
}

/** Hang-ups that could not be sent yet, because the connection was down. */
const unsent = new Set<string>();
function end(id: string) { ask("call", { callId: id, type: "end" }).catch(error => { if (error instanceof Offline) unsent.add(id); }); }
effect(() => { if (online.value) for (const id of unsent) { unsent.delete(id); end(id); } });

export function hangUp(note = "") {
  const current = call.value;
  if (!current || current.phase === "ended") return;
  end(current.id);
  finish(note);
}
function stopLocal() {
  localStream.value?.getTracks().forEach(track => track.stop());
  localStream.value = null;
}
function finish(note: string) {
  ringer?.stop();
  clearTimeout(timer);
  stopLocal();
  if (pc) { pc.onconnectionstatechange = null; pc.close(); }
  pc = null;
  waitingCandidates = [];
  early = [];
  cameraBefore = false;
  remoteStream.value = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  const ended = call.value?.id;
  patch({ phase: "ended", note });
  setTimeout(() => { if (call.value?.id === ended) call.value = null; }, note ? 2500 : 400);
}

export function toggleMute() {
  const muted = !call.value?.muted;
  localStream.value?.getAudioTracks().forEach(track => { track.enabled = !muted; });
  patch({ muted });
}
let cameraBefore = false;
async function showVideo(track: MediaStreamTrack | null) {
  const stream = localStream.value;
  if (!stream) return track?.stop();
  for (const old of stream.getVideoTracks()) { stream.removeTrack(old); old.stop(); }
  if (track) stream.addTrack(track);
  await pc?.getTransceivers()[1]?.sender.replaceTrack(track);
  localStream.value = new MediaStream(stream.getTracks());
  patch({ camera: !!track });
  signalPeer({ camera: !!track });
}
export async function toggleCamera() {
  const id = call.value?.id ?? "";
  try {
    if (call.value?.camera && !call.value.sharing) return await showVideo(null);
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, facingMode: "user" } });
    if (!alive(id)) return stop(stream);
    await showVideo(stream.getVideoTracks()[0]);
    patch({ sharing: false });
  } catch { say("The camera could not be turned on. Check that this site may use it.", true); }
}
export async function toggleShare() {
  if (call.value?.sharing) {
    if (cameraBefore) return toggleCamera();
    patch({ sharing: false });
    return showVideo(null);
  }
  const id = call.value?.id ?? "";
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true }), [track] = stream.getVideoTracks();
    if (!alive(id)) return stop(stream);
    cameraBefore = !!call.value?.camera;
    track.onended = () => { if (call.value?.sharing) toggleShare(); };
    await showVideo(track);
    patch({ sharing: true });
  } catch { /* the person closed the picker */ }
}

onCall((push: Extract<Push, { ev: "call" }>) => {
  if (push.type === "ring") {
    if (call.value?.id === push.callId) return;
    // Both called at the same moment. The server turns the second call into an answer, so keep waiting for that.
    if (call.value?.phase === "calling" && call.value.peer.id === push.from.id) return;
    if ((call.value && call.value.phase !== "ended") || otherCall.active()) return void ask("call", { callId: push.callId, type: "busy" }).catch(() => {});
    polite = true;
    callSmall.value = false;
    call.value = { id: push.callId, peer: push.from, video: push.video, phase: "ringing", note: "", since: 0, muted: false, camera: push.video, sharing: false, peerCamera: push.video };
    ring(true);
    notify(push.from.name, push.video ? "Incoming video call" : "Incoming voice call", `/c/${push.chatId}`);
    timer = window.setTimeout(() => finish(""), 50_000);
    return;
  }
  if (push.callId !== call.value?.id || call.value.phase === "ended") return;
  const name = call.value.peer.name;
  if (push.type === "accept") {
    ringer?.stop();
    clearTimeout(timer);
    patch({ phase: "connecting", note: "" });
    timer = window.setTimeout(() => hangUp("The call could not connect. One of the networks may be blocking calls."), 30_000);
    prepare().then(() => offer()).catch(() => hangUp("The call could not start."));
  } else if (push.type === "signal") handleSignal(push.data).catch(error => console.error("call setup", error));
  else if (push.type === "taken") { if (call.value.phase === "ringing") finish("Answered on another device."); }
  else if (push.type === "busy") finish(`${name} is on another call.`);
  else if (push.type === "decline") finish(`${name} cannot talk right now.`);
  else finish("Call ended");
});
// Closing one tab must not refuse a call that is still ringing in another one.
addEventListener("pagehide", () => { if (call.value?.phase !== "ringing") hangUp(); });
