// Shared by the hosted worker, cached PWA, simulator, and test harness.
const VERSION = spec.version;
const modes = Object.keys(spec.core_governance.execution_modes);
const modeName = (m) => spec.core_governance.execution_modes[m].label;
function modeOf(m) {
  if (["base", "base_me", null, undefined].includes(m)) return "base_me";
  if (["ep", "extra_patient", "extra_patient_me"].includes(m))
    return "extra_patient_me";
  throw Error("Invalid mode");
}
const dates = sessions.map((s) => s[0]);
const indexByDay = new Map(dates.map((d, i) => [d, i]));
const monthEnds = dates.filter(
  (d, i) => dates[i + 1] && d.slice(0, 7) !== dates[i + 1].slice(0, 7),
);
const isME = (day) => monthEnds.includes(day);
const nextME = (d) => monthEnds.find((x) => x > d) || null;
const lastME = (t) =>
  monthEnds.findLast((day) => sessions[indexByDay.get(day)][2] <= t);
const fillTime = (d) => sessions[indexByDay.get(d) + 1]?.[2];
function executionText(d) {
  const pending = d.pending;
  const next =
    sessions[indexByDay.get(pending?.day ?? d.next_decision_date_et) + 1];
  const early = next && next[2] - next[1] === 12600;
  const windowET = early ? "12:45–12:55 PM" : "3:45–3:55 PM";
  const rule =
    "Month-end decisions execute at the next NYSE session’s closing window (T+1 close, " +
    windowET +
    " ET via marketable limit orders).";
  if (!pending) return rule;
  return (
    rule +
    " Confirmed for " +
    iso(pending.at) +
    " · " +
    pending.share +
    "% equity takes effect at " +
    (early ? "1:00" : "4:00") +
    " PM ET."
  );
}
function cycleLabel(date) {
  const year = Number(date.slice(0, 4)),
    next =
      year +
      (3 - (year % 4)) +
      (year % 4 === 3 && Number(date.slice(5, 7)) >= 7 ? 4 : 0);
  return cycle(date).t62 ? "ACTIVE" : "OFF (Arms Jan 1, " + next + ")";
}
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const stamp = (t) => new Date(t * 1000).toISOString();
const easternDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const et = (t) => ({ day: easternDay.format(new Date(t * 1000)) });
function cycle(date) {
  const y = Number(date.slice(0, 4)),
    m = Number(date.slice(5, 7));
  return { t62: Number(y % 4 === 3 && m >= 1 && m <= 6), t18: Number(m === 9) };
}
function ensure(ok, message = "Unable to verify input") {
  if (!ok) throw Error(message);
  return ok;
}
function signed(n, dec = 2) {
  return (n >= 0 ? "+" : "") + n.toFixed(dec);
}
// Preserve the decimal thresholds used by the Python model.
function decimal(n) {
  const [sig, e = "0"] = String(n).split("e"),
    [a, b = ""] = sig.split(".");
  const exp = Number(e) - b.length;
  return [
    BigInt(a + b) * 10n ** BigInt(Math.max(0, exp)),
    10n ** BigInt(Math.max(0, -exp)),
  ];
}
function fraction(n, d) {
  const p = 10n ** 45n;
  return Number(String((n * p) / d) + "e-45");
}
function percentChange(a, b) {
  const [x, u] = decimal(a),
    [y, v] = decimal(b);
  return fraction(100n * (x * v - y * u), y * u);
}
function adjustedSpread(a, b) {
  const [x, u] = decimal(a),
    [y, v] = decimal(b);
  return fraction(100n * x * v - 42n * y * u, 100n * u * v);
}

// Count the opening session as day one. Re-triggers update provenance only.
const T11_HOLD = 63;
const T11_ACTIVE = "ACTIVE (63d)";
const T11_NEUTRALIZED = T11_ACTIVE + " · NEUTRALIZED BY T65";
function t11Signal(s) {
  const valid = (x) => Number.isFinite(x) && x > 0;
  if (!valid(s.move) || !valid(s.moveMA)) return "MOVE MISSING";
  if (!valid(s.vix) || !valid(s.vixMA)) return "VIX MISSING";
  if (s.vix > s.vixMA + 5) {
    if (s.move > s.moveMA + 15) return "DANGER";
    if (s.move < s.moveMA) return T11_ACTIVE;
  }
  return "QUIET";
}
function t11Window(day, start, last) {
  const elapsed = indexByDay.get(day) - indexByDay.get(start);
  if (elapsed >= 0 && elapsed < T11_HOLD) {
    return {
      t11Start: start,
      t11LastTrigger: last >= start && last <= day ? last : start,
      t11SessionsElapsed: elapsed,
      t11SessionsRemaining: T11_HOLD - elapsed,
    };
  }
  return {
    t11Start: null,
    t11LastTrigger: null,
    t11SessionsElapsed: 0,
    t11SessionsRemaining: 0,
  };
}
function t11(s) {
  const valid = (x) => Number.isFinite(x) && x > 0;
  const vix_gap = valid(s.vix) && valid(s.vixMA) ? s.vix - s.vixMA : null;
  const move_gap = valid(s.move) && valid(s.moveMA) ? s.move - s.moveMA : null;
  const signal = t11Signal(s);
  const held = t11Window(s.day, s.t11Start, s.t11LastTrigger);
  const triggered = signal === T11_ACTIVE;
  const start = held.t11Start ?? (triggered ? s.day : null);
  const remaining = held.t11SessionsRemaining || (triggered ? T11_HOLD : 0);
  // A valid, clear close ends a danger override, without resetting the hold.

  let status = signal;
  if (start && (signal === "QUIET" || triggered)) {
    status = s.t65 > 80 ? T11_NEUTRALIZED : T11_ACTIVE;
  }
  return {
    vix_gap,
    move_gap,
    move_status: status,
    t11_start: start,
    t11_days_left: remaining,
    t11Start: start,
    t11LastTrigger: triggered ? s.day : held.t11LastTrigger,
    t11SessionsElapsed: held.t11SessionsElapsed,
    t11SessionsRemaining: remaining,
  };
}
function model(input, mode = "base_me", date = input.day) {
  const s = input,
    ep = modeOf(mode) === "extra_patient_me";
  const trend_diff = percentChange(s.spy, s.sma);
  // Ratio/SMA is the handoff's fixture representation. Production uses only adjusted TR.
  const credit_spread =
    s.ratioInput === true
      ? percentChange(s.credit, s.credit_sma200)
      : adjustedSpread(s.hyg, s.lqd);
  const trend = ep
      ? s.epPassCount != null && s.epPct === (100 * s.epPassCount) / 126
        ? s.epPassCount >= 26
        : s.epPct >= 20
      : s.spy >= s.sma,
    credit = credit_spread > 0;
  const lights = Number(trend) + Number(credit);
  const scoring = spec.tier_2_core_locked_score,
    t = scoring.tiers[lights],
    flags = cycle(date);
  const ctx = scoring.contextual_modulators_max_30,
    cal = ctx.et_calendar,
    rates = ctx.t65_10y_yield_63d_range;
  const calPts = flags.t18
    ? cal.t18_september_pts
    : flags.t62
      ? cal.t62_presidential_yr3_h1_pts
      : cal.neutral_pts;
  const ratePts =
    s.t65 < 60
      ? rates.lt_60_pct_pts
      : s.t65 <= 80
        ? rates["60_to_80_pct_pts"]
        : rates.gt_80_pct_pts;
  const rawCtx = flags.t18 ? 0 : calPts + ratePts;
  const bonus = Math.round((rawCtx * t.span) / 30);
  const radar = t11(s);
  return {
    ...flags,
    score: t.floor + bonus,
    tier: t.name,
    range: t.range,
    floor: t.floor,
    span: t.span,
    bonus,
    rawCtx,
    calPts,
    ratePts,
    projected_share_pct: lights * 50,
    lights,
    trend,
    credit,
    trend_diff,
    credit_spread,
    credit_bps: credit_spread * 100,
    near_tie: Math.min(Math.abs(trend_diff), Math.abs(credit_spread)) <= 0.15,
    t65_gate: lights === 1 && s.t65 > 80,
    ...radar,
    t11_tailwind: radar.move_status === T11_ACTIVE && s.t65 <= 80,
  };
}
function simulation(v, real) {
  ensure(v && typeof v === "object" && !Array.isArray(v));
  const mode = modeOf(v.mode),
    day = v.date ?? v.day ?? real.day;
  ensure(
    typeof day === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      iso(Date.parse(day) / 1000) === day,
  );
  const ratioInput = "credit" in v || "credit_sma200" in v;
  const s = {
    ...real,
    day,
    ratioInput,
    ...t11Window(day, real.t11Start, real.t11LastTrigger),
    spy: v.spy,
    sma: v.spy_sma200 ?? v.sma,
    t65: v.t65_pct ?? v.t65,
  };
  for (const key of [
    "epPct",
    "vix",
    "vixMA",
    "move",
    "moveMA",
    "hyg",
    "lqd",
    "credit",
    "credit_sma200",
  ])
    if (key in v) s[key] = v[key];
  for (const key of [
    "spy",
    "sma",
    ...(ratioInput ? ["credit", "credit_sma200"] : []),
  ])
    ensure(Number.isFinite(s[key]) && s[key] > 0 && s[key] < 1e8);
  for (const key of ["epPct", "t65"])
    ensure(Number.isFinite(s[key]) && s[key] >= 0 && s[key] <= 100);
  for (const key of ["hyg", "lqd"])
    ensure(Number.isFinite(s[key]) && s[key] >= -100 && s[key] <= 1e4);
  for (const key of ["vix", "move", "vixMA", "moveMA"])
    ensure(
      s[key] == null ||
        (Number.isFinite(s[key]) && s[key] > 0 && s[key] <= 1e5),
    );
  return { inputs: s, result: model(s, mode, day), mode };
}
function clockHealth(reading, now, calendar) {
  const closeIndex = sessions.findLastIndex((s) => s[2] <= now);
  const i = indexByDay.get(reading.lastLocked);
  const missed = Number.isInteger(i) ? Math.max(0, closeIndex - i) : 1;
  const expired = now >= sessions.at(-1)[2];
  const issues = (reading.issues || []).filter(
    (x) => !/^\^?MOVE MISSING/.test(x),
  );
  if (expired) issues.push("NYSE calendar needs renewal");
  const decisionMissing =
    !calendar ||
    (lastME(now) > calendar.decision_date_et &&
      lastME(now) !== calendar.pending?.day);
  const stale = expired || missed > 0 || issues.length > 0 || decisionMissing;
  return {
    missed,
    stale,
    issues,
    withdraw:
      (decisionMissing && missed > 1) ||
      expired ||
      !Number.isFinite(calendar?.share_in_force_pct),
    expires_at: sessions[i + 1]?.[2] ?? 0,
  };
}
function activeDecision(cal, now) {
  if (
    cal?.pending &&
    isME(cal.pending.day) &&
    cal.pending.at === fillTime(cal.pending.day) &&
    now >= cal.pending.at
  )
    return {
      share_in_force_pct: cal.pending.share,
      decision_date_et: cal.pending.day,
      next_decision_date_et: nextME(cal.pending.day),
    };
  return cal;
}
function viewOf(bundle, mode, now, sim = null) {
  const decision =
    bundle.suspended || sim?.stale || bundle.hold
      ? bundle.decisions[mode]
      : activeDecision(bundle.decisions[mode], now);
  const health = clockHealth(bundle, now, decision);
  if (sim?.stale) {
    health.missed = 1;
    health.withdraw = false;
    health.stale = true;
    health.locksSuspended = true;
  }
  const inputs = sim?.inputs || bundle.inputs;
  const date = sim ? inputs.day : et(now).day;
  const result = model(inputs, mode, date);
  const warnings = [];
  if (bundle.hold) {
    health.stale = true;
  }
  if (bundle.suspended) {
    health.stale = true;
    health.withdraw = false;
  }
  health.locksSuspended = health.stale;
  if (health.stale)
    warnings.push(
      "STALE — NEW LOCKS SUSPENDED · " +
        health.missed +
        " missed " +
        (health.missed === 1 ? "close" : "closes") +
        (health.issues.length ? " · " + health.issues.join(" · ") : ""),
    );
  if (bundle.hold && !warnings.some((x) => x.includes(bundle.hold.message)))
    warnings.push(bundle.hold.message);
  if (sim) warnings.push("SIMULATOR — INVENTED INPUTS");
  if (
    result.move_status === "MOVE MISSING" &&
    !warnings.some((w) => w.includes("MOVE MISSING"))
  )
    warnings.push("MOVE MISSING");
  if (result.move_status === "VIX MISSING") warnings.push("VIX MISSING");
  if (bundle.offline) warnings.push("OFFLINE · Cached reading");
  if (result.near_tie && isME(inputs.day))
    warnings.push("NEAR-TIE · VERIFY QUOTE");
  return { mode, inputs, date, result, decision, health, warnings };
}
function summary(v) {
  const { decision: d, inputs: s, result: r, mode, health: h, warnings } = v;
  return [
    ...warnings,
    "Reading date " + s.day + " ET · " + modeName(mode) + " · v" + VERSION,
    "Share in Force · " +
      (h.withdraw
        ? "WITHDRAWN"
        : d.share_in_force_pct +
          "% Equity / " +
          (100 - d.share_in_force_pct) +
          "% FDRXX (Fidelity Government Cash Reserves)"),
    "Decided " +
      (d?.decision_date_et || "unavailable") +
      " · Next decision " +
      (d?.next_decision_date_et || "pending"),
    ...(mode === "extra_patient_me"
      ? ["Parallel tracking only. Base governs live execution."]
      : []),
    ...(h.stale ? [] : [executionText(d)]),
    "Projected, not in force · " +
      r.lights +
      " of 2 lights on · " +
      r.projected_share_pct +
      "% Equity",
    "Credit · " +
      signed(r.credit_bps, 2) +
      " bps (" +
      signed(r.credit_spread, 4) +
      "%)",
    "Secondary score · " + r.score + "/100 · " + r.tier + " · Not a % of stock",
  ].join("\n");
}
function watch(s) {
  const a = model(s),
    b = model(s, "extra_patient_me");
  return {
    T65: a.t65_gate ? "ACTIVE" : "CLEAR",
    "T65 · Extra-Patient": b.t65_gate ? "ACTIVE" : "CLEAR",
    September: a.t18 ? "FLOOR" : "OFF",
    T62: a.t62 ? "ON" : "OFF",
    T11: a.move_status,
    Base: a.trend ? "PASS" : "FAIL",
    "Extra-Patient": b.trend ? "PASS" : "FAIL",
    Credit: a.credit ? "PASS" : "FAIL",
  };
}
function changes(old, s) {
  const a = watch(old),
    b = watch(s),
    m = model(s);
  const desc = {
    T65: s.t65.toFixed(2) + "% of 63-day range",
    "T65 · Extra-Patient": s.t65.toFixed(2) + "% of 63-day range",
    September: "September floor",
    T62: "Year 3 Jan–Jun",
    Base: signed(m.trend_diff) + "% vs 200d SMA",
    "Extra-Patient": s.epPct.toFixed(2) + "% of sessions",
    Credit: signed(m.credit_bps) + " bps",
    T11:
      m.move_gap == null || m.vix_gap == null
        ? m.move_status
        : "756d gaps · VIX " +
          signed(m.vix_gap) +
          " · MOVE " +
          signed(m.move_gap) +
          " · informational only",
  };
  return Object.keys(a)
    .filter((k) => a[k] !== b[k])
    .map((signal) => ({
      signal,
      before: a[signal],
      after: b[signal],
      reading: desc[signal],
    }));
}
