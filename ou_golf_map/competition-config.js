/**
 * Per-course Competition config.
 *
 * Kill switch — flip to false to disable Competition for this club:
 *   COMPETITION_ENABLED = false
 *
 * When false:
 *   - Join banner / board UI stay hidden
 *   - ?compete=1 and ?board=1 / /board no-op on the client
 *   - /api/compete/* and /ws/compete return 404 (no Durable Object / WS work)
 *
 * OU Golf & Learning Center default: Competition ON.
 * Leaderboards are tee-flight first (COMPETITION_TEES); Open/Women/Senior is secondary.
 */
export const COMPETITION_ENABLED = true;

/** Tee sets used as Competition flights (must match the player tee picker / card.json). */
export const COMPETITION_TEES = [
  { id: "black", label: "Black" },
  { id: "gold", label: "Gold" },
  { id: "bear", label: "Bear" },
  { id: "white", label: "White" },
  { id: "cub", label: "Cub" },
  { id: "silver", label: "Silver" },
];

if (typeof globalThis !== "undefined") {
  globalThis.OU_COMPETITION_ENABLED = COMPETITION_ENABLED === true;
  globalThis.OU_COMPETITION_TEES = COMPETITION_TEES;
}
