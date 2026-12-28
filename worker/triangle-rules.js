// Describes joint movement only. Return evidence is reported separately.
function triangleState(bonds, gold) {
  if (bonds < -0.15 && gold < -0.15) return "BOTH_INVERSE";
  if (bonds < -0.15) return "BOND_INVERSE";
  if (gold < -0.15) return "GOLD_INVERSE";
  return Math.min(bonds, gold) < 0.15 ? "WEAK_LINK" : "CO_MOVE";
}
