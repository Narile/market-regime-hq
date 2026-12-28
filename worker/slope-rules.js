// Both rules operate on percentage points, including exact equality at zero.
function slopeQuadrant(dc, dr) {
  if (dc >= 0) return dr <= 0 ? "BULL_STEEPENER" : "BEAR_STEEPENER";
  return dr <= 0 ? "BULL_FLATTENER" : "BEAR_FLATTENER";
}
function slopeShape(two, three) {
  return two < 0 || three < 0 ? "INVERTED" : "POSITIVE (UN-INVERTED)";
}
function slopeChange(level, base) {
  // FRED publishes hundredths and ^TNX thousandths of a percentage point.
  return (Math.round(level * 1000) - Math.round(base * 1000)) / 1000;
}
