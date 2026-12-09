/* copper-hills-course brand v18 — new filename so old sw.js cannot keep controlling iPad Safari */
const CACHE_NAME = "copper-hills-course-v18";

// Shell only — never cache favicons / apple-touch / mark / logo
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=18",
  "/manifest.json?v=18",
  "/score.js?v=18",
  "/competition-config.js?v=18",
  "/competition.js?v=18",
  "/app.js?v=18"
];

function isBrandAsset(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/brand/") ||
    pathname.includes("favicon") ||
    pathname.includes("apple-touch") ||
    pathname.includes("icon-192") ||
    pathname.includes("icon-512") ||
    pathname.includes("chgc-crest") ||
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
