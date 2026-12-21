/** Installing ChatPilot on a phone or computer. Each browser does this in its own way, so the steps match the one in use. */
import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { call } from "./call.ts";
import { go, path, say } from "./store.ts";
import { Icon, Modal } from "./ui.tsx";

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
const ASK_AGAIN = 7 * 86_400_000, WAIT = 2500;

const agent = navigator.userAgent;
const apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
const android = /Android/.test(agent), phone = apple || android;
/** Browsers inside other apps, such as WeChat, cannot install anything. */
const insideApp = /MicroMessenger|QQ\/|FBAN|FBAV|Instagram|Line\/|Snapchat|musical_ly|BytedanceWebview|; wv\)/.test(agent) || (apple && !/Safari\//.test(agent));

const installed = signal(matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
const ready = signal<InstallEvent | null>(null), open = signal(false);

addEventListener("beforeinstallprompt", event => { event.preventDefault(); ready.value = event as InstallEvent; });
addEventListener("appinstalled", () => { installed.value = true; open.value = false; ready.value = null; say("ChatPilot is installed. Open it from your home screen."); });

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").then(worker => {
    // An installed app can stay open for days, so look for a new version when it is opened again.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) worker.update().catch(() => {}); });
  }, () => { /* private windows may refuse this, and the app works without it */ });
  navigator.serviceWorker.addEventListener("message", event => { if (typeof event.data?.to === "string") go(event.data.to); });
}

async function install() {
  const event = ready.value;
  if (!event) { open.value = true; return; }
  ready.value = null; // a browser lets each offer be used once
  await event.prompt();
  await event.userChoice;
  later();
}
const later = () => { open.value = false; localStorage.setItem("install-later", String(Date.now())); };

const Step = ({ children }: { children: ComponentChildren }) => <li><span>{children}</span></li>;
function Steps() {
  if (insideApp) return <ol class="steps">
    <Step>Open this page's menu, usually <strong>•••</strong> in the top corner.</Step>
    <Step>Choose <strong>Open in {apple ? "Safari" : "browser"}</strong>.</Step>
    <Step>The install option appears there.</Step></ol>;
  if (apple) return <ol class="steps">
    <Step>Tap <strong>Share</strong> <Icon name="share" size={20} /> in your browser. If you cannot see it, tap <strong>•••</strong> first.</Step>
    <Step>Choose <strong>Add to Home Screen</strong> <Icon name="addbox" size={20} /></Step>
    <Step>Tap <strong>Add</strong>, then open ChatPilot from your home screen and log in once.</Step></ol>;
  return <ol class="steps">
    <Step>Open your browser's menu, usually <strong>⋮</strong> or <strong>☰</strong>.</Step>
    <Step>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</Step>
    <Step>Open ChatPilot from your home screen.</Step></ol>;
}

/** Appears by itself the first time someone opens ChatPilot in a phone browser, then at most once a week. */
export function InstallSheet() {
  useEffect(() => {
    const asked = Number(localStorage.getItem("install-later") ?? 0);
    if (!phone || installed.value || Date.now() - asked < ASK_AGAIN) return;
    const timer = setTimeout(() => { if (!call.value && !path.value.startsWith("/c/")) open.value = true; }, WAIT);
    return () => clearTimeout(timer);
  }, []);
  if (!open.value || installed.value) return null;
  return (
    <Modal title="Install ChatPilot" onClose={later} class="sheet">
      <div class="install-top"><img src="/icon-app-192.png" alt="" width={64} height={64} /><p>Open it from your home screen like any other app. It takes almost no space.</p></div>
      {ready.value ? <div class="buttons"><button type="button" class="plain" onClick={later}>Not now</button><button type="button" class="primary" onClick={install}>Install</button></div> : <Steps />}
    </Modal>
  );
}

/** The same option, always available on the Me page. */
export const InstallSection = () => installed.value || !(phone || ready.value) ? null : (
  <section><h2>Install the app</h2><p>Keep ChatPilot on your home screen and open it like any other app.</p>
    <div class="buttons start"><button type="button" class="primary" onClick={install}>Install ChatPilot</button></div></section>
);
