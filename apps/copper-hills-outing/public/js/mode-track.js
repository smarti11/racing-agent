/**
 * One-shot mode-open beacon → POST /api/track (Workers Analytics Engine).
 * Counts outing opens once per browser tab session.
 */
(function trackCopperHillsOutingOpen() {
  try {
    var params = new URLSearchParams(location.search || "");
    var eventCode = String(params.get("event") || "").trim().toUpperCase();
    var key = "myloop_mode_open_v1_outing_" + (eventCode || "none");
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");

    var payload = JSON.stringify({
      mode: "outing",
      source: "app",
      detail: eventCode || "",
      event: eventCode || "",
    });
    var blob = new Blob([payload], { type: "application/json" });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/track", blob);
    } else {
      fetch("/api/track", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(function () {});
    }
  } catch (e) {
    /* ignore */
  }
})();
