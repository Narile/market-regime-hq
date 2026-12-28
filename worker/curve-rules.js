// Shared by the observation service and payload validator. No allocation outputs.
function curveState(ratio) {
  if (!positive(ratio)) return null;
  if (ratio < 0.9) return "CALM_CONTANGO";
  if (ratio < 1) return "NORMAL";
  return ratio < 1.08 ? "MILD_INVERSION" : "PANIC_BACKWARDATION";
}
function curveCross(ratio, lights) {
  if (!positive(ratio) || ![0, 1, 2].includes(lights)) return null;
  if (ratio >= 1 && lights >= 1) return "FAST_CRASH";
  if (ratio < 1 && lights <= 1) return "SLOW_GRIND";
  if (ratio >= 1.08 && lights === 0) return "FULL_CRISIS";
  if (ratio < 0.9 && lights === 2) return "CALM_EXPANSION";
  // The two remaining combinations have no signature in the research rules.
  return null;
}
function curveRatio(a, b) {
  if (!positive(a) || !positive(b)) return null;
  // Divide the decimal prints before converting the result to floating point.
  // E.g. 16.20 / 18.00 would otherwise land just below 0.90.
  const [x, u] = decimal(a),
    [y, v] = decimal(b);
  const r = fraction(x * v, y * u);
  return positive(r) ? r : null;
}
