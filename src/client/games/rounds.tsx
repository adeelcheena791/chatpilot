/** World Quiz. */
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { ASK, type QuizView } from "../../shared/games/rounds.ts";
import { room } from "../play.ts";
import { me } from "../store.ts";
import { Confetti, COLOURS, first, Players, sound, Timer, type Table } from "./table.tsx";

const points = (n: number) => `${new Intl.NumberFormat().format(n)} ${n === 1 ? "point" : "points"}`;
const LETTERS = ["A", "B", "C", "D"];
/** Everyone as a bar, the best one on top, so that the race is easy to see after each question. */
function Standing({ table, s }: { table: Table; s: QuizView }) {
  const top = Math.max(1, ...s.points), order = table.seats.map((_, i) => i).sort((a, b) => s.points[b] - s.points[a]);
  return <ol class="standing">{order.map(i => <li key={table.seats[i].id} style={{ "--seat": COLOURS[i], "--part": s.points[i] / top }}><span>{i === table.me ? "You" : first(table.seats[i].name)}{s.streaks[i] > 1 && <small>{s.streaks[i]} in a row</small>}</span><i /><b>{s.points[i]}{s.gained[i] > 0 && <small>+{s.gained[i]}</small>}</b></li>)}</ol>;
}
export function QuizBoard({ table }: { table: Table }) {
  const s = table.state as QuizView, original = useSignal(false), mine = s.answers[table.me], shown = s.phase === "show", failed = useSignal(false);
  const picked = useSignal<number | null>(null), chosen = mine ?? picked.value, right = shown && chosen === s.right, streak = s.streaks[table.me] ?? 0;
  useEffect(() => { picked.value = null; original.value = failed.value = false; }, [s.i]);
  useEffect(() => {
    if (!shown) return;
    if (table.me >= 0) sound(chosen === s.right ? "right" : "wrong");
    if (s.i + 1 < s.of && room.value) new Image().src = `/api/play/photo/${room.value.code}/${s.i + 1}`; // only arrives when the next question has a photo
  }, [shown]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { const i = "1234".indexOf(e.key) >= 0 ? "1234".indexOf(e.key) : "abcd".indexOf(e.key.toLowerCase()); if (i >= 0 && e.key.length === 1 && !(e.target as Element).closest("input, textarea")) choose(i); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  const choose = (i: number) => { if (shown || chosen !== null || table.me < 0 || s.hide.includes(i)) return; picked.value = i; sound("tap"); table.move({ choice: i }); };
  return (
    <div class="quiz">
      <Players table={table} points={s.points} done={shown ? s.gained.map(g => g > 0) : s.answered} />
      <div class="quiz-way" role="img" aria-label={`Question ${s.i + 1} of ${s.of}`}>{Array.from({ length: s.of }, (_, i) => <i key={i} class={i < s.i ? "past" : i === s.i ? "now" : ""} />)}</div>
      <div class="quiz-top"><span>{s.topic}</span><span>{s.last ? <b class="twice">Last question, double points</b> : `Question ${s.i + 1} of ${s.of}`}</span></div>
      {s.photo && <figure class="quiz-photo">{failed.value ? <p>The photo did not load. You can still guess.</p> : <img key={s.i} src={`/api/play/photo/${room.value?.code}/${s.i}`} alt="A famous place" onError={() => { failed.value = true; }} />}
        {s.page && <figcaption><a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(s.page)}`} target="_blank" rel="noopener noreferrer">Read about it</a>{s.file && <>, <a href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(s.file)}`} target="_blank" rel="noopener noreferrer">photo and licence</a></>}</figcaption>}</figure>}
      <h2 dir="auto">{original.value && s.original ? s.original : s.q}</h2>
      {s.original && <button type="button" class="link" onClick={() => { original.value = !original.value; }}>{original.value ? "Show my language" : "Show the English question"}</button>}
      <div class={`quiz-answers ${shown ? "shown" : ""}`}>{s.a.map((answer, i) => {
        const who = shown ? table.seats.flatMap((seat, k) => s.answers[k] === i ? [{ seat, k }] : []) : [], off = s.hide.includes(i);
        return <button type="button" key={i} class={shown ? i === s.right ? "right" : chosen === i ? "wrong" : "other" : off ? "off" : chosen === i ? "chosen" : ""} disabled={shown || off || chosen !== null || table.me < 0} onClick={() => choose(i)}>
          <i aria-hidden="true">{LETTERS[i]}</i><span dir="auto">{answer}{who.length > 0 && <small>{who.map(({ seat, k }) => k === table.me ? "You" : first(seat.name)).join(", ")}</small>}</span></button>;
      })}</div>
      {shown ? <><p class="board-note" role="status"><strong>{table.me < 0 ? "The right answer is marked" : right ? `Right! ${points(s.gained[table.me])}${streak > 1 ? `, ${streak} in a row` : ""}` : chosen === null ? "Time is up" : "Not this time"}</strong></p>{right && <Confetti key={s.i} />}<Standing table={table} s={s} /></>
        : <><Timer until={s.end} total={ASK} now={table.now} />{table.me >= 0 && s.halfLeft && chosen === null && <button type="button" class="plain half" onClick={() => { sound("boost"); table.move({ half: true }); }}>Remove two wrong answers <small>once per game</small></button>}</>}
      {me.value?.lang && me.value.lang !== "en" && !s.original && !shown && <p class="fine">{table.setup && !room.value ? "Without internet, this question is in English." : "This question could not be translated right now, so it is in English."}</p>}
    </div>
  );
}
