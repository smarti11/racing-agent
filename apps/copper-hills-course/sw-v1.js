/* copper-hills-course brand v1 — new filename so old sw.js cannot keep controlling iPad Safari */
const CACHE_NAME = "copper-hills-course-v1-copper-ch";

// Shell only — never cache favicons / apple-touch / mark / logo
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=18",
  "/manifest.json?v=18",
  "/mapbox-basemap.js?v=1",
  "/score.js?v=18",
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
      // Also drop any lingering icon entries that older SWs may have stored under this name
      const cache = await caches.open(CACHE_NAME);
      const reqs = await cache.keys();
      await Promise.all(
        reqs
          .filter((req) => {
            try {
              return isBrandAsset(new URL(req.url).pathname);
            } catch (_) {
              return false;
            }
          })
          .map((req) => cache.delete(req))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  if (url.origin !== self.location.origin) return;

  // Never intercept brand icons / logo — network only (outing-safe for sticky Safari).
  if (isBrandAsset(url.pathname)) return;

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
