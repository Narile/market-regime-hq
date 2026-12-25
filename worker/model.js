// Super-Composite v4.2. Port of the handoff scorer for the hosted web beta.
const defaults = {
  y10: 5.02,
  arming: true,
  vmDays: 10,
  vix: 14.82,
  vix3m: 18.71,
  rvol: 21,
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
  for (const k of ["hyg", "lqd", "t02", "t44", "rspSpyRoc"])
    ranges[k] = [-100, 1e4];
  for (const k of ["spy", "sma", "vix", "vix3m"]) ranges[k] = [0.000001, 1e9];
  for (const k of ["rvol", "rv20", "rv40", "vtExp"]) ranges[k] = [0, 1e9];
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
    partial = ep ? s.epPct >= 15 : diff >= -1.5;
  const credit = adjustedSpread(s.hyg, s.lqd),
    count = Number(trend) + Number(credit >= 0);
  const rates = s.t65 > 80,
    sep = !!s.t18,
    veto = rates || sep,
    blocked = veto && s.vm === "ACTIVE",
    danger = s.vm === "DANGER";
  const ratio = s.vix / s.vix3m,
    healed = ratio < 0.98 && s.vix < 25,
    dip = healed && (s.vm === "ACTIVE" || s.vt === "FIRED");
  const points = {
    spy_trend: trend ? 25 : partial ? 10 : 0,
    credit_tr: credit >= 0 ? 25 : credit >= -1 ? 10 : 0,
    vix_move_t11: blocked ? 4 : { ACTIVE: 20, IDLE: 10, DANGER: 0 }[s.vm],
    rates_10y_t65: rates ? 0 : s.t65 >= 65 ? 8 : 15,
    cycle_cal_t62_t18: sep ? 0 : s.t62 ? 15 : 10,
  };
  const raw = Object.values(points).reduce((a, b) => a + b),
    score = veto ? Math.min(28, raw) : raw;
  const stance = veto
    ? "Defensive — Macro Veto Active"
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
  const t44 =
    s.t44 >= 1.12 ? "HEALTHY" : s.t44 >= 0 ? "STALL_SPEED" : "CONTRACTION";
  const states = {
    CORE_TREND: trend ? "PASS" : "FAIL",
    CORE_CREDIT: credit >= 0 ? "PASS" : credit >= -1 ? "TIGHTENING" : "FAIL",
    T65: rates ? "VETO" : s.t65 >= 65 ? "WATCH" : "CLEAR",
    T18: sep ? "VETO" : "OFF",
    T11: blocked ? "VETOED" : s.vm,
    T62: veto ? "YIELDED" : s.t62 ? "ON" : s.arming ? "ARMING" : "OFF",
    T63: s.t63 < 5 ? "CARRY" : "NORMAL VOL",
    T74: s.vt,
    T02: t02,
    T44: t44,
    curve: ratio >= 1 ? "BACKWARDATION" : "CONTANGO",
    rvol: s.rvol >= 28 ? "STRESS" : s.rvol >= 22 ? "ELEVATED" : "NORMAL",
    breadth: s.sec >= 6 ? "STRONG" : s.sec >= 2 ? "RECOVERING" : "WASHOUT",
  };
  const lines = [],
    y = s.t65.toFixed(1);
  if (veto) {
    const why = rates
      ? "10Y yield breakout (" + y + (sep ? "%) & September" : "% > 80%)")
      : "September calendar window";
    lines.push(
      "Macro Veto Active: " +
        why +
        " caps composite score at ≤28 and shifts stance to Cash.",
    );
    if (blocked)
      lines.push(
        rates
          ? "VIX/MOVE Neutralized: Divergence is active, but surging rates cut its historical edge from +32.1%/yr to +0.4%/yr."
          : "VIX/MOVE Neutralized: September blocks the active divergence.",
      );
    if (s.t62 || !blocked)
      lines.push(
        "Cycle Yielded: Structural Year 3 tailwind steps aside while the macro veto is lit.",
      );
  } else {
    lines.push(
      s.t65 < 65
        ? "Macro Gate Open: Calm 10Y yields (" +
            y +
            "%) & off-window calendar clear the path for equities."
        : "Macro Gate Open: 10Y yields are on watch (" + y + "%).",
    );
    if (s.vm === "ACTIVE")
      lines.push(
        "VIX/MOVE Unlocked: Equity air-pocket signal active with calm rates (+32.1%/yr historical regime).",
      );
    else if (!danger)
      lines.push(
        "Cross-Asset Vol Neutral: VIX/MOVE idle; market leans on Trend, Credit & Cycle.",
      );
  }
  if (danger)
    lines.push(
      "Systemic Stress: Both equity and bond volatility elevated — avoid buying dips.",
    );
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
      "Trend & Credit Defensive (0/2): Primary trend and credit both favor Cash until month-end confirms.",
    );
  if (t02 === "FIRED" || s.vt === "FIRED")
    lines.push(
      (t02 === "FIRED"
        ? s.vt === "FIRED"
          ? "T02 Thrust & T74 Washout Both Fired"
          : "T02 Thrust Fired (" + signed(s.t02, 1) + "% in 28d)"
        : "T74 Vol-Target Washout Fired") +
        ": 100% 30Y 12m confirmation — high-conviction post-drawdown green light.",
    );
  if (s.t44 < 1.12)
    lines.push(
      "T44 Stall-Speed Watch: Labor cushion thin (" +
        signed(s.t44) +
        (count < 2 || veto
          ? "% YoY < +1.12%) — respect Trend/Credit exits immediately if core breaks."
          : "% YoY, 2.8x rec risk), but Trend & Credit 2/2 stay Risk-On — conditioner only."),
    );
  const n = (s.epPct * 126) / 100;
  return {
    score,
    raw_score: raw,
    points,
    color: score >= 65 ? "#10B981" : score >= 35 ? "#F59E0B" : "#EF4444",
    states,
    stance,
    core_count: count,
    macro_veto: veto,
    t62_overridden: veto && !!s.t62,
    t44_stall_speed: t44 === "STALL_SPEED",
    t74_status: s.vt,
    t02_status: t02,
    core_equity: count * 50,
    macro_equity: veto ? 0 : 100,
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
    T65: s.t65 > 80 ? "veto on" : "veto off",
    September: s.t18 ? "veto on" : "veto off",
    T11: s.vm,
    Base: s.spy >= s.sma ? "PASS" : "FAIL",
    "Extra-Patient": s.epPct >= 20 ? "PASS" : "FAIL",
    Credit: r.CORE_CREDIT === "PASS" ? "PASS" : "FAIL",
    T74: s.vt,
    T02: r.T02,
    T44: r.T44,
  };
}
function changes(previous, s) {
  const a = watch(previous),
    b = watch(s),
    r = model(s);
  const reading = {
    T65: "10Y range " + s.t65.toFixed(2) + "%",
    September: "Calendar gate",
    T11: "VIX / MOVE" + (r.macro_veto ? " · macro veto in force" : ""),
    Base: "SPY vs 200-DMA " + signed(r.trend_diff) + "%",
    "Extra-Patient": s.epPct.toFixed(2) + "% of sessions",
    Credit:
      "Adjusted spread " +
      signed(r.credit_spread, 3) +
      "% · " +
      r.states.CORE_CREDIT,
    T74: "Target exposure " + s.vtExp.toFixed(2) + "%",
    T02: "28-session return " + signed(s.t02) + "%",
    T44: "Payroll growth " + signed(s.t44, 3) + "%",
  };
  return Object.keys(a)
    .filter(
      (k) =>
        a[k] !== b[k] &&
        (k !== "T02" || b[k] === "FIRED") &&
        (!["T74", "T11"].includes(k) || b[k] !== "IDLE"),
    )
    .map((signal) => ({
      signal,
      before: a[signal],
      after: b[signal],
      reading: reading[signal],
    }));
}
