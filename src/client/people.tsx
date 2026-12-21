/** The list of chats, friends, friend requests and person cards. */
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { Chat, User } from "../shared/types.ts";
import { ago, clock, shortTime } from "./lib.ts";
import { ask, chatName, chats, friends, go, incoming, me, openChatId, otherPerson, outgoing, preview, problem, say, sortedChats, typing, unread } from "./store.ts";
import { Earth } from "./globe.tsx";
import { Lookalike } from "./shield.tsx";
import { MyWeather } from "./forecast.tsx";
import { degrees, looks, weathers } from "./weather.ts";
import { Avatar, confirmThen, Field, Icon, IconButton, Link, LocalTime, minute, Modal, Sky } from "./ui.tsx";

export function ChatList() {
  const making = useSignal(false), filter = useSignal("");
  const query = filter.value.trim().toLowerCase(), shown = sortedChats.value.filter(c => chatName(c).toLowerCase().includes(query));
  return (
    <div class="panel">
      <header class="panel-top"><h1>Chats</h1><IconButton icon="plus" label="New group" onClick={() => { making.value = true; }} /></header>
      {chats.value.length > 6 && <label class="search"><Icon name="search" size={18} /><input type="search" placeholder="Find a chat" aria-label="Find a chat" value={filter.value} onInput={e => { filter.value = e.currentTarget.value; }} /></label>}
      {incoming.value.length > 0 && <Link to="/people" class="notice">{incoming.value.length === 1 ? `${incoming.value[0].name} wants to be friends` : `${incoming.value.length} people want to be friends`}</Link>}
      {(!me.value!.lang || me.value!.place?.guess) && <Link to="/me" class="notice">{!me.value!.lang ? "Choose your language, and friends' messages arrive in it" : "Add your city, so SkyBeam can show the right distance"}</Link>}
      <nav class="chat-list" aria-label="Your chats">{shown.map(chat => <ChatRow key={chat.id} chat={chat} />)}</nav>
      {friends.value.length <= 1 && <div class="empty"><p>Your chats get better with friends.</p><Link to="/people" class="primary">Add a friend</Link></div>}
      {making.value && <NewGroup onClose={() => { making.value = false; }} />}
    </div>
  );
}

function ChatRow({ chat }: { chat: Chat }) {
  const other = otherPerson(chat), count = unread(chat), last = chat.last, writing = (typing.value[chat.id] ?? []).length > 0;
  const author = last && last.from === me.value!.id ? "You: " : last && chat.kind === "group" ? `${chat.members.find(m => m.user.id === last.from)?.user.name ?? "Someone"}: ` : "";
  return (
    <Link to={`/c/${chat.id}`} class={`chat-row ${count ? "unread" : ""}`} aria-current={openChatId.value === chat.id ? "page" : undefined}>
      <Avatar user={other} name={chat.name} size={50} ring />
      <span class="chat-text">
        <span><strong>{chatName(chat)}</strong>{last && <time>{shortTime(last.at)}</time>}</span>
        <span><span class="last"><bdi>{writing ? "Typing…" : last ? (last.kind === "system" ? author.replace(": ", " ") : author) + preview(last) : "Say hello"}</bdi></span>{count > 0 && <b class="count" aria-label={`${count} unread`}>{count > 99 ? "99+" : count}</b>}</span>
      </span>
    </Link>
  );
}

function NewGroup({ onClose }: { onClose(): void }) {
  const name = useSignal("");
  const people = friends.value.filter(f => !f.bot);
  return (
    <Modal title="New group" onClose={onClose}>
      {people.length ? <>
        <Field label="Group name" value={name.value} maxLength={50} onInput={e => { name.value = e.currentTarget.value; }} />
        <PeoplePicker people={people} action="Create group" onDone={members => ask<Chat>("group", { name: name.value, members }).then(chat => { onClose(); go(`/c/${chat.id}`); }, problem)} />
      </> : <p>Add a friend first, then you can make a group together.</p>}
    </Modal>
  );
}

export function PeoplePicker({ people, action, onDone }: { people: User[]; action: string; onDone(ids: string[]): Promise<unknown> }) {
  const picked = useSignal<string[]>([]), busy = useSignal(false);
  return <>
    <ul class="people pick">{people.map(user => <li key={user.id}><label><Avatar user={user} size={40} /><span><strong>{user.name}</strong><small>@{user.username}</small></span>
      <input type="checkbox" checked={picked.value.includes(user.id)} onChange={e => { picked.value = e.currentTarget.checked ? [...picked.value, user.id] : picked.value.filter(p => p !== user.id); }} /></label></li>)}</ul>
    <div class="buttons"><button type="button" class="primary" disabled={busy.value || !picked.value.length} onClick={() => { busy.value = true; onDone(picked.value).finally(() => { busy.value = false; }); }}>{action}</button></div>
  </>;
}

export const addLink = () => `${location.origin}/u/${me.value!.username}`;
export async function shareLink() {
  const data = { title: "ChatPilot", text: `Chat with ${me.value!.name} on ChatPilot`, url: addLink() };
  if (navigator.share && matchMedia("(pointer: coarse)").matches) return navigator.share(data).catch(() => {});
  try { await navigator.clipboard.writeText(data.url); say("Link copied"); } catch { say(`Your link: ${data.url}`); }
}
const openChat = (user: User) => ask<Chat>("open", { userId: user.id }).then(chat => go(`/c/${chat.id}`), problem);
const addFriend = (user: User) => ask("request", { username: user.username }).then(() => say(`Request sent to ${user.name}`), problem);

export function People() {
  const query = useSignal(""), found = useSignal<User[] | null>(null), card = useSignal<User | null>(null);
  useEffect(() => {
    const wanted = query.value.trim();
    if (wanted.length < 2) { found.value = null; return; }
    const timer = setTimeout(() => ask<User[]>("search", { query: wanted }).then(users => { if (query.value.trim() === wanted) found.value = users; }, problem), 300);
    return () => clearTimeout(timer);
  }, [query.value]);
  const known = new Set(friends.value.map(f => f.id)), asked = new Set(outgoing.value.map(u => u.id));
  const home = me.value!.place, pins = friends.value.filter(f => f.place).map(f => ({ ...f.place!, label: f.name.split(" ")[0], note: clock(f.tz) }));
  minute.value;
  return (
    <div class="page">
      <header class="page-top"><h1>People</h1><button type="button" class="primary" onClick={shareLink}><Icon name="link" size={18} /> Share my link</button></header>
      <label class="search"><Icon name="search" size={18} /><input type="search" placeholder="Find people by name or username" aria-label="Find people" value={query.value} onInput={e => { query.value = e.currentTarget.value; }} /></label>

      {found.value && <section><h2>Results</h2>{found.value.length ? <ul class="people">{found.value.map(user => (
        <PersonRow key={user.id} user={user} onOpen={() => { card.value = user; }}>{known.has(user.id) ? <button type="button" class="plain" onClick={() => openChat(user)}>Message</button>
          : asked.has(user.id) ? <span class="quiet">Request sent</span> : <button type="button" class="primary" onClick={() => addFriend(user)}>Add friend</button>}</PersonRow>
      ))}</ul> : <p class="quiet">Nobody matches that. Check the spelling, or share your link so they can find you.</p>}</section>}

      {!query.value && <MyWeather />}
      {!query.value && <Link to="/near" class="near-link"><Icon name="sound" size={26} /><span><strong>Sound messages</strong><small>Send text to the phone beside you, even without internet</small></span></Link>}
      {incoming.value.length > 0 && <section><h2>Friend requests</h2><ul class="people">{incoming.value.map(user => (
        <PersonRow key={user.id} user={user} below={<Lookalike user={user} />} onOpen={() => { card.value = user; }}>
          <button type="button" class="plain" onClick={() => ask("respond", { userId: user.id, accept: false }).catch(problem)}>Decline</button>
          <button type="button" class="primary" onClick={() => ask("respond", { userId: user.id, accept: true }).then(() => say(`You and ${user.name} are friends`), problem)}>Accept</button>
        </PersonRow>
      ))}</ul></section>}

      {home && pins.length > 0 && !query.value && <div class="friends-earth"><Earth centre={home} pins={[...pins, { ...home, label: "You", colour: "#8fbeff", me: true }]} label={`The Earth now, with ${pins.length === 1 ? "one friend" : `${pins.length} friends`} on it`} /></div>}
      <section><h2>Friends</h2><div class="friend-skies">{friends.value.map(user => (
        <button type="button" key={user.id} class="friend" onClick={() => openChat(user)}>
          <Sky tz={user.bot ? me.value!.tz : user.tz} weather={weathers.value[user.id] && looks(weathers.value[user.id]).effect}><Avatar user={user} size={56} /></Sky>
          <span><strong>{user.name}</strong><small>{user.status || (user.bot ? "Your AI companion" : user.online ? "Online" : `Last here ${ago(user.lastSeen)}`)}</small>{!user.bot && <small><LocalTime tz={user.tz} /></small>}{weathers.value[user.id] && <small>{degrees(weathers.value[user.id].temp)} and {looks(weathers.value[user.id], true).word.toLowerCase()} in {user.place?.name}</small>}</span>
        </button>
      ))}</div>
        {friends.value.length <= 1 && <p class="quiet">Share your link with someone. When they open it, they can add you with one tap.</p>}</section>

      {outgoing.value.length > 0 && <section><h2>Waiting for an answer</h2><ul class="people">{outgoing.value.map(user => (
        <PersonRow key={user.id} user={user} onOpen={() => { card.value = user; }}><button type="button" class="plain" onClick={() => ask("cancel", { userId: user.id }).catch(problem)}>Cancel request</button></PersonRow>
      ))}</ul></section>}
      {card.value && <PersonCard user={card.value} onClose={() => { card.value = null; }} />}
    </div>
  );
}

const PersonRow = ({ user, onOpen, children, below }: { user: User; onOpen(): void; children: any; below?: any }) => (
  <li><button type="button" class="person" onClick={onOpen}><Avatar user={user} size={44} /><span><strong>{user.name}</strong><small>@{user.username}</small></span></button><span class="row-actions">{children}</span>{below}</li>
);

export function PersonCard({ user: start, onClose }: { user: User; onClose(): void }) {
  const friend = friends.value.find(f => f.id === start.id), user = friend ?? start, sent = outgoing.value.some(o => o.id === user.id);
  const blocked = me.value!.blocked.some(b => b.id === user.id), self = user.id === me.value!.id;
  const block = () => { onClose(); confirmThen(`Block ${user.name}? They cannot message, call or find you.`, "Block", () => { ask<typeof me.value>("block", { userId: user.id }).then(v => { me.value = v; say(`${user.name} is blocked`); }, problem); }); };
  return (
    <Modal title={user.name} onClose={onClose} class="card">
      <Sky tz={friend && !user.bot ? user.tz : me.value!.tz}><Avatar user={user} size={96} /></Sky>
      <p class="handle">@{user.username}{friend && !user.bot && <>, <LocalTime tz={user.tz} /></>}</p>
      {user.status && <p class="card-status" dir="auto">{user.status}</p>}
      {user.bio && <p class="bio" dir="auto">{user.bio}</p>}
      {!self && !friend && <Lookalike user={user} />}
      {!self && <div class="buttons">
        {!user.bot && (blocked ? <button type="button" class="plain" onClick={() => ask<typeof me.value>("unblock", { userId: user.id }).then(v => { me.value = v; }, problem)}>Unblock</button> : <button type="button" class="plain bad" onClick={block}>Block</button>)}
        {friend && !user.bot && <button type="button" class="plain" onClick={() => { onClose(); confirmThen(`Remove ${user.name} from your friends?`, "Remove friend", () => { ask("unfriend", { userId: user.id }).catch(problem); }); }}>Remove friend</button>}
        {friend ? <button type="button" class="primary" onClick={() => { onClose(); openChat(user); }}>Message</button> : sent ? <span class="quiet">Request sent</span> : !blocked && <button type="button" class="primary" onClick={() => addFriend(user)}>Add friend</button>}
      </div>}
    </Modal>
  );
}

/** Opened from a shared link such as /u/adeel. */
export function Invite({ username }: { username: string }) {
  const user = useSignal<User | null | undefined>(undefined), mine = me.value!.username === username;
  useEffect(() => { if (!mine) ask<User[]>("search", { query: username }).then(list => { user.value = list.find(u => u.username === username) ?? null; }, () => { user.value = null; }); }, [username]);
  return (
    <div class="page center">
      {mine ? <><h1>This is your own link</h1><p>Send it to a friend so they can add you.</p><button type="button" class="primary" onClick={shareLink}>Share my link</button></>
        : user.value === undefined ? <p class="quiet">Looking for @{username}…</p>
        : user.value === null ? <><h1>Nobody uses @{username}</h1><p>Ask your friend to send their link again.</p><Link to="/people" class="primary">Find people</Link></>
        : <PersonCard user={user.value} onClose={() => go("/people", true)} />}
    </div>
  );
}
