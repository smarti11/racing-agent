const CACHE_NAME = "copper-hills-outing-v7";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=22",
  "/manifest.json?v=22",
  "/js/qr.js?v=22",
  "/js/gps.js?v=22",
  "/js/app.js?v=22",
  "/icons/splash-logo.png?v=22",
  "/icons/logo-lockup-sm.png?v=22",
  "/icons/mark-copper-ch.png?v=22",
  "/favicon-mark-copper-ch.png?v=22",
  "/favicon-32-mark-copper-ch.png?v=22",
  "/icon-192-mark-copper-ch.png?v=22",
  "/icon-512-mark-copper-ch.png?v=22",
  "/apple-touch-icon-mark-copper-ch.png?v=22",
  "/favicon.svg?v=22",
  "/favicon.ico?v=22",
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

  // Network-first for brand icons so old green dual-letter marks cannot stick
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/icons/") ||
      url.pathname.includes("favicon") ||
      url.pathname.includes("apple-touch-icon") ||
      url.pathname.includes("icon-192") ||
      url.pathname.includes("icon-512") ||
      url.pathname.includes("chgc-crest") ||
      url.pathname.includes("mark-copper-ch") ||
      url.pathname === "/manifest.json")
  ) {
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

  // Cache-first for static course data
  if (url.origin === self.location.origin && url.pathname.startsWith("/data/")) {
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
