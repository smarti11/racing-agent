/* Legacy SW entry — immediately unregisters itself and clears caches so iPad drops old controllers. */
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      const regs = await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: "window" });
      clients.forEach((c) => c.navigate(c.url));
      return regs;
    })()
  );
});

self.addEventListener("fetch", () => {
  /* no-op: do not intercept */
});
