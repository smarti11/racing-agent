/**
 * Copper Hills Competition kill switch.
 * COMPETITION_ENABLED = false → hide Join/board, no-op deep links, 404 compete APIs.
 * Default true (OU pattern). Optional Wrangler: [vars] COMPETITION_ENABLED = "false".
 */
(function (root) {
  var ENABLED = true;
  var TEES = [
    { id: "copper", label: "Copper" },
    { id: "blue", label: "Blue" },
    { id: "white", label: "White" },
    { id: "green", label: "Green" },
    { id: "yellow", label: "Yellow" },
  ];
  root.OU_COMPETITION_ENABLED = ENABLED === true;
  root.OU_COMPETITION_TEES = TEES;
  root.CH_COMPETITION_ENABLED = ENABLED === true;
  // ESM named exports when loaded as module (optional)
  if (typeof module === "object" && module.exports) {
    module.exports = { COMPETITION_ENABLED: ENABLED, COMPETITION_TEES: TEES };
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
