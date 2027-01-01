// Bump the version whenever one of the assets changes.
const cacheName = "wwp-static-v2";
const appPath = "/wwp";
const assets = [
  `${appPath}/`,
  `${appPath}/wwp.css`,
  `${appPath}/wwp.js`,
  `${appPath}/vendor/suncalc.min.js`,
  `${appPath}/shaders/default.frag`,
  `${appPath}/site.webmanifest`,
  `${appPath}/icon.svg`,
  `${appPath}/icon-180.png`,
  `${appPath}/icon-192.png`,
  `${appPath}/icon-512.png`,
  `${appPath}/icon-maskable-512.png`,
  "/common/glcanvas.js"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(cacheName)
      // "reload" skips the HTTP cache, so a new version never stores old files
      .then(cache => cache.addAll(assets.map(url => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("wwp-static-") && key !== cacheName)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Network first for the page itself (so updates show up), cache first for the
// app's own files. Weather requests go straight to the network: wwp.js keeps
// the last forecast in localStorage.
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () =>
        await caches.match(`${appPath}/`, { cacheName }) || Response.error())
    );
    return;
  }

  event.respondWith(
    caches.match(request, { cacheName }).then(cached => cached || fetch(request))
  );
});
