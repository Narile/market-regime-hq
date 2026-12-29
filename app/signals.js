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
    raw.btc = coin && !coin.halted ? coin.metrics.btc_dist_ma200_pct : null;
  }
  const missing = new Set([
    ...(report.missing_inputs || []),
    ...(report.stale_sources || []).map((q) => q.id),
  ]);
  for (const [key, cols] of Object.entries({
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
  const a = report.macro?.tile10,
    b = report.macro?.tile11;
  if (a && !a.halted) {
    raw.real = scaledReading(a.d_dfii126, 100);
    raw.premium = scaledReading(a.d_tp126, 100);
  }
  if (b && !b.halted) {
    raw.inflationGold = scaledReading(b.gld_126, 100);
    raw.commodities = scaledReading(b.dbc_126, 100);
  }
  return raw;
}

function signalRows(s, v, item, prior, ctx) {
  const prevDay = dates[indexByDay.get(s.day) - 1];
  const prev = prior?.as_of_et === prevDay ? prior : null;
  const close = item?.as_of_et === s.day ? item : null;
  const a = boardInputs(close, s.replay),
    b = boardInputs(prev, s.replay);
  const old = [s.prev, ctx.prior].find((o) => o?.day === prevDay);
  const prevCore = v.prior?.day === prevDay ? v.prior : null;
  const { small, metal, coin } = contextReadings;
  const timely = (x) => x && !x.halted && !x.stale && x.as_of_live === s.day;
  const growth = shownGrowth(),
    curve = shownCurve(),
    triangle = shownTriangle();
  const guarded = !!(s.blocked || ctx.halted || ctx.status?.held);
  const limits = { gate: 80, curve: 1 };
  const values = [];
  // Scope, window and units are kept with each value. Missing comparisons
  // never become zero or carry past the preceding exchange session.
  function add(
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
    const current = finiteReading(now) ? now : null;
    const then = finiteReading(before) ? before : null;
    const comparable = current != null && then != null;
    const risk = current != null && rule ? rule(current) : null;
    const was = then != null && rule ? rule(then) : null;
    const flip = comparable && risk != null && risk !== was;
    const delta = comparable ? current - then : null;
    const change =
      current == null
        ? "Unavailable"
        : !comparable
          ? "No prior"
          : flip
            ? risk
              ? "Deterioration"
              : "Recovery"
            : risk
              ? "Persistent"
              : delta === 0
                ? "Unchanged"
                : risk === false
                  ? "Still clear"
                  : "Moved";
    let distance = "";
    const boundary =
      id === "macro10"
        ? name.startsWith("Term")
          ? 35
          : current > 10
            ? 25
            : 10
        : id === "move"
          ? name.startsWith("Bond")
            ? 15
            : 5
          : id === "intelEvidence" && name.includes("percentile")
            ? current >= 80
              ? 90
              : 80
            : id === "trend" && s.shadow
              ? 26
              : id === "breadth"
                ? 2
                : limits[id];
    if (current != null && boundary != null) {
      const gap = current - boundary;
      distance =
        gap === 0
          ? "At " + boundary
          : Math.abs(gap).toFixed(precision) +
            (unit === "%" ? " pp" : unit.startsWith(" /") ? "" : unit) +
            " " +
            (gap < 0 ? "below " : "above ") +
            boundary;
    }
    values.push({
      domain,
      id,
      name,
      current,
      then,
      unit,
      precision,
      reference,
      detail,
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
    "breadth",
    "breadth",
    "Sector participation",
    count,
    b.c06_cnt,
    " / 9",
    0,
    "Narrow ≤2 · washout ≤1",
    (x) => x <= 2,
    "Above 50-day avg",
  );
  add(
    "breadth",
    "smallcap",
    "Small-cap breadth",
    timely(small) ? small.metrics.iwm_spy_63d_pct : null,
    b.iwm_spy,
    "%",
    2,
    "Narrow below 0%",
    neg,
    "IWM / SPY · 63 sessions",
  );
  add(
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
    "vol",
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
    "rates",
    "macro10",
    "Real yield change",
    a.real,
    b.real,
    " bps",
    1,
    "Watch >10 · alert >25",
    (x) => x > 10,
    (close?.macro?.tile10?.state || "Unconfirmed") + " · 126 sessions",
  );
  add(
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
    "liquidity",
    "macro12",
    "Dollar trend",
    timely(metal) ? metal.metrics.uup_dist_ma126_pct : null,
    b.usd,
    "%",
    2,
    "Above 0% · rising",
    null,
    "Dollar vs. 126-day avg",
  );
  add(
    "liquidity",
    "macro12",
    "Gold trend",
    timely(metal) ? metal.metrics.gld_dist_ma126_pct : null,
    b.gold,
    "%",
    2,
    "Joint stress if both >0%",
    null,
    "Gold vs. 126-day avg",
  );
  add(
    "liquidity",
    "macro13",
    "Global liquidity",
    timely(coin) ? coin.metrics.btc_dist_ma200_pct : null,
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
      : n.toFixed(r.precision).replace(/^-/, "−")) + suffix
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
            const state =
              r.current == null
                ? "Unavailable"
                : s.replay
                  ? "Historical"
                  : s.blocked
                    ? "Reference only"
                    : r.auth
                      ? s.verification
                      : "Dated study";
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
                esc(r.current == null ? "See availability" : r.detail) +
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
                esc(r.change) +
                "<small>" +
                esc(auth + " · " + state) +
                "</small></span>" +
                ovIcon("right", 14),
              "sb-row",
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
  ovSet(panel, boardMarkup(s, f, rows));
}

// Navigation to an archive always goes through Time Machine and its validators.
function datedEvidence(id, plain, day = spec.baseline_snapshot_date) {
  const q = new URLSearchParams({
    mode: plain ? "client" : "quant",
    date: day,
    evidence: id,
  });
  return "/history?" + q.toString().replaceAll("&", "&amp;");
}
function explainGap(id) {
  const s = lastBoard?.s,
    plain = clientView(),
    day = s?.day || spec.baseline_snapshot_date;
  const title =
    ovNames[id]?.[+plain] ||
    {
      macroMatrix: "Decision Matrix",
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
