const cacheName = "bubble-level-static-v16";
const appPath = "/sensors/";
const assets = [
  `${appPath}level.html`,
  `${appPath}level.css`,
  `${appPath}level.js`,
  `${appPath}compass.svg`,
  `${appPath}site.webmanifest`,
  `${appPath}icon.svg`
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
          .filter(key => key.startsWith("bubble-level-static-") && key !== cacheName)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(appPath)) return;

  if (request.cache === "reload") {
    event.respondWith(
      fetch(request).then(async response => {
        if (response.ok) {
          const cache = await caches.open(cacheName);
          await cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  event.respondWith(
    caches.open(cacheName).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;

      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        if (request.mode === "navigate") {
          const offlinePage = await cache.match(`${appPath}level.html`);
          if (offlinePage) return offlinePage;
        }
        throw error;
      }
    })
  );
});
