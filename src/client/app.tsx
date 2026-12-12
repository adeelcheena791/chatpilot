import { useSignal } from "@preact/signals";
import { render } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { answer, call, hangUp, localStream, remoteStream, toggleCamera, toggleMute, toggleShare } from "./call.ts";
import { Conversation } from "./conversation.tsx";
import { hourIn, length, place } from "./lib.ts";
import { About, Profile } from "./me.tsx";
import { Moments } from "./moments.tsx";
import { ChatList, Invite, People } from "./people.tsx";
import { begin, chats, connect, go, http, incoming, loggedIn, me, newMoments, online, openChatId, path, toast, unreadTotal } from "./store.ts";
import { Avatar, Clock, Field, Icon, IconButton, Link, LocalTime, Question, Sky, type IconName } from "./ui.tsx";

/** The username in a shared link such as /u/Adeel or /u/adeel/. */
const invited = () => path.value.match(/^\/u\/(\w+)\/?$/)?.[1].toLowerCase();
let entry = "/"; // where a visitor arrived, so that "About" can lead back to it

// ---------- Before logging in ----------
const CITIES = ["Asia/Karachi", "Asia/Shanghai", "Europe/London", "America/New_York"];
function Welcome() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", hour = hourIn(tz);
  const invite = invited();
  entry = path.value;
  const mode = useSignal<"register" | "login">(localStorage.getItem("known") ? "login" : "register"), busy = useSignal(false), error = useSignal("");
  const form = useSignal({ name: "", username: "", password: "" });
  const set = (key: keyof typeof form.value) => (e: Event) => { form.value = { ...form.value, [key]: (e.currentTarget as HTMLInputElement).value }; };
  const enter = async (kind: "register" | "login" | "guest") => {
    busy.value = true;
    error.value = "";
    try {
      await http(kind, { ...form.value, tz });
      if (kind !== "guest") localStorage.setItem("known", "1");
      loggedIn.value = true;
      if (!invite) go("/chats", true);
      connect();
    } catch (problem) { error.value = (problem as Error).message; }
    busy.value = false;
  };
  const joining = mode.value === "register";
  return (
    <Sky tz={tz} class="welcome">
      <header><span class="brand">ChatPilot</span><Link to="/about">About</Link></header>
      <main>
        <div class="pitch">
          <h1>Good {hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}. Who is awake?</h1>
          <p>ChatPilot shows the sky above each friend, so you know when to write and when to call.</p>
          <ul class="skies" aria-label="The sky right now in four cities">{CITIES.map(city => <li key={city}><Sky tz={city}><strong>{place(city)}</strong><span><Clock tz={city} /></span></Sky></li>)}</ul>
        </div>
        <form class="entry" onSubmit={e => { e.preventDefault(); enter(mode.value); }}>
          <h2>{invite ? `@${invite} wants to chat with you` : joining ? "Create your account" : "Welcome back"}</h2>
          {joining && <Field label="Your name" value={form.value.name} maxLength={40} required autoComplete="name" onInput={set("name")} />}
          <Field label="Username" hint={joining ? "Letters, numbers and underscores" : undefined} value={form.value.username} maxLength={20} required autoComplete="username" autoCapitalize="none" spellcheck={false} onInput={set("username")} />
          <Field label="Password" hint={joining ? "At least 8 characters" : undefined} type="password" minLength={joining ? 8 : undefined} required autoComplete={joining ? "new-password" : "current-password"} value={form.value.password} onInput={set("password")} />
          {error.value && <p class="form-error" role="alert">{error.value}</p>}
          <button type="submit" class="primary" disabled={busy.value}>{joining ? "Create account" : "Log in"}</button>
          <button type="button" class="plain" disabled={busy.value} onClick={() => enter("guest")}>Look around as a guest</button>
          <p>{joining ? "Already have an account?" : "New here?"} <button type="button" class="link" onClick={() => { mode.value = joining ? "login" : "register"; error.value = ""; }}>{joining ? "Log in" : "Create an account"}</button></p>
        </form>
      </main>
    </Sky>
  );
}

// ---------- After logging in ----------
function Shell() {
  const at = path.value, chat = chats.value.find(c => c.id === openChatId.value), invite = invited();
  useEffect(() => { if (at === "/") go("/chats", true); }, [at]);
  useEffect(() => { document.title = unreadTotal.value ? `(${unreadTotal.value}) ChatPilot` : "ChatPilot"; }, [unreadTotal.value]);
  if (!me.value) return <div class="loading"><Sky tz={Intl.DateTimeFormat().resolvedOptions().timeZone}><span class="brand">ChatPilot</span></Sky><p>Opening your chats…</p></div>;
  const inChats = at === "/chats" || at.startsWith("/c/") || at === "/";
  const tab = (to: string, icon: IconName, label: string, badge: number | boolean = 0) => (
    <Link to={to} class="tab" aria-current={(to === "/chats" ? inChats : at === to) ? "page" : undefined}><span class="tab-icon"><Icon name={icon} size={25} />{badge ? <b class={badge === true ? "dot-badge" : "count"}>{badge === true ? "" : badge}</b> : null}</span>{label}</Link>
  );
  return (
    <div class={`shell ${chat ? "has-chat" : ""}`}>
      <nav class="tabs" aria-label="Main">
        {tab("/chats", "chats", "Chats", unreadTotal.value > 99 ? 99 : unreadTotal.value)}
        {tab("/people", "people", "People", incoming.value.length)}
        {tab("/moments", "moments", "Moments", newMoments.value)}
        <Link to="/me" class="tab" aria-current={at === "/me" ? "page" : undefined}><Avatar user={{ ...me.value, online: false }} size={28} />Me</Link>
      </nav>
      <main>
        {!online.value && <p class="offline" role="status">Connecting. Messages you write now will send when you are back online.</p>}
        {inChats ? <div class="two">
          <ChatList />
          {chat ? <Conversation key={chat.id} chat={chat} /> : <section class="conversation none"><Sky tz={me.value.tz}><p><LocalTime tz={me.value.tz} /></p></Sky><p>Choose a chat to open it here.</p></section>}
        </div> : invite ? <Invite username={invite} /> : at === "/people" ? <People /> : at === "/moments" ? <Moments /> : at === "/me" ? <Profile /> : at === "/about" ? <About />
          : <div class="page center"><h1>This page does not exist</h1><Link to="/chats" class="primary">Go to chats</Link></div>}
      </main>
    </div>
  );
}

// ---------- Calls ----------
function Stream({ stream, muted = false, label, class: extra }: { stream: MediaStream | null; muted?: boolean; label: string; class: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) { ref.current.srcObject = stream; ref.current.play().catch(() => {}); } }, [stream]);
  return <video ref={ref} class={extra} autoPlay playsInline muted={muted} aria-label={label} />;
}
function CallScreen() {
  const current = call.value, seconds = useSignal(0), ref = useRef<HTMLDialogElement>(null);
  // A real dialog appears above everything else, so a call can be answered while a photo or a card is open.
  const show = () => { if (call.value && ref.current && !ref.current.open) { ref.current.showModal(); ref.current.focus(); } };
  useEffect(show, [!!current]);
  useEffect(() => {
    if (!current?.since) { seconds.value = 0; return; }
    const tick = setInterval(() => { seconds.value = (Date.now() - current.since) / 1000; }, 500);
    return () => clearInterval(tick);
  }, [current?.since]);
  if (!current) return null;
  const { peer, phase, video } = current, live = phase === "active", showPeer = live && current.peerCamera;
  const state = current.note || (phase === "ringing" ? (video ? "Incoming video call" : "Incoming voice call") : phase === "calling" ? "Calling…" : phase === "connecting" ? "Connecting…" : live ? length(seconds.value) : "Call ended");
  return (
    <dialog ref={ref} tabIndex={-1} class={`call ${showPeer ? "with-video" : ""}`} aria-label={`Call with ${peer.name}`} onCancel={e => e.preventDefault()} onClose={show}>
      <Sky tz={peer.tz}>
        <Stream stream={remoteStream.value} label={`${peer.name}'s video`} class="remote" />
        {current.camera && localStream.value && <Stream stream={localStream.value} muted label="Your video" class={`local ${current.sharing ? "" : "mirror"}`} />}
        <div class="call-who">{!showPeer && <Avatar user={peer} size={128} />}<h1>{peer.name}</h1><p role="status">{state}</p>{!showPeer && <p><LocalTime tz={peer.tz} /></p>}</div>
        <div class="call-buttons">
          {phase === "ringing" ? <>
            <button type="button" class="hang" onClick={() => hangUp()}><Icon name="close" size={28} /><span>Decline</span></button>
            <button type="button" class="answer" onClick={answer}><Icon name={video ? "video" : "phone"} size={28} /><span>Answer</span></button>
          </> : phase !== "ended" && <>
            <button type="button" aria-pressed={current.muted} onClick={toggleMute}><Icon name={current.muted ? "micoff" : "mic"} size={26} /><span>{current.muted ? "Unmute" : "Mute"}</span></button>
            {live && <button type="button" aria-pressed={current.camera && !current.sharing} onClick={toggleCamera}><Icon name={current.camera && !current.sharing ? "video" : "videooff"} size={26} /><span>{current.camera && !current.sharing ? "Stop video" : "Start video"}</span></button>}
            {live && "getDisplayMedia" in (navigator.mediaDevices ?? {}) && <button type="button" aria-pressed={current.sharing} onClick={toggleShare}><Icon name="screen" size={26} /><span>{current.sharing ? "Stop sharing" : "Share screen"}</span></button>}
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
    {about ? <div class="solo"><IconButton icon="back" label="Back" onClick={() => go(entry)} /><About /></div> : loggedIn.value === null ? null : loggedIn.value ? <Shell /> : <Welcome />}
    <CallScreen />
    <Question />
    <Toast />
  </>;
}
begin();
render(<App />, document.getElementById("app")!);
