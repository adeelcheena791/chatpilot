/** One open chat: the sky header, the messages and the box to write in. */
import { useSignal, useSignalEffect } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import type { Chat, Tone, User } from "../shared/types.ts";
import { GAMES, info } from "../shared/games/types.ts";
import { startCall } from "./call.ts";
import { openRoom } from "./play.ts";
import { joinTalk, talk, talks } from "./talk.ts";
import { ago, dayOf, hourIn, length, record, shrink, sky, timeOf } from "./lib.ts";
import { PeoplePicker, PersonCard } from "./people.tsx";
import { MoneyPause } from "./shield.tsx";
import { isSealed, readAloud, Sealed, SealTray, shownText, Translation, TranslationCheck } from "./language.tsx";
import { language } from "../shared/languages.ts";
import { HeartNote } from "./heart.tsx";
import { degrees, looks, weathers } from "./weather.ts";
import { FriendBar, SunriseTray, Waiting } from "./times.tsx";
import {
  ask, chatName, discard, friends, go, http, loadMessages, markRead, me, mediaUrl, online, otherPerson, preview, problem, resend, send,
  say, threads, typing, unread, type LocalMessage,
} from "./store.ts";
import { Avatar, confirmThen, Icon, IconButton, LocalTime, minute, Modal, pickFiles, Sky } from "./ui.tsx";

const REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏"];
const EMOJI = [..."😀😂😊😍🥰😎🤔😅😭😡👍👎👏🙏💪🤝👋🎉🔥✨❤💙💛🌙☀🌧🍕☕🎂⚽🎮🎵📚💻✈🚗🏠⏰✅❌"];
const drafts = new Map<string, string>();

export function Conversation({ chat }: { chat: Chat }) {
  const other = otherPerson(chat), group = chat.kind === "group", mine = me.value!;
  const thread = threads.value[chat.id], replying = useSignal<LocalMessage | null>(null), editing = useSignal<LocalMessage | null>(null);
  const photo = useSignal<string | null>(null), details = useSignal(false), active = useSignal<string | null>(null);
  const canWrite = group || (!!other && (other.bot || friends.value.some(f => f.id === other.id)));
  const list = useRef<HTMLDivElement>(null), away = useSignal(false);

  useEffect(() => { loadMessages(chat.id, true).catch(() => {}); }, [chat.id]);
  useEffect(() => {
    markRead(chat);
    const seen = () => markRead(chat);
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [chat, online.value]);

  const scrolled = () => {
    const el = list.current!;
    active.value = null;
    away.value = el.scrollTop < -500;
    if (el.scrollHeight + el.scrollTop - el.clientHeight < 300 && thread?.more) loadMessages(chat.id).catch(() => {});
  };
  const people = new Map(chat.members.map(m => [m.user.id, m.user]));
  const writing = (typing.value[chat.id] ?? []).map(t => people.get(t.user)?.name ?? "Someone");
  const messages = thread?.list ?? [];
  // On a tall screen the first page may not fill the space, and then there is nothing to scroll.
  useEffect(() => { const el = list.current; if (el && messages.length && el.scrollHeight <= el.clientHeight && thread?.more && !thread.loading) loadMessages(chat.id).catch(() => {}); }, [messages.length, thread?.loading]);

  const friend = !group && other && !other.bot && canWrite ? other : undefined, above = sky(hourIn(other?.tz ?? mine.tz));
  const weather = friend && weathers.value[friend.id];
  minute.value;
  const talking = talks.value[chat.id]?.people.length ?? 0, choosing = useSignal(false);

  return (
    <section class="conversation" style={{ "--above": above.top, "--glow": above.low }} aria-label={`Chat with ${chatName(chat)}`}>
      <Sky tz={other?.tz ?? mine.tz} weather={weather && looks(weather).effect} class="chat-top">
        <IconButton icon="back" label="Back to chats" class="back" onClick={() => go("/chats")} />
        <button type="button" class="who" onClick={() => { details.value = true; }}>
          <Avatar user={other} name={chat.name} size={46} />
          <span>
            <strong>{chatName(chat)}</strong>
            <small>{writing.length ? `${writing.join(", ")} ${writing.length > 1 ? "are" : "is"} typing…`
              : group ? `${chat.members.length} people` : !other ? "This account was deleted" : other.bot ? "AI companion"
              : !canWrite ? `@${other.username}` : <>{other.online ? "Online" : `Last here ${ago(other.lastSeen)}`}, {weather && `${degrees(weather.temp)}, `}<LocalTime tz={other.tz} /></>}</small>
          </span>
        </button>
        {!group && other && !other.bot && canWrite && <>
          <IconButton icon="phone" label="Voice call" onClick={() => startCall(chat, false)} />
          <IconButton icon="video" label="Video call" onClick={() => startCall(chat, true)} />
        </>}
        {group && talk.value?.id !== chat.id && <button type="button" class={`group-call ${talking ? "on" : ""}`} aria-label={talking ? `Join the call, ${talking} inside` : "Start a group call"} onClick={() => joinTalk(chat.id)}><Icon name="phone" />{talking > 0 && <span>Join {talking}</span>}</button>}
        {canWrite && !other?.bot && <IconButton icon="game" label="Play a game" onClick={() => { choosing.value = true; }} />}
      </Sky>
      {choosing.value && <Modal title="Play a game" onClose={() => { choosing.value = false; }}><ul class="game-pick">{GAMES.map(g => <li key={g.id}><button type="button" onClick={() => { choosing.value = false; openRoom(g.id, chat.id); }}><strong>{g.name}</strong><small>{g.text}</small></button></li>)}</ul></Modal>}
      {friend?.status && <p class="status-line" dir="auto">{friend.status}</p>}
      {friend && <FriendBar chat={chat} user={friend} />}
      {friend && <MoneyPause chat={chat} messages={messages} />}

      <div class="messages" ref={list} onScroll={scrolled} role="log" aria-live="polite">
        <div class="stack">
          {thread && !thread.loading && !messages.length && <p class="quiet">No messages yet. Say hello to {chatName(chat)}.</p>}
          {thread?.loading && !messages.length && <p class="quiet">Loading messages…</p>}
          {messages.map((message, i) => {
            const before = messages[i - 1], newDay = !before || dayOf(before.at) !== dayOf(message.at);
            const joined = !newDay && before.from === message.from && before.kind !== "system" && message.at - before.at < 300_000;
            return (
              <div key={message.id} class="slot">
                {newDay && <div class="day">{dayOf(message.at)}</div>}
                <Bubble message={message} chat={chat} joined={joined} author={people.get(message.from)} quoted={message.replyTo ? messages.find(m => m.id === message.replyTo) ?? null : undefined}
                  active={active.value === message.id} onActive={on => { active.value = on ? message.id : null; }}
                  onReply={() => { replying.value = message; editing.value = null; }} onEdit={() => { editing.value = message; replying.value = null; }}
                  onPhoto={src => { photo.value = src; }} />
              </div>
            );
          })}
          {writing.length > 0 && <div class="typing" aria-label={`${writing.join(", ")} typing`}><i /><i /><i /></div>}
        </div>
      </div>

      {away.value && <button type="button" class="latest" onClick={() => { list.current!.scrollTop = 0; }}>{unread(chat) > 0 ? "New messages" : "Newest messages"}</button>}
      {friend && <Waiting chat={chat} user={friend} />}
      {canWrite ? <Composer key={chat.id} chat={chat} friend={friend} onSend={() => { list.current!.scrollTop = 0; }} replying={replying.value} editing={editing.value} clear={() => { replying.value = editing.value = null; }} reopen={message => { editing.value = message; }} />
        : <p class="closed">{other ? <>You are not friends now, so this chat is read-only. <button type="button" class="link" onClick={() => ask("request", { username: other.username }).catch(problem)}>Send a friend request</button></> : "This person deleted their account."}</p>}
      {photo.value && <Modal title="Photo" onClose={() => { photo.value = null; }} class="viewer"><img src={photo.value} alt="Photo from the chat" /></Modal>}
      {details.value && (group ? <GroupDetails chat={chat} onClose={() => { details.value = false; }} /> : other && <PersonCard user={other} onClose={() => { details.value = false; }} />)}
    </section>
  );
}

function Bubble({ message, chat, joined, author, quoted, active, onActive, onReply, onEdit, onPhoto }: {
  message: LocalMessage; chat: Chat; joined: boolean; author?: User; quoted?: LocalMessage | null; active: boolean;
  onActive(on: boolean): void; onReply(): void; onEdit(): void; onPhoto(src: string): void;
}) {
  const own = message.from === me.value!.id, name = own ? "You" : author?.name ?? "Someone";
  const local = useRef<string | null>(null);
  if (message.blob && !local.current) local.current = URL.createObjectURL(message.blob);
  useEffect(() => () => { if (local.current) URL.revokeObjectURL(local.current); }, []);
  const source = local.current ?? (message.media ? mediaUrl(message.media) : "");

  if (message.kind === "system") return <p class="system">{name} {message.text}</p>;
  if (message.kind === "call") {
    const { video, result, seconds = 0 } = message.meta ?? {}, kind = video ? "video call" : "voice call";
    const missed = result !== "answered";
    const label = !missed ? `${video ? "Video" : "Voice"} call, ${length(seconds)}` : own ? `Your ${kind} was not answered` : `Missed ${kind}`;
    return <p class="system call-note"><Icon name={video ? "video" : "phone"} size={18} /> {label}, {timeOf(message.at)}
      {missed && chat.kind === "direct" && <button type="button" class="link" onClick={() => startCall(chat, !!video)}>Call {own ? "again" : "back"}</button>}</p>;
  }
  if (message.kind === "game") {
    const game = info(message.meta?.game ?? ""), old = Date.now() - message.at > 6 * 3_600_000;
    return <div class="game-note"><Icon name="dice" size={30} /><span><strong>{own ? `You opened ${game?.name ?? "a game"}` : `${name} wants to play ${game?.name ?? "a game"}`}</strong><small>{timeOf(message.at)}{!game ? ". This game is no longer in the app" : !old && `, code ${message.meta?.code}`}</small></span>
      {!old && game && <button type="button" class="primary" onClick={() => go(`/play/${message.meta?.code}`)}>{own ? "Open" : "Join"}</button>}</div>;
  }
  const others = chat.members.filter(m => m.user.id !== me.value!.id), settled = !message.pending && !message.failed;
  const read = others.length > 0 && others.every(m => m.read >= message.seq);
  const words = isSealed(message) ? "" : shownText(message);
  const act = (work: () => void) => () => { onActive(false); work(); };

  return (
    <div class={`line ${own ? "own" : ""} ${joined ? "joined" : ""} ${active ? "active" : ""}`}>
      {chat.kind === "group" && !own && <span class="face">{!joined && <Avatar user={author} size={32} />}</span>}
      <div class="bubble-wrap">
        {chat.kind === "group" && !own && !joined && <span class="author">{name}</span>}
        <div class={`bubble of-${message.kind} ${message.deleted ? "deleted" : ""} ${isSealed(message) ? "is-sealed" : ""}`} onDblClick={() => settled && !message.deleted && onActive(!active)}>
          {quoted === null && <span class="quote">An earlier message</span>}
          {quoted && <span class="quote" dir="auto"><b>{quoted.from === me.value!.id ? "You" : chat.members.find(m => m.user.id === quoted.from)?.user.name ?? "Someone"}</b>{preview(quoted).slice(0, 120)}</span>}
          {message.deleted ? "This message was deleted" : isSealed(message) ? <Sealed message={message} friend={others[0]?.user} /> : <>
            {message.kind === "photo" && <button type="button" class="photo" onClick={() => onPhoto(source)} aria-label="Open photo"><img src={source} alt="" width={message.meta?.w} height={message.meta?.h} loading="lazy" /></button>}
            {message.kind === "voice" && <Voice src={source} seconds={message.meta?.seconds ?? 1} seed={message.id} />}
            {message.kind === "pulse" && message.meta?.gaps && <HeartNote bpm={message.meta.bpm ?? 0} gaps={message.meta.gaps} own={own} />}
            {words && <span class="words" dir="auto" lang={words !== message.text ? me.value!.lang : undefined}>{linked(words)}</span>}
          </>}
          <span class="meta">{message.meta?.sunrise && !message.deleted && <span class="with-sun"><Icon name="sunrise" size={15} /> sunrise</span>}{message.meta?.opened && !message.deleted && <span class="with-sun"><Icon name="lock" size={14} /> opened</span>}{message.edited && !message.deleted && "edited "}{timeOf(message.at)}
            {own && !message.failed && <i class={`tick ${message.pending ? "wait" : read ? "read" : ""}`} role="img" aria-label={message.pending ? "Sending" : read ? "Read" : "Sent"} />}</span>
        </div>
        {!isSealed(message) && <Translation message={message} chat={chat} author={author} />}
        {Object.keys(message.reactions).length > 0 && <div class="reactions">{Object.entries(message.reactions).map(([emoji, users]) => (
          <button type="button" key={emoji} class={users.includes(me.value!.id) ? "mine" : ""} title={users.map(u => chat.members.find(m => m.user.id === u)?.user.name ?? "Someone").join(", ")}
            onClick={() => ask("react", { messageId: message.id, emoji }).catch(problem)}>{emoji}{users.length > 1 && ` ${users.length}`}</button>
        ))}</div>}
        {message.failed && <p class="failed">{message.failed} <button type="button" class="link" onClick={() => resend(message)}>Send again</button> <button type="button" class="link" onClick={() => discard(message)}>Remove</button></p>}
      </div>
      {settled && !message.deleted && <div class="tools">
        <IconButton icon="more" label="Message options" aria-expanded={active} onClick={() => onActive(!active)} />
        {active && <Menu close={() => onActive(false)}>
          <div class="react-row">{REACTIONS.map(emoji => <button type="button" key={emoji} aria-label={`React with ${emoji}`} onClick={act(() => { ask("react", { messageId: message.id, emoji }).catch(problem); })}>{emoji}</button>)}</div>
          <button type="button" onClick={act(onReply)}><Icon name="reply" size={18} /> Reply</button>
          {words && "speechSynthesis" in window && <button type="button" onClick={act(() => readAloud(message, author))}><Icon name="sound" size={18} /> Read aloud</button>}
          {words && <button type="button" onClick={act(() => { navigator.clipboard.writeText(words).catch(() => {}); })}><Icon name="link" size={18} /> Copy text</button>}
          {own && message.kind === "text" && !isSealed(message) && <button type="button" onClick={act(onEdit)}><Icon name="edit" size={18} /> Edit</button>}
          {own && <button type="button" class="bad" onClick={act(() => confirmThen("Delete this message for everyone?", "Delete message", () => { ask("delete", { messageId: message.id }).catch(problem); }))}><Icon name="trash" size={18} /> Delete</button>}
        </Menu>}
      </div>}
    </div>
  );
}

/** Opens beside its button, and always inside the window. */
function Menu({ close, children }: { close(): void; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!, button = menu.parentElement!.querySelector("button")!, at = button.getBoundingClientRect();
    const within = (value: number, size: number, space: number) => Math.max(8, Math.min(value, space - size - 8));
    const above = at.top - menu.offsetHeight - 4;
    menu.style.left = `${within(at.left + at.width / 2 - menu.offsetWidth / 2, menu.offsetWidth, innerWidth)}px`;
    menu.style.top = `${within(above >= 8 ? above : at.bottom + 4, menu.offsetHeight, innerHeight)}px`;
    const outside = (e: Event) => { if (!menu.parentElement?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); button.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); removeEventListener("resize", close); };
  }, []);
  return <div class="menu" ref={ref}>{children}</div>;
}

/** Turn web addresses into links. Everything else stays plain text. */
function linked(text: string) {
  return text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,!?)\]])/g).map((part, i) => i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a> : part);
}

function Voice({ src, seconds, seed }: { src: string; seconds: number; seed: string }) {
  const audio = useRef<HTMLAudioElement>(null), playing = useSignal(false), at = useSignal(0);
  const bars = [...seed.replace(/-/g, "")].slice(0, 20).map(c => 25 + parseInt(c, 16) * 5);
  return (
    <span class="voice">
      <button type="button" aria-label={playing.value ? "Pause" : `Play voice message, ${length(seconds)}`} onClick={() => { const a = audio.current!; if (a.paused) a.play().catch(() => problem(new Error("This voice message cannot be played in this browser."))); else a.pause(); }}><Icon name={playing.value ? "pause" : "play"} /></button>
      <span class="bars" aria-hidden="true">{bars.map((h, i) => <i key={i} class={at.value / seconds > i / bars.length ? "done" : ""} style={{ height: `${h}%` }} />)}</span>
      <small>{length(playing.value || at.value ? at.value : seconds)}</small>
      <audio ref={audio} src={src} preload="none" onPlay={() => { playing.value = true; }} onPause={() => { playing.value = false; }}
        onEnded={() => { at.value = 0; }} onTimeUpdate={e => { at.value = Math.min(seconds, e.currentTarget.currentTime); }} />
    </span>
  );
}

function Composer({ chat, friend, replying, editing, clear, reopen, onSend }: { chat: Chat; friend?: User; onSend(): void; replying: LocalMessage | null; editing: LocalMessage | null; clear(): void; reopen(message: LocalMessage): void }) {
  const text = useSignal(drafts.get(chat.id) ?? ""), tray = useSignal<"" | "emoji" | "ai" | "sunrise" | "seal">(""), recording = useSignal<Awaited<ReturnType<typeof record>> | null>(null);
  const box = useRef<HTMLTextAreaElement>(null), lastTyping = useRef(0), wasEditing = useRef(false), asking = useRef(false), gone = useRef(false);
  const grow = () => { const el = box.current; if (el) { el.style.height = "0"; el.style.height = `${Math.min(150, el.scrollHeight)}px`; } };
  const set = (value: string) => { text.value = value; if (!editing) drafts.set(chat.id, value); requestAnimationFrame(grow); };

  useEffect(() => { grow(); if (matchMedia("(pointer: fine)").matches) box.current?.focus(); return () => { gone.current = true; recording.value?.cancel(); }; }, []);
  useLayoutEffect(() => {
    if (editing) set(editing.text);
    else if (wasEditing.current) set(drafts.get(chat.id) ?? ""); // bring back what was being written before the edit
    wasEditing.current = !!editing;
    if (editing || replying) box.current?.focus();
  }, [editing, replying]);

  const startRecording = async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const session = await record();
      if (gone.current) session.cancel(); else recording.value = session;
    } catch (error) { problem(error); }
    asking.current = false;
  };
  const submit = () => {
    const body = text.value.trim();
    if (!body) return;
    if (body.length > 4000) return problem(new Error("This message is too long. The limit is 4000 characters."));
    if (editing) {
      // Leave edit mode at once, or whatever is typed next would change this message again.
      ask("edit", { messageId: editing.id, text: body }).catch(error => { problem(error); if (!gone.current) reopen({ ...editing, text: body }); });
      return clear();
    }
    send(chat.id, { text: body, replyTo: replying?.id ?? null });
    onSend();
    set("");
    lastTyping.current = 0;
    tray.value = "";
    clear();
  };
  const photos = async (files: File[]) => {
    if (files.length > 10) say("Only the first 10 photos are sent.");
    for (const file of files.filter(f => f.type.startsWith("image/")).slice(0, 10)) {
      try {
        const { blob, w, h } = await shrink(file, 1600, 900_000);
        send(chat.id, { kind: "photo", blob, meta: { w, h }, replyTo: replying?.id ?? null });
        onSend();
      } catch (error) { problem(error); }
    }
    clear();
  };
  const insert = (emoji: string) => {
    const el = box.current!, at = el.selectionStart;
    set(text.value.slice(0, at) + emoji + text.value.slice(el.selectionEnd));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(at + emoji.length, at + emoji.length); });
  };

  if (recording.value) return <Recorder session={recording.value} done={(blob, seconds) => {
    recording.value = null;
    if (blob) send(chat.id, { kind: "voice", blob, meta: { seconds } });
  }} />;
  return (
    <form class={`composer ${friend && text.value.trim() && !editing ? "has-text" : ""}`} onSubmit={e => { e.preventDefault(); submit(); }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); photos([...e.dataTransfer?.files ?? []]); }}>
      {(replying || editing) && <div class="context"><span><b>{editing ? "Edit message" : "Reply to"}</b> {preview((editing ?? replying)!).slice(0, 100)}</span><IconButton icon="close" label="Cancel" onClick={clear} /></div>}
      {tray.value === "ai" && <Suggestions chat={chat} draft={text.value} pick={value => { set(value); tray.value = ""; box.current?.focus(); }} />}
      {tray.value === "emoji" && <div class="emoji">{EMOJI.map(e => <button type="button" key={e} onClick={() => insert(e)}>{e}</button>)}</div>}
      {tray.value === "sunrise" && friend && !editing && <SunriseTray chat={chat} user={friend} text={text.value} done={() => { set(""); tray.value = ""; clear(); }} />}
      {tray.value === "seal" && friend && !editing && <SealTray chat={chat} friend={friend} text={text.value} done={() => { set(""); tray.value = ""; clear(); onSend(); }} />}
      {friend && !editing && <TranslationCheck chat={chat} friend={friend} text={text.value} />}
      {friend && text.value.trim() && !editing && <div key="ways" class="send-ways" role="group" aria-label="Other ways to send">
        <button type="button" aria-expanded={tray.value === "sunrise"} onClick={() => { tray.value = tray.value === "sunrise" ? "" : "sunrise"; }}><Icon name="sunrise" size={18} /> At sunrise</button>
        <button type="button" aria-expanded={tray.value === "seal"} onClick={() => { tray.value = tray.value === "seal" ? "" : "seal"; }}><Icon name="lock" size={18} /> Seal it</button></div>}
      {/* The key keeps the same text box, so typing never loses the keyboard when the rows above change. */}
      <div key="write" class="write">
        <IconButton icon="photo" label="Send photos" class="photo-button" onClick={() => pickFiles("image/*", true, photos)} />
        <div class="box">
          <textarea ref={box} rows={1} dir="auto" value={text.value} placeholder={friend?.lang && friend.lang !== me.value!.lang ? `Any language. ${friend.name} reads ${language(friend.lang)?.own}` : "Write a message"} aria-label="Message" enterkeyhint="send"
            onInput={e => {
              set(e.currentTarget.value);
              if (Date.now() - lastTyping.current > 3000 && online.value) { lastTyping.current = Date.now(); ask("typing", { chatId: chat.id }).catch(() => {}); }
            }}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); } if (e.key === "Escape") clear(); }}
            onPaste={e => { const files = [...e.clipboardData?.files ?? []]; if (files.length) { e.preventDefault(); photos(files); } }} />
          <IconButton icon="smile" label="Emoji" aria-expanded={tray.value === "emoji"} onClick={() => { tray.value = tray.value === "emoji" ? "" : "emoji"; }} />
          <IconButton icon="spark" label="Suggest a reply" class="spark" aria-expanded={tray.value === "ai"} onClick={() => { tray.value = tray.value === "ai" ? "" : "ai"; }} />
        </div>
        {text.value.trim() || editing ? <IconButton icon="send" label={editing ? "Save changes" : "Send"} class="go" onClick={submit} />
          : <IconButton icon="mic" label="Record a voice message" class="go" onClick={startRecording} />}
      </div>
    </form>
  );
}

function Recorder({ session, done }: { session: Awaited<ReturnType<typeof record>>; done(blob?: Blob, seconds?: number): void }) {
  const seconds = useSignal(0), level = useSignal(0);
  const finish = () => session.stop().then(r => done(r.blob, r.seconds));
  useEffect(() => {
    const started = Date.now(), tick = setInterval(() => {
      seconds.value = (Date.now() - started) / 1000;
      level.value = session.level();
      if (seconds.value >= 300) { clearInterval(tick); finish(); }
    }, 100);
    return () => clearInterval(tick);
  }, []);
  return (
    <div class="composer"><div class="write recording">
      <IconButton icon="trash" label="Cancel recording" onClick={() => { session.cancel(); done(); }} />
      <span class="box" role="status"><i class="level" style={{ transform: `scale(${0.6 + level.value})` }} /> Recording {length(seconds.value)}</span>
      <IconButton icon="send" label="Send voice message" class="go" onClick={finish} />
    </div></div>
  );
}

const TONES: [Tone, string][] = [["friendly", "Friendly"], ["formal", "Professional"], ["caring", "Caring"], ["funny", "Funny"]];
const tone = { current: (localStorage.getItem("tone") ?? "friendly") as Tone };
/** Replies to the chat, or better versions of the text that is already written. */
function Suggestions({ chat, draft, pick }: { chat: Chat; draft: string; pick(text: string): void }) {
  const chosen = useSignal<Tone>(tone.current), polish = useSignal(draft.trim().length > 3), again = useSignal(0), result = useSignal<{ suggestions: { label: string; text: string }[]; ai: boolean } | null>(null), run = useRef(0), text = useRef(draft.trim());
  useSignalEffect(() => {
    const wanted = chosen.value, mine = ++run.current, body = { chatId: chat.id, tone: wanted, ...(polish.value && { draft: text.current }) };
    again.value;
    result.value = null;
    http("suggest", body).then((r: { suggestions: string[]; labels?: string[]; ai: boolean }) => { if (run.current === mine) result.value = { ai: r.ai, suggestions: r.suggestions.map((text, i) => ({ text, label: r.labels?.[i] ?? "" })) }; }, error => { if (run.current === mine) { problem(error); result.value = { suggestions: [], ai: false }; } });
  });
  const shown = result.value;
  return (
    <div class="suggestions" aria-live="polite">
      {text.current.length > 3 && <div class="tones" role="group" aria-label="What to write"><button type="button" aria-pressed={polish.value} onClick={() => { polish.value = true; }}>Improve my text</button><button type="button" aria-pressed={!polish.value} onClick={() => { polish.value = false; }}>Suggest replies</button></div>}
      <div class="tones" role="group" aria-label="Tone">{TONES.map(([id, label]) => <button type="button" key={id} aria-pressed={chosen.value === id} onClick={() => { tone.current = id; localStorage.setItem("tone", id); chosen.value = id; }}>{label}</button>)}</div>
      {!shown ? <p class="quiet">{polish.value ? "Reading your text…" : "Reading the last messages. You can keep typing."}</p> : <>
        {shown.suggestions.map(s => <button type="button" class="suggestion" key={s.text} onClick={() => pick(s.text)}>{s.label && <small>{s.label}</small>}<span dir="auto">{s.text}</span></button>)}
        <div class="suggest-foot"><p class="quiet">{shown.ai ? polish.value ? "Written by AI. The meaning stays yours, so read it before sending." : "Written by AI from the last 12 messages. Tap one to edit it before sending." : polish.value ? "The AI is busy, so your text stays as it is. Try again in a minute." : "The AI is busy, so these are ready-made replies. Your chat is not affected."}</p>
          <button type="button" class="link" onClick={() => { again.value++; }}>{shown.ai ? "Show others" : "Try again"}</button></div>
      </>}
    </div>
  );
}

function GroupDetails({ chat, onClose }: { chat: Chat; onClose(): void }) {
  const adding = useSignal(false), inside = new Set(chat.members.map(m => m.user.id));
  const free = friends.value.filter(f => !f.bot && !inside.has(f.id));
  return (
    <Modal title={chat.name} onClose={onClose}>
      {adding.value ? <PeoplePicker people={free} action="Add to group" onDone={ids => ask("group_add", { chatId: chat.id, members: ids }).then(onClose, problem)} /> : <>
        <ul class="people">{chat.members.map(({ user }) => <li key={user.id}><Avatar user={user} size={40} /><span><strong>{user.name}{user.id === me.value!.id && " (you)"}</strong><small>@{user.username}{chat.owner === user.id && ", made this group"}</small></span></li>)}</ul>
        <div class="buttons">
          <button type="button" class="danger" onClick={() => { onClose(); confirmThen(`Leave ${chat.name}?`, "Leave group", () => { ask("group_leave", { chatId: chat.id }).catch(problem); }); }}>Leave group</button>
          {free.length > 0 && <button type="button" class="primary" onClick={() => { adding.value = true; }}>Add friends</button>}
        </div>
      </>}
    </Modal>
  );
}
