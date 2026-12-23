const CACHE_PREFIX = 'tnk-';
const CACHE = `${CACHE_PREFIX}v2`; // bump on each deploy
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './main.js',
  './kblh.js',
  './site.webmanifest',
  './fonts/stmvelish.woff',
  './icon.svg'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// App files: answer from the cache at once and refresh the cache in the
// background (stale-while-revalidate). The ?v= query strings in index.html
// are ignored so style.css?v=... matches the cached style.css.
// Other origins (Sefaria, TorahCalc) go straight to the network.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin)
    return;

  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(req, {ignoreSearch: true});
    const network = fetch(req)
      .then(res => {
        if (res.ok)
          cache.put(req.url.split('?')[0], res.clone());
        return res;
      })
      .catch(() => cached || (req.mode === 'navigate' ? cache.match('./index.html') : Response.error()));
    if (cached) {
      e.waitUntil(network.catch(() => {}));
      return cached;
    }
    return network;
  }));
});

