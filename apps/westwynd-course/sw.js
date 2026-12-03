const CACHE_NAME = "westwynd-course-v16-a11009";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=16",
  "/manifest.webmanifest?v=16",
  "/mark-a11009.svg?v=16",
  "/favicon-a11009.ico?v=16",
  "/favicon-32-a11009.png?v=16",
  "/apple-touch-a11009.png?v=16",
  "/icon-192-a11009.png?v=16",
  "/icon-512-a11009.png?v=16",
  "/mapbox-basemap.js?v=1",
  "/score.js?v=16",
  "/app.js?v=16"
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
  if (url.origin !== self.location.origin) return;

  const path = url.pathname;
  const isBrand =
    path.includes("favicon") ||
    path.includes("apple-touch") ||
    path.includes("icon-192") ||
    path.includes("icon-512") ||
    path.includes("mark-a11009") ||
    path.includes("mark-red-w") ||
    path.endsWith("/mark.svg") ||
    path.endsWith("manifest.webmanifest");

  // Network-first for brand marks so green dual-WW cannot stick
  if (isBrand) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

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
});
