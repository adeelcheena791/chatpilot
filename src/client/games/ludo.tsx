import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { choices, HOME, isSafe, LANES, owner, spot, TRACK, YARDS, type Ludo, type Power } from "../../shared/games/ludo.ts";
import { COLOURS, Confetti, first, Players, sound, Timer, type Table } from "./table.tsx";

const STEP = 95, wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const PIPS = [[], [[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, -1], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]];
/** A dice with six real sides. Every roll turns it at least twice and stops at the right side. */
const TURNS: [number, number][] = [[0, 0], [0, 0], [0, -90], [-90, 0], [90, 0], [0, 90], [0, 180]];
function Dice({ face, rolled }: { face: number; rolled: number }) {
  const at = useRef<[number, number]>(TURNS[face]), seen = useRef(rolled);
  if (seen.current !== rolled) {
    seen.current = rolled;
    const next = (now: number, to: number, more: number) => { const base = Math.ceil(now / 360) * 360 + 360 * more + to; return base; };
    at.current = [next(at.current[0], TURNS[face][0], 1), next(at.current[1], TURNS[face][1], rolled % 2 ? 1 : 2)];
  }
  return <span class="cube-box" aria-hidden="true"><span class="cube" style={{ transform: `rotateX(${at.current[0]}deg) rotateY(${at.current[1]}deg)` }}>{[1, 2, 3, 4, 5, 6].map(n => <svg key={n} class={`side s${n}`} viewBox="-30 -30 60 60"><rect x="-30" y="-30" width="60" height="60" rx="9" />{PIPS[n].map(([x, y]) => <circle key={`${x}${y}`} cx={x * 15} cy={y * 15} r="5.6" class={n === 1 ? "one" : ""} />)}</svg>)}</span></span>;
}
const LOOKS = ["classic", "night", "wood"] as const;
const POWER: Record<Power, { name: string; path: string }> = {
  rocket: { name: "Rocket: six squares further", path: "M0-.34C.16-.2 .17 .02 .12 .16H-.12C-.17 .02-.16-.2 0-.34zM-.12 .04L-.26 .22-.12 .2zM.12 .04L.26 .22 .12 .2zM-.06 .2L0 .36 .06 .2z" },
  shield: { name: "Shield: stops one hit", path: "M0-.32L.26-.22V.02C.26 .18 .12 .28 0 .34-.12 .28-.26 .18-.26 .02V-.22z" }, dice: { name: "Dice: roll again", path: "M-.24-.24H.24V.24H-.24zM-.1-.1m-.06 0a.06 .06 0 1 0 .12 0 .06 .06 0 1 0-.12 0M.1 .1m-.06 0a.06 .06 0 1 0 .12 0 .06 .06 0 1 0-.12 0" },
};

/** Moves the pieces on screen square by square, also when the new state arrived all at once. */
function usePieces(s: Ludo) {
  const shown = useSignal(s.pieces), seen = useRef(s.n), chain = useRef<Promise<unknown>>(Promise.resolve()), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    const { last, n } = s;
    if (n === seen.current) return;
    const next = n === seen.current + 1 && last && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    seen.current = n;
    const put = (seat: number, piece: number, at: number) => { shown.value = shown.value.map((list, i) => i === seat ? list.map((old, k) => k === piece ? at : old) : list); };
    chain.current = chain.current.then(async () => {
      if (!alive.current) return;
      if (next && seen.current - n < 2) {
        for (let at = last.from + 1; at <= last.to && alive.current; at++) {
          put(last.seat, last.piece, at);
          if (last.via === at) { sound("boost"); await wait(260); } else sound("step");
          await wait(last.via !== undefined && at > last.via ? 45 : STEP);
        }
        if (last.got === "shield") sound("shield"); else if (last.got === "dice") sound("six");
        if (last.hit.length) {
          // The piece runs back the whole way, so that everybody sees what happened.
          sound("hit");
          navigator.vibrate?.(60);
          const far = Math.max(...last.hit.map(([, , from]) => from));
          for (let at = far; at >= 0 && alive.current; at -= 2) { for (const [seat, piece, from] of last.hit) if (at <= from) put(seat, piece, at); await wait(24); }
        }
        if (last.to === HOME) sound("home");
      }
      shown.value = s.pieces;
    });
  }, [s.n]);
  return shown.value;
}

export function LudoBoard({ table }: { table: Table }) {
  const s = table.state as Ludo, pieces = usePieces(s), { setup } = table, mine = !s.over && table.me === s.turn && table.seats[s.turn].kind === "human";
  const look = useSignal(localStorage.getItem("ludo-look") ?? "classic"), nextLook = () => { const to = LOOKS[(LOOKS.indexOf(look.value as "classic") + 1) % LOOKS.length]; look.value = to; localStorage.setItem("ludo-look", to); };
  const rolling = useSignal(false), seat = owner(s, setup), open = mine && !rolling.value ? choices(s, setup) : [], canRoll = mine && s.dice === null && s.sixes !== 3;
  const colours = table.seats.map((_, i) => COLOURS[s.colours[i]]);
  useEffect(() => {
    if (!s.rolled) return;
    rolling.value = true;
    sound("roll");
    const timer = setTimeout(() => { rolling.value = false; if (s.face === 6) sound("six"); }, 620);
    return () => clearTimeout(timer);
  }, [s.rolled]);
  useEffect(() => { if (mine && !table.shared && s.dice === null) sound("turn"); }, [mine, s.dice === null]);
  const roll = () => { if (canRoll) table.move({ type: "roll" }); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === " " && !(e.target as Element).closest("button, input")) { e.preventDefault(); roll(); } };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  // Where each piece would land, and the way of the last move.
  const aims = open.map(k => { const at = s.pieces[seat][k], to = at < 0 ? 0 : at + s.dice!; return { k, place: spot(s.colours[seat], to, k) }; });
  const last = s.last, trail = last ? Array.from({ length: Math.max(0, last.to - Math.max(0, last.from)) }, (_, i) => spot(s.colours[last.seat], Math.max(0, last.from) + i, 0)) : [];
  const homes = table.me >= 0 && !table.shared ? pieces[table.me].filter(at => at === HOME).length : 0;
  // Pieces that share a square stand next to each other.
  const crowd = new Map<string, number>(), all = pieces.flatMap((list, i) => list.map((at, k) => ({ i, k, at, place: spot(s.colours[i], at, k) })));
  for (const p of all) crowd.set(String(p.place), (crowd.get(String(p.place)) ?? 0) + 1);
  const index = new Map<string, number>(), name = first(table.seats[s.turn].name), yours = mine && !table.shared;
  return (
    <div class="ludo" data-look={look.value}>
      <Players table={table} turn={s.over ? undefined : s.turn} colours={colours} points={pieces.map(list => `${list.filter(at => at === HOME).length}/${list.length}`)} />
      <svg class="ludo-board" viewBox="-.15 -.15 15.3 15.3" role="img" aria-label="Ludo board">
        <rect class="ludo-back" x="-.1" y="-.1" width="15.2" height="15.2" rx=".9" />
        {TRACK.map(([x, y], i) => { const start = i % 13 === 0 && i < 52 ? COLOURS[i / 13] : null; return <g key={i}><rect class="cell" x={x + .04} y={y + .04} width=".92" height=".92" rx=".2" style={start ? { fill: start } : undefined} />{isSafe(i) && !start && <path class="star" d={`M${x + .5} ${y + .2}l.09 .21 .22 .02-.17 .15 .05 .22-.19-.12-.19 .12 .05-.22-.17-.15 .22-.02z`} />}</g>; })}
        {LANES.map((lane, c) => lane.slice(0, 5).map(([x, y]) => <rect key={`${x}-${y}`} x={x + .04} y={y + .04} width=".92" height=".92" rx=".2" fill={COLOURS[c]} />))}
        {!s.over && trail.map(([x, y]) => <rect key={`t${x}-${y}`} class="trail" x={x + .04} y={y + .04} width=".92" height=".92" rx=".2" style={{ fill: COLOURS[s.colours[last!.seat]] }} />)}
        {s.power?.map(({ cell, kind }) => <g key={`p${cell}`} class={`power ${kind}`} transform={`translate(${TRACK[cell][0] + .5} ${TRACK[cell][1] + .5})`}><title>{POWER[kind].name}</title><circle r=".43" /><path d={POWER[kind].path} fill-rule="evenodd" /></g>)}
        {YARDS.map(([x, y], c) => { const used = s.colours.indexOf(c); return <g key={c} class={used === s.turn && !s.over ? "yard now" : "yard"} opacity={used < 0 ? .35 : 1}><rect x={x + .12} y={y + .12} width="5.76" height="5.76" rx=".8" fill={COLOURS[c]} /><rect class="yard-in" x={x + .9} y={y + .9} width="4.2" height="4.2" rx=".7" />{[0, 1, 2, 3].map(k => <circle key={k} class="nest" cx={x + 2 + (k % 2) * 2} cy={y + 2 + (k >> 1) * 2} r=".62" />)}</g>; })}
        {[[6, 6, 6, 9], [6, 6, 9, 6], [9, 6, 9, 9], [6, 9, 9, 9]].map(([a, b, c, d], i) => <path key={i} d={`M${a} ${b}L${c} ${d}L7.500 7.500z`} fill={COLOURS[i]} />)}
        {aims.map(({ k, place: [x, y] }) => <circle key={`a${k}`} class="aim" cx={x + .5} cy={y + .5} r=".36" style={{ stroke: COLOURS[s.colours[seat]] }} />)}
        {all.map(({ i, k, at, place: [x, y] }) => {
          const key = `${x},${y}`, many = crowd.get(key)!, n = index.get(key) ?? 0, can = i === seat && open.includes(k);
          index.set(key, n + 1);
          const shift = many > 1 ? [(n % 2 - .5) * .42, ((n >> 1) % 2 - .5) * (many > 2 ? .42 : 0)] : [0, 0], size = many > 1 ? .72 : 1;
          return <g key={`${i}-${k}`} class={`piece ${can ? "can" : ""}`} style={{ transform: `translate(${x + .5 + shift[0]}px, ${y + .5 + shift[1]}px) scale(${size})`, color: COLOURS[s.colours[i]] }}
            {...(can && { role: "button", tabIndex: 0, "aria-label": `Move piece ${k + 1}${at < 0 ? " out" : ""}`, onClick: () => table.move({ piece: k }), onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); table.move({ piece: k }); } } })}>
            {can && <circle class="halo" r=".62" />}<ellipse cy=".3" rx=".34" ry=".13" class="shade" />
            <g key={at} class={at >= 0 ? "hop" : ""}><path d="M-.33 .28C-.3 0-.16-.08-.15-.18A.25 .25 0 1 1 .15-.18C.16-.08 .3 0 .33 .28Q0 .44-.33 .28z" /><path class="edge" d="M.02 .37C.2 .35 .3 .32 .33 .28 .3 0 .16-.08 .15-.18A.25 .25 0 0 0 .06-.58C.14-.4 .08-.22 .02-.14 .1 .02 .12 .2 .02 .37z" /><circle class="shine" cx="-.07" cy="-.42" r=".07" />{s.shields?.[i]?.[k] && <path class="worn" d={POWER.shield.path} transform="translate(0 .08) scale(.62)" />}</g>
          </g>;
        })}
      </svg>
      <div class="ludo-foot">
        <button type="button" class={`roll ${canRoll ? "ready" : ""}`} style={{ "--seat": colours[s.turn] }} disabled={!canRoll} onClick={roll} aria-label={canRoll ? "Roll the dice" : `The dice shows ${s.face}`}><Dice face={s.face} rolled={s.rolled} /></button>
        <p role="status"><strong>{s.over ? "Finished" : rolling.value ? `${yours || table.shared ? "Rolling" : `${name} is rolling`}…` : s.sixes === 3 ? "Three sixes, so the turn is lost" : canRoll ? table.shared ? `${name}, roll the dice` : "Your turn. Roll the dice" : open.length > 1 ? "Choose a piece" : yours ? "Your piece is moving" : `${name} ${s.dice === null ? "is rolling" : "is moving"}`}</strong>
          {mine && setup.teams && seat !== s.turn && <small>You are home. Help your partner now.</small>}
          {!s.over && s.due !== null && mine && s.due - table.now() > 2000 && <Timer until={s.due} total={25_000} now={table.now} />}</p>
        <button type="button" class="looks" aria-label="Change the colours of the board" title="Change the board" onClick={nextLook}><i /><i /><i /><i /></button>
      </div>
      {homes > 0 && <Confetti key={homes} />}
    </div>
  );
}
