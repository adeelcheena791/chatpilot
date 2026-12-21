/** The game room this person is in. The drawing of the games is loaded only when someone plays. */
import { effect, signal } from "@preact/signals";
import type { GameId } from "../shared/games/types.ts";
import type { Push, Room } from "../shared/types.ts";
import { confirmThen } from "./ui.tsx";
import { ask, chats, go, me, onPush, path, problem, synced } from "./store.ts";

export const room = signal<Room | null>(null);
/** How far this device's clock is behind the server. */
let skew = 0;
export const serverNow = () => Date.now() + skew;
export const inRoom = () => path.value === `/play/${room.value?.code}`;

const listeners = new Set<(from: string, data: any) => void>();
export const onLive = (listener: (from: string, data: any) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function take(next: Room) {
  skew = next.now - Date.now();
  room.value = next;
}
const refresh = () => ask<Room>("game_get").then(take, () => { room.value = null; });

/** Opens a room for a game. With a chat, its members get an invitation there. */
export async function openRoom(game: GameId, chatId?: string, sure = false): Promise<void> {
  if (!sure && room.value?.state && !room.value.state.over) return confirmThen("You are in another game. Leave it and open a new room?", "Leave and open", () => openRoom(game, chatId, true));
  try {
    take(await ask<Room>("game_open", { game, chatId }));
    go(`/play/${room.value!.code}`);
  } catch (error) { problem(error); }
}
export async function enterRoom(code: string) { take(await ask<Room>("game_join", { code })); }
/** The room being left. News about it that was already on the way must not bring it back. */
let left = "";
export function leaveRoom() {
  const code = left = room.value?.code ?? "";
  ask("game_leave").catch(() => {}).finally(() => { if (left === code) left = ""; });
  room.value = null;
  go("/play");
}
export const change = (data: object) => ask("game_set", data).catch(problem);
export const startGame = () => ask("game_start").catch(problem);
export const move = (data: object) => ask("game_move", { move: data }).catch(problem);
export const live = (data: object) => { ask("game_live", { data }).catch(() => {}); };
export const invite = (chatId: string) => ask("game_ask", { chatId });
export const roomLink = () => `${location.origin}/play/${room.value?.code}`;
/** Chats with real people, who can be asked to play. */
export const playable = () => chats.value.filter(c => c.kind === "group" || c.members.some(m => m.user.id !== me.value?.id && !m.user.bot));

onPush((push: Push) => {
  if (push.ev === "game") { if (push.room.code !== left) take(push.room); }
  else if (push.ev === "game_state" && room.value?.code === push.code) {
    skew = push.now - Date.now();
    room.value = { ...room.value, state: push.state };
  } else if (push.ev === "game_live" && room.value?.code === push.code) listeners.forEach(l => l(push.from, push.data));
  else if (push.ev === "game_gone" && room.value?.code === push.code) {
    const open = inRoom();
    room.value = null;
    if (open) go("/play", true);
  }
});
effect(() => {
  const data = synced.value;
  if (data?.room) refresh(); else if (data) room.value = null;
});
// The server moves the game on by itself. If it fell asleep, this question wakes it.
setInterval(() => {
  const state = room.value?.state;
  if (state && !state.over && state.due !== null && serverNow() > state.due + 3000 && !document.hidden) refresh();
}, 2500);
