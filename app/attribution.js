// Classify by decision date, never by implementation date or time of viewing.
function decisionEra(day) {
  if (!day) return "";
  if (day < "2026-12-01") return "Reconstructed Backtest";
  if (day < "2027-01-01") return "December 2026 · Model handoff";
  return "Prospective Model-Only Ledger (Jan 2027+)";
}
