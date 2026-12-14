/**
 * Per-course Competition config for OU Course Games (demo fork).
 *
 * Live OU Course Mode is untouched under ou_golf_map/.
 * This games app keeps Competition off by default so the demo focuses on
 * Skins / Wolf / Nassau (localStorage). Flip to true if you want the board too.
 */
export const COMPETITION_ENABLED = false;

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
