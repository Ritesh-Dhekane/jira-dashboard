// Keeps the page shell (not any task data) so the app opens from the home screen.
const CACHE = "shell-v1";
const SHELL = ["./", "style.css", "app.js", "config.js", "manifest.webmanifest", "icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const inScope = url.origin === location.origin && url.pathname.startsWith(new URL("./", location.href).pathname);
  const isData = url.pathname.includes("/api/") || url.pathname.includes("/go/") || url.pathname.endsWith("sample.json");
  if (event.request.method !== "GET" || !inScope || isData) return;
  // Network first, so updates show at once; the saved copy is only for when there is no network.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(event.request, res.clone()));
        return res;
      })
      .catch(() => caches.match(event.request)),
  );
});
