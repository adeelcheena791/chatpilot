/** What belongs to a call while people do something else: the bar at the top, small pictures, and the sound itself. */
import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { call, callSmall, hangUp, remoteStream, toggleMute } from "./call.ts";
import { length } from "./lib.ts";
import { room } from "./play.ts";
import { chats, go, me } from "./store.ts";
import { cameraTalk, faces, joinTalk, leaveTalk, muteTalk, myVideo, ringing, speaking, talk, talks } from "./talk.ts";
import { Avatar, Icon, IconButton } from "./ui.tsx";

export function Stream({ stream, muted = false, label, class: extra, sound = false }: { stream: MediaStream | null; muted?: boolean; label: string; class?: string; sound?: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) { ref.current.srcObject = stream; ref.current.play().catch(() => {}); } }, [stream]);
  return sound ? <audio ref={ref} autoPlay aria-label={label} /> : <video ref={ref} class={extra} autoPlay playsInline muted={muted} aria-label={label} />;
}

/** The voices. They are outside of every page, so they go on when the page changes. */
export const Voices = () => <div hidden>
  {talk.value && Object.entries(faces.value).map(([key, face]) => <Stream key={key} sound stream={face.stream} label="Voice" />)}
  {call.value && callSmall.value && <Stream sound stream={remoteStream.value} label={call.value.peer.name} />}
</div>;

const titleOf = (id: string) => id.startsWith("play-") ? "Game call" : chats.value.find(c => c.id === id)?.name ?? "Group call";

function GroupBar() {
  const mine = talk.value;
  if (!mine) return null;
  const people = (talks.value[mine.id]?.people ?? []).filter(p => p.key !== mine.key), withVideo = people.filter(p => p.video && faces.value[p.key]?.connected);
  const home = mine.id.startsWith("play-") ? `/play/${mine.id.slice(5)}` : `/c/${mine.id}`;
  return (
    <section class="talk-bar" aria-label="Group call">
      <div class="talk-row">
        <button type="button" class="talk-title" onClick={() => go(home)}><strong>{titleOf(mine.id)}</strong><small>{!mine.ready ? "Connecting…" : people.length ? `${people.length + 1} people` : "Waiting for others"}</small></button>
        <ul class="talkers">{people.map(p => <li key={p.key} class={`${speaking.value.has(p.key) && !p.muted ? "speaks" : ""} ${faces.value[p.key]?.connected ? "" : "joining"}`} title={p.user.name}>
          <Avatar user={{ ...p.user, online: false }} size={34} />{p.muted && <i><Icon name="micoff" size={12} /></i>}<span class="sr">{p.user.name}{p.muted ? ", muted" : ""}</span></li>)}</ul>
        <IconButton icon={mine.muted ? "micoff" : "mic"} label={mine.muted ? "Unmute" : "Mute"} aria-pressed={mine.muted} onClick={muteTalk} />
        <IconButton icon={mine.camera ? "video" : "videooff"} label={mine.camera ? "Stop video" : "Start video"} aria-pressed={mine.camera} onClick={cameraTalk} />
        <IconButton icon="close" label="Leave the call" class="hang" onClick={leaveTalk} />
      </div>
      {(withVideo.length > 0 || mine.camera) && <div class="talk-videos">
        {withVideo.map(p => <figure key={p.key} class={speaking.value.has(p.key) ? "speaks" : ""}><Stream stream={faces.value[p.key].stream} muted label={`${p.user.name}'s video`} /><figcaption>{p.user.name}</figcaption></figure>)}
        {mine.camera && <figure><Stream stream={myVideo.value} muted label="Your video" class="mirror" /><figcaption>You</figcaption></figure>}
      </div>}
    </section>
  );
}

/** A call between two people that was made small to do something else. */
function SmallCall() {
  const current = call.value, seconds = useSignal(0);
  useEffect(() => {
    const tick = setInterval(() => { seconds.value = current?.since ? (Date.now() - current.since) / 1000 : 0; }, 500);
    return () => clearInterval(tick);
  }, [current?.since]);
  if (!current || !callSmall.value || current.phase === "ended") return null;
  return (
    <section class="talk-bar" aria-label={`Call with ${current.peer.name}`}><div class="talk-row">
      <button type="button" class="talk-title" onClick={() => { callSmall.value = false; }}><strong>{current.peer.name}</strong><small>{current.note || length(seconds.value)}</small></button>
      {current.peerCamera && <Stream stream={remoteStream.value} muted label={`${current.peer.name}'s video`} class="thumb" />}
      <IconButton icon={current.muted ? "micoff" : "mic"} label={current.muted ? "Unmute" : "Mute"} aria-pressed={current.muted} onClick={toggleMute} />
      <IconButton icon="screen" label="Show the call" onClick={() => { callSmall.value = false; }} />
      <IconButton icon="close" label="Hang up" class="hang" onClick={() => hangUp()} />
    </div></section>
  );
}

function Ringing() {
  const ring = ringing.value;
  if (!ring) return null;
  return <div class="ringing" role="alert"><Avatar user={ring.from} size={40} /><span><strong>{titleOf(ring.id)}</strong><small>{ring.from.name} started a group call</small></span>
    <button type="button" class="plain" onClick={() => { ringing.value = null; }}>Not now</button><button type="button" class="primary" onClick={() => joinTalk(ring.id)}>Join</button></div>;
}
/** The room is still open while this person looks at something else. */
function RoomBar({ at }: { at: string }) {
  const here = room.value;
  if (!here || at.startsWith("/play/")) return null;
  const turn = here.state && !here.state.over && here.seats[here.state.turn]?.id === me.value?.id;
  return <button type="button" class="room-bar" onClick={() => go(`/play/${here.code}`)}><Icon name="game" size={20} /><span>{turn ? "It is your turn" : here.state && !here.state.over ? "Your game is running" : "Your game room is open"}</span><strong>Go back</strong></button>;
}
export const Bars = ({ at }: { at: string }) => <><Ringing /><SmallCall /><GroupBar /><RoomBar at={at} /></>;
