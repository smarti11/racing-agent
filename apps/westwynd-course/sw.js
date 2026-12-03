const CACHE_NAME = "westwynd-course-v17-brand";
// Do NOT precache favicons / apple-touch / mark — iPad Safari sticky-caches those.
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=17",
  "/manifest.webmanifest?v=17",
  "/mapbox-basemap.js?v=1",
  "/score.js?v=17",
  "/app.js?v=17"
];

function isBrandIcon(pathname) {
  return (
    pathname.startsWith("/brand/") ||
    pathname.includes("favicon") ||
    pathname.includes("apple-touch") ||
    pathname.includes("icon-192") ||
    pathname.includes("icon-512") ||
    pathname.endsWith("/mark.svg") ||
    pathname.includes("mark-a11009") ||
    pathname.includes("mark-red-w") ||
    pathname.endsWith("manifest.webmanifest")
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

  // Never intercept brand icons — let the browser hit the network / disk cache directly.
  // Replaying SW-cached icons was keeping green dual-WW on iPad Safari.
  if (isBrandIcon(url.pathname)) return;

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
