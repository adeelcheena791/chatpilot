/** Games on this one phone, for one person or for people who sit together. Nothing is sent, so they also work without internet. */
import { signal, useSignal, type Signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { RULES, type GameId, type Info, type Kind, type Setup, type TopicId } from "../../shared/games/index.ts";
import { ownQuiz } from "../../shared/games/questions.ts";
import { go, me, say } from "../store.ts";
import { Icon, IconButton } from "../ui.tsx";
import { Board, GameOptions, GameTop, Result, useAwake } from "./parts.tsx";
import { COLOURS, type Seat, type Table } from "./table.tsx";

// Kept here, so that a game survives a look at the chats.
interface Local { seats: Seat[]; setup: Setup; raw: any; view: any }
const games: Partial<Record<GameId, Signal<Local | null>>> = {};
const gameOf = (id: GameId) => games[id] ??= signal<Local | null>(null);
const NAMES = ["Comet", "Nova", "Orbit"];

export function HereGame({ game }: { game: Info }) {
  const current = gameOf(game.id);
  return current.value ? <Running game={game} current={current} /> : <SetUp game={game} onStart={(seats, setup) => begin(game.id, current, seats, setup)} />;
}
const begin = (id: GameId, current: Signal<Local | null>, seats: Seat[], setup: Setup) => {
  const more = id === "quiz" ? ownQuiz(setup.topic ?? "mix", setup.short ? 7 : 12, me.value?.lang ?? "en") : undefined;
  current.value = { seats, setup, raw: RULES[id].start(setup, Date.now(), more), view: null };
  refresh(id, current);
};
function refresh(id: GameId, current: Signal<Local | null>) {
  const { raw, seats, setup } = current.value!, people = seats.filter(s => s.kind === "human").length;
  const view: any = structuredClone(RULES[id].view(raw, Math.max(0, seats.findIndex(s => s.kind === "human")), me.value?.lang ?? "en"));
  // Nobody has to hurry on a shared phone. Only moves that happen by themselves keep their time.
  if (id === "ludo" && people && view.due !== null && view.due - Date.now() > 10_000) raw.due = view.due = null;
  current.value = { seats, setup, raw, view };
}

function SetUp({ game, onStart }: { game: Info; onStart(seats: Seat[], setup: Setup): void }) {
  const solo = game.alone, rivals = solo && game.bots, mine = me.value?.name ?? "Player 1";
  const names = useSignal<{ name: string; kind: Kind }[]>(solo ? [{ name: mine, kind: "human" }, ...(rivals ? NAMES : []).map(name => ({ name, kind: "bot" as const }))]
    : [{ name: mine, kind: "human" }, ...Array.from({ length: game.max - 1 }, (_, i) => ({ name: `Player ${i + 2}`, kind: "human" as const }))].slice(0, Math.max(2, Math.min(game.max, 4))) as { name: string; kind: Kind }[]);
  const teams = useSignal(false), short = useSignal(!!game.short), topic = useSignal<TopicId>("mix"), power = useSignal(game.id === "ludo"), list = names.value;
  const set = (i: number, change: object) => { names.value = list.map((p, k) => k === i ? { ...p, ...change } : p); };
  return (
    <div class="page">
      <header class="page-top"><IconButton icon="back" label="Back to games" onClick={() => go("/play")} /><h1>{game.name}</h1></header>
      <p class="fine">{game.id === "city" ? "You alone in the whole city. It works without internet." : solo ? "You against the computer. It works without internet." : "Pass this phone around. It works without internet."}</p>
      <form onSubmit={e => {
        e.preventDefault();
        if (!list.some(p => p.kind === "human")) return say("At least one person has to play.", true);
        onStart(list.map((p, i) => ({ id: `here-${i}`, name: p.name.trim() || `Player ${i + 1}`, user: null, kind: p.kind, here: true })), { seats: list.map(p => p.kind), teams: teams.value && list.length === 4, short: short.value, topic: topic.value, power: power.value });
      }}>
        <ul class="here-people">{list.map((p, i) => <li key={i} style={{ "--seat": COLOURS[i] }}><i />
          {p.kind === "bot" ? <strong>{p.name}<small>Computer player</small></strong> : <input aria-label={`Name of player ${i + 1}`} maxLength={20} value={p.name} onInput={e => set(i, { name: e.currentTarget.value })} />}
          {!solo && i > 0 && <button type="button" class="plain" onClick={() => set(i, p.kind === "bot" ? { kind: "human", name: `Player ${i + 1}` } : { kind: "bot", name: NAMES[i - 1] })}>{p.kind === "bot" ? "Use a person" : "Use computer"}</button>}
          {list.length > (rivals ? 2 : game.min) && i === list.length - 1 && <IconButton icon="close" label={`Remove ${p.name}`} onClick={() => { names.value = list.slice(0, -1); }} />}</li>)}</ul>
        {list.length < (solo ? rivals ? 4 : 1 : game.max) && <button type="button" class="plain" onClick={() => { const i = list.length; names.value = [...list, solo ? { name: NAMES[i - 1], kind: "bot" } : { name: `Player ${i + 1}`, kind: "human" }]; }}><Icon name="plus" size={18} /> Add a player</button>}
        {game.teams && !solo && <label class="switch"><input type="checkbox" checked={teams.value && list.length === 4} disabled={list.length !== 4} onChange={e => { teams.value = e.currentTarget.checked; }} /><span>Two against two<small>{list.length === 4 ? `${list[0].name} and ${list[2].name} against ${list[1].name} and ${list[3].name}` : "Teams need four players"}</small></span></label>}
        <GameOptions game={{ ...game }} short={short.value} topic={topic.value} power={power.value} onChange={to => { short.value = to.short ?? short.value; topic.value = to.topic ?? topic.value; power.value = to.power ?? power.value; }} />
        {game.id === "quiz" && <p class="fine">Alone, the questions come from the app itself. With friends online there are thousands more, and photos.</p>}
        <button type="submit" class="primary big">Start the game</button>
      </form>
    </div>
  );
}

function Running({ game, current }: { game: Info; current: Signal<Local | null> }) {
  const { seats, setup, raw, view } = current.value!, people = seats.filter(s => s.kind === "human").length, rules = RULES[game.id];
  useAwake();
  useEffect(() => {
    if (raw.over || raw.due === null) return;
    const timer = setTimeout(() => { rules.tick(raw, setup, Date.now()); refresh(game.id, current); }, Math.max(0, raw.due - Date.now()));
    return () => clearTimeout(timer);
  }, [view]);
  const shared = people > 1;
  const table: Table = {
    game: game.id, seats, setup, state: view, me: shared ? view.turn : seats.findIndex(s => s.kind === "human"), shared, now: Date.now, live: () => {}, onLive: () => () => {},
    move: data => { try { rules.move(raw, shared ? raw.turn : table.me, data, setup, Date.now()); refresh(game.id, current); } catch (error) { say((error as Error).message, true); } },
  };
  return (
    <div class={`playing of-${game.id}`}>
      <GameTop title={game.name} note="On this phone" onBack={() => go("/play")}><button type="button" class="plain" onClick={() => { current.value = null; }}>End game</button></GameTop>
      <Board table={table} key={raw.seed ?? raw.questions?.[0].q ?? "board"} />
      {view.over && <Result table={table}><button type="button" class="plain" onClick={() => { current.value = null; }}>Change the game</button><button type="button" class="primary" onClick={() => begin(game.id, current, seats, setup)}>Play again</button></Result>}
    </div>
  );
}
