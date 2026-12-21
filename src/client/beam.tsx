/** SkyBeam: see where a friend is on the Earth, point at them, or walk to them. */
import { signal, useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { bearing, distance, exact, follow, heightOf, moonAt, moonLight, nextSunrise, sameMoon, sunAt, sunHeight, turnBetween, wind, type Point } from "../shared/sky.ts";
import type { Chat, Find, Look, Me, Route, Spot, User, Weather } from "../shared/types.ts";
import { aim, correction, fixCompass, startCompass, stopCompass } from "./compass.ts";
import { askToMeet, continueHere, here, meetAsked, meetPoint, metres, mySpot, precise, startFinding, stopFinding, theirSpot } from "./find.tsx";
import { Earth, middle } from "./globe.tsx";
import { ask, beams, find, go, me, online, onPush, otherPerson, problem, say, send } from "./store.ts";
import { dayOf } from "./lib.ts";
import { Avatar, Clock, confirmThen, Icon, IconButton, Link, minute, Modal, Sky } from "./ui.tsx";
import { Forecast } from "./forecast.tsx";
import { airWord, degrees, looks, source } from "./weather.ts";

const EARTH_KM = 6371;
const locked = signal("");
onPush(push => {
  if (push.ev !== "beam_lock") return;
  locked.value = push.userId;
  navigator.vibrate?.([80, 60, 80, 60, 300]);
  setTimeout(() => { if (locked.value === push.userId) locked.value = ""; }, 5000);
});

export function SkyBeam({ chat }: { chat: Chat }) {
  const other = otherPerson(chat)!;
  useEffect(() => stopCompass, []);
  return (
    <main class="beam-view">
      <header><IconButton icon="back" label="Back to the chat" onClick={() => go(`/c/${chat.id}`, true)} /><h1>SkyBeam to {other.name}</h1></header>
      {!online.value && <p class="offline" role="status">Connecting. Live updates continue when you are back online.</p>}
      {find.value?.peer.id === other.id ? <Near key={find.value.id} current={find.value} /> : <Far chat={chat} other={other} />}
    </main>
  );
}

/** The picture from the back camera, when the person turns it on. */
function useCamera() {
  const stream = useSignal<MediaStream | null>(null), video = useRef<HTMLVideoElement>(null), gone = useRef(false);
  const stop = () => { stream.peek()?.getTracks().forEach(track => track.stop()); stream.value = null; };
  useEffect(() => () => { gone.current = true; stop(); }, []);
  useEffect(() => { if (video.current && stream.value) { video.current.srcObject = stream.value; video.current.play().catch(() => {}); } }, [stream.value]);
  const toggle = async () => {
    if (stream.value) return stop();
    try {
      stream.value = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (gone.current) stop();
    } catch { say("The camera is not available. SkyBeam works without it.", true); }
  };
  return { on: !!stream.value, toggle, stop, view: stream.value && <video ref={video} class="through" playsInline muted aria-hidden="true" /> };
}
const CameraButton = ({ camera }: { camera: ReturnType<typeof useCamera> }) => (
  <button type="button" class="plain" aria-pressed={camera.on} onClick={camera.toggle}><Icon name={camera.on ? "videooff" : "video"} size={20} /> {camera.on ? "Camera off" : "Camera on"}</button>
);

/** The beam of light, the compass ring and the arrow. Everything turns with the phone. */
function Aiming({ user, to, target = user.name }: { user: User; to: number; target?: string }) {
  const { heading } = aim.value!, turn = turnBetween(heading, to), on = Math.abs(turn) < 8, was = useRef(false);
  useEffect(() => { if (on && !was.current) navigator.vibrate?.(60); was.current = on; }, [on]);
  return (
    <div class={`aiming ${on ? "on" : ""}`}>
      {Math.abs(turn) < 34 && <div class="beam" style={{ left: `${50 + turn / 34 * 44}%` }}><Avatar user={user} size={72} /></div>}
      <svg class="dial" viewBox="-100 -100 200 200" aria-hidden="true">
        <g transform={`rotate(${-heading})`}><circle r="84" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map(d => <line key={d} y1="-84" y2={d % 90 ? -78 : -74} transform={`rotate(${d})`} />)}
          {["N", "E", "S", "W"].map((name, i) => <text key={name} y="-58" transform={`rotate(${i * 90})`}>{name}</text>)}
          <circle class="goal" r="8" cy="-84" transform={`rotate(${to})`} /></g>
        <path class="arrow" d="M0-46 26 30 0 14-26 30z" transform={`rotate(${turn})`} />
      </svg>
      <p class="turn"><strong role="status">{on ? `Straight ahead to ${target}` : turn < 0 ? "Turn left" : "Turn right"}</strong>{!on && <span aria-hidden="true"> {Math.abs(Math.round(turn))}°</span>}</p>
    </div>
  );
}

// ---------- A friend anywhere on Earth ----------
/** Changes when a friend moved to another city or shared an address, so an open SkyBeam loads again. */
const moved = signal(0);
onPush(push => { if (push.ev === "user") moved.value++; });
const duration = (minutes: number) => `${minutes >= 60 ? `${Math.floor(minutes / 60)} h ` : ""}${Math.round(minutes % 60)} min`;

function Far({ chat, other }: { chat: Chat; other: User }) {
  const data = useSignal<Look | null>(null), pointing = useSignal(false), tunnel = useSignal(false), starting = useSignal(false), asking = useSignal(false), fixing = useSignal(false);
  const camera = useCamera(), mine = me.value!, half = Math.floor(minute.value / 1_200_000);
  useEffect(() => { if (online.value) ask<Look>("look", { userId: other.id }).then(found => { data.value = found; }, () => {}); }, [online.value, moved.value, mine.home?.address, mine.homeFor.length, half]);
  const spot = (user: User): Spot | null => user.place && { ...user.place, kind: user.place.guess ? "zone" : "city" };
  const from = data.value?.mine ?? spot(mine), to = data.value?.theirs ?? spot(other);
  useEffect(() => {
    if (!pointing.value) return;
    const tell = () => { if (aim.value && !document.hidden) ask("aim", { userId: other.id, heading: aim.value.heading }).catch(() => {}); };
    tell();
    const timer = setInterval(tell, 1000);
    return () => { clearInterval(timer); ask("aim", { userId: other.id, heading: null }).catch(() => {}); };
  }, [pointing.value]);
  const dialog = asking.value && <AskToFind other={other} onClose={() => { asking.value = false; }} />;
  const nearby = (main: boolean) => <button type="button" class={main ? "primary" : "plain"} onClick={() => { asking.value = true; }}><Icon name="pin" size={20} /> Live location</button>;
  if (!from || !to) return (
    <div class="beam-card lone"><h2>{from ? `${other.name} has no city yet` : "Where on Earth are you?"}</h2>
      <p>{from ? "The Earth view appears as soon as they choose a city in their profile." : "Choose your city, and SkyBeam can show which way your friends are."}</p>
      <div class="buttons">{!from && <Link to="/me" class="primary">Choose my city</Link>}{nearby(!!from)}</div>{dialog}</div>
  );
  const { metres: far, way } = exact(from, to), angle = distance(from, to) / 1000 / EARTH_KM, now = Date.now(), sun = sunHeight(to, now), rise = sun < -1 ? nextSunrise(to, now) : null;
  const homes = from.kind === "home" && to.kind === "home", same = far < (homes ? 25 : 30_000), floor = pointing.value && !!aim.value && aim.value.tilt < -62, through = 2 * EARTH_KM * 1000 * Math.sin(angle / 2);
  const length = homes ? precise(far) : metres(far), end = (s: Spot, whose: string) => s.kind === "home" ? `${whose} address` : `the centre of ${s.name}`;
  const guide = [{ name: "sun", at: sunAt(now) }, { name: "moon", at: moonAt(now) }].find((g, i) => { const height = heightOf(g.at, from); return height > 4 && height < 55 && (i === 0 || (moonLight(now) > 0.1 && sunHeight(from, now) < -4)); });
  const start = async () => {
    starting.value = true;
    correction.north = mine.north;
    pointing.value = await startCompass();
    starting.value = false;
    if (!pointing.value) say(`This device has no compass that works here. Face ${wind(way)} to look toward ${other.name}.`);
  };
  const share = () => ask<Me>("home_share", { userId: other.id, on: !data.value?.shared }).then(updated => { me.value = updated; say(data.value?.shared ? `${other.name} sees only your city again` : `${other.name} now gets the exact distance`); }, problem);
  return <>
    {pointing.value && !floor && camera.view}
    <div class="beam-stage">
      {(!pointing.value || floor) && <Earth class={pointing.value ? "under" : ""} centre={middle(from, to)} from={from} to={to} tunnel={tunnel.value || floor}
        pins={[{ ...from, label: "You", colour: "#8fbeff", me: true }, { ...to, label: other.name, note: to.kind === "home" ? other.place?.name : to.name }]} label={`The Earth with a line from ${from.name} to ${to.name}`} />}
      {pointing.value && aim.value && <Aiming user={other} to={way} />}
    </div>
    <section class="beam-card">
      <h2>{same ? homes ? "You live at the same place" : "You are in the same area" : `${length} to the ${wind(way)}`}</h2>
      {!pointing.value && <p class="exactly">{from.kind === "zone" || to.kind === "zone" ? `${from.kind === "zone" ? "Your" : `${other.name}'s`} city is only a guess from the time zone. ` : `From ${end(from, "your")} to ${end(to, `${other.name}'s`)}. `}{far > 400_000 && `A plane needs about ${duration(Math.round(far / 14_000 + 30))}.`}</p>}
      {pointing.value && <p>It is <Clock tz={other.tz} /> for {other.name}, {sun > 0 ? "and the sun is up" : sun > -12 ? "in the half-light" : "and it is dark"}.</p>}
      <div class="buttons start">
        {pointing.value ? <><CameraButton camera={camera} />{guide && !floor && <button type="button" class="plain" onClick={() => { fixing.value = true; }}><Icon name={guide.name === "sun" ? "moments" : "moon"} size={20} /> Fix compass</button>}<button type="button" class="plain" onClick={() => { pointing.value = false; camera.stop(); stopCompass(); }}>Back to the Earth</button></> : <>
          {!same && <button type="button" class="primary" disabled={starting.value} onClick={start}><Icon name="beam" size={20} /> Point to {other.name}</button>}
          {nearby(same)}
          {!same && far > 30_000 && <button type="button" class="plain" aria-pressed={tunnel.value} onClick={() => { tunnel.value = !tunnel.value; }}>{tunnel.value ? "Over the Earth" : "Through the Earth"}</button>}
          {mine.home ? data.value && <button type="button" class="plain" aria-pressed={data.value.shared} onClick={() => data.value!.shared ? share() : confirmThen(`Let ${other.name} use your address? With the exact distance and direction, they could work out where you live.`, "Let them use it", share)}><Icon name="home" size={20} /> {data.value.shared ? "Address shared" : "Share my address"}</button>
            : <Link to="/me" class="plain"><Icon name="home" size={20} /> Add my address</Link>}</>}
      </div>
      {!pointing.value && <div class="two-skies">
        <SkyNow user={mine} title="You" place={mine.place?.name ?? ""} tz={mine.tz} dark={sunHeight(from, now) < 0} weather={data.value?.weather[0] ?? null} />
        <SkyNow user={other} title={other.name} place={other.place?.name ?? ""} tz={other.tz} dark={sun < 0} weather={data.value?.weather[1] ?? null} note={rise ? `Sunrise in ${duration((rise - now) / 60_000)}` : undefined} /></div>}
      {(tunnel.value || floor) && !same && <p>Straight through the ground it is {metres(through)}. That tunnel starts {Math.max(1, Math.round(angle / 2 * 180 / Math.PI))}° below the horizon.</p>}
      {!pointing.value && <Moon chat={chat} other={other} from={from} to={to} cloudy={!!data.value?.weather.some(w => w && w.code >= 3)} />}
      {pointing.value && !floor && <p class="fine">Tilt the phone flat to look through the Earth. When {other.name} points back at you, both phones light up.{correction.fix === null ? " The compass is usually right to 15°." : " The compass is corrected with the sky."}</p>}
      {!pointing.value && !!beams.value[other.id] && <p class="pointing-back"><Icon name="beam" size={20} /> {other.name} is using SkyBeam to look for you right now</p>}
      {!pointing.value && !homes && <p class="fine">{from.kind !== "home" ? "Add your address for an exact distance. " : !data.value?.shared ? `${other.name} still sees only your city. ` : ""}{to.kind !== "home" && `${other.name} has not shared an address with you. `}Live location shows the distance between your phones.</p>}
    </section>
    {dialog}
    {fixing.value && guide && <Modal title="Fix the compass" onClose={() => { fixing.value = false; }} class="small">
      <p>{guide.name === "sun" ? "Hold the phone flat and turn until its top edge points toward the sun. Never look into the sun. Your own shadow falls exactly the other way, so it can guide you." : "Turn until the moon is exactly behind the top of your phone."}</p>
      <p class="fine">ChatPilot knows where the {guide.name} stands at this minute, so it can correct your compass to about two degrees.</p>
      <div class="buttons"><button type="button" class="plain" onClick={() => { fixing.value = false; }}>Cancel</button><button type="button" class="primary" onClick={() => { fixCompass(bearing(from, guide.at)); fixing.value = false; say("The compass is corrected"); }}>It points at the {guide.name} now</button></div></Modal>}
    {locked.value === other.id && <div class="lock" role="alert"><span class="rays"><Avatar user={other} size={110} /></span><h2>Beam lock</h2><p>You and {other.name} are pointing at each other right now.</p></div>}
  </>;
}

function SkyNow({ user, title, place, tz, dark, weather, note }: { user: User; title: string; place: string; tz: string; dark: boolean; weather: Weather | null; note?: string }) {
  const look = weather && looks(weather, dark), open = useSignal(false);
  return (
    <Sky tz={tz} weather={look?.effect} class="sky-now"><strong>{title}</strong><span>{place}, <Clock tz={tz} /></span>
      {weather && look ? <><b class="temp"><Icon name={look.icon} size={26} /> {degrees(weather.temp)}</b><span>{look.word}, feels like {degrees(weather.feels, false)}</span>
        <small>{weather.high !== null && weather.low !== null && `${degrees(weather.low, false)} to ${degrees(weather.high)} today. `}Wind {Math.round(weather.wind)} km/h{weather.rain !== null && `, rain ${weather.rain}%`}.{weather.air !== null && ` Air is ${airWord(weather.air)} (${weather.air}).`}</small></> : <small>No weather report right now.</small>}
      {weather && <small>{source(weather)}.</small>}
      {note && <small>{note}</small>}
      {weather && <button type="button" class="link" onClick={() => { open.value = true; }}>Next hours and days</button>}
      {open.value && <Forecast user={user} onClose={() => { open.value = false; }} />}</Sky>
  );
}

/** The moon is the same one for both. This finds the next time when both can see it. */
function Moon({ chat, other, from, to, cloudy }: { chat: Chat; other: User; from: Spot; to: Spot; cloudy: boolean }) {
  const slot = Math.floor(minute.value / 600_000), sent = useSignal(false);
  const when = useMemo(() => sameMoon(from, to, slot * 600_000), [slot, from.lat, from.lon, to.lat, to.lon]);
  if (!when) return null;
  const time = (at: number, tz?: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz }).format(at), soon = Math.max(when.start, Date.now() + 120_000), now = when.start <= Date.now(), day = dayOf(when.start - 86_400_000) === "Today" ? "tomorrow" : "tonight";
  const invite = () => { send(chat.id, { text: `Look at the moon with me at ${time(soon, other.tz)} your time. I will look at the same moment.` }); sent.value = true; say(`${other.name} is invited`); };
  return <div class="same-moon"><Icon name="moon" size={24} /><p><b>{now ? `You can both see the moon now, until ${time(when.end)}` : `You can both see the moon ${day}, ${time(when.start)} to ${time(when.end)}`}</b>{cloudy && <small>Clouds may hide it.</small>}</p>
    <button type="button" class="plain" disabled={sent.value} onClick={invite}>{sent.value ? "Invited" : "Look together"}</button></div>;
}

function AskToFind({ other, onClose }: { other: User; onClose(): void }) {
  const busy = useSignal(false);
  const run = async () => {
    busy.value = true;
    startCompass(); // iPhones allow the compass only straight after a tap
    try { await startFinding(other); onClose(); } catch (error) { problem(error); busy.value = false; }
  };
  return (
    <Modal title={`Live location with ${other.name}`} onClose={onClose} class="small">
      <p>{other.name} gets a question first. After a yes, you both see each other's exact position until one of you stops or the time is up. It is never saved.</p>
      <p class="fine">For walking directions, both positions go without names to OpenStreetMap's free route service.</p>
      <div class="buttons"><button type="button" class="plain" onClick={onClose}>Not now</button><button type="button" class="primary" disabled={busy.value} onClick={run}>{busy.value ? "Finding your position…" : `Ask ${other.name}`}</button></div>
    </Modal>
  );
}

// ---------- A friend within walking distance ----------
const Centre = ({ user, children }: { user: User; children: ComponentChildren }) => <div class="beam-card lone"><span class="rays"><Avatar user={user} size={96} /></span>{children}</div>;

function Near({ current }: { current: Find }) {
  const { peer } = current, camera = useCamera(), route = useSignal<{ data: Route | null; to: Point; at: number } | null>(null), busy = useRef(false), second = useSignal(0), compassOff = useSignal(false);
  const mine = mySpot.value, theirs = theirSpot.value, goal = meetPoint.value ?? theirs, line = mine && goal ? exact(mine, goal) : { metres: 0, way: 0 }, straight = line.metres;
  useEffect(() => {
    const timer = setInterval(() => { second.value++; }, 1000);
    correction.north = me.value!.north;
    if (!aim.value) startCompass().then(works => { compassOff.value = !works; });
    return () => clearInterval(timer);
  }, []);

  // A route to an earlier goal is not shown, for example after a meeting point was chosen.
  const fresh = !!goal && !!route.value && distance(route.value.to, goal) < 60, along = mine && fresh && route.value?.data ? follow(mine, route.value.data.line) : null, useful = along && along.off <= 40 && along.left > 25 ? along : null;
  useEffect(() => {
    const old = route.value, age = old ? Date.now() - old.at : Infinity;
    if (!current.live || !mine || !goal || busy.current || straight < 40 || straight > 50_000 || (fresh && age < 15_000) || age < 4000 || !online.value) return;
    if (old && distance(old.to, goal) < 40 && (along ? along.off <= 40 : age < 60_000)) return;
    busy.current = true;
    const to = { lat: goal.lat, lon: goal.lon };
    ask<Route | null>("find_route", { findId: current.id, from: { lat: mine.lat, lon: mine.lon }, to }).catch(() => null)
      .then(data => { route.value = { data, to, at: Date.now() }; busy.current = false; });
  }, [second.value]);

  // Shorter pauses between the taps mean that the friend is closer.
  const beat = !theirs || meetPoint.value || straight > 60 ? 0 : straight < 20 ? 700 : straight < 40 ? 1400 : 2600;
  useEffect(() => { if (!beat) return; const timer = setInterval(() => { if (!document.hidden) navigator.vibrate?.(35); }, beat); return () => clearInterval(timer); }, [beat]);

  if (!current.live) return <Centre user={peer}><h2>{current.role === "seeker" ? `Waiting for ${peer.name}` : `${peer.name} wants to find you`}</h2>
    <p>{current.role === "seeker" ? "Nothing is shared until they say yes. The question disappears after five minutes." : "Nothing is shared until you say yes."}</p><button type="button" class="plain" onClick={stopFinding}>Cancel</button></Centre>;
  if (!here()) return <Centre user={peer}><h2>Not running on this device</h2><p>Your location is shared from the device where you started or said yes. You can continue on this one.</p>
    <div class="buttons"><button type="button" class="plain" onClick={stopFinding}>Stop sharing</button><button type="button" class="primary" onClick={() => continueHere().catch(problem)}>Use this device</button></div></Centre>;

  const minutes = Math.max(1, Math.ceil((current.expires - Date.now()) / 60_000)), silent = theirs ? Math.round((Date.now() - theirs.at) / 1000) : 0;
  const blur = mine ? Math.max(mine.acc, theirs?.acc ?? 0) : 0, close = !!mine && !!theirs && !meetPoint.value && straight <= Math.max(20, Math.min(60, blur * 1.5));
  const way = useful ? bearing(mine!, useful.ahead) : line.way, long = useful ? useful.left + useful.off : straight, pace = useful ? route.value!.data!.seconds / Math.max(1, route.value!.data!.metres) : 0.8;
  const target = meetPoint.value ? "the meeting point" : peer.name;
  return <>
    {camera.view}
    <div class="beam-stage near">
      {mine && goal ? <>{aim.value && !close && <Aiming user={peer} to={way} target={target} />}<Trail self={mine} goal={goal} them={theirs} line={fresh ? route.value?.data?.line : undefined} heading={aim.value?.heading ?? 0} /></>
        : <p class="waiting" role="status">{mine ? `Waiting for ${peer.name}'s position…` : "Finding your position. This is faster outside or near a window."}</p>}
    </div>
    <section class="beam-card">
      {mine && goal && <><h2>{close ? `${peer.name} is very close` : `${useful ? metres(long) : precise(long)} to ${target}`}</h2>
        <p>{close ? "Look around you. GPS cannot point exactly at this distance, and it cannot tell which floor someone is on."
          : <>{long < 15_000 && `About ${Math.max(1, Math.round(long * pace / 60))} min on foot. `}{!aim.value && `Go ${wind(way)}. `}{!useful && straight >= 60 && fresh && !route.value?.data && "No walking path was found, so this is the straight direction."}</>}</p></>}
      {silent > 25 && <p class="warn">No update from {peer.name} for {silent} seconds. Their screen may be off.</p>}
      <p class="fine">{blur > 0 && `Positions are right to about ${blur} m. `}Sharing stops in {minutes} min.{fresh && route.value?.data && <> Route from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>.</>}</p>
      <div class="buttons start">
        <button type="button" class="danger" onClick={stopFinding}>Stop sharing</button>
        {theirs && !close && <button type="button" class={meetAsked.value === "them" ? "primary" : "plain"} disabled={meetAsked.value === "me"} onClick={askToMeet}>{meetAsked.value === "them" ? `Yes, meet ${peer.name} in the middle` : meetAsked.value === "me" ? `Waiting for ${peer.name}` : meetPoint.value ? "New middle point" : "Meet in the middle"}</button>}
        {compassOff.value && !aim.value && <button type="button" class="plain" onClick={() => startCompass().then(works => { compassOff.value = !works; if (!works) say("This device has no compass that works here. Follow the map, where north is up."); })}>Turn on compass</button>}
        {aim.value && <CameraButton camera={camera} />}
      </div>
    </section>
  </>;
}

/** A small map with the person in the centre. It turns with the phone, or keeps north up without a compass. */
function Trail({ self, goal, them, line, heading }: { self: Point; goal: Point; them: Point | null; line?: number[][]; heading: number }) {
  const scale = 78 / Math.max(25, distance(self, goal)), wide = Math.cos(self.lat * Math.PI / 180) * 111_195 * scale;
  const spot = (p: Point) => ({ cx: (p.lon - self.lon) * wide, cy: (self.lat - p.lat) * 111_195 * scale });
  return (
    <svg class="trail" viewBox="-100 -100 200 200" role="img" aria-label="A map of the way">
      <circle r="39" /><circle r="78" />
      <g transform={`rotate(${-heading})`}><text y="-86">N</text>
        <polyline class={line ? "" : "straight"} points={line ? line.map(([lat, lon]) => { const { cx, cy } = spot({ lat, lon }); return `${cx.toFixed(1)},${cy.toFixed(1)}`; }).join(" ") : `0,0 ${spot(goal).cx},${spot(goal).cy}`} />
        {goal !== them && <circle class="meet" r="8" {...spot(goal)} />}{them && <circle class="them" r="7" {...spot(them)} />}</g>
      <path class="self" d="M0-10 8 8 0 4-8 8z" />
    </svg>
  );
}
