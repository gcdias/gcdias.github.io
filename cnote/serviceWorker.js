const cacheName = "cnote-static-v261223a";
const appPath = "/cnote";
const assets = [
  `${appPath}/`,
  `${appPath}/index.html`,
  `${appPath}/style.css?v=261223a`,
  `${appPath}/main.js?v=261223a`,
  `${appPath}/site.webmanifest`,
  `${appPath}/icon.svg`,
  "https://cdnjs.cloudflare.com/ajax/libs/crypto-js/3.1.2/rollups/aes.js"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith("cnote-static-") && key !== cacheName)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(cacheName).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request).then(cached => cached || caches.match(`${appPath}/index.html`)))
  );
});
