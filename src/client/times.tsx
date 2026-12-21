/** Time between two friends: the best hours to call, and messages that arrive with the sunrise. */
import { useSignal } from "@preact/signals";
import { exact, nextSunrise, wind } from "../shared/sky.ts";
import type { Chat, User } from "../shared/types.ts";
import { metres } from "./find.tsx";
import { HeartBeside, HeartSheet } from "./heart.tsx";
import { bothAwake, hourIn, sky } from "./lib.ts";
import { ask, beams, go, later, me, problem, say } from "./store.ts";
import { Icon, IconButton, Link, minute, Modal } from "./ui.tsx";

const HALF_HOUR = 1_800_000;
const at = (time: number, tz?: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz }).format(time).replace(/ /g, "\u00a0");

/** Distance and call time, right under the name of a friend. */
export function FriendBar({ chat, user }: { chat: Chat; user: User }) {
  const open = useSignal(false), heart = useSignal(false), mine = me.value!.place, theirs = user.place, line = mine && theirs ? exact(mine, theirs) : null, far = line && line.metres;
  minute.value;
  const { start, end } = bothAwake(me.value!.tz, user.tz, Date.now());
  return <>
    <div class="friend-bar">
      <Link to={`/sky/${chat.id}`}><Icon name="beam" size={19} /><span class="sr">SkyBeam, </span>{far === null ? "SkyBeam" : far < 30_000 ? "In your area" : `${metres(far)} ${wind(line!.way)}`}</Link>
      <button type="button" onClick={() => { open.value = true; }}><Icon name="clock" size={19} /> {start <= Date.now() ? `Good to call until ${at(end)}` : `Best call time ${at(start)}`}</button>
      <button type="button" class="to-heart" onClick={() => { heart.value = true; }}><Icon name="heart" size={19} /> Heartbeat</button>
    </div>
    {!!beams.value[user.id] && <button type="button" class="beamed" onClick={() => go(`/sky/${chat.id}`)}><Icon name="beam" size={20} /> {user.name} is looking for you with SkyBeam. Point back</button>}
    {!heart.value && <HeartBeside user={user} onOpen={() => { heart.value = true; }} />}
    {heart.value && <HeartSheet chat={chat} user={user} onClose={() => { heart.value = false; }} />}
    {open.value && <CallTimes user={user} onClose={() => { open.value = false; }} />}
  </>;
}

function CallTimes({ user, onClose }: { user: User; onClose(): void }) {
  const mine = me.value!, now = Date.now(), first = Math.floor(now / HALF_HOUR) * HALF_HOUR, { start, end } = bothAwake(mine.tz, user.tz, now);
  const slots = Array.from({ length: 48 }, (_, i) => first + i * HALF_HOUR), from = Math.max(0, (start - first) / HALF_HOUR), to = Math.min(48, (end - first) / HALF_HOUR);
  const strip = (title: string, tz: string) => <><h3>{title}</h3>
    <div class="strip" aria-hidden="true">{slots.map(time => { const look = sky(hourIn(tz, new Date(time))); return <i key={time} style={{ background: `linear-gradient(${look.top}, ${look.low})` }} />; })}
      <span style={{ left: `${from / 0.48}%`, width: `${(to - from) / 0.48}%` }} /></div>
    <div class="marks" aria-hidden="true">{[0, 12, 24, 36].map(i => <small key={i}>{at(slots[i], tz)}</small>)}</div></>;
  return (
    <Modal title={`When to call ${user.name}`} onClose={onClose} class="times">
      <p>{start <= now ? <>Now is a good time, until <b>{at(end)}</b> for you.</> : <>From <b>{at(start)}</b> to <b>{at(end)}</b> for you.</>} For {user.name} that is {at(Math.max(start, now), user.tz)} to {at(end, user.tz)}. The marked hours are between 8 in the morning and 10 at night for both of you.</p>
      {strip("You", mine.tz)}{strip(user.name, user.tz)}
    </Modal>
  );
}

/** Explains when the message will arrive before it is scheduled. */
export function SunriseTray({ chat, user, text, done }: { chat: Chat; user: User; text: string; done(): void }) {
  const busy = useSignal(false), due = user.place && nextSunrise(user.place, Date.now());
  const plan = async () => {
    busy.value = true;
    try { await ask("later", { chatId: chat.id, id: crypto.randomUUID(), text: text.trim() }); say(`Waiting for ${user.name}'s sunrise`); done(); } catch (error) { problem(error); }
    busy.value = false;
  };
  if (!due) return <p class="sunrise quiet">{user.place ? `The sun does not rise in ${user.place.name} today.` : `${user.name} has no city yet, so their sunrise is not known.`}</p>;
  return (
    <div class="sunrise"><p><b>Arrives with the sunrise in {user.place!.name}</b><br />{at(due, user.tz)} there, {at(due)} for you</p>
      <button type="button" class="primary" disabled={busy.value || !text.trim()} onClick={plan}>{text.trim() ? "Send at sunrise" : "Write it first"}</button></div>
  );
}
/** The sender's own messages that are still waiting. */
export function Waiting({ chat, user }: { chat: Chat; user: User }) {
  const list = later.value.filter(l => l.chatId === chat.id);
  return list.length === 0 ? null : (
    <ul class="waiting-list" aria-label="Waiting for sunrise">{list.map(l => <li key={l.id}><Icon name="sunrise" size={20} /><span><b>{at(l.due)}, {user.name}'s sunrise</b><small dir="auto">{l.text}</small></span>
      <IconButton icon="close" label="Cancel this message" onClick={() => ask("later_cancel", { id: l.id }).then(() => say("Message cancelled"), problem)} /></li>)}</ul>
  );
}
