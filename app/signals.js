// Presentation of the existing, dated readings. Neither the board nor the
// change list is an input to scoring, model selection, alerts or settlement.
const boardKey = "hq_full_signal_board";
let boardOpen = false,
  lastBoard = null;
try {
  boardOpen = localStorage.getItem(boardKey) === "open";
} catch {}
const finiteReading = Number.isFinite;
const scaledReading = (n, scale) => (finiteReading(n) ? n * scale : null);

// The study maps UTC candles to equity sessions. Eligibility depends on
// completion, never on equality between those two labels.
function eligibleCoin(c, cutoff) {
  return !!(
    c &&
    !c.halted &&
    !c.stale &&
    c.bar_date_utc &&
    c.as_of_live &&
    c.available_at_utc &&
    Date.parse(c.available_at_utc) <= cutoff &&
    Date.parse(c.bar_date_utc + "T00:00:00Z") + 86400000 <=
      Date.parse(c.available_at_utc) &&
    finiteReading(c.metrics?.btc_dist_ma200_pct)
  );
}
const completedAt = (day) => Date.parse(day + "T00:00:00Z");
function boardInputs(report, replay) {
  if (!report) return {};
  const d = report.as_of_et;
  const row = replay ? machine.intelligence.get(d) : null;
  const source = row?.inputs ?? report.display_inputs ?? {};
  const raw = Object.fromEntries(
    Object.entries(source).filter(([, v]) => finiteReading(v)),
  );
  if (replay) {
    const growth = machine.getObservationalPanelsAtDate(d).tile6;
    const coin =
      d <= machine.lastSeed67
        ? visibleLiquidity(machine.coins, dateShift67(d, -1), d, d)
        : row?.context67?.coin;
    raw.usd = growth?.metrics?.uup_dist_ma126_pct;
    raw.gold = row?.context67?.gold ?? machine.gold[machine.index.get(d)];
    raw.coin = coin;
  } else {
    raw.coin = report.display_coin;
  }
  raw.btc = eligibleCoin(raw.coin, completedAt(d))
    ? raw.coin.metrics.btc_dist_ma200_pct
    : null;

  const missing = new Set([
    ...(report.missing_inputs || []),
    ...(report.stale_sources || []).map((q) => q.id),
  ]);
  for (const [key, cols] of Object.entries({
    SPY:["trend_diff"], credit:["credit_spread"], HYG:["credit_spread"], LQD:["credit_spread"],
    VIX:["vix_gap","vix_ratio"], MOVE:["move","move_gap"], VIX3M:["vix_ratio"],
    TNX:["t65"], "10Y":["t65"], UUP:["usd"], GLD:["gold"], "BTC-USD":["btc"],
    "IWM/SPY": ["iwm_spy"],
    "XLI/XLU": ["xli_xlu"],
    "options.vix3m": ["vix_ratio"],
    "options.vix": ["vix_gap", "vix_ratio"],
    "options.move": ["move", "move_gap"],
    rv20: ["rv20", "rv20_pct"],
    breadth: ["c06_cnt"],
    T10Y3M: ["t10y3m"],
    yield_range: ["t65"],
    hedge_triangle: ["spy_ief", "spy_gld", "ief_gld", "ief_worst"],
  }))
    if (missing.has(key)) for (const k of cols) delete raw[k];
  // Match the prior display to the identical dated study. A missing input
  // in the separate attention model cannot supply or invalidate this series.
  if (replay) {
    const panel = machine.getObservationalPanelsAtDate(d);
    raw.vix_ratio = panel.tile8.metrics?.vix_ratio;
    // The dollar quadrant can be unavailable even with a dated gold average.
  }
  const a = report.macro?.tile10,
    b = report.macro?.tile11;
  // A missing qualifier suspends its joint study. The other dated input
  // remains inspectable on its own only when the source explicitly permits it.
  for (const [key, id, tile, n] of [
    ["real", "DFII10", a, a?.d_dfii126],
    ["premium", "THREEFYTP10", a, a?.d_tp126],
    ["inflationGold", "GLD", b, b?.gld_126],
    ["commodities", "DBC", b, b?.dbc_126],
  ]) {
    const source = report.macro?.sources?.[id];
    if (
      tile &&
      (source?.usable ?? !tile.halted) &&
      ![...missing].some((x) => x === id || x.startsWith(id + "."))
    )
      raw[key] = scaledReading(n, 100);
    else delete raw[key];
  }
  return raw;
}

function signalRows(s, v, item, prior, ctx) {
  const prevDay = dates[indexByDay.get(s.day) - 1];
  const pair = !s.replay && typeof datedReports === "function"
    ? datedReports(s.day, item, prior) : null;
  const prev = pair ? pair.prior : prior?.as_of_et === prevDay ? prior : null;
  const close = pair ? pair.current : item?.as_of_et === s.day ? item : null;
  const a = boardInputs(close, s.replay),
    b = boardInputs(prev, s.replay);
  const old = [s.prev, ctx.prior].find((o) => o?.day === prevDay);
  const prevCore = v.prior?.day === prevDay ? v.prior : null;
  // Keep the previous primary close at the same precision as the current one.
  if (prevCore) {
    b.move_gap = prevCore.result.move_gap;
    b.vix_gap = prevCore.result.vix_gap;
    b.t65 = prevCore.inputs.t65;
    b.c06_cnt = prevCore.breadth ?? b.c06_cnt;
  }
  const { small, metal, coin } = contextReadings;
  const timely = (x) => x && !x.halted && !x.stale && x.as_of_live === s.day;
  const growth = shownGrowth(),
    curve = shownCurve(),
    triangle = shownTriangle();
  // The joint study waits for a matched pair. Individual tiles can use a
  // validated same-session distance without changing the quadrant or signals.
  const paired = timely(metal) ? metal.metrics : null;
  const dollar = paired?.uup_dist_ma126_pct ??
    a.usd ?? (timely(growth) ? growth.metrics?.uup_dist_ma126_pct : null);
  const gold = paired?.gld_dist_ma126_pct ?? a.gold ??
    (!s.replay && typeof dailyContext !== "undefined" ? dailyContext.read(s)?.gold_pct : null);
  // The first replay session has neither a predecessor nor a prior pair.
  // A correlation or a period return cannot supply a price-to-average distance.
  if (prevDay && metal && !finiteReading(b.gold) && metal.as_of_live === prevDay &&
      !metal.halted && !metal.stale)
    b.gold = metal.metrics?.gld_dist_ma126_pct;
  const guarded = !!(s.blocked || ctx.halted || ctx.status?.held);
  const coinOK = eligibleCoin(coin, s.replay ? completedAt(s.day) : Date.now());
  const limits = {
    yieldRange: 80,
    volatilityCurve: 1,
    bondVol: 15,
    equityVol: 5,
    premium: 35,
    count: 26,
    sectors: 2,
    credit: 0,
    trend: 0,
    small: 0,
    cyclicals: 0,
    slope: 0,
    btc: 0,
  };
  const periods = {
    trend: "200 sessions",
    count: "126 sessions",
    credit: "63 sessions",
    sectors: "50 sessions",
    small: "63 sessions",
    cyclicals: "63 sessions",
    equityVol: "756 sessions",
    bondVol: "756 sessions",
    rv: "20 sessions",
    yieldRange: "63 sessions",
    real: "126 sessions",
    premium: "126 sessions",
    physical: "126 sessions",
    commodities: "126 sessions",
    dollar: "126 sessions",
    gold: "126 sessions",
    btc: "200 sessions",
    spy_ief: "64 returns",
    spy_gld: "64 returns",
    ief_gld: "64 returns",
    weak: "64 returns",
  };
  const inputs = {
    trend: "SPY",
    count: "SPY",
    score: "Primary signals and context",
    cycle: "US election calendar",
    credit: "HYG / LQD",
    sectors: "9 sector ETFs",
    small: "IWM / SPY",
    cyclicals: "XLI / XLU",
    equityVol: "VIX",
    bondVol: "MOVE",
    volatilityCurve: "VIX / VIX3M",
    rv: "SPY",
    percentile: "SPY",
    yieldRange: "10Y",
    slope: "10Y / 3M",
    real: "DFII10",
    premium: "THREEFYTP10",
    physical: "GLD",
    commodities: "DBC",
    dollar: "UUP",
    gold: "GLD",
    btc: "BTC-USD",
    spy_ief: "SPY / IEF",
    spy_gld: "SPY / GLD",
    ief_gld: "IEF / GLD",
    weak: "SPY / IEF",
  };
  const values = [];
  // Scope, window and units are kept with each value. Missing comparisons
  // never become zero or carry past the preceding exchange session.
  function add(
    key,
    domain,
    id,
    name,
    now,
    before,
    unit,
    precision,
    reference,
    rule,
    detail = "",
    auth = false,
  ) {
    const evidence=close?.eligibility?.rows?.[key];
    const eligible=auth||s.replay||!evidence||evidence.eligible===true;
    const current = eligible&&finiteReading(now) ? now : null;
    const then = finiteReading(before) ? before : null;
    const comparable = current != null && then != null;
    const risk = current != null && rule ? rule(current) : null;
    const was = then != null && rule ? rule(then) : null;
    const level = (x) =>
      x == null || !rule
        ? null
        : (key === "sectors" && x <= 1) ||
            (key === "percentile" && x >= 90) ||
            (key === "real" && x > 25)
          ? 2
          : Number(rule(x));
    const severity = level(current),
      previousSeverity = level(then);
    const flip = comparable && risk != null && severity !== previousSeverity;
    const worse = flip && severity > previousSeverity;
    const delta = comparable ? current - then : null;
    const direction = !comparable
      ? "Unknown"
      : delta > 0
        ? "Up"
        : delta < 0
          ? "Down"
          : "Flat";
    const change =
      current == null
        ? "Unavailable"
        : !comparable
          ? "No prior"
          : flip
            ? worse
              ? "Deterioration"
              : "Recovery"
            : risk
              ? "Persistent"
              : !delta
                ? "Unchanged"
                : risk === false
                  ? "Still clear"
                  : "Moved";
    let distance = "";
    const boundary =
      key === "real"
        ? current > 10
          ? 25
          : 10
        : key === "percentile"
          ? current >= 80
            ? 90
            : 80
          : limits[key];
    if (current != null && boundary != null) {
      const gap = current - boundary;
      distance =
        gap === 0
          ? "At " + boundary
          : boardNumber(key, Math.abs(gap), precision, true) +
            (unit === "%" ? " pp" : unit.startsWith(" /") ? "" : unit) +
            " " +
            (gap < 0 ? "below " : "above ") +
            boundary;
    }
    const candle = key === "btc",
      available = current != null;
    const state = !available
      ? "Unavailable"
      : s.replay
        ? "Historical"
        : guarded
          ? "Reference only"
          : auth
            ? s.verification
            : "Dated study";
    const condition = !available
      ? "Unavailable"
      : key === "sectors" && severity === 2
        ? "Washout"
        : risk == null
          ? "Observation"
          : auth
            ? risk
              ? "Fail"
              : "Pass"
            : risk
              ? "Pressure"
              : "Clear";
    const source = inputs[key];
    const macroSource = close?.macro?.sources?.[source];
    const sourceDate = macroSource?.date || s.day;
    const stamp =
      candle && coin?.available_at_utc
        ? " · usable " +
          coin.available_at_utc.replace("T", " ").replace(/:00Z$/, " UTC")
        : "";
    values.push({
      key,
      period: periods[key] || reference,
      source,
      sharedInputs: source.split(" / "),
      asOf: s.day,
      observationDate: candle ? (coin?.bar_date_utc ?? null) : sourceDate,
      availableAt: candle
        ? (coin?.available_at_utc ?? null)
        : auth
          ? s.asOf
          : null,
      sourceSession: candle ? (coin?.as_of_live ?? null) : sourceDate,
      previousDate: candle ? (b.coin?.bar_date_utc ?? null) : prevDay,
      previousAvailableAt: candle ? (b.coin?.available_at_utc ?? null) : null,
      model: v.mode,
      authority: auth && !s.shadow ? 50 : 0,
      condition,
      evidence,
      state,
      direction,
      severity,
      worse,
      reason: !available
        ? evidence?.reason ? (evidence.state==="STALE_HALTED"?"Stale — Halted · ":"")+evidence.reason : candle
          ? coin?.halted
            ? "Bitcoin feed halted"
            : "No eligible completed Bitcoin average"
          : key === "gold"
            ? "No complete 126-session gold average for " + s.day + ". Correlations use a separate 64-return window."
          : key === "premium"
            ? "Term premium unavailable"
            : key === "sectors"
              ? "Needs nine validated closes"
              : "No verified reading"
        : "",
      domain,
      id,
      name,
      current,
      then,
      unit,
      precision,
      reference,
      detail: detail + stamp,
      auth,
      risk,
      was,
      flip,
      delta,
      change,
      distance,
    });
  }
  const neg = (x) => x < 0;
  const t = s.r,
    i = s.i;
  if (s.shadow)
    add(
      "count",
      "trend",
      "trend",
      "Qualifying closes",
      guarded ? null : i.epPassCount,
      prevCore?.inputs.epPassCount ?? old?.count,
      " / 126",
      0,
      "Pass at 26",
      (x) => x < 26,
      "Low-Turnover",
      true,
    );
  else
    add(
      "trend",
      "trend",
      "trend",
      "Equity trend",
      guarded ? null : t.trend_diff,
      prevCore?.result.trend_diff ?? old?.trend ?? b.trend_diff,
      "%",
      2,
      "Pass at 0% or above",
      neg,
      "SPY vs. 200-day avg",
      true,
    );
  add(
    "score",
    "trend",
    "audit",
    "Context score",
    guarded ? null : t.score,
    prevCore?.result.score ?? old?.score,
    " / 100",
    0,
    "Descriptive tier",
    null,
    guarded ? "" : t.tier,
  );
  add(
    "cycle",
    "trend",
    "calendar",
    "Election cycle",
    guarded ? null : t.calPts,
    prevCore?.result.calPts ?? old?.cal,
    " / 15",
    0,
    "Calendar context",
    null,
    "Context points",
  );
  add(
    "credit",
    "credit",
    "credit",
    "Credit health",
    guarded ? null : t.credit_bps,
    prevCore?.result.credit_bps ??
      old?.credit ??
      scaledReading(b.credit_spread, 100),
    " bps",
    2,
    "Pass above 0 bps",
    (x) => x <= 0,
    "HYG vs. LQD · 63 sessions",
    true,
  );
  const count = s.replay
    ? v.breadth
    : typeof breadth !== "undefined" && breadth?.day === s.day
      ? breadth.count
      : null;
  add(
    "sectors",
    "breadth",
    "breadth",
    "Sector participation",
    count,
    b.c06_cnt,
    " / 9",
    0,
    "Narrow ≤2 · washout ≤1",
    (x) => x <= 2,
    !s.replay && typeof breadth !== "undefined" && breadth?.day === s.day && breadth.basis==="adjusted_close" ? "Adjusted closes above 50-day avg" : "Above 50-day avg",
  );
  add(
    "small",
    "breadth",
    "smallcap",
    "Small-cap breadth",
    timely(small) ? small.metrics.iwm_spy_63d_pct : close?.clusters?.B_credit_breadth?.iwm_status==="ok" ? a.iwm_spy : null,
    b.iwm_spy,
    "%",
    2,
    "Narrow below 0%",
    neg,
    "IWM / SPY · 63 sessions",
  );
  add(
    "cyclicals",
    "breadth",
    "growth",
    "Cyclical leadership",
    timely(growth) ? growth.metrics.xli_xlu_63d_pct : null,
    b.xli_xlu,
    "%",
    2,
    "Cyclicals lead above 0%",
    (x) => x <= 0,
    "Industrials vs. utilities",
  );
  add(
    "equityVol",
    "vol",
    "move",
    "Volatility stress",
    guarded ? null : t.vix_gap,
    b.vix_gap,
    " pts",
    2,
    "VIX gap above +5",
    null,
    guarded
      ? ""
      : t.t11SessionsRemaining
        ? t.t11SessionsRemaining + " sessions left"
        : "VIX vs. 756-day avg",
  );
  add(
    "bondVol",
    "rates",
    "move",
    "Bond volatility",
    guarded ? null : t.move_gap,
    b.move_gap,
    " pts",
    2,
    "Stress at +15",
    (x) => x >= 15,
    "MOVE vs. 756-day avg",
  );
  add(
    "volatilityCurve",
    "vol",
    "curve",
    "Volatility curve",
    timely(curve) ? curve.metrics.vix_ratio : null,
    b.vix_ratio,
    "×",
    3,
    "Inversion at 1.00",
    (x) => x >= 1,
    "Spot vs. 3 months",
  );
  add(
    "rv",
    "vol",
    "intelEvidence",
    "Realized volatility",
    a.rv20,
    b.rv20,
    "%",
    2,
    "20 sessions",
    null,
    "Annualized",
  );
  add(
    "percentile",
    "vol",
    "intelEvidence",
    "Volatility percentile",
    a.rv20_pct,
    b.rv20_pct,
    "",
    1,
    "Elevated ≥80 · high ≥90",
    (x) => x >= 80,
    "Historical rank",
  );
  add(
    "yieldRange",
    "rates",
    "gate",
    "10-year yield range",
    guarded ? null : i.t65,
    b.t65,
    "%",
    1,
    "Pressure above 80%",
    (x) => x > 80,
    "63-session range",
  );
  add(
    "slope",
    "rates",
    "slope",
    "Yield curve",
    scaledReading(a.t10y3m, 100),
    scaledReading(b.t10y3m, 100),
    " bps",
    1,
    "Inverted below 0",
    neg,
    "10 years vs. 3 months",
  );
  add(
    "real",
    "rates",
    "macro10",
    "Real yield change",
    a.real,
    b.real,
    " bps",
    1,
    "Watch >10 · alert >25",
    (x) => x > 10,
    (close?.macro?.tile10?.halted && finiteReading(a.real) && !finiteReading(a.premium)
      ? "Real yield current · Term premium unavailable"
      : close?.macro?.tile10?.state || "Unconfirmed") + " · 126 sessions",
  );
  add(
    "premium",
    "rates",
    "macro10",
    "Term premium change",
    a.premium,
    b.premium,
    " bps",
    1,
    "Pressure ≥35",
    (x) => x >= 35,
    "126 sessions",
  );
  add(
    "physical",
    "rates",
    "macro11",
    "Physical inflation · gold",
    a.inflationGold,
    b.inflationGold,
    "%",
    2,
    "Positive above 0%",
    null,
    "126-session return",
  );
  add(
    "commodities",
    "rates",
    "macro11",
    "Broad commodities",
    a.commodities,
    b.commodities,
    "%",
    2,
    "Positive above 0%",
    null,
    "126-session return",
  );
  add(
    "dollar",
    "liquidity",
    "macro12",
    "Dollar trend",
    dollar,
    b.usd,
    "%",
    2,
    "Above 0% · rising",
    null,
    "Dollar vs. 126-day avg",
  );
  add(
    "gold",
    "liquidity",
    "macro12",
    "Gold trend",
    gold,
    b.gold,
    "%",
    2,
    "Joint stress if both >0%",
    null,
    "Gold vs. 126-day avg",
  );
  add(
    "btc",
    "liquidity",
    "macro13",
    "Global liquidity",
    coinOK ? coin.metrics.btc_dist_ma200_pct : null,
    b.btc,
    "%",
    2,
    "Tighter below 0%",
    neg,
    coin?.bar_date_utc
      ? "BTC · " + coin.bar_date_utc + " UTC"
      : "BTC vs. 200-day avg",
  );
  for (const [k, name] of [
    ["spy_ief", "Stocks / bonds"],
    ["spy_gld", "Stocks / gold"],
    ["ief_gld", "Bonds / gold"],
  ])
    add(
      k,
      "hedge",
      "triangle",
      name,
      timely(triangle) ? triangle.metrics["corr_" + k + "_63d"] : null,
      b[k],
      "",
      3,
      k === "ief_gld" ? "Related evidence" : "Joint flag if both ≥+0.15",
      null,
      "64 returns",
    );
  add(
    "weak",
    "hedge",
    "triangle",
    "Bond return on weak days",
    a.ief_worst,
    b.ief_worst,
    "%",
    2,
    "Downside study",
    null,
    "Average on weak stock sessions",
  );
  return values;
}
// Do not round a mark across (or onto) its decision boundary. Show only
// as many extra digits as needed. The comparisons still use raw inputs.
function boardNumber(key, value, precision, gap = false) {
  if (!Number.isFinite(value)) return "—";
  const boundaries = gap ? [0] : ({
    equityVol: [5], bondVol: [15], volatilityCurve: [1],
    percentile: [80,90], real: [10,25], premium: [35], yieldRange: [80],
    spy_gld: [.15], spy_ief: [.15],
  })[key] || [0];
  for (let digits = precision; digits <= 6; digits++) {
    const printed = value.toFixed(digits);
    if (!boundaries.some(x => Number(printed) === x && value !== x))
      return printed.replace(/^-/, "−");
  }
  return String(value).replace(/^-/, "−");
}
const boardValue = (r, n, delta = false) => {
  if (n == null) return "—";
  const suffix = delta
    ? r.unit === "%"
      ? " pp"
      : r.unit.startsWith(" /")
        ? ""
        : r.unit
    : r.unit;
  return (
    (delta
      ? displayGap(n, r.precision)
      : boardNumber(r.key, n, r.precision)) + suffix
  );
};
function boardMarkup(s, f, rows) {
  const previous = dates[indexByDay.get(s.day) - 1];
  const stamp = s.replay
    ? "Historical · " + s.day
    : s.verification + " · " + s.day + " · Captured " + eastern(s.asOf);
  return (
    '<header class="sb-head"><strong>Full Signal Board</strong><a href="#levelNav">Back to overview ↑</a><span>' +
    esc(stamp) +
    "</span></header>" +
    '<p class="sb-note">Compared with ' +
    esc(previous || "unavailable") +
    ". Changes in percentages use percentage points (pp). A dash means no comparable observation. Select a row for its evidence.</p>" +
    f.domains
      .map((d) => {
        const block = rows.filter((r) => r.domain === d.id);
        const body = block
          .map((r) => {
            const auth = r.auth
              ? s.shadow
                ? "Comparison · 0%"
                : s.replay
                  ? "Historical · 50%"
                  : "Governing · 50%"
              : "Context · 0%";
            const state = r.state;
            return ovInspect(
              r.id,
              r.name +
                " · " +
                auth +
                " · " +
                state +
                " · " +
                boardValue(r, r.current) +
                " · Prior " +
                boardValue(r, r.then) +
                " · Change " +
                boardValue(r, r.delta, true) +
                " · " +
                r.reference +
                " · " +
                r.change,
              '<span class="sb-name"><b>' +
                esc(r.name) +
                "</b><small>" +
                esc(r.reason || r.detail) +
                "</small></span>" +
                '<span data-col="Reading">' +
                esc(boardValue(r, r.current)) +
                '</span><span data-col="Previous">' +
                esc(boardValue(r, r.then)) +
                "</span>" +
                '<span data-col="Change">' +
                esc(boardValue(r, r.delta, true)) +
                "</span>" +
                '<span class="sb-rule">' +
                esc(r.reference) +
                (r.distance ? "<small>" + esc(r.distance) + "</small>" : "") +
                "</span>" +
                '<span class="sb-state" data-tone="' +
                (r.risk === true ? "watch" : r.flip ? "good" : "quiet") +
                '">' +
                esc(r.condition + " · " + r.change) +
                "<small>" +
                esc(auth + " · " + state) +
                "</small></span>" +
                ovIcon("right", 14),
              "sb-row",
              r.key,
            );
          })
          .join("");
        return (
          '<section class="sb-section"><header>' +
          ovIcon(d.icon) +
          "<h3>" +
          esc(d.title) +
          "</h3>" +
          ovTone(d.condition, d.tone) +
          "<span>" +
          esc(d.change) +
          "</span></header><p>" +
          esc(d.meaning + " " + d.link) +
          "</p>" +
          '<div class="sb-cols"><span>Signal</span><span>Reading</span><span>Previous</span><span>Change</span><span>Reference</span><span>Condition & scope</span></div>' +
          body +
          (typeof sixRow === "function" ? sixRow(d.id,s) : "") +
          '<p class="sb-overlap">' +
          esc(d.overlap) +
          (d.notices.length ? " · " + esc(d.notices.join(" · ")) : "") +
          "</p></section>"
        );
      })
      .join("") +
    '<p class="sb-note">Shared inputs count once. Economic differences alone do not establish low redundancy or additional predictive value. Both remain unverified unless supported by a specific control study.</p>'
  );
}
function paintBoard(open) {
  const panel = $("fullBoard"),
    toggle = $("boardToggle");
  if (!panel) return;
  const active = !!(open && toggle && !clientView());
  panel.hidden = !active;
  $("domainList").hidden = active;
  if (toggle) {
    toggle.setAttribute("aria-expanded", String(active));
    toggle.textContent = active ? "Domain summary" : "Full Signal Board";
  }
  if (!active) {
    panel.replaceChildren();
    panel._lastMarkup = null;
    return;
  }
  const { s, f, rows } = lastBoard;
  const restoreSix = typeof sixPreserve === "function" && sixPreserve(panel);
  ovSet(panel, boardMarkup(s, f, rows));
  if(restoreSix)restoreSix();
}

// Navigation to an archive always goes through Time Machine and its validators.
function datedEvidence(id, plain, day = spec.baseline_snapshot_date) {
  const q = new URLSearchParams({
    mode: plain ? "client" : "quant",
    date: day,
    evidence: id,
  });
  keepTodayView(q);
  return "/history?" + q.toString().replaceAll("&", "&amp;");
}
function explainGap(id) {
  const s = lastBoard?.s,
    plain = clientView(),
    day = s?.day || spec.baseline_snapshot_date;
  const title =
    ovNames[id]?.[+plain] ||
    {
      macroMatrix: "Macro forecast matrix",
      intelEvidence: "Historical evidence",
      hero: "Current position",
    }[id] ||
    "Reading";
  const reason = s?.blocked
    ? "Verification is on hold."
    : "The inputs for this date could not be verified.";
  const html =
    "<p>" +
    esc(reason) +
    " No value has been substituted.</p>" +
    '<p><a href="' +
    datedEvidence("", plain) +
    '">Open dated, read-only evidence · ' +
    esc(spec.baseline_snapshot_date) +
    "</a></p>";
  if (s?.replay) openResearchSheet(title + " unavailable", html, day, true);
  else dialog(title + " unavailable", html);
}

// Prepend the actual selected observation to shared studies, including when a
// different series is missing. Never carry this block across dialog opens.
function showObservation(key, dialog) {
  const r = lastBoard?.rows.find((x) => x.key === key);
  if (!r || !dialog?.open) return;
  const body = $("dialogBody");
  const heading = document.createElement("section");
  heading.className = "sb-observation";
  heading.dataset.reading = key;
  const provenance =
    r.key === "btc"
      ? " · Equity session " +
        (r.sourceSession || "—") +
        " · UTC bar " +
        (r.observationDate || "—") +
        " · Available " +
        (r.availableAt || "—")
      : " · Observation " +
        (r.observationDate || "—") +
        " · Available " +
        (r.availableAt || "time unrecorded");
  const home = typeof homeChosen === "function" && homeChosen();
  if (home) $("dialogTitle").textContent = evidencePages.nameOf(r);
  heading.innerHTML = home ? evidencePages.reading(r) :
    "<strong>" +
    esc(r.name + " · " + boardValue(r, r.current)) +
    "</strong><p>" +
    esc(
      [r.asOf, r.state, r.source, r.period, r.authority + "% live weight"].join(
        " · ",
      ) + provenance,
    ) +
    "</p><p>" +
    esc(
      r.reason ||
        [
          r.reference,
          r.condition,
          r.change,
          "Prior " +
            boardValue(r, r.then) +
            (r.key === "btc" && r.then != null
              ? " (" + r.previousDate + " UTC)"
              : ""),
          "Change " + boardValue(r, r.delta, true),
        ].join(" · "),
    ) +
    "</p>";
  if (typeof sixRow === "function" && ["equityVol","sectors"].includes(key))
    heading.insertAdjacentHTML("beforeend",sixRow(r.domain,lastBoard.s));
  if(typeof lineage7!=="undefined")heading.insertAdjacentHTML("beforeend",lineage7.sheet(key));
  body.prepend(heading);
  body.scrollTop = 0;
  dialog.addEventListener("close", () => heading.remove(), { once: true });
}

// A presentation-only join. A session is a lookup key, not an array index.
// Units are the same as signalRows, including the two distinct gold studies.
const closeStudies = {
  trend: ["trend_diff", ["SPY"]], count:["count",["SPY"]],
  score:["score",[]], cycle:["cycle",[]],
  credit:["credit_spread",["credit","HYG","LQD"],100],
  sectors:["c06_cnt",["breadth"]], small:["iwm_spy",["IWM/SPY"]],
  cyclicals:["xli_xlu",["XLI/XLU"]],
  equityVol:["vix_gap",["options.vix","VIX"]],
  bondVol:["move_gap",["options.move","MOVE"]],
  volatilityCurve:["vix_ratio",["options.vix","options.vix3m","VIX","VIX3M"]],
  rv:["rv20",["rv20"]], percentile:["rv20_pct",["rv20"]],
  yieldRange:["t65",["yield_range","TNX","10Y"]],
  slope:["t10y3m",["T10Y3M"],100],
  real:["real",["DFII10"]], premium:["premium",["THREEFYTP10"]],
  physical:["inflationGold",["GLD"]], commodities:["commodities",["DBC"]],
  dollar:["usd",["UUP"]], gold:["gold",["GLD"]], btc:["btc",["BTC-USD"]],
  spy_ief:["spy_ief",["hedge_triangle"]], spy_gld:["spy_gld",["hedge_triangle"]],
  ief_gld:["ief_gld",["hedge_triangle"]], weak:["ief_worst",["hedge_triangle"]]
};
function savedColumn(day, report, shadow, previous) {
  const meta = report?.display_evidence;
  const conflict = report && (report.as_of_et !== day ||
    (meta != null && (meta.session !== day || meta.version !== "hq-close-1" ||
        meta.engine !== spec.engineVersion)));
  const raw = report && !conflict ? boardInputs(report,false) : {};
  const modeKey = shadow ? "extra_patient_me" : "base_me";
  const score = meta?.scores?.[modeKey];
  const reference = typeof savedRows === "function" && bundle
    ? savedRows().findLast(x=>x.reading_date_et===day && x.mode===modeKey &&
      x.crossCheckStatus==="verified" && x.entryType!=="GENESIS_HANDOFF") : null;
  const matching = previous && previous.day===day ? previous : null;
  raw.count=meta?.inputs?.count ?? matching?.count;
  raw.score=score?.score ?? reference?.score_secondary ?? matching?.score;
  raw.cycle=score?.cycle ?? matching?.cal;
  return (r) => {
    const [field, ids, scale=1]=closeStudies[r.key];
    const hit = k => typeof k==="string" && ids.some(id=>id===k || k.startsWith(id+"."));
    const stale = report?.stale_sources?.find(f=>hit(f.id));
    const missing = report?.missing_inputs?.some(hit);
    const macro = report?.macro?.sources?.[r.source];
    const symbol = {trend:"SPY",count:"SPY",equityVol:"^VIX",bondVol:"^MOVE",yieldRange:"^TNX"}[r.key];
    const actual = {trend:"spy",count:"spy",equityVol:"vix",bondVol:"move",yieldRange:"y10",slope:"t10y3m"}[r.key];
    const datesFor = r.key==="credit" ? ["hyg","lqd"] : r.key==="volatilityCurve" ? ["vix","vix3m"] : actual ? [actual] : [];
    const misdated = datesFor.find(k=>meta?.dates?.[k] && meta.dates[k]!==day);
    const date = stale?.as_of || macro?.date || (field==="btc" ? raw.coin?.bar_date_utc :
      meta?.dates?.[misdated || actual]);
    const previous = date && date < day;
    const released = r.key==="slope" || !!macro;
    const validLag = !misdated || (r.key==="slope" &&
      indexByDay.has(date) && indexByDay.get(day)-indexByDay.get(date)<=2);
    const observations = r.key==="credit" ? ["HYG","LQD"] : symbol?[symbol]:[];
    const times = observations.map(k=>meta?.observed?.[k]).filter(Boolean);
    const rawValue = scaledReading(raw[field],scale);
    const inconsistent = conflict || (date && date>day) ||
      (r.key==="sectors" && rawValue!=null && (!Number.isInteger(rawValue) || rawValue<0 || rawValue>9)) ||
      (r.key==="count" && rawValue!=null && (!Number.isInteger(rawValue) || rawValue<0 || rawValue>126)) ||
      (r.key==="yieldRange" && rawValue!=null && (rawValue<0 || rawValue>100)) ||
      (r.key==="credit" && reference && rawValue!=null && Math.abs(reference.credit_spread*100-rawValue)>0.001) ||
      (score && r.key==="score" && reference && reference.score_secondary!==score.score);
    const status = inconsistent ? "Conflict" : stale || !validLag ? "Late" :
      missing || rawValue==null ? "Missing" :
      r.key==="sectors" ? "Stored" : previous && (released || field==="btc") ? "Last released" : "";
    return { n: ["Missing","Late","Conflict"].includes(status) ? null : rawValue,
      state:status, date:date || day, times, at:field==="btc"?raw.coin?.available_at_utc:
        r.key==="sectors"?report?.sector_capture_utc: null,
      term:field==="premium" ? meta?.term : null,
      captured:observations.length ? meta?.captured : null };
  };
}
function priceColumn(row, day, preview) {
  const n = row.current;
  const symbol = {trend:"SPY",count:"SPY",equityVol:"^VIX",bondVol:"^MOVE",yieldRange:"^TNX"}[row.key];
  const obs = bundle?.day===day ? bundle.diagnostics : null;
  const date = symbol ? obs?.price_dates?.[symbol] : row.observationDate;
  const delayed = date && date<day;
  const awaiting = preview && ["sectors","rv","percentile","slope","real","premium","physical","commodities","small","cyclicals","volatilityCurve","dollar","gold","spy_ief","spy_gld","ief_gld","weak"].includes(row.key);
  const badDate = symbol && date && date!==day;
  const expired = preview && (
    (["credit","trend","count","equityVol","bondVol"].includes(row.key) &&
      now()-instant(bundle.as_of)>120) ||
    (row.key==="yieldRange" && (!obs?.tnx_at || now()-instant(obs.tnx_at)>120)));
  const state = date>day ? "Conflict" : badDate || expired ? "Late" : n==null ?
    awaiting ? "Awaiting close" : "Missing" : delayed ? "Last released" : "";
  const times = (row.key==="credit"?["HYG","LQD"]:symbol?[symbol]:[]).map(k=>obs?.observedAt?.[k]).filter(Boolean);
  return {n:badDate||date>day ? null:n,state,date:date||day,times,
    at:row.key==="btc"?row.availableAt:null,captured:obs&&(symbol||row.key==="credit")?bundle.as_of:null};
}
