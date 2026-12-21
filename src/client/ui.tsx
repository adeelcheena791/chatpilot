/** Small pieces shared by every screen. */
import { signal } from "@preact/signals";
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { User } from "../shared/types.ts";
import { clock, hourIn, place, ringColour, sky } from "./lib.ts";
import { go, mediaUrl } from "./store.ts";

const PATHS = {
  chats: "M4 5h16v11H9l-5 4z", people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c.4-4 3-6 6.500-6s6.100 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3.200 2.700 3.500 5.500",
  moments: "M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M18.400 5.600l-1.800 1.800M7.400 16.600l-1.800 1.800",
  phone: "M6.500 3.500 9.500 4l1 4.500-2.200 1.700a12 12 0 0 0 5.500 5.500l1.700-2.200 4.500 1 .5 3c0 1.700-1.300 3-3 3C10.500 20.500 3.500 13.500 3.500 6.500c0-1.700 1.300-3 3-3z",
  video: "M3 6.500h12v11H3zM15 10.500l6-3.500v10l-6-3.500", send: "M4 12 20.500 4 16 20.500l-4.500-7zM11.500 13.500l9-9.500", back: "M14.500 5 8 12l6.500 7",
  photo: "M3.500 5h17v14h-17zM3.500 16l5-5 5 5 2.500-2.500 4.500 4M15.500 9.500h.01", mic: "M12 14.500a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5.500a3 3 0 0 0 3 3M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3",
  spark: "M12 3.500 14 10l6.500 2L14 14l-2 6.500L10 14l-6.500-2L10 10z", smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M8 14c1 1.600 2.300 2.400 4 2.400s3-.8 4-2.400M9 9.500h.01M15 9.500h.01",
  more: "M12 6h.01M12 12h.01M12 18h.01", close: "M6 6l12 12M18 6 6 18", plus: "M12 5v14M5 12h14", check: "M5 12.500 10 17.500 19.500 7", heart: "M12 20S3.500 15 3.500 9a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 6-8.500 11-8.500 11z",
  comment: "M4 5h16v11h-7l-5 4v-4H4z", trash: "M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13", play: "M8 5v14l11-7z", pause: "M8 5v14M16 5v14", screen: "M3 5h18v11H3zM9 20h6",
  micoff: "M4 4l16 16M9 9v2.500a3 3 0 0 0 4.500 2.600M15 11V6a3 3 0 0 0-5.800-1M5.500 11.500a6.500 6.500 0 0 0 10 5.500M18.500 11.500c0 .8-.1 1.500-.4 2.200M12 18v3", videooff: "M4 4l16 16M3 6.500h3.500M11 6.500h4v4M15 10.500l6-3.500v10l-3-1.700M15 15v2.500H3v-11",
  reply: "M9.500 6 4 11.500 9.500 17M4 11.500h10c3.500 0 6 2 6 6", edit: "M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z", search: "M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13M15.500 15.500 20 20", link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700L12 17",
  beam: "M12 21 4.500 5.500M12 21l7.500-15.500M4.500 5.500c2-2.700 13-2.700 15 0M12 21V10M12 6.500h.01", pin: "M12 21s-6.500-6-6.500-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  shield: "M12 3.500 5 6v5.500c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V6zM12 8.500v4M12 15.500h.01", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7.500V12l3 2", sunrise: "M3 18.500h18M6.500 18.500a5.500 5.500 0 0 1 11 0M12 9V3.500M9.500 6 12 3.500 14.500 6M4.500 12l1.500 1M19.500 12 18 13",
  cloud: "M7 18a4 4 0 0 1-.5-7.970 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 18z", rain: "M7 15a4 4 0 0 1-.5-7.970 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 15zM8.500 18l-1 2.500M12.500 18l-1 2.500M16.500 18l-1 2.500", snow: "M7 15a4 4 0 0 1-.5-7.970 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 15zM8 18.500h.01M12 18.500h.01M16 18.500h.01M10 21h.01M14 21h.01",
  storm: "M7 15a4 4 0 0 1-.5-7.970 5.500 5.500 0 0 1 10.600-1.200A4.600 4.600 0 0 1 17 15zM12.500 15l-2.500 3.500h3.500L11.500 22", fog: "M5 8h14M3.500 12h13M7.500 16h13M5 20h9", moon: "M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z", home: "M4 11.500l8-7 8 7M6 10v9.500h12V10M10 19.500v-5h4v5",
  translate: "M3.500 6h9M8 4v2M10.500 6c-.7 4-3 6.500-6.500 8M6 9c1 2.300 2.800 4 5 5M12.500 20.500l4-10 4 10M14 17h5", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 14.500v2", sound: "M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11",
  game: "M8 7h8a5.500 5.500 0 0 1 5.400 6.500l-.6 3.200a2.700 2.700 0 0 1-4.800 1.100L14.500 16h-5L8 17.800a2.700 2.700 0 0 1-4.800-1.100l-.6-3.200A5.500 5.500 0 0 1 8 7zM8 10v3.600M6.200 11.800h3.600M15.200 13h.01M17.500 10.800h.01",
  minus: "M5 12h14", small: "M4 10h6V4M20 14h-6v6M10 10 4 4M14 14l6 6", dice: "M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01", quiet: "M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM16 9.500l5 5M21 9.500l-5 5", trophy: "M8 4h8v6a4 4 0 0 1-8 0zM8 6H4.500c0 3 1.200 5 3.700 5M16 6h3.500c0 3-1.200 5-3.700 5M12 14v4M8.500 20h7M12 18v2",
  share: "M12 15V3.5M8 7l4-4 4 4M8 10.500H5.500v10h13v-10H16", addbox: "M4.500 4.500h15v15h-15zM12 8.500v7M8.500 12h7",
};
// share and addbox match the symbols that iPhones show
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
export const IconButton = ({ icon, label, class: extra = "", ...rest }: { icon: IconName; label: string; class?: string } & JSX.IntrinsicElements["button"]) => (
  <button type="button" class={`icon-button ${extra}`} aria-label={label} title={label} {...rest}><Icon name={icon} /></button>
);

/** A clock that ticks each minute, so every sky and local time stays right. */
export const minute = signal(Date.now());
setInterval(() => { minute.value = Date.now(); }, 30_000);

const COLOURS = ["#2d5bb9", "#8a4f9e", "#b8502f", "#1f7a68", "#8c6410", "#a83d6a"];
export function Avatar({ user, size = 48, name, ring = false }: { user?: User; size?: number; name?: string; ring?: boolean }) {
  if (ring) minute.value;
  const label = user?.name ?? name ?? "?", seed = [...(user?.id ?? label)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <span class={`avatar ${ring && user && !user.bot ? "ringed" : ""}`} style={{ "--size": `${size}px`, "--ring": ring && user ? ringColour(user.tz) : undefined, "--tint": user?.bot ? "#16204a" : COLOURS[seed % COLOURS.length] }}>
      {user?.avatar ? <img src={mediaUrl(user.avatar)} alt="" loading="lazy" /> : user?.bot ? <Icon name="spark" size={size * 0.56} /> : <span aria-hidden="true">{[...label.trim()][0]?.toUpperCase()}</span>}
      {user?.online && !user.bot && <i class="dot" title="Online" />}
    </span>
  );
}

/** The sky above a place right now: sunrise, daylight, sunset or stars, with the sun or moon where it would be. */
export function Sky({ tz, class: extra = "", hour, weather, children }: { tz: string; class?: string; hour?: number; weather?: "" | "cloudy" | "foggy" | "rainy" | "snowy"; children?: ComponentChildren }) {
  minute.value;
  const now = sky(hour ?? hourIn(tz));
  return (
    <div class={`sky ${extra}`} style={{ "--top": now.top, "--low": now.low, "--across": now.across, "--height": now.height }}>
      {now.stars && <span class="stars" aria-hidden="true" />}
      <span class={now.day ? "orb sun" : "orb moon"} aria-hidden="true" />
      {weather && <span class={`weather ${weather}`} aria-hidden="true" />}
      {children}
    </div>
  );
}
export function Clock({ tz }: { tz: string }) {
  minute.value;
  return <>{clock(tz)}</>;
}
export function LocalTime({ tz }: { tz: string }) {
  minute.value;
  const where = place(tz);
  return <>{clock(tz)}{where && `, ${where} time`}</>;
}

export const Link = ({ to, children, ...rest }: { to: string; class?: string; children?: ComponentChildren; "aria-current"?: "page" }) => (
  <a href={to} onClick={event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    go(to);
  }} {...rest}>{children}</a>
);

export function Modal({ title, onClose, children, class: extra = "" }: { title: string; onClose(): void; children: ComponentChildren; class?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} class={`modal ${extra}`} aria-label={title} onClose={onClose} onClick={event => { if (event.target === ref.current) ref.current?.close(); }}>
      <div class="modal-body">
        <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={() => ref.current?.close()} /></header>
        {children}
      </div>
    </dialog>
  );
}

/** Ask before something that cannot be undone. */
export const question = signal<{ text: string; action: string; run(): void } | null>(null);
export const confirmThen = (text: string, action: string, run: () => void) => { question.value = { text, action, run }; };
addEventListener("popstate", () => { question.value = null; });
export function Question() {
  const q = question.value;
  if (!q) return null;
  const close = () => { question.value = null; };
  return (
    <Modal title={q.text} onClose={close} class="small">
      <div class="buttons"><button type="button" class="plain" onClick={close}>Keep it</button><button type="button" class="danger" onClick={() => { close(); q.run(); }}>{q.action}</button></div>
    </Modal>
  );
}

export const Field = ({ label, hint, ...rest }: { label: string; hint?: string } & JSX.IntrinsicElements["input"]) => (
  <label class="field"><span>{label}</span><input {...rest} />{hint && <small>{hint}</small>}</label>
);

export function pickFiles(accept: string, multiple: boolean, then: (files: File[]) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = multiple;
  input.onchange = () => then([...input.files ?? []]);
  input.click();
}
