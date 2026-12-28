// Independent of the selected comparison sleeve and hypothetical inputs.
const curveTitle = "Fast-Crash Radar";
const curveNames = {
  CALM_CONTANGO: ["Calm Contango", "Calm", "green"],
  NORMAL: ["Normal Slope", "Normal", "inactive"],
  MILD_INVERSION: ["Inverted · Caution", "Elevated Stress", "amber"],
  PANIC_BACKWARDATION: ["Deep Inversion · Shock", "Acute Stress", "red"],
};
const curvePlain =
  "Checks whether markets are pricing a sudden short-term shock right now. Informational only and does not change the core portfolio plan.";
let curvePayload = null,
  curvePending = true,
  curveRequest = 0;

function validateCurve(payload) {
  const g = payload?.vix_curve_radar,
    m = g?.metrics,
    h = g?.trailing_30d;
  if (
    g?.id !== "vix_curve_radar" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== (g.stale_days >= 2 || g.status === "error") ||
    !["ok", "error", "stale"].includes(g.status) ||
    (g.status !== "error" && g.status !== (g.stale ? "stale" : "ok")) ||
    !positive(m?.vix_ratio) ||
    curveRatio(m.vix_close, m.vix3m_close) !== m.vix_ratio ||
    g.live_state !== curveState(m.vix_ratio) ||
    ![null, 0, 1, 2].includes(g.core_lights) ||
    curveCross(m.vix_ratio, g.core_lights) !== g.cross_read_key ||
    !Array.isArray(h) ||
    !h.length ||
    h.length > 30
  )
    return null;
  const i = indexByDay.get(g.as_of_live);
  if (
    h.some(
      (p, j) =>
        !positive(p?.ratio) ||
        !indexByDay.has(p.date) ||
        indexByDay.get(p.date) < i - 29 ||
        (j && p.date <= h[j - 1].date),
    ) ||
    h.at(-1).date !== g.as_of_live ||
    h.at(-1).ratio !== m.vix_ratio
  )
    return null;
  const earlier = h.find((p) => p.date === dates[i - 5]);
  if (m.delta_5d !== (earlier ? m.vix_ratio - earlier.ratio : null))
    return null;
  if (
    g.as_of_month_end === null
      ? g.month_end_state !== null
      : g.as_of_month_end !== monthEnds.findLast((d) => d <= g.as_of_live) ||
        !Object.hasOwn(curveNames, g.month_end_state)
  )
    return null;
  return g;
}
async function refreshCurve() {
  const id = ++curveRequest;
  let payload = null;
  try {
    const response = await fetch("/api/vix-curve-radar", {
      cache: "no-store",
      signal: hqDeadline(16000),
    });
    if (response.ok) {
      const data = await response.json();
      if (validateCurve(data)) payload = data;
    }
  } catch {
    /* Never route a side observation into Core quarantine. */
  }
  if (id !== curveRequest) return;
  curvePayload = payload;
  curvePending = false;
  if (bundle) {
    renderCurve();
    if (inspected === "curve" && $("sheet").open) updateInspection("curve");
  }
}
function shownCurve() {
  const g = curvePayload?.vix_curve_radar;
  const day = sessions.findLast(
    (s) => s[2] + 900 <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (!g || !day || g.as_of_live > day) return null;
  const age = Math.max(
    g.stale_days,
    indexByDay.get(day) - indexByDay.get(g.as_of_live),
  );
  return { ...g, stale: g.stale || age >= 2, stale_days: age };
}
function curveLabel(g, plain) {
  return g
    ? curveNames[g.live_state][plain ? 1 : 0]
    : curvePending
      ? "Checking"
      : "Unavailable";
}
function curveDelay(g, plain) {
  if (g.status === "error")
    return plain ? "Waiting for a valid close" : "Invalid or unavailable close";
  return (
    g.stale_days + (g.stale_days === 1 ? " session behind" : " sessions behind")
  );
}
function curveBar(g) {
  const ratio = g.metrics.vix_ratio;
  const pin = Math.max(0, Math.min(100, 200 * (ratio - 0.75)));
  return (
    '<span class="needle curve-gauge" role="img" aria-label="Volatility ratio ' +
    fmt(ratio, 4) +
    ', scale 0.75 to 1.25. Flat at 1.00, acute shock at 1.08." style="--pin:' +
    pin +
    '%"><i></i><span class="shock-tick"></span></span>'
  );
}
function renderCurve() {
  const tile = $("curve"),
    plain = clientView(),
    g = shownCurve();
  const aligned = g && !g.stale && !g.stale_days && !breadthFromCache &&
    !sim && !bundle.hold && !bundle.suspended && !bundle.offline &&
    breadth?.day === g.as_of_live && matchesCurveClose(g);
  showObservationConflict(aligned ? breadth.count : null, g?.metrics.vix_ratio, g?.cross_read_key);
  const label = curveLabel(g, plain),
    tag = g?.stale ? (plain ? "Delayed" : "STALE") : label;
  const tone = !g ? "sky" : g.stale ? "amber" : curveNames[g.live_state][2];
  tile.dataset.tone = tone;
  tile.innerHTML =
    glyph("M3 19h18M4 14h4l3-10 3 13 3-8 2 5h2", 21) +
    signalCard(curveTitle, badge(tag, tone), "");
  const body = tile.querySelector(".signal-data");
  if (!g) {
    body.textContent = curvePending
      ? "Checking the latest close…"
      : "Waiting for a valid close.";
    return;
  }
  const { vix_ratio, delta_5d } = g.metrics;
  const numbers =
    '<span class="curve-values"><b>' +
    fmt(
      vix_ratio,
      curveState(Number(fmt(vix_ratio, 2))) === g.live_state ? 2 : 4,
    ) +
    "</b><span>5d Δ " +
    signedRho(delta_5d) +
    "</span></span>";
  body.innerHTML =
    (g.stale_days || g.stale
      ? '<span class="curve-hold">' +
        (g.stale ? label + " · " : "") +
        curveDelay(g, plain) +
        "</span>"
      : "") +
    (plain ? "" : numbers + curveBar(g)) +
    "<span>" +
    (g.stale || g.stale_days
      ? "Last close · "
      : plain
        ? "Daily close · "
        : "Daily Close: ") +
    (plain ? briefDate(g.as_of_live) : g.as_of_live) +
    "</span>";
}
function curveClientDetail() {
  const g = shownCurve();
  return (
    '<div class="everyday"><h3>How this works</h3><strong>' +
    (g?.stale ? "Delayed · " : "") +
    curveLabel(g, true) +
    "</strong><p>" +
    curvePlain +
    "</p></div>"
  );
}
function curveSpark(g) {
  const points = g.trailing_30d,
    end = indexByDay.get(g.as_of_live);
  const values = points.map((p) => p.ratio);
  const low = Math.min(0.99, ...values),
    high = Math.max(1.01, ...values);
  const y = (n) => 8 + 80 * ((high - n) / (high - low));
  const x = (i) => 6 + (338 * (i - end + 29)) / 29;
  let previous,
    path = "",
    dots = "";
  for (const p of points) {
    const i = indexByDay.get(p.date);
    path += (previous === i - 1 ? "L" : "M") + x(i) + " " + y(p.ratio);
    dots +=
      '<circle cx="' +
      x(i) +
      '" cy="' +
      y(p.ratio) +
      '" r="' +
      (i === end ? 3.6 : 1.7) +
      '"><title>' +
      p.date +
      " · " +
      fmt(p.ratio, 4) +
      "</title></circle>";
    previous = i;
  }
  const start = points[0];
  return (
    '<figure class="curve-history"><figcaption><strong>30-session history</strong><span>Dashed line · 1.00</span></figcaption>' +
    '<svg viewBox="0 0 350 96" role="img" aria-label="Ratio from ' +
    fmt(start.ratio, 4) +
    " to " +
    fmt(g.metrics.vix_ratio, 4) +
    ". Low " +
    fmt(Math.min(...values), 4) +
    ", high " +
    fmt(Math.max(...values), 4) +
    '.">' +
    '<line x1="0" x2="350" y1="' +
    y(1) +
    '" y2="' +
    y(1) +
    '" stroke="var(--muted)" stroke-dasharray="5 4"/>' +
    '<path d="' +
    path +
    '" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/>' +
    dots +
    "</svg><div><span>" +
    briefDate(dates[end - 29], false) +
    "</span><span>" +
    briefDate(g.as_of_live, false) +
    "</span></div>" +
    (points.length < 30
      ? "<small>" +
        points.length +
        " aligned closes. Gaps indicate missing data.</small>"
      : "") +
    "</figure>"
  );
}
function matchesCurveClose(g) {
  return g.core_lights !== null && g.as_of_live === bundle.lastLocked &&
    (bundle.day !== g.as_of_live || bundle.daily.results.base_me.lights === g.core_lights);
}
function curveMatrix(g) {
  const aligned = !g.stale && !g.stale_days && !bundle.suspended &&
    !bundle.hold && matchesCurveClose(g);
  const rows = [
    [
      "FAST_CRASH",
      "Fast-crash signature",
      "≥ 1.00 · 1 or 2 pass",
      "Near-term volatility is at least as high as three-month volatility. This observation has no allocation vote.",
    ],
    [
      "FULL_CRISIS",
      "Full crisis confirmation",
      "≥ 1.08 · 0 pass",
      "A sharp shock and both defensive signals agree.",
    ],
    [
      "CALM_EXPANSION",
      "Normal expansion",
      "< 0.90 · 2 pass",
      "Both signals pass and the curve shows no shock warning.",
    ],
    [
      "SLOW_GRIND",
      "Slow-grind signature",
      "< 1.00 · 0 or 1 pass",
      "The curve looks calm while trend or credit remains defensive. The two signals still govern.",
    ],
  ];
  const note = !aligned
    ? "Awaiting matching Core and volatility closes."
    : g.core_lights +
      (g.core_lights === 1
        ? " of 2 signals passes · "
        : " of 2 signals pass · ") +
      g.as_of_live +
      (g.cross_read_key ? "" : " · No defined signature");
  return (
    "<h3>VIX / VIX3M × 2SC</h3>" +
    para(note) +
    '<div class="quad-grid curve-matrix">' +
    rows
      .map(([key, name, rule, detail]) => {
        const active = aligned && g.cross_read_key === key;
        return (
          '<div class="study-kpi"' +
          (active ? ' aria-current="true"' : "") +
          "><strong>" +
          (active ? "Current · " : "") +
          name +
          "</strong><span>" +
          esc(rule) +
          "</span><p>" +
          detail +
          "</p></div>"
        );
      })
      .join("") +
    "</div>"
  );
}
function curveInspection() {
  const g = shownCurve(),
    m = g?.metrics;
  const title = curveTitle;
  if (!g) {
    const empty = para(
      curvePending
        ? "Checking the latest close…"
        : "Waiting for a valid pair of closes.",
    );
    return { title, html: panel("overview", empty) + panel("research", empty) };
  }
  const status = para(
    (g.stale ? "STALE · " : "") +
      curveLabel(g, false) +
      " · " +
      g.as_of_live +
      (g.stale || g.stale_days ? " · " + curveDelay(g, false) : ""),
  );
  const summary = para(
    "Tracks 30-day implied volatility (^VIX) relative to 90-day implied volatility (^VIX3M). At 1.00 or higher, options markets are pricing short-term stress at least as high as longer-term stress. This radar has 0% weight. Engine v4.6.5 remains frozen.",
  );
  const input = curvePayload.sources;
  const source = (k) => (input?.[k] === "Cboe" ? "Cboe" : "Yahoo Finance");
  const delta = m.delta_5d;
  const metrics =
    row("VIX / VIX3M", fmt(m.vix_ratio, 4)) +
    row(
      "Shock velocity · 5 sessions",
      delta === null
        ? "Waiting for history"
        : signedRho(delta) +
            " · " +
            (delta > 0 ? "Rising" : delta < 0 ? "Falling" : "Unchanged"),
    );
  const overview =
    status +
    metrics +
    curveBar(g) +
    para(
      "The gauge runs from 0.75 to 1.25. The marks show a flat curve at 1.00 and acute stress at 1.08.",
    ) +
    row("30-day VIX · " + source("vix_close"), fmt(m.vix_close, 2)) +
    row("90-day VIX3M · " + source("vix3m_close"), fmt(m.vix3m_close, 2)) +
    (g.month_end_state
      ? row(
          "Month-end · " + g.as_of_month_end,
          curveNames[g.month_end_state][0],
        )
      : "") +
    para(
      "Both index closes must be final for the same trading day. The daily reading updates after the Cboe close, normally 4:15 PM ET. The month-end reading is archived separately.",
    ) +
    row("Below 0.90", "Calm Contango") +
    row("0.90 to below 1.00", "Normal Slope") +
    row("1.00 to below 1.08", "Inverted · Caution") +
    row("1.08 or above", "Deep Inversion · Shock");
  const research =
    status +
    metrics +
    curveSpark(g) +
    curveMatrix(g) +
    summary +
    '<aside class="study-verdict"><h3>Research context · 0% weight</h3><p>Source signal from CA151. The separate strategy is excluded from this dashboard. Its 2009–2026 live ETF audit reported 10.74% CAGR, 0.929 Sharpe and −19.5% maximum drawdown. COVID peak to trough was −0.2%, full-year 2020 was +24.7% and 2022 was −16.2%. Daily correlation to 2SC was 0.829.</p></aside>';
  return {
    title,
    html: panel("overview", overview) + panel("research", research),
  };
}
