const cacheName = "timelapse-static-v2";
const appPath = "/timelapse";
const assets = [
  `${appPath}/`,
  `${appPath}/index.html`,
  `${appPath}/style.css?v=261212a`,
  `${appPath}/main.js?v=261212a`,
  `${appPath}/site.webmanifest`,
  `${appPath}/icon.svg`,
  `${appPath}/icon-180.png`,
  `${appPath}/icon-192.png`,
  `${appPath}/icon-512.png`
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(cacheName)
      .then(cache => cache.addAll(assets))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("timelapse-static-") && key !== cacheName)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Network first for the page itself (so updates show up), cache first for everything else.
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(`${appPath}/`)) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(cacheName).then(cache => cache.put(`${appPath}/`, copy));
          }
          return response;
        })
        .catch(() => caches.match(`${appPath}/`))
    );
    return;
  }

  event.respondWith(
    caches.open(cacheName).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })
  );
});
