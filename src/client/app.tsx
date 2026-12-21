import { signal, useSignal } from "@preact/signals";
import { render } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { answer, call, callSmall, hangUp, localStream, remoteStream, toggleCamera, toggleMute, toggleShare } from "./call.ts";
import { SkyBeam } from "./beam.tsx";
import { Conversation } from "./conversation.tsx";
import { FindLayer, SharingBar } from "./find.tsx";
import { Earth } from "./globe.tsx";
import { InstallSheet } from "./install.tsx";
import { clock, hourIn, length } from "./lib.ts";
import { About, Profile } from "./me.tsx";
import { Moments } from "./moments.tsx";
import { ChatList, Invite, People } from "./people.tsx";
import { info } from "../shared/games/types.ts";
import { closest } from "../shared/languages.ts";
import type { Address, Place } from "../shared/types.ts";
import { begin, chats, connect, device, go, http, incoming, loggedIn, me, newMoments, online, openChatId, otherPerson, path, toast, unreachable, unreadTotal } from "./store.ts";
import { Bars, Stream, Voices } from "./talkbar.tsx";
import { Avatar, Field, Icon, IconButton, Link, LocalTime, minute, Question, Sky, type IconName } from "./ui.tsx";
import { AddressPicker, CityPicker, LanguageSelect } from "./where.tsx";

/** The username in a shared link such as /u/Adeel or /u/adeel/. */
const invited = () => path.value.match(/^\/u\/(\w+)\/?$/)?.[1].toLowerCase();
/** The code in the link of a game room. */
const gameCode = () => path.value.match(/^\/play\/([a-z]{5})\/?$/i)?.[1].toUpperCase();
let entry = "/"; // where a visitor arrived, so that "About" can lead back to it

// ---------- Before logging in ----------
const CITIES = [["Lahore", 31.5, 74.3, "Asia/Karachi"], ["Shanghai", 31.2, 121.5, "Asia/Shanghai"], ["London", 51.5, -0.1, "Europe/London"], ["New York", 40.7, -74, "America/New_York"],
  ["Nairobi", -1.3, 36.8, "Africa/Nairobi"], ["Sydney", -33.9, 151.2, "Australia/Sydney"], ["São Paulo", -23.5, -46.6, "America/Sao_Paulo"], ["Los Angeles", 34, -118.2, "America/Los_Angeles"]] as const;
function Welcome() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", hour = hourIn(tz);
  const invite = invited(), game = gameCode();
  minute.value;
  entry = path.value;
  const mode = useSignal<"register" | "login" | "play">(localStorage.getItem("known") ? "login" : game ? "play" : "register"), busy = useSignal(false), error = useSignal("");
  const form = useSignal({ name: "", username: "", password: "", lang: closest(navigator.languages) });
  const place = useSignal<Place | null>(null), home = useSignal<Address | null>(null);
  const set = (key: keyof typeof form.value) => (e: Event) => { form.value = { ...form.value, [key]: (e.currentTarget as HTMLInputElement).value }; };
  const enter = async (kind: "register" | "login" | "guest") => {
    if (kind === "register" && !place.value) { error.value = "Choose the city where you live from the list."; return; }
    busy.value = true;
    error.value = "";
    try {
      await http(kind, { ...form.value, ...(kind === "register" && { place: place.value, home: home.value }), tz, device });
      if (kind !== "guest") localStorage.setItem("known", "1");
      loggedIn.value = true;
      if (!invite && !game) go("/chats", true);
      connect();
    } catch (problem) { error.value = (problem as Error).message; }
    busy.value = false;
  };
  const joining = mode.value === "register", playing = mode.value === "play";
  return (
    <Sky tz={tz} class={`welcome ${game ? "to-game" : ""}`}>
      <header><span class="brand">ChatPilot</span><Link to="/about">About</Link></header>
      <main>
        <div class="pitch">
          <h1>Good {hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}. Who is awake?</h1>
          <p>ChatPilot shows the sky above each friend. Write in your language, and they read it in theirs. Point your phone to find them, on the other side of the Earth or across the park.</p>
          <Earth class="hero-earth" spin={5} centre={{ lat: 22, lon: -new Date().getTimezoneOffset() / 4 }} label="The Earth right now, with day and night"
            pins={CITIES.map(([label, lat, lon, zone]) => ({ label, lat, lon, note: clock(zone) }))} />
        </div>
        <form class="entry" onSubmit={e => { e.preventDefault(); if (mode.value === "play") enter("guest"); else enter(mode.value); }}>
          <h2>{game ? "You are invited to a game" : invite ? `@${invite} wants to chat with you` : joining ? "Create your account" : "Welcome back"}</h2>
          {playing && <p class="fine">Write your name and play straight away. No account is needed.</p>}
          {(joining || playing) && <Field label="Your name" value={form.value.name} maxLength={40} required autoComplete="name" onInput={set("name")} />}
          {!playing && <><Field label="Username" hint={joining ? "Letters, numbers and underscores" : undefined} value={form.value.username} maxLength={20} required autoComplete="username" autoCapitalize="none" spellcheck={false} onInput={set("username")} />
          <Field label="Password" hint={joining ? "At least 8 characters" : undefined} type="password" minLength={joining ? 8 : undefined} required autoComplete={joining ? "new-password" : "current-password"} value={form.value.password} onInput={set("password")} /></>}
          {playing && <LanguageSelect label="Your language" value={form.value.lang} onPick={lang => { form.value = { ...form.value, lang }; }} />}
          {joining && <>
            <CityPicker value={place.value} onPick={city => { place.value = city; error.value = ""; }} />
            <LanguageSelect label="Your language" value={form.value.lang} onPick={lang => { form.value = { ...form.value, lang }; }} />
            <p class="fine under">Messages from friends arrive in this language.</p>
            <details class="more"><summary>Add your full address (optional)</summary>
              <p class="fine">SkyBeam can then show the exact distance. Nobody sees your address. You choose which friends get the exact distance.</p>
              <AddressPicker value={home.value} near={place.value?.name} onPick={address => { home.value = address; }} /></details></>}
          {error.value && <p class="form-error" role="alert">{error.value}</p>}
          <button type="submit" class="primary" disabled={busy.value}>{playing ? "Play now" : joining ? "Create account" : "Log in"}</button>
          {!playing && <button type="button" class="plain" disabled={busy.value} onClick={() => { if (game) mode.value = "play"; else enter("guest"); }}>{game ? "Play without an account" : "Look around as a guest"}</button>}
          {game === undefined && !invite && <p><Link to="/play/here/ludo">Play Ludo on this phone, without an account</Link><br /><Link to="/near">Send a message by sound, without internet</Link></p>}
          <p>{joining || playing ? "Already have an account?" : "New here?"} <button type="button" class="link" onClick={() => { mode.value = joining || playing ? "login" : "register"; error.value = ""; }}>{joining || playing ? "Log in" : "Create an account"}</button></p>
        </form>
      </main>
    </Sky>
  );
}

// ---------- After logging in ----------
/** The games are loaded the first time someone opens them, so that the chats start quickly. */
const gamePages = signal<typeof import("./games/page.tsx") | null>(null);
function Games() {
  const failed = useSignal(false);
  const load = () => { failed.value = false; import("./games/page.tsx").then(m => { gamePages.value = m; }, () => { failed.value = true; }); };
  useEffect(() => { if (!gamePages.value) load(); }, []);
  const at = path.value, code = gameCode(), here = info(at.match(/^\/play\/here\/(\w+)/)?.[1] ?? "");
  if (!gamePages.value) return <div class="page center">{failed.value ? <><p>The games did not load.</p><button type="button" class="primary" onClick={load}>Try again</button></> : <p class="quiet" role="status">Opening the games…</p>}</div>;
  const { GameRoom, Lounge, HereGame } = gamePages.value;
  return code ? <GameRoom key={code} code={code} /> : here ? <HereGame key={here.id} game={here} /> : <Lounge />;
}
/** Messages by sound. Loaded when needed, like the games. */
const nearPage = signal<typeof import("./near.tsx") | null>(null);
function Beside() {
  const failed = useSignal(false);
  const load = () => { failed.value = false; import("./near.tsx").then(m => { nearPage.value = m; }, () => { failed.value = true; }); };
  useEffect(() => { if (!nearPage.value) load(); }, []);
  if (nearPage.value) return <nearPage.value.Near />;
  return <div class="page center">{failed.value ? <><p>This page did not load.</p><button type="button" class="primary" onClick={load}>Try again</button></> : <p class="quiet" role="status">Opening…</p>}</div>;
}
const Opening = () => (
  <div class="loading"><Sky tz={Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"}><span class="brand">ChatPilot</span></Sky>
    <p role="status">{!unreachable.value ? "Opening ChatPilot…" : navigator.onLine ? `This network does not reach ChatPilot. ${location.hostname.endsWith("workers.dev") ? "Open chatpilot-app.pages.dev instead. Your account is the same there." : "Try mobile data or another Wi-Fi. ChatPilot keeps trying and opens by itself."}` : "No internet right now. ChatPilot opens as soon as you are back online."}</p>
    {unreachable.value && <Link to="/play" class="primary">Play a game on this phone</Link>}
    {unreachable.value && <Link to="/near" class="plain">Message the phone beside you</Link>}</div>
);
/** Games on one phone and messages by sound need neither an account nor internet. */
const aside = () => path.value === "/near" || path.value.startsWith("/play/here/") || (path.value === "/play" && unreachable.value && !me.value);
function Shell() {
  const at = path.value, chat = chats.value.find(c => c.id === openChatId.value), invite = invited();
  useEffect(() => { if (at === "/") go("/chats", true); }, [at]);
  useEffect(() => { document.title = unreadTotal.value ? `(${unreadTotal.value}) ChatPilot` : "ChatPilot"; }, [unreadTotal.value]);
  if (!me.value) return <Opening />;
  const beamed = chats.value.find(c => c.id === at.match(/^\/sky\/([\w-]+)$/)?.[1]), target = beamed && otherPerson(beamed);
  if (beamed && target && !target.bot) return <SkyBeam key={beamed.id} chat={beamed} />;
  const inChats = at === "/chats" || at.startsWith("/c/") || at === "/";
  const tab = (to: string, icon: IconName, label: string, badge: number | boolean = 0) => (
    <Link to={to} class="tab" aria-current={(to === "/chats" ? inChats : to === "/play" ? at.startsWith("/play") : at === to) ? "page" : undefined}><span class="tab-icon"><Icon name={icon} size={25} />{badge ? <b class={badge === true ? "dot-badge" : "count"}>{badge === true ? "" : badge}</b> : null}</span>{label}</Link>
  );
  return (
    <div class={`shell ${chat ? "has-chat" : ""} ${at.startsWith("/play/") ? "in-game" : ""}`}>
      <nav class="tabs" aria-label="Main">
        {tab("/chats", "chats", "Chats", unreadTotal.value > 99 ? 99 : unreadTotal.value)}
        {tab("/people", "people", "People", incoming.value.length)}
        {tab("/play", "game", "Games")}
        {tab("/moments", "moments", "Moments", newMoments.value)}
        <Link to="/me" class="tab" aria-current={at === "/me" ? "page" : undefined}><Avatar user={{ ...me.value, online: false }} size={28} />Me</Link>
      </nav>
      <main>
        <SharingBar />
        <Bars at={at} />
        {!online.value && <p class="offline" role="status">Connecting. Messages you write now will send when you are back online. {at !== "/near" && <Link to="/near">Message a phone beside you by sound</Link>}</p>}
        {inChats ? <div class="two">
          <ChatList />
          {chat ? <Conversation key={chat.id} chat={chat} /> : <section class="conversation none"><Sky tz={me.value.tz}><p><LocalTime tz={me.value.tz} /></p></Sky><p>Choose a chat to open it here.</p></section>}
        </div> : invite ? <Invite username={invite} /> : at === "/people" ? <People /> : at.startsWith("/play") ? <Games /> : at === "/near" ? <Beside /> : at === "/moments" ? <Moments /> : at === "/me" ? <Profile /> : at === "/about" ? <About />
          : <div class="page center"><h1>This page does not exist</h1><Link to="/chats" class="primary">Go to chats</Link></div>}
      </main>
    </div>
  );
}

// ---------- Calls ----------
function CallScreen() {
  const current = call.value, seconds = useSignal(0), ref = useRef<HTMLDialogElement>(null);
  // A real dialog appears above everything else, so a call can be answered while a photo or a card is open.
  const show = () => { if (call.value && ref.current && !ref.current.open) { ref.current.showModal(); ref.current.focus(); } };
  const small = callSmall.value;
  useEffect(show, [!!current, small]);
  useEffect(() => {
    if (!current?.since) { seconds.value = 0; return; }
    const tick = setInterval(() => { seconds.value = (Date.now() - current.since) / 1000; }, 500);
    return () => clearInterval(tick);
  }, [current?.since]);
  if (!current || (small && current.phase !== "ended")) return null;
  const { peer, phase, video } = current, live = phase === "active", showPeer = live && current.peerCamera;
  const state = current.note || (phase === "ringing" ? (video ? "Incoming video call" : "Incoming voice call") : phase === "calling" ? "Calling…" : phase === "connecting" ? "Connecting…" : live ? length(seconds.value) : "Call ended");
  return (
    <dialog ref={ref} tabIndex={-1} class={`call ${showPeer ? "with-video" : ""}`} aria-label={`Call with ${peer.name}`} onCancel={e => e.preventDefault()} onClose={show}>
      <Sky tz={peer.tz}>
        <Stream stream={remoteStream.value} label={`${peer.name}'s video`} class="remote" />
        {current.camera && localStream.value && <Stream stream={localStream.value} muted label="Your video" class={`local ${current.sharing ? "" : "mirror"}`} />}
        <div class="call-who">{!showPeer && <Avatar user={peer} size={128} />}<h1>{peer.name}</h1><p role="status">{state}</p>{!showPeer && <p><LocalTime tz={peer.tz} /></p>}{live && current.code && <p class="code" title="The same code on both phones means that nobody sits between you">{current.code}<small>Read it to each other. The same code means nobody sits between you.</small></p>}</div>
        <div class="call-buttons">
          {phase === "ringing" ? <>
            <button type="button" class="hang" onClick={() => hangUp()}><Icon name="close" size={28} /><span>Decline</span></button>
            <button type="button" class="answer" onClick={answer}><Icon name={video ? "video" : "phone"} size={28} /><span>Answer</span></button>
          </> : phase !== "ended" && <>
            <button type="button" aria-pressed={current.muted} onClick={toggleMute}><Icon name={current.muted ? "micoff" : "mic"} size={26} /><span>{current.muted ? "Unmute" : "Mute"}</span></button>
            {live && <button type="button" aria-pressed={current.camera && !current.sharing} onClick={toggleCamera}><Icon name={current.camera && !current.sharing ? "video" : "videooff"} size={26} /><span>{current.camera && !current.sharing ? "Stop video" : "Start video"}</span></button>}
            {live && "getDisplayMedia" in (navigator.mediaDevices ?? {}) && <button type="button" aria-pressed={current.sharing} onClick={toggleShare}><Icon name="screen" size={26} /><span>{current.sharing ? "Stop sharing" : "Share screen"}</span></button>}
            {live && <button type="button" onClick={() => { callSmall.value = true; if (!path.value.startsWith("/play/")) go("/play"); }}><Icon name="game" size={26} /><span>Play</span></button>}
            {live && <button type="button" onClick={() => { callSmall.value = true; }}><Icon name="small" size={26} /><span>Make small</span></button>}
            <button type="button" class="hang" onClick={() => hangUp()}><Icon name="close" size={28} /><span>Hang up</span></button>
          </>}
        </div>
      </Sky>
    </dialog>
  );
}

function Toast() {
  const ref = useRef<HTMLDivElement>(null), now = toast.value;
  useEffect(() => { ref.current?.showPopover?.(); }, [now?.id]); // above any open dialog
  return now && <div ref={ref} key={now.id} popover="manual" class={`toast ${now.bad ? "bad" : ""}`} role="status">{now.text}</div>;
}

function App() {
  const about = path.value === "/about" && !loggedIn.value;
  return <>
    {aside() && !me.value ? <div class="solo">{path.value === "/near" ? <Beside /> : <Games />}</div> : about ? <div class="solo"><IconButton icon="back" label="Back" onClick={() => go(entry)} /><About /></div> : loggedIn.value === null ? <Opening /> : loggedIn.value ? <Shell /> : <Welcome />}
    {loggedIn.value !== null && <InstallSheet />}
    {me.value && <FindLayer />}
    {me.value && <Voices />}
    <CallScreen />
    <Question />
    <Toast />
  </>;
}
begin();
render(<App />, document.getElementById("app")!);
