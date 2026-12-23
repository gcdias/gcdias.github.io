const staticApp = "home-static-v4"
const assetsApp = [
  "/home/",
  "/home/index.html",
  "/home/style.css",
  "/home/main.js",
  "/home/data.js",
  "/home/extra.js",
  "/home/site.webmanifest",
  "/home/icon.svg",
  "/home/icons/icon-192.png",
  "/home/icons/icon-512.png",
  "/common/glcanvas.js"
]

self.addEventListener("install", installEvent => {
  installEvent.waitUntil(
    caches.open(staticApp)
      .then(cache => cache.addAll(assetsApp))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener("activate", activateEvent => {
  activateEvent.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("home-static-") && key !== staticApp)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  )
})

self.addEventListener("fetch", fetchEvent => {
  const request = fetchEvent.request
  if (request.method !== "GET") return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  fetchEvent.respondWith(
    fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone()
        caches.open(staticApp).then(cache => cache.put(request, copy))
      }
      return response
    }).catch(() =>
      caches.match(request).then(cached => {
        if (cached) return cached
        if (request.mode === "navigate") {
          return caches.match("/home/index.html")
        }
        return Promise.reject(new Error("Offline and no cached response"))
      })
    )
  )
})
