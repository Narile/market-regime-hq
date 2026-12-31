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
  // Assess each leg against its own level, observation clock and 756-print
  // mean. A valid leg can be inspected even when the joint rule is on hold.
  for (const name of ["VIX","MOVE"]) {
    const key = name.toLowerCase();
    if (faults.includes(name)) continue;
    const gap = i[key] - i[key+"MA"];
    const at = b.diagnostics?.observedAt?.["^"+name];
    if ((at && instant(at) > instant(b.as_of)) ||
        [b.result,...Object.values(b.daily.results)].some(r =>
          !Number.isFinite(r?.[key+"_gap"]) || Math.abs(r[key+"_gap"]-gap)>1e-8))
      faults.push(name);
  }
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
// Secondary count checks never participate in the two Base gates.
function comparisonCheck(primary, secondary) {
  const valid = p => Number.isInteger(p?.epPassCount) && p.epPassCount >= 0 &&
    p.epPassCount <= 126 && p.epPct === (100 * p.epPassCount) / 126;
  if (!valid(primary) || !valid(secondary)) return "unavailable";
  return (primary.epPassCount >= 26) === (secondary.epPassCount >= 26)
    ? "verified" : "discrepancy";
}
function comparisonEvidenceStatus(primary, proof) {
  if(proof.policy==="tiingo_primary_15_v1")return comparisonCheck(primary,proof.tiingo?.SPY);
  const yahoo = proof.yahoo?.SPY;
  if (!yahoo || yahoo.epPassCount !== primary.epPassCount ||
      yahoo.epPct !== primary.epPct) return "unavailable";
  return comparisonCheck(primary, proof.tiingo?.SPY);
}
function comparisonHealth(b, eod) {
  const flags = [b.diagnostics.cross_check?.comparison_status];
  const proof = b.diagnostics.near_tie_quotes;
  if (proof) flags.push(comparisonEvidenceStatus(b.inputs, proof));
  if (eod?.day === b.day && b.locked && eod.tiingoPrints) {
    const print = eod.tiingoPrints.SPY;
    flags.push(print?.day === b.day && print.source === "Tiingo EOD"
      ? comparisonCheck(b.inputs, print) : "unavailable");
  }
  return ["discrepancy", "unavailable", "verified"].find(v => flags.includes(v)) || "not checked";
}
function displayBundle(b, eod) {
  const assessment = assessments.get(b);
  if (!assessment) return b;
  const comparison = comparisonHealth(b, eod);
  const q = {...assessment, comparison,
    shadow: assessment.shadow || ["discrepancy", "unavailable"].includes(comparison)};
  const inputs = { ...b.inputs },
    results = {};
  if (q.rate) inputs.y10 = inputs.t65 = null;
  if (q.faults.includes("VIX")) inputs.vix = inputs.vixMA = null;
  if (q.faults.includes("MOVE")) inputs.move = inputs.moveMA = null;
  for (const m of modes) {
    const r = { ...b.daily.results[m] };
    if (q.scores.has(m)) r.score = null;
    if (q.rate) r.ratePts = r.t65_gate = r.t11_tailwind = null;
    if (q.vol)
      Object.assign(r, {
        move_status: q.faults.includes("MOVE") ? "MOVE MISSING" : "VIX MISSING",
        move_gap: q.faults.includes("MOVE") ? null : r.move_gap,
        vix_gap: q.faults.includes("VIX") ? null : r.vix_gap,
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

// Only a proved absence of a Yahoo repeat bar can use the earlier receipt.
// Validate both datasets independently. Never promote the later incomplete
// check, mix dates, authorize a decision or accept an unconfirmed dividend.
function validateEarlierClose(q, day, now, snapshot) {
  const first = validateComparison(q.earlier_check, day, now);
  const reason = "ETF recheck evidence";
  check(first.slot === 1 && first.state === "verified" && !isME(day) &&
    q.day === day && q.state === "single" && q.slot === 2 &&
    instant(q.checked_at) > instant(first.checked_at) && instant(q.checked_at) <= now + 60 &&
    !q.pending.length && !q.divergent.length && !q.quarantine &&
    q.checks.length === twelve.length && q.missing.length > 0 &&
    new Set(q.missing).size === q.missing.length && q.missing.every(k => twelve.includes(k)), reason);
  for (const symbol of twelve) {
    const r = q.checks.find(x => x.symbol === symbol);
    check(r?.day === day && r.yahooSource === "Yahoo Finance" &&
      r.tiingoSource === "Tiingo EOD" && r.tiingoDate === day && r.status === 200 &&
      r.divergent === false && Array.isArray(r.pending) && !r.pending.length &&
      (q.missing.includes(symbol) ? r.yahooDate === null && r.bps === null :
        sameSession(r, day) && r.bps <= (coreSymbols.includes(symbol) ? 10 : 25)), symbol+" ETF source or session");
  }
  check(snapshot && !snapshot.hold && (snapshot.locked ? snapshot.day === day :
    snapshot.lastLocked === day && snapshot.day === dates[indexByDay.get(day)+1]), reason);
  for (const symbol of coreSymbols) {
    const t = q.tiingoPrints[symbol], old = first.tiingoPrints[symbol];
    check(t.symbol === symbol && t.day === day && t.source === "Tiingo EOD" &&
      t.observed_at === q.checked_at && positive(t.adjClose) && positive(t.close) &&
      t.bar_at.slice(0,10) === day && instant(t.bar_at) <= instant(t.observed_at) &&
      old.symbol === symbol && old.day === day && old.source === t.source &&
      old.observed_at === first.checked_at &&
      ["bar_at","adjClose","close",...(symbol === "SPY" ?
        ["sma","spy","epPassCount","epPct"] : ["start","start_adj","end_adj","return_pct"])]
        .every(k => old[k] === t[k] && t[k] != null), reason);
    if (snapshot.locked) {
      const y = snapshot.diagnostics.yahoo_prints[symbol];
      check(y.symbol === symbol && y.day === day && y.source === "Yahoo Finance" &&
        y.observed_at === snapshot.as_of && instant(y.observed_at) <= instant(first.checked_at) &&
        positive(y.adjClose) && positive(y.close) &&
        Math.abs(percentChange(y.adjClose,t.adjClose))*100 <= 10, reason);
    }
  }
  // The original single-feed status and its exceptions remain intact.
  return q;
}
