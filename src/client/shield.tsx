/** Trust Shield: small checks against common tricks. They run on this device and explain themselves. */
import { signal, useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { asksForMoney, looksLike } from "../shared/safety.ts";
import type { Chat, User } from "../shared/types.ts";
import { startCall } from "./call.ts";
import { ask, friends, me, mediaUrl, otherPerson, type LocalMessage } from "./store.ts";
import { Avatar, Icon } from "./ui.tsx";

const DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

// ---------- A stranger who looks like a friend ----------
const prints = new Map<string, Promise<bigint | null>>();
/** 64 bits that stay nearly the same when a photo is resized or saved again. */
function print(media: string): Promise<bigint | null> {
  if (!prints.has(media)) prints.set(media, (async () => {
    try {
      const image = await createImageBitmap(await (await fetch(mediaUrl(media))).blob()), canvas = document.createElement("canvas");
      canvas.width = 9;
      canvas.height = 8;
      const paint = canvas.getContext("2d", { willReadFrequently: true })!;
      paint.drawImage(image, 0, 0, 9, 8);
      const { data } = paint.getImageData(0, 0, 9, 8), light = (i: number) => data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2];
      let bits = 0n;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = bits << 1n | (light(y * 9 + x) > light(y * 9 + x + 1) ? 1n : 0n);
      return bits;
    } catch { return null; }
  })());
  return prints.get(media)!;
}
const different = (a: bigint, b: bigint) => [...(a ^ b).toString(2)].filter(bit => bit === "1").length;

interface Facts { joined: number; since: number | null; mutual: number }
/** Shown next to someone who is not a friend but has the name of one. Two people may share a name, so it informs and does not accuse. */
export function Lookalike({ user }: { user: User }) {
  const name = looksLike(user.name), twin = user.bot || friends.value.some(f => f.id === user.id) ? undefined : friends.value.find(f => !f.bot && name.length > 1 && looksLike(f.name) === name);
  const facts = useSignal<[Facts, Facts] | null>(null), samePhoto = useSignal(false);
  useEffect(() => {
    if (!twin) return;
    Promise.all([ask<Facts>("compare", { userId: user.id }), ask<Facts>("compare", { userId: twin.id })]).then(both => { facts.value = both; }, () => {});
    if (user.avatar && twin.avatar) Promise.all([print(user.avatar), print(twin.avatar)]).then(([a, b]) => { samePhoto.value = a !== null && b !== null && different(a, b) <= 6; });
  }, [user.id, twin?.id]);
  if (!twin) return null;
  const column = (person: User, title: string, about?: Facts) => (
    <div><Avatar user={person} size={52} /><strong>{title}</strong><small>@{person.username}</small>
      {about && <><small>Joined {DATE.format(about.joined)}</small><small>{about.since ? `Friends since ${DATE.format(about.since)}` : `${about.mutual} shared ${about.mutual === 1 ? "friend" : "friends"}`}</small></>}</div>
  );
  return (
    <div class={`shield ${samePhoto.value ? "strong" : ""}`} role="note">
      <p><Icon name="shield" /> <span>{samePhoto.value ? <><b>This account has the name and photo of your friend {twin.name}, but it is a different account.</b> Ask {twin.name} in your existing chat before you accept.</>
        : <>You already have a friend called {twin.name}. Check that this is the person you expect.</>}</span></p>
      <div class="twins">{column(user, "This account", facts.value?.[0])}{column(twin, "Your friend", facts.value?.[1])}</div>
    </div>
  );
}

// ---------- A message that asks for money ----------
const WAIT = 10, RECENT = 3 * 86_400_000;
const cleared = signal<string[]>(JSON.parse(localStorage.getItem("money-ok") ?? "[]"));
export function MoneyPause({ chat, messages }: { chat: Chat; messages: LocalMessage[] }) {
  const other = otherPerson(chat), left = useSignal(WAIT);
  const found = other && !other.bot ? messages.findLast(m => m.from !== me.value!.id && !m.deleted && Date.now() - m.at < RECENT && asksForMoney(m.text)) : undefined;
  const shown = found && !cleared.value.includes(found.id) ? found : undefined;
  useEffect(() => {
    if (!shown) return;
    left.value = WAIT;
    const timer = setInterval(() => { if (--left.value <= 0) clearInterval(timer); }, 1000);
    return () => clearInterval(timer);
  }, [shown?.id]);
  if (!shown || !other) return null;
  const dismiss = () => { cleared.value = [...cleared.value, shown.id].slice(-100); localStorage.setItem("money-ok", JSON.stringify(cleared.value)); };
  return (
    <aside class="shield money" aria-label="Money check">
      <p><Icon name="shield" /> <span><b>{other.name} seems to ask for money or a code.</b> Stolen accounts often do this. See their face before you send anything.</span></p>
      <div class="buttons start"><button type="button" class="primary" onClick={() => startCall(chat, true)}><Icon name="video" size={20} /> Check with a video call</button>
        <button type="button" class="plain" disabled={left.value > 0} onClick={dismiss}>{left.value > 0 ? `Take a moment (${left.value})` : "I have checked"}</button></div>
    </aside>
  );
}
