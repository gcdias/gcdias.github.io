const staticApp = "static-app"
const assetsApp = [
  "/wwp/",
  "/wwp/index.html",
  "/wwp/wwp.css",
  "/wwp/wwp.js",
  "/wwp/shaders/default.frag"
]

self.addEventListener("install", installEvent => {
  installEvent.waitUntil(
    caches.open(staticApp).then(cache => {
      cache.addAll(assetsApp)
    })
  )
})

self.addEventListener("fetch", fetchEvent => {
  fetchEvent.respondWith(
    caches.match(fetchEvent.request).then(res => {
      return res || fetch(fetchEvent.request)
    })
  )
})