// Bump the version on every deploy: installed copies then offer the update.
// "Reload from source" in the app menu fetches the files again either way.
const PREFIX = "hexv-static-";
const CACHE = `${PREFIX}v1`;
const ASSETS = [
  "./",
  "style.css",
  "main.js",
  "site.webmanifest",
  "icon.svg",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      cache.addAll(ASSETS.map(path => new Request(path, { cache: "reload" }))))
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

// App files come from the cache as one consistent set; anything else goes to the network.
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;

  if (request.mode === "navigate") {
    const root = new URL("./", location.href).pathname;
    if (url.pathname !== root && url.pathname !== `${root}index.html`) return;
    event.respondWith(
      caches.open(CACHE).then(c => c.match("./")).then(hit => hit || fetch(request)));
    return;
  }
  // The app bypasses the cache with "reload" (Reload from source) and "no-store" (opening a file by URL).
  if (request.cache === "reload" || request.cache === "no-store") return;
  event.respondWith(
    caches.open(CACHE).then(c => c.match(request)).then(hit => hit || fetch(request)));
});
