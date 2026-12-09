/* copper-hills-course brand v10 — new filename so old sw.js cannot keep controlling iPad Safari */
const CACHE_NAME = "copper-hills-course-v10";

// Shell only — never cache favicons / apple-touch / mark / logo
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=10",
  "/manifest.json?v=10",
  "/mapbox-basemap.js?v=10",
  "/score.js?v=10",
  "/competition-config.js?v=10",
  "/competition.js?v=10",
  "/app.js?v=10"
];

function isBrandAsset(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/brand/") ||
    pathname.includes("favicon") ||
    pathname.includes("apple-touch") ||
    pathname.includes("icon-192") ||
    pathname.includes("icon-512") ||
    pathname.includes("mark") ||
    pathname.endsWith("/logo.png") ||
    pathname.endsWith("/manifest.json") ||
    pathname.endsWith("/manifest.webmanifest")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isBrandAsset(url.pathname)) {
    event.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => hit))
  );
});
