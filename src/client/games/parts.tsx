/** The frame around every game: the top line, the right board and the result. */
import { useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { STAR } from "../../shared/games/city.ts";
import { HOME } from "../../shared/games/ludo.ts";
import { TOPICS, type Info, type TopicId } from "../../shared/games/types.ts";
import { me } from "../store.ts";
import { Avatar, IconButton, Sky } from "../ui.tsx";
import { CityBoard } from "./city.tsx";
import { LudoBoard } from "./ludo.tsx";
import { RaceRoad } from "./race.tsx";
import { QuizBoard } from "./rounds.tsx";
import { COLOURS, first, quiet, sound, type Table } from "./table.tsx";

const BOARDS = { ludo: LudoBoard, race: RaceRoad, city: CityBoard, quiz: QuizBoard };
export function Board({ table }: { table: Table }) {
  const Part = BOARDS[table.game];
  return <Part table={table} />;
}
/** What can be chosen before a game: its length, the topic of a quiz, and the special squares of Ludo. */
export function GameOptions({ game, short, topic, power, onChange }: { game: Info; short: boolean; topic: TopicId; power: boolean; onChange(change: { short?: boolean; topic?: TopicId; power?: boolean }): void }) {
  return <>
    {game.id === "quiz" && <div class="topics"><p id="topic-name">Topic</p><p class="chips" role="group" aria-labelledby="topic-name">{TOPICS.map(([id, name]) => <button type="button" key={id} aria-pressed={topic === id} onClick={() => onChange({ topic: id })}>{name}</button>)}</p></div>}
    {game.short && <label class="switch"><input type="checkbox" checked={short} onChange={e => onChange({ short: e.currentTarget.checked })} /><span>{game.short}{!short && <small>{game.long}</small>}</span></label>}
    {game.id === "ludo" && <label class="switch"><input type="checkbox" checked={power} onChange={e => onChange({ power: e.currentTarget.checked })} /><span>Power squares<small>A rocket jumps ahead, a shield stops one hit, a dice gives one more roll</small></span></label>}
  </>;
}
/** Keeps the screen on while people play. */
export function useAwake() {
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null, gone = false;
    const take = () => { if (!document.hidden) navigator.wakeLock?.request("screen").then(l => { if (gone) l.release(); else lock = l; }, () => {}); };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { gone = true; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, []);
}
export function GameTop({ title, note, onBack, children }: { title: string; note?: string; onBack(): void; children?: ComponentChildren }) {
  const off = useSignal(quiet.on);
  return <header class="game-top"><IconButton icon="back" label="Back to games" onClick={onBack} /><span><strong>{title}</strong>{note && <small>{note}</small>}</span>
    <IconButton icon={off.value ? "quiet" : "sound"} label={off.value ? "Turn sounds on" : "Turn sounds off"} aria-pressed={off.value} onClick={() => { quiet.set(off.value = !off.value); }} />{children}</header>;
}

const several = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const unit = (table: Table, i: number) => {
  const { state } = table, value = state.over.points[i];
  if (table.game === "race") { const time = state.times[i]; return time === null ? "Did not finish" : `${(time / 1000).toFixed(2)} s`; }
  if (table.game === "city") return <>{several(value, "coin")}{state.stars[i] > 0 && <small>{several(state.stars[i], "star")}, {STAR} each</small>}</>;
  if (table.game === "quiz") return <>{several(value, "point")}<small>{state.rights[i]} of {state.of} right</small></>;
  const hits = state.stats?.[i]?.hits ?? 0;
  return <>{state.pieces[i].filter((p: number) => p >= HOME).length} home{hits > 0 && <small>sent {several(hits, "piece")} back</small>}</>;
};
/** Shown over the board. The last move stays visible for a moment first. */
export function Result({ table, children }: { table: Table; children?: ComponentChildren }) {
  const open = useSignal(false), { winners, points } = table.state.over as { winners: number[]; points: number[] }, won = !table.shared && winners.includes(table.me), draw = winners.length === table.seats.length && table.seats.length > 1;
  useEffect(() => {
    const timer = setTimeout(() => { open.value = true; sound(table.shared || won ? "win" : table.me < 0 ? "tap" : "lose"); }, table.game === "ludo" ? 1500 : 700);
    return () => clearTimeout(timer);
  }, []);
  if (!open.value) return null;
  const names = winners.map(i => first(table.seats[i].name)), order = table.seats.map((_, i) => i).sort((a, b) => Number(winners.includes(b)) - Number(winners.includes(a)) || points[b] - points[a]);
  return (
    <div class="result" role="dialog" aria-label="Result"><div class="result-card">
      <Sky tz={me.value?.tz ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")} hour={won || table.shared ? 12 : 20}><h2>{table.seats.length === 1 ? table.game === "city" ? "Time is up" : "Finished" : draw || !winners.length ? "A draw" : won ? table.setup.teams ? "Your team wins!" : "You win!" : `${names.join(" and ")} ${names.length > 1 ? "win" : "wins"}`}</h2></Sky>
      <ol>{order.map(i => { const seat = table.seats[i]; return <li key={seat.id} class={winners.includes(i) ? "first" : ""} style={{ "--seat": COLOURS[table.game === "ludo" ? table.state.colours[i] : i] }}>
        <i />{seat.user && <Avatar user={{ ...seat.user, online: false }} size={32} />}<strong>{!table.shared && i === table.me ? "You" : seat.name}</strong><span>{unit(table, i)}</span></li>; })}</ol>
      <div class="buttons">{children}</div>
    </div></div>
  );
}
