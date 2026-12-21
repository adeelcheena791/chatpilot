/** Translated messages, voice messages as text, reading aloud and sealed messages. */
import { useSignal } from "@preact/signals";
import { language, needsTranslation, share } from "../shared/languages.ts";
import type { Address, Chat, User } from "../shared/types.ts";
import { ask, me, problem, readable, say, send, type LocalMessage } from "./store.ts";
import { Icon, minute } from "./ui.tsx";
import { AddressPicker, position } from "./where.tsx";

const own = (code: string) => language(code)?.own ?? code;
/** The words and buttons under a message that was written, spoken or read in another language. */
export function Translation({ message, chat, author }: { message: LocalMessage; chat: Chat; author?: User }) {
  const busy = useSignal(false), open = useSignal(false), mine = me.value!, sent = message.from === mine.id, said = message.tr?.said, words = message.text || said || "";
  minute.value;
  const work = (op: "translate" | "hear") => async () => { busy.value = true; try { await ask(op, { messageId: message.id }); } catch (error) { problem(error); } busy.value = false; };
  if (message.pending || message.failed || message.deleted) return null;
  const waiting = !!message.waiting?.length && Date.now() - message.at < 60_000;
  if (message.kind === "voice" && !said) return <p class="tr"><button type="button" class="link" disabled={busy.value} onClick={work("hear")}>{busy.value ? "Listening…" : "Show as text"}</button></p>;
  if (sent && message.kind !== "voice") {
    const others = Object.entries(message.tr ?? {}).filter(([code]) => code !== "said");
    if (!others.length) return waiting ? <p class="tr" role="status">Translating to {message.waiting!.map(own).join(", ")}…</p> : null;
    const friend = chat.kind === "direct" ? chat.members.find(m => m.user.id !== mine.id)?.user.name : null;
    return <div class="tr"><button type="button" class="link" aria-expanded={open.value} onClick={() => { open.value = !open.value; }}>{open.value ? "Hide translation" : friend ? `${friend} reads it in ${own(others[0][0])}` : `Also in ${others.map(([code]) => own(code)).join(", ")}`}</button>
      {open.value && others.map(([code, text]) => <p key={code} class="tr-text" dir="auto" lang={code}>{others.length > 1 && <b>{own(code)} </b>}{text}</p>)}</div>;
  }
  const translated = message.tr?.[mine.lang];
  if (translated && translated !== words) return <div class="tr"><button type="button" class="link" aria-expanded={open.value} onClick={() => { open.value = !open.value; }}>{open.value ? "Hide original" : "Translated. Show original"}</button>
    {open.value && <p class="tr-text" dir="auto">{words}</p>}</div>;
  if (waiting && message.waiting!.includes(mine.lang)) return <p class="tr" role="status">Translating to {own(mine.lang)}…</p>;
  if (!translated && mine.lang && needsTranslation(words, author?.lang === mine.lang ? mine.lang : author?.lang ?? "", mine.lang))
    return <p class="tr"><button type="button" class="link" disabled={busy.value} onClick={work("translate")}>{busy.value ? "Translating…" : `Translate to ${own(mine.lang)}`}</button></p>;
  return null;
}
/** What this reader sees in the bubble. */
export const shownText = (message: LocalMessage) => message.kind === "voice" ? message.tr?.[me.value!.lang] ?? message.tr?.said ?? "" : readable(message);

/** Read a message aloud with a voice that is already on this device. */
export function readAloud(message: LocalMessage, author?: User) {
  const text = shownText(message), mine = me.value!, translated = message.from !== mine.id && text !== message.text && text !== message.tr?.said;
  const guess = [translated ? mine.lang : author?.lang ?? "", mine.lang, "en"].find(code => code && (share(text, code) ?? 1) >= 0.5) ?? "en", code = guess === "zh" ? "zh-CN" : guess;
  const voices = speechSynthesis.getVoices(), same = (tag: string) => tag.replace("_", "-").toLowerCase(), voice = voices.find(v => same(v.lang) === code.toLowerCase()) ?? (guess === "ur-Latn" ? undefined : voices.find(v => same(v.lang).split("-")[0] === code.split("-")[0]));
  if (voices.length && !voice) return say(`This device has no voice for ${language(guess)?.name ?? "this language"}. You can add one in its language settings.`);
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = code;
  if (voice) speech.voice = voice;
  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
}

/** Tells the writer which language the friend reads, and shows the translation before it is sent. */
export function TranslationCheck({ chat, friend, text }: { chat: Chat; friend: User; text: string }) {
  const result = useSignal<{ for: string; text: string; back: string | null } | null>(null), busy = useSignal(false), mine = me.value!, body = text.trim();
  if (!friend.lang || !body || !needsTranslation(body, mine.lang, friend.lang)) return null;
  const check = async () => { busy.value = true; try { result.value = { for: body, ...await ask<{ text: string; back: string | null }>("preview", { chatId: chat.id, text: body }) }; } catch (error) { problem(error); } busy.value = false; };
  const shown = result.value?.for === body ? result.value : null;
  return <div class="check"><Icon name="translate" size={20} />
    {shown ? <div><p dir="auto" lang={friend.lang} class="check-text">{shown.text}</p>{shown.back && <p class="fine" dir="auto">That means: {shown.back}</p>}</div>
      : <p>{friend.name} reads this in {own(friend.lang)}</p>}
    {!shown && <button type="button" class="link" disabled={busy.value || body.length > 2000} onClick={check}>{busy.value ? "Translating…" : "Check it first"}</button>}</div>;
}

// ---------- Sealed messages ----------
const when = (at: number, tz?: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: new Date(at).getFullYear() === new Date().getFullYear() ? undefined : "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }).format(at);
function left(at: number) {
  const minutes = Math.max(1, Math.ceil((at - Date.now()) / 60_000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return days > 1 ? `${days} days` : hours > 1 ? `${hours} hours` : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}
export const isSealed = (message: LocalMessage) => !!message.meta?.seal && !message.meta.opened && !message.deleted;
export function Sealed({ message, friend }: { message: LocalMessage; friend?: User }) {
  const { at, hint } = message.meta!.seal!, sent = message.from === me.value!.id, busy = useSignal(false), far = useSignal<{ metres: number; way: string } | null>(null);
  minute.value;
  const open = async () => {
    busy.value = true;
    try { const here = await position(); far.value = await ask("unseal", { messageId: message.id, ...here }); } catch (error) { problem(error); }
    busy.value = false;
  };
  return <div class="sealed"><Icon name="lock" size={26} />
    {at ? <p><b>Sealed until {when(at)}</b><small>{at > Date.now() ? `Opens in ${left(at)}${sent ? ". Nobody in this chat can read it before, not even you" : ""}` : "Opening…"}</small></p>
      : <p><b>Opens at one place</b><small dir="auto">{hint}</small>{sent ? <small>{friend?.name ?? "Your friend"} has to stand there to read it.</small> : far.value && <small role="status">{far.value.metres < 1000 ? `${far.value.metres} m` : `${(far.value.metres / 1000).toFixed(1)} km`} to the {far.value.way}. Go closer and try again.</small>}</p>}
    {!at && !sent && <button type="button" class="primary" disabled={busy.value} onClick={open}>{busy.value ? "Looking…" : far.value ? "Try again" : "I am there"}</button>}</div>;
}

const local = (time: number) => new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
export function SealTray({ chat, friend, text, done }: { chat: Chat; friend: User; text: string; done(): void }) {
  const kind = useSignal<"time" | "place">("time"), at = useSignal(local(Date.now() + 86_400_000)), hint = useSignal(""), spot = useSignal<Address | null>(null), time = new Date(at.value).getTime(), body = text.trim();
  const ready = !!body && body.length <= 4000 && (kind.value === "time" ? time > Date.now() + 60_000 : !!spot.value && !!hint.value.trim());
  const seal = () => {
    const wanted = kind.value === "time" ? { at: time } : { hint: hint.value.trim(), lat: spot.value!.lat, lon: spot.value!.lon };
    send(chat.id, { text: body, seal: wanted, meta: { seal: wanted.at ? { at: wanted.at } : { hint: wanted.hint } } });
    done();
  };
  return (
    <div class="seal-tray">
      <div class="tones" role="group" aria-label="How it opens"><button type="button" aria-pressed={kind.value === "time"} onClick={() => { kind.value = "time"; }}>At a time</button><button type="button" aria-pressed={kind.value === "place"} onClick={() => { kind.value = "place"; }}>At a place</button></div>
      {kind.value === "time" ? <><label class="field"><span>Opens on</span><input type="datetime-local" value={at.value} min={local(Date.now() + 120_000)} onInput={e => { at.value = e.currentTarget.value; }} /></label>
        {time > Date.now() && friend.tz !== me.value!.tz && <p class="fine">That is {when(time, friend.tz)} for {friend.name}.</p>}</>
        : <><label class="field"><span>Hint for {friend.name}</span><input value={hint.value} maxLength={80} placeholder="Where we first had tea" onInput={e => { hint.value = e.currentTarget.value; }} /></label>
          <div class="field"><span>The place</span><AddressPicker value={spot.value} near={me.value!.place?.name} locate="The place where I stand now" onPick={a => { spot.value = a; }} /></div>
          <p class="fine">{friend.name} sees the hint, and how far away the place is when they try. They never see it on a map.</p></>}
      <div class="buttons"><button type="button" class="primary" disabled={!ready} onClick={seal}><Icon name="lock" size={18} /> Seal and send</button></div>
    </div>
  );
}
