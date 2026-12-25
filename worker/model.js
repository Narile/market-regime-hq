// Super-Composite v4.3. Port of the handoff scorer for the production web app.
const defaults = {
  y10: 5.02,
  arming: true,
  vmDays: 10,
  vix: 14.82,
  vix3m: 18.71,
  rv20: 21.1,
  rv40: 26.9,
  vtExp: 37.1,
  cooldown: 0,
  sec: 3,
  rspSpyRoc: 7.53,
  t: 4,
};
function checked(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const s = { ...defaults, ...v };
  const fields = {
    mode: ["base", "extra_patient"],
    vm: ["ACTIVE", "DANGER", "IDLE"],
    vt: ["ARMED", "IDLE", "FIRED"],
    arming: [true, false],
  };
  const ranges = {
    epPct: [0, 100],
    t65: [0, 100],
    t63: [0, 100],
    t18: [0, 1, 1],
    t62: [0, 1, 1],
    t: [0, 23, 1],
    cooldown: [0, 63, 1],
    vmDays: [0, 63, 1],
    sec: [0, 9, 1],
    y10: [-1000, 1000],
  };
  for (const k of ["hyg", "lqd", "t02", "rspSpyRoc"]) ranges[k] = [-100, 1e4];
  for (const k of ["spy", "sma", "vix", "vix3m"]) ranges[k] = [0.000001, 1e9];
  for (const k of ["rv20", "rv40", "vtExp"]) ranges[k] = [0, 1e9];
  for (const [k, options] of Object.entries(fields))
    if (!options.includes(s[k])) return null;
  for (const [k, [lo, hi, int]] of Object.entries(ranges))
    if (
      !Number.isFinite(s[k]) ||
      s[k] < lo ||
      s[k] > hi ||
      (int && !Number.isInteger(s[k]))
    )
      return null;
  return Object.keys(s).length ===
    Object.keys(fields).length + Object.keys(ranges).length
    ? s
    : null;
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
function model(s) {
  const ep = s.mode === "extra_patient",
    diff = percentChange(s.spy, s.sma);
  const trend = ep ? s.epPct >= 20 : s.spy >= s.sma,
    partial = ep ? s.epPct >= 12 : diff >= -1.5;
  const credit = adjustedSpread(s.hyg, s.lqd),
    count = Number(trend) + Number(credit > 0);
  const rates = s.t65 > 80,
    sep = !!s.t18,
    veto = sep,
    blocked = (rates || sep) && s.vm === "ACTIVE",
    danger = s.vm === "DANGER";
  const ratio = s.vix / s.vix3m,
    healed = ratio < 0.98 && s.vix < 25,
    dip = healed && (s.vm === "ACTIVE" || s.vt === "FIRED");
  const points = {
    spy_trend: trend ? 35 : partial ? 15 : 0,
    credit_tr: credit > 0 ? 35 : credit >= -0.75 ? 15 : 0,
    vix_move_t11: blocked ? 2 : { ACTIVE: 5, IDLE: 2, DANGER: 0 }[s.vm],
    rates_10y_t65: rates ? 0 : s.t65 >= 60 ? 5 : 10,
    cycle_cal_t62_t18: sep ? 0 : s.t62 ? 15 : 10,
  };
  const raw = Object.values(points).reduce((a, b) => a + b),
    score = veto || danger ? Math.min(34, raw) : raw;
  const stance = veto
    ? "Defensive — September Calendar Caution"
    : danger
      ? "Defensive — VIX/MOVE Danger"
      : rates && count === 1
        ? "Transitional — 1/2 Core + Rate Headwind"
        : [
            "Defensive — Trend & Credit 0/2",
            "Constructive — Near Full Risk-On",
            "Full Risk-On — All Engines Aligned",
          ][count];
  const t02 =
    s.t02 >= 16
      ? s.cooldown
        ? "COOLDOWN"
        : "FIRED"
      : s.t02 >= 10
        ? "BUILDING"
        : "IDLE";
  const states = {
    CORE_TREND: trend ? "PASS" : "FAIL",
    CORE_CREDIT: credit > 0 ? "PASS" : credit >= -0.75 ? "TIGHTENING" : "FAIL",
    T65: rates ? "STRESS_WARNING" : s.t65 >= 60 ? "WATCH" : "CLEAR",
    T18: sep ? "CAUTION" : "OFF",
    T11: blocked ? "HEADWIND" : s.vm,
    T62: sep ? "OFF" : s.t62 ? "ON" : s.arming ? "ARMING H1" : "OFF",
    T63: s.t63 < 5 ? "CARRY" : "NORMAL VOL",
    T74: s.vt,
    T02: t02,
    curve: ratio >= 1 ? "BACKWARDATION" : "CONTANGO",
    rvol: s.rv20 >= 28 ? "STRESS" : s.rv20 >= 22 ? "ELEVATED" : "NORMAL",
    breadth: s.sec >= 6 ? "STRONG" : s.sec >= 2 ? "RECOVERING" : "WASHOUT",
  };
  const lines = [],
    y = s.t65.toFixed(1);
  if (sep)
    lines.push(
      "September Calendar Caution: The score is capped at 34. The macro overlay moves to cash.",
    );
  lines.push(
    rates
      ? "10Y Rate-Stress Warning: ^TNX is at " +
          y +
          "% of its range. Rates alone do not force cash."
      : (s.t65 >= 60 ? "Rate Watch" : "Rates Clear") +
          ": ^TNX is at " +
          y +
          "% of its 63-session range.",
  );
  if (danger)
    lines.push(
      "Systemic Danger: VIX and MOVE both reached their elevated thresholds. The score is capped at 34.",
    );
  else if (s.vm === "ACTIVE")
    lines.push(
      blocked
        ? "VIX/MOVE Headwind: The active signal contributes two points under rate stress or in September."
        : "VIX/MOVE Active: The 63-session divergence signal contributes five points.",
    );
  else lines.push("Cross-Asset Vol Neutral: No active VIX/MOVE divergence.");
  if (s.t62 && !sep)
    lines.push("Year 3 H1: The cycle tailwind ends at midnight ET on July 1.");
  const label = ep
      ? "Extra-Patient (" + s.epPct.toFixed(1) + "%)"
      : "SPY (" + signed(diff) + "%)",
    bond = "Credit (" + signed(credit) + "%)";
  if (count === 2)
    lines.push(
      "Trend & Credit Aligned (2/2): Both " +
        label +
        " and " +
        bond +
        " confirm Risk-On.",
    );
  else if (count === 1)
    lines.push(
      "Trend & Credit Split (1/2): " +
        (trend ? bond : label) +
        " is the last holdout ahead of " +
        (ep ? "the biweekly close" : "T-" + s.t + " month-end close") +
        ".",
    );
  else
    lines.push(
      "Trend & Credit Defensive (0/2): Primary trend and credit both favor cash.",
    );
  if (t02 === "FIRED" || s.vt === "FIRED")
    lines.push(
      (t02 === "FIRED"
        ? s.vt === "FIRED"
          ? "T02 Thrust & T74 Washout Both Fired"
          : "T02 Thrust Fired"
        : "T74 Vol-Target Washout Fired") +
        ": Confirm with Core Trend. Rebounds can occur during bear markets.",
    );
  const n = (s.epPct * 126) / 100;
  return {
    near_tie:
      ([0, 1].includes(s.t) || (ep && [10, 11].includes(s.t))) &&
      Math.min(Math.abs(diff), Math.abs(credit)) <= 0.15,
    score,
    raw_score: raw,
    points,
    color: score >= 65 ? "#10B981" : score >= 35 ? "#F59E0B" : "#EF4444",
    states,
    stance,
    core_count: count,
    macro_veto: sep,
    sep_cap: sep,
    t65_stress_warning: rates,
    score_capped: sep || danger,
    breakdown: {
      trend: points.spy_trend,
      credit: points.credit_tr,
      cycle_cal: points.cycle_cal_t62_t18,
      rates_10y: points.rates_10y_t65,
      vix_move: points.vix_move_t11,
    },
    macro_stance: sep
      ? "0% Equity / 100% Cash"
      : rates
        ? "Core Hold · Rate Caution"
        : "100% Equity / 0% Cash",
    t62_overridden: veto && !!s.t62,
    t74_status: s.vt,
    t02_status: t02,
    core_equity: count * 50,
    macro_equity: sep ? 0 : rates ? count * 50 : 100,
    credit_spread: credit,
    trend_diff: diff,
    ep_days: n % 2 === 0.5 ? Math.floor(n) : Math.round(n),
    vix_ratio: ratio,
    healed,
    dip_window: veto || danger ? "BLOCKED" : dip ? "OPEN" : "STANDBY",
    crosstalk: lines,
  };
}
function watch(s) {
  const r = model(s).states;
  return {
    T65: s.t65 > 80 ? "stress on" : "stress off",
    T62: s.t62 ? "ON" : "OFF",
    September: s.t18 ? "caution on" : "caution off",
    T11: s.vm,
    Base: s.spy >= s.sma ? "PASS" : "FAIL",
    "Extra-Patient": s.epPct >= 20 ? "PASS" : "FAIL",
    Credit: r.CORE_CREDIT === "PASS" ? "PASS" : "FAIL",
    T74: s.vt,
    T02: r.T02,
  };
}
function changes(previous, s) {
  const a = watch(previous),
    b = watch(s),
    r = model(s);
  const reading = {
    T65: "Live ^TNX range " + s.t65.toFixed(2) + "%",
    September: "Calendar gate",
    T62: "Presidential Year 3 · January through June",
    T11: "VIX / MOVE" + (r.macro_veto ? " · September caution" : ""),
    Base: "SPY vs 200-DMA " + signed(r.trend_diff) + "%",
    "Extra-Patient": s.epPct.toFixed(2) + "% of sessions",
    Credit:
      "Adjusted spread " +
      signed(r.credit_spread, 3) +
      "% · " +
      r.states.CORE_CREDIT,
    T74: "Target exposure " + s.vtExp.toFixed(2) + "%",
    T02: "28-session return " + signed(s.t02) + "%",
  };
  return Object.keys(a)
    .filter(
      (k) =>
        a[k] !== b[k] &&
        (k !== "T02" ||
          b[k] === "FIRED" ||
          (b[k] === "BUILDING" && !s.cooldown && a[k] === "IDLE")) &&
        (!["T74", "T11"].includes(k) || b[k] !== "IDLE"),
    )
    .map((signal) => ({
      signal,
      before: a[signal],
      after: b[signal],
      reading: reading[signal],
    }));
}
