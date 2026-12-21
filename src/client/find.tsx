/** Sharing an exact position with one friend for a short time, and everything on screen that belongs to it. */
import { effect, signal, useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { distance, type Point } from "../shared/sky.ts";
import type { Chat, Find, User } from "../shared/types.ts";
import { shrink } from "./lib.ts";
import { ask, find, go, notify, onPush, online, path, problem, say, send } from "./store.ts";
import { Avatar, Icon, minute, Modal, pickFiles } from "./ui.tsx";

export interface Spot extends Point { acc: number; at: number }
export const mySpot = signal<Spot | null>(null);
export const theirSpot = signal<Spot | null>(null);
export const meetPoint = signal<(Point & { minutes: number | null }) | null>(null);
/** "me" or "them": who asked to meet in the middle and is waiting for the other. */
export const meetAsked = signal<"" | "me" | "them">("");
const arrival = signal<{ peer: User; seconds: number } | null>(null);

// Only the device that started or accepted shares its position, not every device the person is logged in on.
export const here = () => sessionStorage.getItem("find") === find.value?.id;
const reset = () => { mySpot.value = theirSpot.value = meetPoint.value = null; meetAsked.value = ""; };
export const period = (seconds: number) => seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ""}`;
export const metres = (m: number) => m < 1000 ? `${m < 20 ? Math.round(m) : Math.round(m / 10) * 10} m` : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: m < 10_000 ? 1 : 0 }).format(m / 1000)} km`;

/** Every metre counts, for positions that are exact. */
export const precise = (m: number) => {
  const digits = m < 100_000 ? 2 : 1;
  return m < 1000 ? `${Math.round(m)} m` : `${new Intl.NumberFormat(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(m / 1000)} km`;
};

const OPTIONS = { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 };
/** Ask for the position once before anything is sent, so a refusal is noticed straight away. */
function allowed(): Promise<void> {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) return fail(new Error("This browser cannot read your location."));
    navigator.geolocation.getCurrentPosition(spot => { took(spot); done(); }, error => fail(new Error(
      error.code === 1 ? "Allow location for ChatPilot in your phone's settings, then try again." : "Your position could not be found. Try again near a window or outside.")), OPTIONS);
  });
}
let sent: Spot | null = null;
function took({ coords }: GeolocationPosition) {
  const spot = mySpot.value = { lat: coords.latitude, lon: coords.longitude, acc: Math.round(coords.accuracy), at: Date.now() };
  const current = find.value;
  if (!current?.live || !here() || !online.value || (sent && (spot.at - sent.at < 2500 || (spot.at - sent.at < 8000 && distance(sent, spot) < 2)))) return;
  sent = spot;
  ask("find_move", { findId: current.id, lat: spot.lat, lon: spot.lon, acc: spot.acc }).catch(() => {});
}

// Positions belong to one search only.
let shownFor = "";
effect(() => { const id = find.value?.id ?? ""; if (id !== shownFor) { shownFor = id; reset(); } });

let watching = 0, beat = 0, lock: { release(): Promise<void> } | null = null;
effect(() => {
  const on = !!find.value?.live && here();
  if (on && !watching) {
    watching = navigator.geolocation.watchPosition(took, () => {}, OPTIONS);
    // Someone who stands still gets no new readings, so the last one is sent again and stays fresh.
    beat = window.setInterval(() => { const last = mySpot.peek(); if (last && Date.now() - (sent?.at ?? 0) > 8000) navigator.geolocation.getCurrentPosition(took, () => {}, OPTIONS); }, 4000);
    navigator.wakeLock?.request("screen").then(l => { if (watching) lock = l; else l.release(); }, () => {});
  } else if (!on && watching) {
    navigator.geolocation.clearWatch(watching);
    clearInterval(beat);
    lock?.release().catch(() => {});
    watching = 0;
    lock = sent = null;
  }
});

export async function startFinding(user: User) {
  await allowed();
  const started = await ask<Find>("find_start", { userId: user.id });
  sessionStorage.setItem("find", started.id);
  find.value = started;
}
async function accept(minutes: number) {
  const id = find.value!.id;
  await allowed();
  sessionStorage.setItem("find", id);
  find.value = await ask<Find>("find_accept", { findId: id, minutes });
  openSky(find.value.peer);
}
/** Move the sharing to this device, for example after the app was closed and opened again. */
export async function continueHere() {
  await allowed();
  if (!find.value) return;
  sessionStorage.setItem("find", find.value.id);
  find.value = { ...find.value };
}
export const stopFinding = () => { if (find.value) ask("find_stop", { findId: find.value.id }).catch(problem); };
export const openSky = (user: User) => ask<Chat>("open", { userId: user.id }).then(chat => go(`/sky/${chat.id}`), problem);
export async function askToMeet() {
  const before = meetAsked.value;
  meetAsked.value = "me";
  try { await ask("find_meet", { findId: find.value?.id }); } catch (error) { meetAsked.value = before; problem(error); }
}

onPush(push => {
  if (push.ev !== "find") return;
  if (push.type === "state") {
    const news = find.value?.id !== push.find.id;
    find.value = push.find;
    if (news && push.find.role === "sharer") notify(push.find.peer.name, "Wants to find you", "/chats");
    if (push.find.live && push.find.role === "seeker" && here()) { navigator.vibrate?.(200); say(`${push.find.peer.name} said yes`); }
    return;
  }
  if (push.id !== find.value?.id) return;
  if (push.type === "spot") theirSpot.value = { lat: push.lat, lon: push.lon, acc: push.acc, at: Date.now() };
  else if (push.type === "meet_ask") { meetAsked.value = "them"; navigator.vibrate?.(120); }
  else if (push.type === "meet") { meetAsked.value = ""; meetPoint.value = push; navigator.vibrate?.([120, 80, 120]); }
  else if (push.type === "end") {
    const { peer, role } = find.value, mine = here();
    find.value = null;
    sessionStorage.removeItem("find");
    if (push.why === "arrived" && mine) { arrival.value = { peer, seconds: push.seconds }; navigator.vibrate?.([100, 60, 100, 60, 400]); }
    else if (push.why === "declined" && role === "seeker") say(`${peer.name} does not want to share a location right now.`);
    else if (push.why === "expired") say("Time is up. Location sharing has stopped.");
    else if (push.why === "stopped" && mine) say("Location sharing has stopped.");
  }
});

/** The question and the celebration. They appear on top of whatever is open. */
export function FindLayer() {
  const current = find.value, busy = useSignal(false), later = useSignal("");
  // The server also stops on time. This covers a phone that lost its connection.
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => { if (find.value?.id === current.id) { find.value = null; } }, Math.max(0, current.expires - Date.now()) + 2000);
    return () => clearTimeout(timer);
  }, [current?.id, current?.expires]);
  const choose = (minutes: number) => async () => { busy.value = true; try { await accept(minutes); } catch (error) { problem(error); } busy.value = false; };
  const asked = current && !current.live && current.role === "sharer" && later.value !== current.id;
  return <>
    {asked && <Modal title={`${current.peer.name} wants to find you`} onClose={() => { if (find.value?.id === current.id && !find.value.live && !busy.value) { later.value = current.id; stopFinding(); } }} class="small">
      <div class="find-ask"><Avatar user={current.peer} size={84} /><p>Share your exact location with each other? Only {current.peer.name} sees it, it stops by itself, and it is never saved.</p></div>
      <div class="stacked"><button type="button" class="primary" disabled={busy.value} onClick={choose(15)}>Share for 15 minutes</button>
        <button type="button" class="plain" disabled={busy.value} onClick={choose(60)}>Share for 1 hour</button>
        <button type="button" class="plain" disabled={busy.value} onClick={() => { later.value = current.id; stopFinding(); }}>Not now</button></div>
      <p class="fine">For walking directions, both positions go without names to OpenStreetMap's free route service.</p>
    </Modal>}
    {arrival.value && <Arrival {...arrival.value} />}
  </>;
}

/** Always visible while a position is being shared. */
export function SharingBar() {
  const current = find.value;
  minute.value;
  if (!current?.live || !here()) return null;
  return <div class="sharing" role="status"><Icon name="pin" size={20} /><span>Sharing your location with {current.peer.name}, {Math.max(1, Math.ceil((current.expires - Date.now()) / 60_000))} min left</span>
    <button type="button" onClick={() => openSky(current.peer)}>Open</button><button type="button" onClick={stopFinding}>Stop</button></div>;
}

function Arrival({ peer, seconds }: { peer: User; seconds: number }) {
  const close = () => { arrival.value = null; if (path.value.startsWith("/sky/")) go(path.value.replace("/sky/", "/c/"), true); };
  const photo = () => pickFiles("image/*", false, async ([file]) => {
    if (!file) return;
    try {
      const chat = await ask<Chat>("open", { userId: peer.id }), { blob, w, h } = await shrink(file, 1600, 900_000);
      send(chat.id, { kind: "photo", blob, meta: { w, h }, text: "We found each other" });
      close();
      go(`/c/${chat.id}`);
    } catch (error) { problem(error); }
  });
  return (
    <Modal title="You found each other" onClose={close} class="small arrival">
      <div class="find-ask"><span class="rays"><Avatar user={peer} size={96} /></span><p>{seconds < 5 ? "You are right next to each other." : <><strong>{period(seconds)}</strong> from the first step.</>} Location sharing has stopped.</p></div>
      <div class="stacked"><button type="button" class="primary" onClick={photo}>Take a photo together</button><button type="button" class="plain" onClick={close}>Done</button></div>
    </Modal>
  );
}
