/**
 * Per-course Competition kill switch.
 *
 * Flip this one value to disable Competition for a club that does not want it:
 *   COMPETITION_ENABLED = false
 *
 * When false:
 *   - Join banner / board UI stay hidden
 *   - ?compete=1 and ?board=1 / /board no-op on the client
 *   - /api/compete/* and /ws/compete return 404 (no Durable Object / WS work)
 *
 * OU Golf & Learning Center default: true (feature on).
 */
export const COMPETITION_ENABLED = true;

if (typeof globalThis !== "undefined") {
  globalThis.OU_COMPETITION_ENABLED = COMPETITION_ENABLED === true;
}
