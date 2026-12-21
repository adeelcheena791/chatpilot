/** A small picture for every game, drawn from its own pieces. */
import type { GameId } from "../../shared/games/types.ts";
import { COLOURS } from "./table.tsx";

const [yellow, blue, green, red] = COLOURS;
const pawn = (x: number, y: number, colour: string, k = 1) => <path transform={`translate(${x} ${y}) scale(${k})`} d="M-9 14c1-9 4-11 4-14a8 8 0 1 1 10 0c0 3 3 5 4 14q-9 5-18 0z" fill={colour} stroke="#fff" stroke-width="1.6" />;
const ART: Record<GameId, { back: [string, string]; art: preact.ComponentChildren }> = {
  ludo: { back: ["#26357f", "#4a63c4"], art: <>
    <g transform="translate(36 12)">{[[0, 0, yellow], [42, 0, blue], [0, 42, red], [42, 42, green]].map(([x, y, c]) => <rect key={`${x}${y}`} x={x} y={y} width="34" height="34" rx="7" fill={c as string} />)}<path d="M36 0h4v76h-4zM0 36h76v4H0z" fill="#fff" /></g>
    {pawn(126, 44, yellow, 1.5)}{pawn(158, 56, red, 1.15)}</> },
  race: { back: ["#1b2c66", "#e2855a"], art: <>
    <circle cx="128" cy="40" r="17" fill="#ffdf8e" /><path d="M0 48h200v52H0z" fill="#23335f" /><path d="M92 48h16l62 52H30z" fill="#565d75" /><path d="M99 52h2l2 10h-6zM97 68h6l2 14h-10z" fill="#fff" />
    <g transform="translate(74 80)"><rect x="-22" y="-13" width="44" height="17" rx="5" fill={yellow} /><path d="M-16-12l5-13h22l5 13z" fill={yellow} /><path d="M-12-13l4-9H8l4 9z" fill="#16204a" /><path d="M-20 4h9v6h-9zM11 4h9v6h-9z" fill="#12182f" /></g>
    <g transform="translate(122 64) scale(.55)"><rect x="-22" y="-13" width="44" height="17" rx="5" fill={red} /><path d="M-16-12l5-13h22l5 13z" fill={red} /><path d="M-12-13l4-9H8l4 9z" fill="#16204a" /></g></> },
  city: { back: ["#2f6fb8", "#ffd58a"], art: <>
    <circle cx="150" cy="30" r="13" fill="#fff3cf" /><path d="M8 104V52h20V34h22v28h14V20h20v52h12V44h24v28h12V30h18v42h14V50h22v54z" fill="#3b5a96" />
    <path d="M33 40h5v6h-5zM42 40h5v6h-5zM33 52h5v6h-5zM68 28h5v6h-5zM76 28h5v6h-5zM68 40h5v6h-5zM76 52h5v6h-5zM102 52h5v6h-5zM112 52h5v6h-5zM146 38h5v6h-5zM155 50h5v6h-5z" fill="#ffd98a" />
    <path d="M124 72V22l3-14 3 14v50z" fill="#eef2fb" /><path d="M118 22h18l-4 8h-10z" fill="#d93f5f" />
    <path d="M0 76h200v28H0z" fill="#454d68" /><path d="M6 90h20v3H6zM42 90h20v3H42zM150 90h20v3h-20zM184 90h16v3h-16z" fill="#ffd257" />
    <g transform="translate(106 90)"><path d="M-34 4v-10q0-6 8-7l8-11q2-3 6-3h16q4 0 7 3l8 10 10 3q5 2 5 7v8z" fill="#ffc23d" /><path d="M-14-13l6-9h9v9zM5-13v-9h5l7 9z" fill="#16204a" /><path d="M-6-31h12v6H-6z" fill="#fff" /><circle cx="-18" cy="4" r="7.500" fill="#12182f" /><circle cx="20" cy="4" r="7.500" fill="#12182f" /><circle cx="-18" cy="4" r="3" fill="#cfd6e8" /><circle cx="20" cy="4" r="3" fill="#cfd6e8" /></g></> },
  quiz: { back: ["#463a94", "#b5567a"], art: <>
    <path d="M28 20h92a10 10 0 0 1 10 10v30a10 10 0 0 1-10 10H62L44 86V70H28a10 10 0 0 1-10-10V30a10 10 0 0 1 10-10z" fill="#fff" /><text x="74" y="57" font-size="34" font-weight="800" text-anchor="middle" fill="#463a94">?</text>
    <rect x="112" y="44" width="70" height="38" rx="10" fill="#ffc23d" /><text x="147" y="70" font-size="14" font-weight="700" text-anchor="middle" fill="#16204a">你好 سلام</text></> },
};
export function Art({ id }: { id: GameId }) {
  const { back, art } = ART[id];
  return <svg class="art" viewBox="0 0 200 104" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id={`art-${id}`} x2="1" y2="1"><stop stop-color={back[0]} /><stop offset="1" stop-color={back[1]} /></linearGradient></defs><path d="M0 0h200v104H0z" fill={`url(#art-${id})`} />{art}</svg>;
}
