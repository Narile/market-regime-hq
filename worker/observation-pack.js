// Only these derived numbers, dates (session offsets), and fixed enums may
// enter the replay. Indexed identically for bootstrap and subsequent closes.
const scaledClose = (v, k = 1e4) =>
  Number.isFinite(v) ? Math.round(v * k) : null;
function packedGrowth(quad, m, mixed) {
  if (
    !/^Q[1-4]$/.test(quad) ||
    !Number.isFinite(m?.xli_xlu_63d_pct) ||
    !Number.isFinite(m.uup_dist_ma126_pct)
  )
    return null;
  return [
    +quad.slice(1),
    scaledClose(m.xli_xlu_63d_pct),
    scaledClose(m.uup_dist_ma126_pct),
    +mixed,
  ];
}
function packedTriangle(bonds, gold, pair, d, tiingo) {
  if (
    !d ||
    ![bonds, gold, pair].every((n) => Number.isFinite(n) && Math.abs(n) <= 1)
  )
    return null;
  const asset = (a) => [
    scaledClose(a.beta),
    scaledClose(a.worst_mean_pct),
    a.cash_wins,
  ];
  return [
    scaledClose(bonds),
    scaledClose(gold),
    scaledClose(pair),
    d.down_sessions,
    d.matched_months,
    d.down_months,
    ...asset(d.IEF),
    ...asset(d.GLD),
    +tiingo,
    triangleState(bonds, gold),
    bonds < -0.15 ? 0 : gold < 0.15 ? 1 : 2,
  ];
}
function packedCurve(spot, term, sources) {
  const x = scaledClose(spot, 100),
    y = scaledClose(term, 100);
  if (!(x > 0 && y > 0)) return null;
  return sources
    ? [x, y, sources.vix_close === "FRED VIXCLS" ? 2 : +(sources.vix_close === "Cboe"), +(sources.vix3m_close === "Cboe")]
    : [x, y];
}
function packedSlope(s) {
  const n = indexByDay.get(s.as_of);
  const delays = [s.T10Y2Y, s.T10Y3M, s.TNX].map(
    (p) => n - indexByDay.get(p.date),
  );
  if (
    !delays.every((x) => x >= 0 && x <= 3) ||
    !positive(s.TNX.value) ||
    ![s.T10Y2Y.value, s.T10Y3M.value, s.dc, s.dr].every(Number.isFinite)
  )
    return null;
  return [
    scaledClose(s.T10Y2Y.value, 100),
    scaledClose(s.T10Y3M.value, 100),
    scaledClose(s.TNX.value, 1000),
    ...delays,
    scaledClose(s.dc, 100),
    scaledClose(s.dr, 1000),
  ];
}
function packObservations(day, [a, b, c, d]) {
  const valid = (g) =>
    g?.status === "ok" && !g.stale && (g.as_of_live ?? g.as_of) === day;
  const growth = a?.growth_dollar_quad,
    triangle = b?.corr_triangle,
    curve = c?.vix_curve_radar,
    slope = d?.yield_curve;
  const m = triangle?.metrics;
  return {
    growth: valid(growth)
      ? packedGrowth(
          growth.live_quad,
          growth.metrics,
          a.verification?.dollar === "Tiingo",
        )
      : null,
    triangle: valid(triangle)
      ? packedTriangle(
          m?.corr_spy_ief_63d,
          m?.corr_spy_gld_63d,
          m?.corr_ief_gld_63d,
          triangle.downside,
          b.verification?.source === "Tiingo",
        )
      : null,
    curve: valid(curve)
      ? packedCurve(
          curve.metrics?.vix_close,
          curve.metrics?.vix3m_close,
          c.sources,
        )
      : null,
    slope: valid(slope) ? packedSlope(slope) : null,
  };
}
