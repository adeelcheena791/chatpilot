/** Keeps a copy of the app on the device, so it opens quickly and also without internet. Chats and photos are never stored here. */
const CACHE = "chatpilot-{{version}}", FILES = {{files}};

self.addEventListener("install", event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())));

self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("chatpilot-") && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

/** The newest page when the network answers soon, or the saved copy when it is slow or missing. */
async function page(request) {
  const saved = await caches.match("/");
  if (!saved) return fetch(request);
  const fresh = fetch(request).then(response => response.ok ? response : saved);
  const late = new Promise(done => setTimeout(done, 2500, saved));
  return Promise.race([fresh, late]).catch(() => saved);
}

self.addEventListener("fetch", event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith(request.mode === "navigate" ? page(request) : caches.match(request).then(saved => saved ?? fetch(request)));
});

/** The server only says that something is new. The text is fetched here, so no message passes through a push company. */
self.addEventListener("push", event => event.waitUntil((async () => {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (windows.some(open => open.focused)) return;
  const news = await fetch("/api/alerts").then(response => response.ok ? response.json() : null).catch(() => null);
  await self.registration.showNotification(news?.title ?? "ChatPilot", {
    body: news?.body ?? "Open ChatPilot to see what is new.", icon: "/icon-192.png", tag: news?.to ?? "news", renotify: true, data: { to: news?.to ?? "/chats" },
  });
})()));

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const to = event.notification.data?.to ?? "/chats";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async ([open]) => {
    if (!open) return self.clients.openWindow(to);
    await open.focus();
    open.postMessage({ to });
  }));
});
