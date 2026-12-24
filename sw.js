const CACHE_NAME = "pacs-dashboard-v42";
const DASHBOARD_API = "https://script.google.com/macros/s/AKfycbyP76tfLHwEEQFjD7PbMl5AntE7Ve2dWr5NElHurIDS_DLeUh9wAYLoDgB_sqM-dQlJ/exec?api=dashboard";
const SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./manifest.webmanifest",
  "./assets/sahakar-brand.png", "./assets/dco-photo.webp", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then(response => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match(event.request).then(match => match || caches.match("./index.html")))
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(opened => {
    const existing = opened.find(client => client.url.includes(self.registration.scope));
    return existing ? existing.focus() : clients.openWindow("./");
  }));
});

self.addEventListener("periodicsync", event => {
  if (event.tag !== "pacs-daily-progress") return;
  event.waitUntil(sendBackgroundProgress());
});

async function sendBackgroundProgress() {
  const response = await fetch(DASHBOARD_API, { cache: "no-store" });
  if (!response.ok) throw new Error("Dashboard refresh failed");
  const payload = await response.json();
  const dash = payload.dashboard;
  const nellore = dash.div.Nellore;
  const kavali = dash.div.Kavali;
  const complete = dash.district.reported === dash.district.n;
  const body = complete
    ? "eKYC format uploaded successfully. You can check progress."
    : `Nellore: ${nellore.reported}/${nellore.n} uploaded, ${nellore.n - nellore.reported} pending. Kavali: ${kavali.reported}/${kavali.n} uploaded, ${kavali.n - kavali.reported} pending.`;
  await self.registration.showNotification("SPSR Nellore PACS progress", {
    body,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: "pacs-daily-progress",
    data: { url: "./" }
  });
}
