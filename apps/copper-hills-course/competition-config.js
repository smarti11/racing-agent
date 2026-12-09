/**
 * Copper Hills Competition kill switch.
 * COMPETITION_ENABLED = false → hide Join/board, no-op deep links, 404 compete APIs.
 * Default true. Optional Wrangler: [vars] COMPETITION_ENABLED = "false".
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
  root.CH_COMPETITION_ENABLED = ENABLED === true;
  root.CH_COMPETITION_TEES = TEES;
  if (typeof module === "object" && module.exports) {
    module.exports = { COMPETITION_ENABLED: ENABLED, COMPETITION_TEES: TEES };
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
