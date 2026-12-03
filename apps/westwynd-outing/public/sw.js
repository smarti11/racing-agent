const CACHE_NAME = "westwynd-outing-v14-brand";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css",
  "/manifest.json",
  "/js/mapbox-basemap.js",
  "/js/qr.js",
  "/js/gps.js",
  "/js/app.js",
  "/icons/westwynd.svg",
  "/icon-192.png",
  "/apple-touch-icon.png",
  "/favicon.png",
  "/data/card.json",
  "/data/meta.json",
  "/data/holes.geojson",
  "/data/greens.geojson",
  "/data/pins.geojson",
  "/data/fairways.geojson",
  "/data/tees.geojson",
  "/data/hole_labels.geojson"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) return;

  // Cache-first for static course data & icons
  if (url.origin === self.location.origin && (url.pathname.startsWith("/data/") || url.pathname.startsWith("/icons/"))) {
    event.respondWith(
      caches.match(event.request).then(
        (hit) =>
          hit ||
          fetch(event.request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  // Network-first with cache fallback for app shell
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request).then((hit) => hit || caches.match("/index.html")))
    );
  }
});
