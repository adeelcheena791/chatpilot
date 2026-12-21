/** The list of games, and the room in which friends meet, play and play again. */
import { useSignal } from "@preact/signals";
import { useEffect, useMemo } from "preact/hooks";
import qrcode from "qrcode-generator";
import { GAMES, info, TOPICS, type Info } from "../../shared/games/types.ts";
import type { Room, Score } from "../../shared/types.ts";
import { change, enterRoom, invite, leaveRoom, live, move, onLive, openRoom, playable, room, roomLink, serverNow, startGame } from "../play.ts";
import { ask, chatName, friends, go, me, online, otherPerson, outgoing, problem, say, synced } from "../store.ts";
import { call } from "../call.ts";
import { joinTalk, talk, talks } from "../talk.ts";
import { Avatar, confirmThen, Icon, IconButton, Modal } from "../ui.tsx";
import { Art } from "./art.tsx";
import { HereGame } from "./here.tsx";
import { Board, GameOptions, GameTop, Result, useAwake } from "./parts.tsx";
import { first, type Table } from "./table.tsx";
export { HereGame };

const people = (g: Info) => `${g.alone ? 1 : g.min} to ${g.max} players`;

// ---------- The list ----------
export function Lounge() {
  const code = useSignal(""), scores = useSignal<Score[]>([]), busy = useSignal(false), member = !!me.value;
  useEffect(() => { if (online.value && member) ask<Score[]>("game_scores").then(list => { scores.value = list; }, () => {}); }, [online.value, member]);
  const open = (game: Info) => { busy.value = true; openRoom(game.id).finally(() => { busy.value = false; }); };
  return (
    <div class="page games-page">
      <header class="page-top"><h1>Games</h1></header>
      {member && <form class="join-code" onSubmit={e => { e.preventDefault(); if (/^[a-z]{5}$/i.test(code.value.trim())) go(`/play/${code.value.trim().toUpperCase()}`); else say("A game code has five letters.", true); }}>
        <label for="game-code">Did a friend give you a code?</label><input id="game-code" value={code.value} maxLength={5} autoComplete="off" autoCapitalize="characters" spellcheck={false} placeholder="ABCDE" onInput={e => { code.value = e.currentTarget.value.toUpperCase(); }} /><button type="submit" class="primary">Join</button></form>}
      <ul class="game-list">{GAMES.map(g => <li key={g.id}>
        <Art id={g.id} /><div><h2>{g.name}</h2><small>{people(g)}</small><p>{g.text}</p>
          <span class="game-ways">{member && <button type="button" class="primary" disabled={busy.value || !online.value} onClick={() => open(g)}>Play with friends</button>}
            {g.local && <button type="button" class="plain" onClick={() => go(`/play/here/${g.id}`)}>On this phone</button>}{g.alone && <button type="button" class="plain" onClick={() => go(`/play/here/${g.id}`)}>Play alone</button>}</span></div></li>)}</ul>
      {scores.value.length > 0 && <section class="wins"><h2>Wins among friends</h2><ol>{scores.value.map((s, i) => <li key={s.user.id}><b>{i + 1}</b><Avatar user={s.user} size={40} /><span><strong>{s.user.id === me.value?.id ? "You" : s.user.name}</strong><small>Best at {info(s.best)?.name}</small></span><span class="won">{s.won} won <small>of {s.played}</small></span></li>)}</ol></section>}
    </div>
  );
}

// ---------- The room ----------
function Qr({ text }: { text: string }) {
  const drawn = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    const size = code.getModuleCount();
    let path = "";
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { size, path };
  }, [text]);
  return <svg class="qr" viewBox={`-3 -3 ${drawn.size + 6} ${drawn.size + 6}`} shape-rendering="crispEdges" role="img" aria-label="Scan this with a phone camera to join"><path d={`M-3 -3h${drawn.size + 6}v${drawn.size + 6}h-${drawn.size + 6}z`} fill="#fff" /><path d={drawn.path} fill="#16204a" /></svg>;
}
const CHEERS = ["👏", "😂", "😮", "😭", "🔥", "🙈"];
/** Little greetings that fly over the board. */
function Cheers({ now }: { now: Room }) {
  const shown = useSignal<{ id: number; text: string }[]>([]), rest = useSignal(false);
  const show = (text: string) => { const id = Math.random(); shown.value = [...shown.value.slice(-3), { id, text }]; setTimeout(() => { shown.value = shown.value.filter(s => s.id !== id); }, 2600); };
  useEffect(() => onLive((from, { hi }) => { if (CHEERS.includes(hi)) show(`${first(now.people.find(p => p.id === from)?.user?.name ?? "")} ${hi}`); }), []);
  return <><div class="cheer-air" aria-live="polite">{shown.value.map(s => <span key={s.id}>{s.text}</span>)}</div>
    <div class="cheers" role="group" aria-label="Send a greeting">{CHEERS.map(hi => <button type="button" key={hi} disabled={rest.value} onClick={() => { rest.value = true; setTimeout(() => { rest.value = false; }, 700); show(`You ${hi}`); live({ hi }); }}>{hi}</button>)}</div></>;
}

/** The call of the group this room was opened from, when it is running, or a call for this room. */
function CallButton({ now }: { now: Room }) {
  const group = now.chatId && (talks.value[now.chatId]?.people.length ?? 0) > 0 ? now.chatId : null, id = group ?? `play-${now.code}`, inside = talks.value[id]?.people.length ?? 0;
  if (talk.value || call.value) return null;
  return <button type="button" class={inside ? "primary" : "plain"} onClick={() => joinTalk(id)}><Icon name="phone" size={18} /> {inside ? `Join the call (${inside})` : <>Talk<span class="wide"> while you play</span></>}</button>;
}

export function GameRoom({ code }: { code: string }) {
  const error = useSignal(""), now = room.value?.code === code ? room.value : null, ready = !!synced.value && online.value;
  useAwake();
  useEffect(() => { if (ready && room.peek()?.code !== code) enterRoom(code).then(() => { error.value = ""; }, e => { error.value = e.message; }); }, [code, ready]);
  if (!now) return <div class="page center">{error.value ? <><h1>This game cannot be opened</h1><p>{error.value}</p><button type="button" class="primary" onClick={() => go("/play")}>See all games</button></> : <p class="quiet" role="status">Joining the game…</p>}</div>;
  const game = info(now.game)!, host = now.host === me.value!.id;
  const leave = () => { if (now.state && !now.state.over && now.seats.some(s => s.id === me.value!.id)) confirmThen("Leave this game? The others play on without you.", "Leave", leaveRoom); else leaveRoom(); };
  if (now.state) {
    const table: Table = { game: now.game, seats: now.seats.map(s => ({ ...s, name: s.user?.name ?? s.name })), setup: { seats: now.seats.map(s => s.kind), teams: now.teams, short: now.short, topic: now.topic, power: now.power }, state: now.state, me: now.seats.findIndex(s => s.id === me.value!.id), shared: false, now: serverNow, move, live, onLive };
    return (
      <div class={`playing of-${now.game}`}>
        <GameTop title={game.name} note={table.me < 0 ? "You are watching" : now.teams ? "Two teams" : undefined} onBack={() => go("/play")}><CallButton now={now} /><button type="button" class="plain" onClick={leave}>Leave</button></GameTop>
        <Board key={`${now.game}-${now.state.seed ?? ""}`} table={table} />
        <Cheers now={now} />
        {now.state.over && <Result table={table}>{host ? <><button type="button" class="plain" onClick={() => change({ lobby: true })}>Change the game</button><button type="button" class="primary" onClick={startGame}>Play again</button></> : <><p class="fine">{first(now.people.find(p => p.id === now.host)?.user?.name ?? "The host")} can start the next game.</p><button type="button" class="plain" onClick={leave}>Leave</button></>}</Result>}
      </div>
    );
  }
  return <Lobby now={now} game={game} host={host} onLeave={leave} />;
}

function Lobby({ now, game, host, onLeave }: { now: Room; game: Info; host: boolean; onLeave(): void }) {
  const asking = useSignal(false), choosing = useSignal(false), large = useSignal(false), asked = useSignal<string[]>([]), link = roomLink(), known = new Set([...friends.value, ...outgoing.value].map(f => f.id));
  const count = Math.min(now.people.length, game.max), teamsOk = !now.teams || (count >= 4 && count % 2 === 0), enough = count >= game.min && teamsOk;
  const share = async () => {
    const data = { title: "ChatPilot", text: `Play ${game.name} with me. The code is ${now.code}.`, url: link };
    if (navigator.share && matchMedia("(pointer: coarse)").matches) return navigator.share(data).catch(() => {});
    try { await navigator.clipboard.writeText(link); say("Link copied"); } catch { say(`The link: ${link}`); }
  };
  return (
    <div class="page lobby">
      <header class="page-top"><IconButton icon="back" label="Back to games" onClick={() => go("/play")} /><h1>{game.name}</h1><button type="button" class="plain" onClick={onLeave}>Leave</button></header>
      <div class="lobby-two">
        <section class="lobby-join"><button type="button" class="qr-button" aria-label="Show the code larger" onClick={() => { large.value = true; }}><Qr text={link} /></button><div><p>In the same place? Scan this with a phone camera.</p><p class="room-code" aria-label={`Code ${now.code.split("").join(" ")}`}>{now.code}</p>
          <div class="stacked">{playable().length > 0 && <button type="button" class="primary" onClick={() => { asking.value = true; }}><Icon name="chats" size={18} /> Invite from chats</button>}<button type="button" class="plain" onClick={share}><Icon name="share" size={18} /> Share the link</button><CallButton now={now} /></div></div></section>
        <section class="lobby-people"><h2>Players</h2>
          <ul class="people">{now.people.map((p, i) => <li key={p.id} class={p.here ? "" : "away"}>{p.user ? <Avatar user={p.user} size={40} /> : <span class="bot-face"><Icon name="spark" /></span>}
            <span><strong>{p.id === me.value!.id ? "You" : p.user?.name ?? p.name}</strong><small>{p.id === now.host ? "Started this room" : !p.user ? "Computer player" : p.here ? i >= game.max ? "Will watch" : "Ready" : "Away"}{now.teams && i < game.max && `, team ${i % 2 + 1}`}</small></span>
            {p.user && p.id !== me.value!.id && !known.has(p.id) && <button type="button" class="plain" onClick={() => ask("request", { username: p.user!.username }).then(() => say(`Request sent to ${p.user!.name}`), problem)}>Add friend</button>}
            {host && p.id !== me.value!.id && <IconButton icon="close" label={`Remove ${p.user?.name ?? p.name}`} onClick={() => change({ remove: p.id })} />}</li>)}</ul>
          {host && game.bots && now.people.length < game.max && <button type="button" class="plain" onClick={() => change({ bot: true })}><Icon name="plus" size={18} /> Add a computer player</button>}
          {host ? <>
            {game.teams && <label class="switch"><input type="checkbox" checked={now.teams} onChange={e => change({ teams: e.currentTarget.checked })} /><span>Play in two teams<small>{now.teams ? teamsOk ? "Partners sit opposite each other" : `Teams need ${game.max === 4 ? "four" : "four, six or eight"} players` : "Partners win together"}</small></span></label>}
            {now.teams && count > 2 && <button type="button" class="link" onClick={() => change({ mix: true })}>Mix the teams</button>}
            <GameOptions game={game} short={now.short} topic={now.topic} power={now.power} onChange={change} />
            <button type="button" class="primary big" disabled={!enough || now.loading} onClick={startGame}>{now.loading ? "Preparing the questions…" : enough ? "Start the game" : !teamsOk ? "More players are needed for teams" : "Waiting for one more player"}</button>
            <button type="button" class="link" onClick={() => { choosing.value = true; }}>Choose another game</button>
          </> : <p class="waiting-host" role="status">{now.loading ? "Preparing the questions…" : `${first(now.people.find(p => p.id === now.host)?.user?.name ?? "The host")} starts the game when everyone is here.`}{game.id === "quiz" && !now.loading && <small>Topic: {TOPICS.find(([id]) => id === now.topic)?.[1]}</small>}{game.id === "ludo" && now.power && <small>With power squares</small>}</p>}</section>
      </div>
      {large.value && <Modal title={`Join with ${now.code}`} onClose={() => { large.value = false; }}><Qr text={link} /><p class="fine">Open the camera of the other phone and point it here.</p></Modal>}
      {choosing.value && <Modal title="Choose another game" onClose={() => { choosing.value = false; }}><ul class="game-pick">{GAMES.filter(g => g.id !== now.game).map(g => <li key={g.id}><button type="button" onClick={() => { choosing.value = false; change({ game: g.id }); }}><strong>{g.name}</strong><small>{g.text}</small></button></li>)}</ul></Modal>}
      {asking.value && <Modal title="Invite from chats" onClose={() => { asking.value = false; }}><ul class="people">{playable().map(c => <li key={c.id}><Avatar user={otherPerson(c)} name={c.name} size={40} /><span><strong>{chatName(c)}</strong><small>{c.kind === "group" ? `${c.members.length} people` : otherPerson(c)?.online ? "Online" : "Not online now"}</small></span>
        <button type="button" class="primary" disabled={asked.value.includes(c.id)} onClick={() => invite(c.id).then(() => { asked.value = [...asked.value, c.id]; }, problem)}>{asked.value.includes(c.id) ? "Invited" : "Invite"}</button></li>)}</ul></Modal>}
    </div>
  );
}
