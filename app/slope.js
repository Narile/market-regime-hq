// Interest-Rate Weather has no inputs from the simulator or governing mode.
const slopeTitle = "Yield-Curve Regime (CA127)";
const slopeWeight = "0% Live Weight · Observational";
const slopeLabels = {
  BULL_STEEPENER: [
    "Bull Steepener",
    "Rates Falling · Growth Cooling",
    "green",
    "Bonds are acting as a cushion again.",
    "50% SPY / 40% TLT / 10% IEF",
  ],
  BEAR_STEEPENER: [
    "Bear Steepener",
    "Long Rates Rising · Inflation Watch",
    "amber",
    "Long-term bonds face pressure. Cash and gold tend to hold up better.",
    "45% SPY / 30% GLD / 25% SHY",
  ],
  BULL_FLATTENER: [
    "Bull Flattener",
    "Rates Steady to Lower · Calm",
    "sky",
    "Balanced backdrop for both stocks and bonds.",
    "60% SPY / 40% IEF",
  ],
  BEAR_FLATTENER: [
    "Bear Flattener",
    "Rates Tightening · Caution",
    "red",
    "Borrowing costs are leaning higher. Keep bond maturities short.",
    "35% SPY / 25% SHY / 25% BIL / 15% GLD",
  ],
};
const slopeStale = "DATA STALE — VERIFY";
let slopeData = null,
  slopeRequest = 0,
  slopePending = true;

function validateSlope(g) {
  if (
    g?.id !== "yield_curve" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    typeof g.stale !== "boolean" ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !indexByDay.has(g.checked_through) ||
    !indexByDay.has(g.as_of) ||
    g.as_of > g.checked_through ||
    (!g.stale && g.as_of !== g.checked_through)
  )
    return null;
  const t = indexByDay.get(g.as_of),
    base = g.baseline;
  const valid = (p, i) =>
    Number.isFinite(p?.value) &&
    indexByDay.get(p.date) <= i &&
    indexByDay.get(p.date) >= i - 3;
  if (
    t < 125 ||
    base?.session !== dates[t - 63] ||
    !valid(g.T10Y2Y, t) ||
    !valid(g.T10Y3M, t) ||
    !valid(g.TNX, t) ||
    g.TNX.date !== g.as_of ||
    g.TNX.value <= 0 ||
    !valid(base.T10Y2Y, t - 63) ||
    !valid(base.TNX, t - 63) ||
    base.TNX.value <= 0 ||
    g.dc !== slopeChange(g.T10Y2Y.value, base.T10Y2Y.value) ||
    g.dr !== slopeChange(g.TNX.value, base.TNX.value) ||
    g.quadrant !== slopeQuadrant(g.dc, g.dr) ||
    g.shape !== slopeShape(g.T10Y2Y.value, g.T10Y3M.value)
  )
    return null;
  const h = g.tail;
  if (
    !Array.isArray(h) ||
    !h.length ||
    h.length > 63 ||
    h.some(
      (p, j) =>
        !Number.isFinite(p?.dc) ||
        !Number.isFinite(p.dr) ||
        !indexByDay.has(p.date) ||
        indexByDay.get(p.date) < t - 62 ||
        (j > 0 && p.date <= h[j - 1].date),
    ) ||
    h.at(-1).date !== g.as_of ||
    h.at(-1).dc !== g.dc ||
    h.at(-1).dr !== g.dr
  )
    return null;
  return g;
}
async function refreshSlope() {
  const id = ++slopeRequest;
  let g;
  try {
    const r = await fetch("/api/yield-curve", {
      cache: "no-store",
      signal: hqDeadline(15000),
    });
    if (r.ok) g = validateSlope((await r.json()).yield_curve);
  } catch {
    /* Hold only this card if the side feed is unavailable. */
  }
  if (id !== slopeRequest) return;
  if (
    g &&
    (!slopeData ||
      (g.as_of >= slopeData.as_of &&
        g.checked_through >= slopeData.checked_through))
  )
    slopeData = g;
  else if (slopeData)
    slopeData = {
      ...slopeData,
      stale: true,
      status: "stale",
      reason: "Data unavailable",
    };
  slopePending = false;
  if (bundle) {
    renderSlope();
    if (inspected === "slope" && $("sheet").open) updateInspection("slope");
  }
}
function shownSlope() {
  const g = slopeData;
  const day = sessions.findLast(
    (s) => s[2] <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (!g || !day || g.as_of > day) return null;
  return day > g.checked_through
    ? { ...g, stale: true, reason: "Pending close" }
    : g;
}
const slopePrint = (n, d = 2) => pct(n, d).replace("-", "−");
const slopeDelta = (n, d = 2) => signed(n, d).replace("-", "−") + " pp";
function slopePlot(g, mini = false) {
  // Zero on each axis is the rule boundary. Preserve the sign and the units
  // independently of the tail's extrema. Break the path over missing points.
  const h = g.tail,
    xMax = Math.max(0.01, ...h.map((p) => Math.abs(p.dc))),
    yMax = Math.max(0.01, ...h.map((p) => Math.abs(p.dr)));
  const tone = slopeLabels[g.quadrant][2];
  const color = g.stale ? "muted" : tone === "sky" ? "slope-blue" : tone;
  let last,
    x,
    y,
    trace = "";
  for (const [i, p] of h.entries()) {
    x = +(120 + (104 * p.dc) / xMax).toFixed(2);
    y = +(75 - (58 * p.dr) / yMax).toFixed(2);
    if (last && indexByDay.get(p.date) === indexByDay.get(last.date) + 1)
      trace +=
        '<path d="M' +
        last.x +
        " " +
        last.y +
        "L" +
        x +
        " " +
        y +
        '" opacity="' +
        (0.15 + (0.7 * i) / h.length).toFixed(2) +
        '"/>';
    last = { x, y, date: p.date };
  }
  const name = slopeLabels[g.quadrant][0];
  return (
    '<svg class="slope-map" viewBox="0 0 240 150" role="img" aria-label="63-session path. ' +
    name +
    ". Change in spread " +
    slopeDelta(g.dc) +
    ", change in yield " +
    slopeDelta(g.dr, 3) +
    '." style="color:var(--' +
    color +
    ')">' +
    '<rect width="120" height="75" fill="var(--red)"/><rect x="120" width="120" height="75" fill="var(--amber)"/>' +
    '<rect y="75" width="120" height="75" fill="var(--slope-blue)"/><rect x="120" y="75" width="120" height="75" fill="var(--green)"/>' +
    '<path d="M120 0V150M0 75H240" stroke="var(--muted)" stroke-opacity=".55" stroke-width="' +
    (mini ? 2 : 1) +
    '"/>' +
    (mini
      ? ""
      : '<g fill="var(--muted)" font-size="8.5"><text x="5" y="11">Bear flattener</text><text x="235" y="11" text-anchor="end">Bear steepener</text><text x="5" y="145">Bull flattener</text><text x="235" y="145" text-anchor="end">Bull steepener</text></g>') +
    '<g stroke="currentColor" stroke-linecap="round" stroke-width="' +
    (mini ? 4 : 1.5) +
    '">' +
    trace +
    "</g>" +
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="' +
    (mini ? 10 : 4.6) +
    '" fill="currentColor" stroke="var(--panel)" stroke-width="' +
    (mini ? 3 : 1.7) +
    '"/></svg>'
  );
}
function slopeDates(g, plain) {
  const date = (d) => (plain ? briefDate(d) : d);
  const a = g.T10Y2Y.date,
    b = g.T10Y3M.date;
  if (a === b && b === g.as_of) return "As of " + date(a);
  const time = plain ? "10-year" : "^TNX";
  return (
    (a === b
      ? (plain ? "Rate gaps" : "Spreads") + " " + date(a)
      : (plain ? "2-year gap" : "T10Y2Y") +
        " " +
        date(a) +
        " · " +
        (plain ? "3-month gap" : "T10Y3M") +
        " " +
        date(b)) +
    " · " +
    time +
    " " +
    date(g.as_of)
  );
}
function renderSlope() {
  const tile = $("slope"),
    plain = clientView(),
    g = shownSlope(),
    labels = g && slopeLabels[g.quadrant];
  const tone = g && !g.stale ? labels[2] : "inactive";
  const tag = !g
    ? slopePending
      ? "Checking"
      : "Unavailable"
    : g.stale
      ? slopeStale
      : labels[plain ? 1 : 0];
  tile.dataset.tone = tone;
  tile.innerHTML =
    glyph("M3 4v16h18M6 16C10 16 11 7 21 7M6 10q8-1 15 6", 21) +
    signalCard(plain ? plainNames.slope : slopeTitle, badge(tag, tone), "");
  const body = tile.querySelector(".signal-data");
  if (!g) {
    body.textContent = slopePending
      ? "Checking the latest yields…"
      : "Waiting for valid yields.";
    return;
  }
  const held = g.stale ? "<b>" + labels[plain ? 1 : 0] + " · Held</b> " : "";
  const shape = g.shape === "INVERTED" ? "INVERTED" : "POSITIVE";
  const quant =
    '<span class="slope-read"><span><b>T10Y2Y ' +
    slopePrint(g.T10Y2Y.value) +
    "</b> · Δ63d " +
    slopeDelta(g.dc) +
    "<br><b>^TNX " +
    fmt(g.TNX.value, 3) +
    "%</b> · Δ63d " +
    slopeDelta(g.dr, 3) +
    "<br>T10Y3M " +
    slopePrint(g.T10Y3M.value) +
    ' <span class="slope-chip" title="' +
    g.shape +
    '">' +
    shape +
    "</span></span>" +
    slopePlot(g, true) +
    "</span>";
  body.innerHTML =
    held +
    (plain ? labels[3] : quant) +
    '<span class="slope-date">' +
    slopeDates(g, plain) +
    "</span>" +
    (plain ? "" : '<span class="slope-chip">' + slopeWeight + "</span>");
}
function slopeClientDetail() {
  const g = shownSlope(),
    labels = g && slopeLabels[g.quadrant];
  if (!g) return para("Waiting for the latest interest rates.");
  return (
    '<div class="everyday"><h3>How this works</h3><strong>' +
    (g.stale ? slopeStale + " · " : "") +
    labels[1] +
    "</strong><p>" +
    labels[3] +
    "</p><p>" +
    "This compares changes in long-term borrowing costs with changes in the gap between long and short rates over about three months. It does not change your portfolio target.</p><p>" +
    slopeDates(g, true) +
    "</p></div>"
  );
}
function slopeInspection() {
  const title = slopeTitle,
    g = shownSlope(),
    base = g?.baseline;
  if (!g) {
    const msg = para("Waiting for valid yields.");
    return { title, html: panel("overview", msg) + panel("research", msg) };
  }
  const names = slopeLabels[g.quadrant];
  const status =
    para(slopeWeight) +
    (g.stale
      ? para(
          slopeStale +
            " · " +
            (g.reason || "Pending close") +
            ". Holding the last valid reading.",
        )
      : "") +
    row(names[0] + " · " + g.as_of, g.shape);
  const plot =
    '<figure class="slope-chart"><figcaption><strong>63-session path</strong><span>↑ 10Y yield change</span></figcaption>' +
    slopePlot(g) +
    "<figcaption><span>" +
    g.tail[0].date +
    " – " +
    g.as_of +
    "</span><span>Spread change →</span></figcaption></figure>";
  const data =
    row(
      "T10Y2Y · " + g.T10Y2Y.date,
      slopePrint(g.T10Y2Y.value) + " · Δ63d " + slopeDelta(g.dc),
    ) +
    row(
      "^TNX · " + g.TNX.date,
      fmt(g.TNX.value, 3) + "% · Δ63d " + slopeDelta(g.dr, 3),
    ) +
    row("T10Y3M · " + g.T10Y3M.date, slopePrint(g.T10Y3M.value));
  const overview =
    status +
    data +
    plot +
    para(
      "The path compares the 10-year yield and the 10-year minus 2-year spread with 63 trading sessions earlier. The filled dot is the latest reading. Changes are in percentage points (pp).",
    ) +
    row(
      "Starting spread · " + base.T10Y2Y.date,
      slopePrint(base.T10Y2Y.value),
    ) +
    row("Starting yield · " + base.TNX.date, fmt(base.TNX.value, 3) + "%") +
    para(
      "Either negative spread means the curve is inverted. The 10-year minus 3-month spread confirms the shape. It does not set the quadrant. FRED spreads can arrive a business day late. The last published values carry forward for up to three NYSE sessions. The 10-year yield uses the dashboard’s Yahoo Finance close.",
    );
  const research =
    status +
    data +
    '<div class="quad-grid slope-matrix">' +
    Object.entries(slopeLabels)
      .map(
        ([key, v]) =>
          '<div class="study-kpi"' +
          (key === g.quadrant ? ' aria-current="true"' : "") +
          "><strong>" +
          v[0] +
          "</strong><span>" +
          (key.startsWith("BULL") ? "10Y Δ ≤ 0" : "10Y Δ > 0") +
          " · " +
          (key.endsWith("STEEPENER") ? "Spread Δ ≥ 0" : "Spread Δ < 0") +
          "</span><span>" +
          v[4] +
          "</span></div>",
      )
      .join("") +
    "</div>" +
    para(
      "Reference portfolios only. The 63-session changes compare T10Y2Y and ^TNX with " +
        base.session +
        ". These sleeves never enter the allocation engine.",
    ) +
    '<aside class="study-verdict"><h3>CA127 research · 2009-01-02 to 2026-12-18</h3><p>The supplied backtest used T+2 execution and 5 bps per trade each way. CA127 ended at $47,272 with 9.05% CAGR, 9.16% volatility, 0.847 Sharpe (60/40 was 0.823), −17.24% maximum drawdown and 0.52 Calmar. In 2022 it returned −8.5% against −16.4% for 60/40.</p>' +
    "<p>Blending 80% Core with 20% CA127 moved Sharpe from 0.873 to 0.907, maximum drawdown from −13.81% to −13.11%, Calmar from 0.83 to 0.84 and 2022 return from −11.3% to −10.7%. The difference from Core was not statistically significant at 5% (p = 0.105).</p></aside>";
  return {
    title,
    html: panel("overview", overview) + panel("research", research),
  };
}
