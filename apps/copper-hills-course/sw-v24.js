/* copper-hills-course brand v24 — new filename so old sw.js cannot keep controlling iPad Safari */
const CACHE_NAME = "copper-hills-course-v24";

// Shell only — never precache favicons / apple-touch / mark / logo
const STATIC_ASSETS = [
  "/styles.css?v=24",
  "/manifest.json?v=24",
  "/score.js?v=24",
  "/competition-config.js?v=24",
  "/competition.js?v=24",
  "/app.js?v=24"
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
    pathname.includes("mark-copper") ||
    pathname.endsWith("/logo.png") ||
    pathname.endsWith("/manifest.json") ||
    pathname.endsWith("/manifest.webmanifest")
  );
}

function isLiveApi(pathname) {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/ws/") ||
    pathname === "/ws" ||
    pathname === "/board" ||
    pathname.indexOf("/board/") === 0
  );
}

function isHtmlNavigation(req, url) {
  if (req.mode === "navigate") return true;
  if (url.pathname === "/" || url.pathname.endsWith(".html")) return true;
  const accept = req.headers.get("accept") || "";
  return accept.includes("text/html");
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

  // Live competition / API / WebSocket upgrade paths — never SW-cache
  if (isLiveApi(url.pathname)) {
    event.respondWith(fetch(req));
    return;
  }

  // Brand / favicon: network-only (never SW-cache; sticky tab icons)
  if (isBrandAsset(url.pathname)) {
    event.respondWith(fetch(req));
    return;
  }

  // HTML: network-first so brand bumps in index.html are not stuck behind old shell
  if (isHtmlNavigation(req, url)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/index.html")))
    );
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
