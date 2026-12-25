// Bump the version on every deploy: installed copies then offer the update.
// "Reload from source" in the app menu fetches the files again either way.
const PREFIX = "filewv-static-";
const CACHE = `${PREFIX}v3`;
const SHARED = "filewv-shared"; // files received from the system share sheet, until the page reads them
const ASSETS = [
  "./",
  "style.css",
  "tables.js",
  "meta.js",
  "main.js",
  "vendor/mediainfo.min.js",
  "vendor/MediaInfoModule.wasm",
  "vendor/pdf-lib.min.js",
  "site.webmanifest",
  "icon.svg",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png"
];
const ROOT = new URL("./", location.href).pathname;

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

async function receiveShare(request) {
  const files = (await request.formData()).getAll("files").filter(f => typeof f !== "string");
  await caches.delete(SHARED);
  const cache = await caches.open(SHARED);
  await Promise.all(files.map((file, i) => cache.put(`${ROOT}shared/${i}`, new Response(file, {
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-name": encodeURIComponent(file.name),
      "x-modified": String(file.lastModified)
    }
  }))));
  return Response.redirect(`${ROOT}?shared`, 303);
}

// App files come from the cache as one consistent set; anything else goes to the network.
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (request.method === "POST" && url.pathname === `${ROOT}share`) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== "GET") return;
  if (request.mode === "navigate") {
    if (url.pathname !== ROOT && url.pathname !== `${ROOT}index.html`) return;
    event.respondWith(
      caches.open(CACHE).then(c => c.match("./")).then(hit => hit || fetch(request)));
    return;
  }
  if (request.cache === "reload") return; // Reload from source
  event.respondWith(
    caches.open(CACHE).then(c => c.match(request)).then(hit => hit || fetch(request)));
});
