// Shared by the live page, the read-only audit and the server. Keep assessment
// separate from the wire object. Never write repaired values into the cache.
const assessments = new WeakMap();
const scoreKeys = [
  "score",
  "bonus",
  "floor",
  "range",
  "tier",
  "span",
  "calPts",
  "ratePts",
  "rawCtx",
  "t18",
  "t62",
  "t65_gate",
];
const volKeys = [
  "vix_gap",
  "move_gap",
  "move_status",
  "t11_start",
  "t11_days_left",
  "t11Start",
  "t11LastTrigger",
  "t11SessionsElapsed",
  "t11SessionsRemaining",
  "t11_tailwind",
];
const versionMessage =
  "App updated on server — reload this page to view the latest verified reading";
const gapIssue = (x) =>
  /^(?:\^?(?:MOVE|VIX|TNX)|10Y|C06|XL[BEFIKPUVY])\b/i.test(x);
function assessReading(b, now, previous = null) {
  check(
    b?.version === VERSION &&
      b.engineVersion === spec.engineVersion &&
      b.releaseVersion === spec.releaseVersion,
    versionMessage,
  );
  const i = b.inputs;
  check(
    i && b.daily?.results && b.result && Array.isArray(b.staleSeries),
    "missing daily reading",
  );
  const faults = sideFaults(i, b.diagnostics, b.staleSeries);
  const scope = {
    faults,
    rate: faults.includes("10Y"),
    vol: faults.some((k) => k === "MOVE" || k === "VIX"),
    shadow: false,
    scores: new Set(),
    omit: new Set(),
  };
  // Independent checks against the raw observations, including the historical
  // inputs backing the active and pending decisions. Never substitute today's
  // preview for the allocation authorized at a prior month-end.
  check(positive(i.spy), "SPY close");
  check(positive(i.sma), "SPY 200-day average");
  check(
    Number.isFinite(i.hyg) && Number.isFinite(i.lqd),
    "adjusted HYG/LQD returns",
  );
  const countOK =
    Number.isInteger(i.epPassCount) &&
    i.epPassCount >= 0 &&
    i.epPassCount <= 126 &&
    Number.isFinite(i.epPct) &&
    Math.abs(i.epPct - (i.epPassCount * 100) / 126) < 1e-9;
  const spread = adjustedSpread(i.hyg, i.lqd),
    gap = percentChange(i.spy, i.sma);
  const exact = (n, v) => Number.isFinite(n) && Math.abs(n - v) < 1e-8;
  for (const m of modes) {
    const ep = m === "extra_patient_me";
    const records = [b.daily.results[m], ...(b.mode === m ? [b.result] : [])];
    const trend = ep ? i.epPassCount >= 26 : i.spy >= i.sma;
    const lights = Number(trend) + Number(spread > 0);
    const valid =
      (!ep || countOK) &&
      records.every(
        (r) =>
          r &&
          r.trend === trend &&
          r.credit === spread > 0 &&
          r.lights === lights &&
          r.projected_share_pct === 50 * lights &&
          exact(r.credit_spread, spread) &&
          exact(r.credit_bps, spread * 100) &&
          exact(r.trend_diff, gap),
      ) &&
      b.projections?.[m] === 50 * lights &&
      b.daily.watch?.[ep ? "Extra-Patient" : "Base"] ===
        (trend ? "PASS" : "FAIL");
    if (!valid && ep && b.mode !== m) scope.shadow = true;
    else
      check(
        valid,
        m + " · trend, credit or projected target contradicts prices",
      );
    const evidence = b.allocations?.[m]?.evidence;
    for (const name of ["active", "pending"]) {
      const e = evidence?.[name];
      if (!e || e.provenance !== "locked_core") continue;
      if (name === "active")
        check(shareValid(e.priorEquityPct), "prior equity target");
      const trendOK = ep ? e.epPassCount >= 26 : e.spy >= e.sma;
      const aligned =
        [e.spy, e.sma, e.hyg, e.lqd].every(Number.isFinite) &&
        e.targetEquityPct ===
          50 * (Number(trendOK) + Number(adjustedSpread(e.hyg, e.lqd) > 0));
      if (!aligned && ep && b.mode !== m) scope.shadow = true;
      else check(aligned, m + " " + name + " decision contradicts inputs");
    }
    if (ep && scope.shadow) continue;
    const expected = model(i, m, b.daily.calendarDate, b.daily.radar || {});
    if (
      records.some((r) =>
        scoreKeys.some(
          (k) => JSON.stringify(r[k]) !== JSON.stringify(expected[k]),
        ),
      ) ||
      (b.mode === m && b.score_secondary !== expected.score)
    )
      scope.scores.add(m);
  }
  if (scope.scores.has(b.mode)) for (const k of scoreKeys) scope.omit.add(k);
  if (scope.rate) for (const m of modes) scope.scores.add(m);
  if (scope.vol) for (const k of volKeys) scope.omit.add(k);
  validateSnapshot(b, now, previous, scope);
  if (scope.shadow) check(b.mode === "base_me", "comparison validation");
  assessments.set(b, scope);
  return b;
}
function displayBundle(b) {
  const q = assessments.get(b);
  if (!q) return b;
  const inputs = { ...b.inputs },
    results = {};
  if (q.rate) inputs.y10 = inputs.t65 = null;
  if (q.vol) inputs.vix = inputs.move = inputs.vixMA = inputs.moveMA = null;
  for (const m of modes) {
    const r = { ...b.daily.results[m] };
    if (q.scores.has(m)) r.score = null;
    if (q.rate) r.ratePts = r.t65_gate = r.t11_tailwind = null;
    if (q.vol)
      Object.assign(r, {
        move_status: "MOVE MISSING",
        move_gap: null,
        vix_gap: null,
        t11_tailwind: null,
      });
    results[m] = r;
  }
  const issues = b.issues.filter((x) => !gapIssue(x));
  const live = {
    ...b,
    inputs,
    issues,
    staleSeries: b.staleSeries.filter((x) => coreSymbols.includes(x.ticker)),
    daily: {
      ...b.daily,
      results,
      nearTies: {
        base_me: Math.abs(results.base_me.trend_diff) <= 0.15,
        extra_patient_me: [25, 26].includes(inputs.epPassCount),
        credit: Math.abs(results.base_me.credit_spread) <= 0.15,
      },
    },
    quality: q,
  };
  return live;
}

// Keep the original audit record intact. Only these channels can publish.
const alertSignals = ["T65", "T11", "September", "Base", "Credit"];
function visibleWatch(daily) {
  const r = daily.results.base_me;
  return Object.fromEntries(
    alertSignals.map((k) => {
      let value = daily.watch[k];
      if (k === "T11") {
        value = r.move_status.includes("MISSING")
          ? "Unavailable"
          : value.replace("(63d)", "· " + r.t11SessionsRemaining + "d");
      }
      if (k === "T65" && r.t65_gate == null) value = "Unavailable";
      return [k, value];
    }),
  );
}
