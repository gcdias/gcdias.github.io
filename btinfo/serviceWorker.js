const PREFIX = 'btinfo-static-';
const CACHE = `${PREFIX}v3`;
const ASSETS = [
  './',
  'style.css',
  'data.js',
  'main.js',
  'site.webmanifest',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      cache.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  if (request.mode === 'navigate') {
    const root = new URL('./', location.href).pathname;
    if (url.pathname !== root && url.pathname !== `${root}index.html`) return;
    event.respondWith(caches.open(CACHE).then(cache => cache.match('./')).then(hit => hit || fetch(request)));
    return;
  }
  // "Reload from source" fetches with "reload" to bypass this cache
  if (request.cache === 'reload' || request.cache === 'no-store') return;
  event.respondWith(caches.open(CACHE).then(cache => cache.match(request)).then(hit => hit || fetch(request)));
});
