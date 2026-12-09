const CACHE_NAME = "copper-hills-outing-v6";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=21",
  "/manifest.json?v=21",
  "/js/qr.js?v=21",
  "/js/gps.js?v=21",
  "/js/app.js?v=21",
  "/icons/splash-logo.png?v=21",
  "/icons/logo-lockup-sm.png?v=21",
  "/icons/mark-copper-ch.png?v=21",
  "/icon-192-chgc-crest.png?v=21",
  "/icon-512-chgc-crest.png?v=21",
  "/apple-touch-icon-chgc-crest.png?v=21",
  "/favicon-32-chgc-crest.png?v=21",
  "/favicon.svg?v=21",
  "/favicon.ico?v=21",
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
