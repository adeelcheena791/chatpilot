/** App state and the live connection to the server. Screens read these signals and redraw when they change. */
import { batch, computed, signal } from "@preact/signals";
import type { Chat, Me, Message, Push, Sync, User } from "../shared/types.ts";
import { forget, forgetAll, keep, kept } from "./outbox.ts";

export type LocalMessage = Message & { pending?: boolean; failed?: string; blob?: Blob };
interface Thread { list: LocalMessage[]; more: boolean; loading: boolean }

export const me = signal<Me | null>(null);
export const friends = signal<User[]>([]);
export const incoming = signal<User[]>([]);
export const outgoing = signal<User[]>([]);
export const chats = signal<Chat[]>([]);
export const threads = signal<Record<string, Thread>>({});
export const typing = signal<Record<string, { user: string; until: number }[]>>({});
export const online = signal(false);
export const loggedIn = signal<boolean | null>(null);
export const momentsVersion = signal(0);
export const newMoments = signal(false);
/** Called with the id of a moment that was liked, commented on or deleted. */
export const momentListeners = new Set<(id: string) => void>();
export const toast = signal<{ text: string; bad: boolean; id: number } | null>(null);
export const path = signal(location.pathname);

export function say(text: string, bad = false) {
  const id = Date.now() + Math.random();
  toast.value = { text, bad, id };
  setTimeout(() => { if (toast.value?.id === id) toast.value = null; }, bad ? 6000 : 3000);
}
export const problem = (error: unknown) => say(error instanceof Error ? error.message : "Something went wrong. Try again.", true);

export function go(to: string, replace = false) {
  if (to === path.value) return;
  history[replace ? "replaceState" : "pushState"](null, "", to);
  path.value = to;
}
addEventListener("popstate", () => { path.value = location.pathname; });
export const openChatId = computed(() => path.value.match(/^\/c\/([\w-]+)$/)?.[1] ?? null);

// ---------- Derived values ----------
export const otherPerson = (chat: Chat): User | undefined =>
  chat.kind === "direct" ? chat.members.find(m => m.user.id !== me.value?.id)?.user : undefined;
export const chatName = (chat: Chat) => chat.kind === "group" ? chat.name : otherPerson(chat)?.name ?? "Deleted account";
export const myRead = (chat: Chat) => chat.members.find(m => m.user.id === me.value?.id)?.read ?? 0;
export const unread = (chat: Chat) => Math.max(0, chat.lastSeq - myRead(chat));
export const sortedChats = computed(() => [...chats.value].sort((a, b) => (b.last?.at ?? b.created) - (a.last?.at ?? a.created)));
export const unreadTotal = computed(() => chats.value.reduce((sum, chat) => sum + unread(chat), 0));

// ---------- HTTP ----------
export async function http<T = any>(url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${url}`, body === undefined ? {} : { method: "POST", body: body instanceof Blob ? body : JSON.stringify(body) });
  } catch { throw new Offline("You seem to be offline. Check your connection and try again."); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Refused(data.error ?? "Something went wrong. Try again.", response.status);
  return data;
}
export const mediaUrl = (id: string) => `/api/media/${id}`;

// ---------- Live connection ----------
type Reply = { resolve(value: any): void; reject(error: Error): void };
let socket: WebSocket | null = null, counter = 0, retry = 0, retryTimer = 0, pongTimer = 0;
const waiting = new Map<number, Reply>();
const callListeners = new Set<(push: Extract<Push, { ev: "call" }>) => void>();
export const onCall = (listener: (push: Extract<Push, { ev: "call" }>) => void) => { callListeners.add(listener); };

export class Offline extends Error {}
class Refused extends Error {
  status: number;
  constructor(text: string, status: number) { super(text); this.status = status; }
}
export function ask<T = void>(op: string, data: unknown = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (socket?.readyState !== WebSocket.OPEN) return reject(new Offline("You are offline. This will work when the connection is back."));
    const n = ++counter;
    waiting.set(n, { resolve, reject });
    socket.send(JSON.stringify({ n, op, data }));
  });
}

export function connect() {
  clearTimeout(retryTimer);
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const ws = socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/socket`);
  ws.onopen = async () => {
    try {
      await sync();
      retry = 0;
    } catch { ws.close(); }
  };
  ws.onmessage = event => {
    clearTimeout(pongTimer);
    if (event.data === "pong") return;
    const data = JSON.parse(event.data);
    if (!("n" in data)) return receive(data);
    const reply = waiting.get(data.n);
    waiting.delete(data.n);
    if (data.ok) reply?.resolve(data.data); else reply?.reject(new Refused(data.error, data.status));
  };
  ws.onclose = event => {
    if (socket !== ws) return;
    online.value = false;
    clearTimeout(pongTimer);
    for (const reply of waiting.values()) reply.reject(new Offline("The connection dropped. Try again in a moment."));
    waiting.clear();
    if (event.code === 4001) return signedOut();
    if (loggedIn.value) retryTimer = window.setTimeout(connect, Math.min(10_000, 400 * 2 ** retry++) * (0.7 + Math.random() * 0.6));
  };
}
function check() {
  if (socket?.readyState !== WebSocket.OPEN) return;
  socket.send("ping");
  clearTimeout(pongTimer);
  const ws = socket;
  // A phone that changed network keeps a dead connection open, so close it when no answer comes.
  pongTimer = window.setTimeout(() => {
    ws.onclose?.(new CloseEvent("close"));
    ws.onclose = null;
    ws.close();
    if (socket === ws) socket = null;
    connect();
  }, 8000);
}
setInterval(check, 30_000);
const wake = () => {
  if (!loggedIn.value || document.hidden) return;
  if (socket?.readyState === WebSocket.OPEN) check(); else { retry = 0; connect(); }
};
addEventListener("online", wake);
document.addEventListener("visibilitychange", wake);

async function sync() {
  const data = await ask<Sync>("sync");
  batch(() => {
    me.value = data.me;
    friends.value = data.friends;
    incoming.value = data.incoming;
    outgoing.value = data.outgoing;
    chats.value = data.chats;
    // Saved copies may have missed something while offline. Keep only what is still waiting to be sent.
    threads.value = Object.fromEntries(Object.entries(threads.value)
      .map(([id, t]) => [id, { list: id === openChatId.value ? t.list : t.list.filter(m => m.pending || m.failed), more: true, loading: false }]));
    online.value = true;
  });
  if (openChatId.value) loadMessages(openChatId.value, true).catch(() => {});
  restore(data.me.id).then(flush);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && tz !== data.me.tz) ask<Me>("profile", { tz }).then(updated => { me.value = updated; }, () => {});
}

export async function begin() {
  try {
    loggedIn.value = (await http<{ loggedIn: boolean }>("session")).loggedIn;
    if (loggedIn.value) connect();
  } catch {
    setTimeout(begin, 3000);
  }
}
export function signedOut() {
  socket = null;
  outbox.length = 0;
  restored = false;
  forgetAll();
  batch(() => {
    loggedIn.value = false;
    online.value = false;
    me.value = null;
    chats.value = friends.value = incoming.value = outgoing.value = [] as any;
    threads.value = {};
  });
  go("/", true);
}

// ---------- Changes pushed by the server ----------
const setThread = (id: string, change: (thread: Thread) => Partial<Thread>) => {
  const thread = threads.value[id] ?? { list: [], more: true, loading: false };
  threads.value = { ...threads.value, [id]: { ...thread, ...change(thread) } };
};
const patchChat = (id: string, change: (chat: Chat) => Partial<Chat>) => {
  chats.value = chats.value.map(chat => chat.id === id ? { ...chat, ...change(chat) } : chat);
};
function merge(list: LocalMessage[], extra: LocalMessage[]): LocalMessage[] {
  const byId = new Map(list.map(m => [m.id, m]));
  for (const m of extra) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.seq - b.seq || a.at - b.at);
}
const patchUser = (id: string, change: Partial<User>) => {
  const fix = (u: User) => u.id === id ? { ...u, ...change } : u;
  friends.value = friends.value.map(fix);
  chats.value = chats.value.map(chat => chat.members.some(m => m.user.id === id)
    ? { ...chat, members: chat.members.map(m => ({ ...m, user: fix(m.user) })) } : chat);
};

function receive(push: Push) {
  batch(() => {
    switch (push.ev) {
      case "message": {
        const { message } = push;
        if (threads.value[message.chatId]) setThread(message.chatId, t => ({ list: merge(t.list, [message]) }));
        patchChat(message.chatId, chat => ({
          last: message, lastSeq: Math.max(chat.lastSeq, message.seq),
          members: chat.members.map(m => m.user.id === message.from ? { ...m, read: Math.max(m.read, message.seq) } : m),
        }));
        typing.value = { ...typing.value, [message.chatId]: (typing.value[message.chatId] ?? []).filter(t => t.user !== message.from) };
        if (message.from !== me.value?.id && message.kind !== "system") announce(message);
        break;
      }
      case "message_update":
        if (threads.value[push.message.chatId]?.list.some(m => m.id === push.message.id)) {
          setThread(push.message.chatId, t => ({ list: merge(t.list, [push.message]) }));
        }
        patchChat(push.message.chatId, chat => chat.last?.id === push.message.id ? { last: push.message } : {});
        break;
      case "typing": {
        // Pilot may need a while to think. People send a fresh signal every few seconds.
        const until = Date.now() + (push.userId === "pilot" ? 28_000 : 5000);
        const others = (typing.value[push.chatId] ?? []).filter(t => t.user !== push.userId && t.until > Date.now());
        typing.value = { ...typing.value, [push.chatId]: [...others, { user: push.userId, until }] };
        setTimeout(() => {
          typing.value = { ...typing.value, [push.chatId]: (typing.value[push.chatId] ?? []).filter(t => t.until > Date.now()) };
        }, until - Date.now() + 50);
        break;
      }
      case "read":
        patchChat(push.chatId, chat => ({ members: chat.members.map(m => m.user.id === push.userId ? { ...m, read: Math.max(m.read, push.seq) } : m) }));
        break;
      case "presence": patchUser(push.userId, { online: push.online, lastSeen: push.lastSeen }); break;
      case "user":
        if (push.user.id === me.value?.id) me.value = { ...me.value, ...push.user };
        patchUser(push.user.id, push.user);
        break;
      case "chat":
        chats.value = [...chats.value.filter(c => c.id !== push.chat.id), push.chat];
        break;
      case "chat_removed":
        chats.value = chats.value.filter(c => c.id !== push.chatId);
        if (openChatId.value === push.chatId) go("/chats", true);
        break;
      case "people":
        friends.value = push.friends;
        incoming.value = push.incoming;
        outgoing.value = push.outgoing;
        break;
      case "me": me.value = push.me; break;
      case "erased":
        if (threads.value[push.chatId]) setThread(push.chatId, t => ({ list: t.list.map(m => m.from === push.userId && m.kind !== "system" ? { ...m, text: "", media: null, meta: null, deleted: true } : m) }));
        break;
      case "moments":
        if (push.momentId) { momentListeners.forEach(listener => listener(push.momentId!)); break; }
        momentsVersion.value++;
        if (path.value !== "/moments") newMoments.value = true;
        break;
    }
  });
  if (push.ev === "call") callListeners.forEach(listener => listener(push));
}

export function preview(message: Message): string {
  if (message.deleted) return "Message deleted";
  if (message.kind === "photo") return message.text || "Photo";
  if (message.kind === "voice") return "Voice message";
  if (message.kind === "call") return message.meta?.video ? "Video call" : "Voice call";
  return message.text;
}
export function notify(title: string, body: string, to: string) {
  if (!document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const note = new Notification(title, { body, icon: "/icon-192.png", tag: to });
    note.onclick = () => { window.focus(); go(to); note.close(); };
  } catch { /* some phones only allow notifications from installed apps */ }
}
function announce(message: Message) {
  const chat = chats.value.find(c => c.id === message.chatId);
  if (chat) notify(chatName(chat), preview(message).slice(0, 120), `/c/${chat.id}`);
}

// ---------- Messages ----------
export async function loadMessages(chatId: string, latest = false) {
  const thread = threads.value[chatId];
  if (thread?.loading || (!latest && thread && !thread.more)) return;
  setThread(chatId, () => ({ loading: true }));
  const first = threads.value[chatId].list.find(m => !m.pending && !m.failed);
  try {
    const page = await ask<{ messages: Message[]; more: boolean }>("messages", { chatId, before: latest ? undefined : first?.seq });
    setThread(chatId, t => {
      // If there is a gap between the saved copy and the newest page, drop the older part and load it again on scroll.
      const keep = latest && page.messages.length ? t.list.filter(m => m.pending || m.failed || (!page.more && m.seq < page.messages[0].seq)) : t.list;
      return { list: merge(keep, page.messages), more: page.more, loading: false };
    });
  } catch (error) {
    setThread(chatId, () => ({ loading: false }));
    throw error;
  }
}
export function markRead(chat: Chat) {
  if (document.hidden || !online.value || unread(chat) === 0) return;
  const seq = chat.lastSeq, mine = me.value!.id;
  patchChat(chat.id, c => ({ members: c.members.map(m => m.user.id === mine ? { ...m, read: seq } : m) }));
  ask("read", { chatId: chat.id, seq }).catch(() => {});
}

/** Messages wait here until the server confirms them, so a weak connection never loses one. */
const outbox: LocalMessage[] = [];
let sending = false, restored = false;
async function restore(user: string) {
  if (restored) return;
  restored = true;
  for (const message of await kept(user)) {
    if (outbox.some(m => m.id === message.id) || !chats.value.some(c => c.id === message.chatId)) continue;
    setThread(message.chatId, t => ({ list: merge([message], t.list) }));
    if (!message.failed) outbox.push(message);
  }
  outbox.sort((a, b) => a.at - b.at);
}
export function send(chatId: string, part: Partial<LocalMessage>) {
  const message: LocalMessage = {
    id: crypto.randomUUID(), chatId, seq: Number.MAX_SAFE_INTEGER, from: me.value!.id, kind: "text", text: "", media: null, replyTo: null,
    meta: null, at: Date.now(), edited: false, deleted: false, reactions: {}, ...part, pending: true,
  };
  setThread(chatId, t => ({ list: merge(t.list, [message]) }));
  outbox.push(message);
  keep(message);
  flush();
}
export function resend(message: LocalMessage) { discard(message); send(message.chatId, { ...message, failed: undefined, at: Date.now() }); }
export function discard(message: LocalMessage) {
  forget(message.id);
  setThread(message.chatId, t => ({ list: t.list.filter(m => m.id !== message.id) }));
}
async function flush() {
  if (sending) return;
  sending = true;
  let waits = 0;
  while (outbox.length && online.value) {
    const message = outbox[0];
    try {
      if (message.blob && !message.media) message.media = (await http<{ id: string }>("upload?scope=chat", message.blob)).id;
      const { id, chatId, kind, text, media, replyTo, meta } = message;
      const saved = await ask<Message>("send", { id, chatId, kind, text, media, replyTo, meta });
      setThread(chatId, t => ({ list: merge(t.list, [saved]) }));
      forget(id);
      waits = 0;
    } catch (error) {
      if (!loggedIn.value) break;
      if (error instanceof Offline || !online.value) {
        // Try again after reconnecting. The connection may also look fine for a moment when it is not.
        check();
        setTimeout(flush, 4000);
        break;
      }
      if (error instanceof Refused && error.status === 429 && waits++ < 12) { await new Promise(done => setTimeout(done, 2500)); continue; }
      waits = 0;
      const failed = { ...message, pending: false, failed: (error as Error).message };
      setThread(message.chatId, t => ({ list: merge(t.list, [failed]) }));
      keep(failed);
    }
    outbox.shift();
  }
  sending = false;
}
