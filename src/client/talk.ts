/** Group calls. Every phone is connected straight to every other one, so a call goes on while people chat or play. */
import { effect, signal } from "@preact/signals";
import type { Push, Talk, User } from "../shared/types.ts";
import { call, getMedia, otherCall } from "./call.ts";
import { ask, chats, http, me, notify, onPush, online, problem, say, synced } from "./store.ts";

/** The call this device is in. The key is new each time, so two devices of one person are never mixed up. */
export const talk = signal<{ id: string; key: string; muted: boolean; camera: boolean; ready: boolean } | null>(null);
/** Every call this person can see, by its id. */
export const talks = signal<Record<string, Talk>>({});
export const faces = signal<Record<string, { stream: MediaStream; connected: boolean }>>({});
export const myVideo = signal<MediaStream | null>(null);
/** People who speak right now, by key. */
export const speaking = signal<Set<string>>(new Set());
export const ringing = signal<{ id: string; from: User } | null>(null);

interface Peer { user: string; pc: RTCPeerConnection; first: boolean; /** Offers again. */ again(): void; asked: number; waiting: RTCIceCandidateInit[]; ready: Promise<unknown> }
const peers = new Map<string, Peer>();
/** Signals that came before this phone was ready for them. On a slow connection the others are often faster. */
let early: { key: string; from: string; data: unknown }[] = [];
let mic: MediaStream | null = null, iceServers: RTCIceServer[] = [], lock: { release(): Promise<void> } | null = null;

const setFace = (key: string, change: Partial<{ stream: MediaStream; connected: boolean }>) => { faces.value = { ...faces.value, [key]: { ...(faces.value[key] ?? { stream: new MediaStream(), connected: false }), ...change } }; };
function closePeer(key: string) {
  const peer = peers.get(key);
  if (!peer) return;
  peers.delete(key);
  peer.pc.onconnectionstatechange = peer.pc.ontrack = peer.pc.onicecandidate = null;
  peer.pc.close();
  const { [key]: _, ...rest } = faces.value;
  faces.value = rest;
}

function makePeer(key: string, user: string): Peer {
  const pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" }), mine = talk.value!.key;
  // Both phones compare their keys, so exactly one of them starts.
  const peer: Peer = { user, pc, first: mine < key, again: () => { peer.asked = Date.now(); offer(true).catch(() => {}); }, asked: Date.now(), waiting: [], ready: Promise.resolve() };
  peers.set(key, peer);
  setFace(key, { connected: false });
  const tell = (data: unknown) => { ask("talk_signal", { to: user, key: mine, toKey: key, data }).catch(() => {}); };
  pc.onicecandidate = ({ candidate }) => { if (candidate) tell({ candidate: candidate.toJSON() }); };
  pc.ontrack = ({ track }) => { setFace(key, { stream: new MediaStream([...faces.value[key]?.stream.getTracks() ?? [], track]) }); };
  const offer = async (iceRestart = false) => {
    await pc.setLocalDescription(await pc.createOffer({ iceRestart }));
    tell({ description: pc.localDescription });
  };
  pc.onconnectionstatechange = () => {
    setFace(key, { connected: pc.connectionState === "connected" });
    if (pc.connectionState === "failed" && peer.first) peer.again();
  };
  if (peer.first) {
    pc.addTransceiver(mic!.getAudioTracks()[0], { direction: "sendrecv" });
    pc.addTransceiver(myVideo.value?.getVideoTracks()[0] ?? "video", { direction: "sendrecv" });
    offer().catch(() => {});
  }
  return peer;
}
async function handle(peer: Peer, key: string, data: any) {
  const { pc } = peer;
  if (data.description) {
    await pc.setRemoteDescription(data.description);
    for (const candidate of peer.waiting.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
    if (data.description.type !== "offer") return;
    const [sound, picture] = pc.getTransceivers();
    sound.direction = picture.direction = "sendrecv";
    await sound.sender.replaceTrack(mic?.getAudioTracks()[0] ?? null);
    await picture.sender.replaceTrack(myVideo.value?.getVideoTracks()[0] ?? null);
    await pc.setLocalDescription(await pc.createAnswer());
    ask("talk_signal", { to: peer.user, key: talk.value?.key, toKey: key, data: { description: pc.localDescription } }).catch(() => {});
  } else if (data.candidate) {
    if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {}); else peer.waiting.push(data.candidate);
  }
}

/** Opens a connection to everyone new in the list and closes those of people who left. */
function match(state: Talk) {
  const current = talk.value;
  if (!current?.ready || state.id !== current.id) return;
  const mine = state.people.find(p => p.user.id === me.value?.id);
  if (mine && mine.key !== current.key) { end(); return say("You joined this call on another device."); }
  if (!mine) return;
  const there = new Map(state.people.filter(p => p.key !== current.key).map(p => [p.key, p.user.id]));
  for (const key of [...peers.keys()]) if (!there.has(key)) closePeer(key);
  for (const [key, user] of there) if (!peers.has(key)) makePeer(key, user);
}

async function enter() {
  const current = talk.value!, state = await ask<Talk>("talk_join", { id: current.id, key: current.key, muted: current.muted, video: current.camera });
  iceServers = (await http<{ iceServers: RTCIceServer[] }>("ice").catch(() => ({ iceServers: [] }))).iceServers;
  if (talk.value?.key !== current.key) return;
  talk.value = { ...talk.value, ready: true };
  match(talks.value[current.id] ?? state);
  for (const signal of early.splice(0)) hear(signal.key, signal.from, signal.data);
}
function hear(key: string, from: string, data: unknown) {
  const peer = peers.get(key) ?? makePeer(key, from);
  // One after the other, because a description has to be complete before the next step.
  peer.ready = peer.ready.then(() => handle(peer, key, data)).catch(error => console.error("group call", error));
}
export async function joinTalk(id: string) {
  if (talk.value?.id === id) return;
  if (call.value) return say("Hang up the other call first.", true);
  if (talk.value) leaveTalk();
  ringing.value = null;
  const key = crypto.randomUUID();
  talk.value = { id, key, muted: false, camera: false, ready: false };
  try {
    const stream = await getMedia(false);
    if (talk.value?.key !== key) return stream.getTracks().forEach(t => t.stop());
    mic = stream;
    await enter();
    navigator.wakeLock?.request("screen").then(l => { if (talk.value) lock = l; else l.release(); }, () => {});
  } catch (error) {
    if (talk.value?.key === key) end();
    problem(error);
  }
}
function end() {
  for (const key of [...peers.keys()]) closePeer(key);
  for (const stream of [mic, myVideo.value]) stream?.getTracks().forEach(t => t.stop());
  early = [];
  mic = null;
  myVideo.value = null;
  talk.value = null;
  faces.value = {};
  speaking.value = new Set();
  lock?.release().catch(() => {});
  lock = null;
}
export function leaveTalk() {
  if (!talk.value) return;
  ask("talk_leave").catch(() => {});
  end();
}
const tellState = () => { const t = talk.value; if (t) ask("talk_set", { muted: t.muted, video: t.camera }).catch(() => {}); };
export function muteTalk() {
  if (!talk.value) return;
  const muted = !talk.value.muted;
  mic?.getAudioTracks().forEach(t => { t.enabled = !muted; });
  talk.value = { ...talk.value, muted };
  tellState();
}
export async function cameraTalk() {
  const current = talk.value;
  if (!current) return;
  let stream: MediaStream | null = null;
  if (!current.camera) {
    // Small on purpose, because the picture is sent to every person separately.
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 20 }, facingMode: "user" } }); } catch { return say("The camera could not be turned on. Check that this site may use it.", true); }
    if (talk.value?.key !== current.key) return stream.getTracks().forEach(t => t.stop());
  }
  myVideo.value?.getTracks().forEach(t => t.stop());
  myVideo.value = stream;
  for (const { pc } of peers.values()) await pc.getTransceivers()[1]?.sender.replaceTrack(stream?.getVideoTracks()[0] ?? null).catch(() => {});
  talk.value = { ...talk.value!, camera: !!stream };
  tellState();
}

otherCall.active = () => !!talk.value;
setInterval(() => {
  if (!talk.value) return;
  const loud = new Set<string>();
  // An offer can get lost when a connection drops at the wrong moment.
  for (const { pc, first, asked, again } of peers.values()) if (first && pc.connectionState !== "connected" && Date.now() - asked > 9000) again();
  for (const [key, { pc }] of peers) if (pc.getReceivers().some(r => r.track.kind === "audio" && (r.getSynchronizationSources()[0]?.audioLevel ?? 0) > 0.02)) loud.add(key);
  if (loud.size !== speaking.value.size || [...loud].some(k => !speaking.value.has(k))) speaking.value = loud;
}, 250);

onPush((push: Push) => {
  if (push.ev !== "talk") return;
  if (push.type === "state") {
    talks.value = { ...talks.value, [push.talk.id]: push.talk };
    if (!push.talk.people.length && ringing.value?.id === push.talk.id) ringing.value = null;
    match(push.talk);
  } else if (push.type === "ring") {
    if (talk.value || call.value) return;
    const ring = ringing.value = { id: push.id, from: push.from }, group = chats.value.find(c => c.id === push.id)?.name ?? "Group";
    notify(group, `${push.from.name} started a group call`, `/c/${push.id}`);
    navigator.vibrate?.([200, 120, 200]);
    setTimeout(() => { if (ringing.value === ring) ringing.value = null; }, 30_000);
  } else if (push.id === talk.value?.id && push.toKey === talk.value.key) {
    if (talk.value.ready) hear(push.key, push.from, push.data); else early.push({ key: push.key, from: push.from, data: push.data });
  }
});

// After a break in the connection, the others may have closed their side, so everything starts again.
effect(() => {
  const data = synced.value;
  if (!data) return;
  talks.value = Object.fromEntries(data.talks.map(t => [t.id, t]));
  const current = talk.peek();
  if (!current?.ready || data.talks.some(t => t.id === current.id && t.people.some(p => p.key === current.key))) return;
  for (const key of [...peers.keys()]) closePeer(key);
  talk.value = { ...current, key: crypto.randomUUID(), ready: false };
  enter().catch(() => { end(); say("The group call ended because the connection dropped.", true); });
});
effect(() => { if (!me.value && talk.peek()) end(); });
addEventListener("pagehide", () => { if (talk.value && online.value) ask("talk_leave").catch(() => {}); });
