/** Small pieces shared by every screen. */
import { signal } from "@preact/signals";
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { User } from "../shared/types.ts";
import { clock, hourIn, place, sky } from "./lib.ts";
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
};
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
export function Avatar({ user, size = 48, name }: { user?: User; size?: number; name?: string }) {
  const label = user?.name ?? name ?? "?", seed = [...(user?.id ?? label)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <span class="avatar" style={{ "--size": `${size}px`, "--tint": user?.bot ? "#16204a" : COLOURS[seed % COLOURS.length] }}>
      {user?.avatar ? <img src={mediaUrl(user.avatar)} alt="" loading="lazy" /> : user?.bot ? <Icon name="spark" size={size * 0.56} /> : <span aria-hidden="true">{[...label.trim()][0]?.toUpperCase()}</span>}
      {user?.online && !user.bot && <i class="dot" title="Online" />}
    </span>
  );
}

/** The sky above a place right now: sunrise, daylight, sunset or stars, with the sun or moon where it would be. */
export function Sky({ tz, class: extra = "", hour, children }: { tz: string; class?: string; hour?: number; children?: ComponentChildren }) {
  minute.value;
  const now = sky(hour ?? hourIn(tz));
  return (
    <div class={`sky ${extra}`} style={{ "--top": now.top, "--low": now.low, "--across": now.across, "--height": now.height }}>
      {now.stars && <span class="stars" aria-hidden="true" />}
      <span class={now.day ? "orb sun" : "orb moon"} aria-hidden="true" />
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
