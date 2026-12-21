/** Parts of the Me page: language, city and address, notifications and devices. */
import { effect, useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { language } from "../shared/languages.ts";
import type { Device, Me } from "../shared/types.ts";
import { ago } from "./lib.ts";
import { ask, friends, me, online, problem, say } from "./store.ts";
import { Avatar, confirmThen } from "./ui.tsx";
import { AddressPicker, CityPicker, LanguageSelect } from "./where.tsx";

const change = (op: string, data: object, done: string) => ask<Me>(op, data).then(updated => { me.value = updated; say(done); }, problem);

export function LanguageSection() {
  const { lang } = me.value!;
  return (
    <section id="language"><h2>Your language</h2><p>Friends can write in any language. You read their messages in yours, and one tap shows the original.</p>
      <LanguageSelect label="Show messages in" value={lang} none="Do not translate" onPick={code => change("profile", { lang: code }, code ? `Messages arrive in ${language(code)!.name}` : "Messages are not translated")} /></section>
  );
}

export function PlaceSection() {
  const { place, home, homeFor } = me.value!, people = friends.value.filter(f => !f.bot);
  return (
    <section><h2>Where you live</h2><p>{place?.guess ? <>Friends see you in <b>{place.name}</b>, but that is only a guess from your time zone. Choose your real city.</> : place ? "Friends see this city, its weather and its sky." : "Friends cannot see a city for you yet."}</p>
      <CityPicker key={`${place?.lat}${place?.lon}`} label="City" value={place && !place.guess ? place : null} onPick={city => change("profile", { place: city }, `Your city is ${city.name}`)} />
      <div class="field"><span>Full address (optional)</span><p class="fine">Only for the exact distance in SkyBeam. Friends never see the address itself.</p>
        <AddressPicker key={home?.address ?? ""} value={home} near={place?.guess ? undefined : place?.name} onPick={address => change("home", { home: address }, "Address saved")} />
        {home && <button type="button" class="link bad" onClick={() => change("home", { home: null }, "Your address was deleted")}>Delete my address</button>}</div>
      {home && people.length > 0 && <div class="field"><span>Friends who get the exact distance</span><p class="fine">With the exact distance and direction, a friend could work out where you live. Choose only people you trust.</p>
        <ul class="people pick">{people.map(f => <li key={f.id}><label><Avatar user={f} size={40} /><span><strong>{f.name}</strong></span>
          <input type="checkbox" checked={homeFor.includes(f.id)} onChange={e => change("home_share", { userId: f.id, on: e.currentTarget.checked }, e.currentTarget.checked ? `${f.name} gets the exact distance` : `${f.name} sees only your city`)} /></label></li>)}</ul></div>}
    </section>
  );
}

// ---------- Notifications ----------
const supported = "Notification" in window;
/** Let the server wake this device when something arrives while the app is closed. False when the browser cannot do that. */
async function listen(): Promise<boolean> {
  try {
    const worker = await navigator.serviceWorker.ready;
    let channel = await worker.pushManager.getSubscription();
    if (!channel) {
      const key = await ask<string>("push_key"), bytes = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
      channel = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    }
    await ask("push_on", { endpoint: channel.endpoint });
    return true;
  } catch { return false; }
}
let told = "";
// After logging in, connect this device again if notifications were allowed before.
effect(() => { const user = me.value?.id ?? ""; if (!online.value) return; if (user !== told && user && supported && Notification.permission === "granted") listen(); told = user; });

export function AlertSection() {
  const state = useSignal(supported ? Notification.permission : "unsupported"), closed = useSignal<boolean | null>(null);
  useEffect(() => { if (state.value === "granted") listen().then(works => { closed.value = works; }); }, [state.value]);
  const turnOn = () => Notification.requestPermission().then(answer => { state.value = answer; });
  return (
    <section><h2>Notifications</h2>
      {state.value === "granted" ? <p role="status">{closed.value === null ? "Checking this device…" : closed.value ? "On. This device hears about messages and calls even when ChatPilot is closed." : "On while ChatPilot is open in the background. This browser could not connect to its notification service, so nothing arrives when the app is closed."}</p>
        : state.value === "denied" ? <p>Notifications are blocked. Allow them for ChatPilot in your browser's settings.</p>
        : state.value === "unsupported" ? <p>This browser has no notifications. On iPhone, install ChatPilot first and open it from the home screen.</p>
        : <><p>Hear about messages and calls, also when ChatPilot is closed.</p><div class="buttons start"><button type="button" class="plain" onClick={turnOn}>Turn on notifications</button></div></>}
    </section>
  );
}

// ---------- Devices ----------
export function DeviceSection() {
  const list = useSignal<Device[] | null>(null);
  useEffect(() => { if (online.value) ask<Device[]>("devices").then(devices => { list.value = devices; }, () => {}); }, [online.value]);
  const remove = (device: Device) => confirmThen(`Log out ${device.label}?`, "Log out device", () => { ask<Device[]>("device_remove", { device: device.id }).then(devices => { list.value = devices; say("That device was logged out"); }, problem); });
  return (
    <section><h2>Your devices</h2><p>When you log in on a new device, your friends see a short note in your chat, so a stolen account is noticed sooner. If you do not know a device here, log it out and change your password.</p>
      <ul class="people">{list.value?.map(device => <li key={device.id}><span><strong>{device.label}</strong><small>{device.here ? "This device" : `Last login ${ago(device.last)}`}</small></span>
        {!device.here && <button type="button" class="plain" onClick={() => remove(device)}>Log out</button>}</li>)}</ul>
    </section>
  );
}
