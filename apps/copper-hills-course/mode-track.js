/**
 * One-shot mode-open beacon → POST /api/track (Workers Analytics Engine).
 * Counts course vs compete opens once per browser tab session.
 */
(function trackCopperHillsModeOpen() {
  try {
    var params = new URLSearchParams(location.search || "");
    var path = location.pathname || "/";
    var mode = "course";
    if (
      params.get("compete") === "1" ||
      params.get("board") === "1" ||
      path === "/board" ||
      path.indexOf("/board/") === 0
    ) {
      mode = "compete";
    }
    var key = "myloop_mode_open_v1_" + mode;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");

    var payload = JSON.stringify({
      mode: mode,
      source: "app",
      detail: mode === "compete" ? "compete" : "course",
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
