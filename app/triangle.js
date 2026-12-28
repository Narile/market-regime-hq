// Read-only dashboard panel. Payloads never enter the model or simulation.
const triangleTitle = "Stock–Bond–Gold Cushion";
const triangleNames = {
  BOND_HEDGE: ["Bonds Diversifying", "Bond Cushion Working", "green"],
  GOLD_HEDGE: [
    "Bonds Co-Moving · Gold Low-Corr",
    "Gold Cushion Only · Bonds Moving w/ Stocks",
    "amber",
  ],
  CO_MOVE: ["Hedges Co-Moving w/ Stocks", "Both Cushions Weakened", "red"],
};
const trianglePlain =
  "Shows whether Treasuries and gold have moved opposite stocks over the last 3 months (cushion working) or in the same direction (cushion weakened). Informational only and does not change the core portfolio plan.";
const signedRho = (n) =>
  !Number.isFinite(n)
    ? "—"
    : (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(2);
let triangleData = null,
  triangleRequest = 0,
  trianglePending = true;
function validateTriangle(payload) {
  const g = payload?.corr_triangle,
    m = g?.metrics,
    h = g?.last_12_month_ends;
  const valid = (state, bond, gold) =>
    [bond, gold].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) &&
    state ===
      (bond < -0.15 ? "BOND_HEDGE" : gold < 0.15 ? "GOLD_HEDGE" : "CO_MOVE");
  if (
    g?.id !== "corr_triangle_63d" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== g.stale_days >= 2 ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !valid(g.live_state, m?.corr_spy_ief_63d, m?.corr_spy_gld_63d) ||
    ![m.delta_spy_ief_vs_63d_ago, m.delta_spy_gld_vs_63d_ago].every(
      (n) => n === null || (Number.isFinite(n) && Math.abs(n) <= 2),
    ) ||
    !Array.isArray(h) ||
    h.length > 12
  )
    return null;
  const ends = monthEnds.filter((d) => d <= g.as_of_live).slice(-12);
  if (
    h.some(
      (r, i) =>
        !valid(r?.state, r?.corr_spy_ief, r?.corr_spy_gld) ||
        !ends.some((d) => r.month === d.slice(0, 7)) ||
        (i > 0 && r.month <= h[i - 1].month),
    ) ||
    g.as_of_month_end !==
      (ends.find((d) => d.slice(0, 7) === h.at(-1)?.month) ?? null) ||
    g.month_end_state !== (h.at(-1)?.state ?? null)
  )
    return null;
  return payload;
}
async function refreshTriangle() {
  const id = ++triangleRequest;
  let data = null;
  try {
    const response = await fetch("/api/corr-triangle", {
      cache: "no-store",
      signal: hqDeadline(16000),
    });
    if (response.ok) data = validateTriangle(await response.json());
  } catch {
    /* Missing observations affect this tile only. */
  }
  if (id !== triangleRequest) return;
  triangleData = data;
  trianglePending = false;
  if (bundle) {
    renderTriangle();
    if (inspected === "triangle" && $("sheet").open)
      updateInspection("triangle");
  }
}
function shownTriangle() {
  const g = triangleData?.corr_triangle;
  const end = sessions.findLast(
    (s) => s[2] + 900 <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (!g || !end || g.as_of_live > end) return null;
  const days = Math.max(
    g.stale_days,
    indexByDay.get(end) - indexByDay.get(g.as_of_live),
  );
  return { ...g, stale: days >= 2, stale_days: days };
}
function triangleBars(g) {
  const m = g.metrics;
  function bar(ticker, n, role) {
    const name = "SPY vs. " + ticker + " (63d)";
    const label =
      name + " " + (n >= 0 ? "+" : "") + n.toFixed(5) + " · " + role;
    return (
      '<span class="rho-line" role="img" title="' +
      label +
      '" aria-label="' +
      label +
      '"><span>' +
      name +
      "</span>" +
      '<span class="rho-track" aria-hidden="true"><i style="left:' +
      (50 + 50 * Math.min(0, n)) +
      "%;width:" +
      50 * Math.abs(n) +
      '%"></i></span>' +
      "<b>" +
      signedRho(n) +
      "</b></span>"
    );
  }
  return (
    bar(
      "IEF",
      m.corr_spy_ief_63d,
      m.corr_spy_ief_63d < -0.15 ? "Offsetting" : "Co-Moving",
    ) +
    bar(
      "GLD",
      m.corr_spy_gld_63d,
      m.corr_spy_gld_63d < 0.15 ? "Low-Corr" : "Co-Moving",
    )
  );
}
function triangleStatus(g, plain) {
  return g
    ? triangleNames[g.live_state][plain ? 1 : 0]
    : trianglePending
      ? "Checking"
      : "Unavailable";
}
function renderTriangle() {
  const tile = $("triangle"),
    g = shownTriangle(),
    plain = clientView();
  const label = triangleStatus(g, plain);
  const status = g?.stale ? (plain ? "Delayed" : "STALE") : label;
  tile.innerHTML =
    glyph("M4 18 12 4l8 14H4Zm0 0 8-5 8 5M12 4v9", 21) +
    signalCard(
      triangleTitle,
      badge(
        status,
        !g ? "sky" : g.stale ? "amber" : triangleNames[g.live_state][2],
      ),
      "",
    );
  const body = tile.querySelector(".signal-data");
  if (!g) {
    body.textContent = trianglePending
      ? "Checking the latest close…"
      : "Waiting for complete, varying prices.";
    return;
  }
  const info = g.stale
    ? "<span>" + label + " · " + g.stale_days + " sessions behind</span>"
    : "";
  const dates =
    (g.as_of_month_end
      ? "<span>" +
        (plain
          ? "Month-end · " + briefDate(g.as_of_month_end, false)
          : "Month-End: " + g.as_of_month_end) +
        "</span>"
      : "") +
    "<span>" +
    (g.stale ? "Last close · " : "Close · ") +
    (plain ? briefDate(g.as_of_live) : g.as_of_live) +
    "</span>";
  body.innerHTML =
    info +
    (plain ? "" : triangleBars(g)) +
    '<span class="rho-dates">' +
    dates +
    "</span>";
}
function triangleClientDetail() {
  const g = shownTriangle();
  return (
    '<div class="everyday"><h3>How this works</h3><strong>' +
    (g?.stale ? "Delayed · " : "") +
    triangleStatus(g, true) +
    "</strong><p>" +
    trianglePlain +
    "</p></div>"
  );
}
function triangleHistory(g) {
  const months = g?.last_12_month_ends ?? [];
  if (!months.length) return para("Month-end history unavailable.");
  const caption = (h) =>
    h.month +
    " · SPY–IEF " +
    signedRho(h.corr_spy_ief) +
    " · SPY–GLD " +
    signedRho(h.corr_spy_gld);
  return (
    '<div class="rho-months">' +
    months
      .map((h) => {
        const tip = caption(h);
        return (
          '<button type="button" title="' +
          tip +
          '" aria-label="' +
          h.state +
          " · " +
          tip +
          '"><time datetime="' +
          h.month +
          '">' +
          h.month +
          "</time>" +
          badge(h.state, triangleNames[h.state][2]) +
          "</button>"
        );
      })
      .join("") +
    '</div><p id="rhoCaption" aria-live="polite">' +
    caption(months.at(-1)) +
    "</p>"
  );
}
// A keyboard or touch selection exposes the same figures as mouse hover.
for (const event of ["focusin", "click", "pointerover"])
  document.addEventListener(event, (e) => {
    const chip = e.target.closest?.(".rho-months button");
    if (chip && $("rhoCaption")) $("rhoCaption").textContent = chip.title;
  });
function triangleInspection() {
  const g = shownTriangle(),
    m = g?.metrics,
    proof = triangleData?.verification;
  const status = para(
    (g?.stale ? "STALE · " + g.stale_days + " sessions behind · " : "") +
      triangleStatus(g, false) +
      (g ? " · " + g.as_of_live : ""),
  );
  const summary = para(
    "Measures whether intermediate Treasuries (IEF) and gold (GLD) have moved opposite or alongside U.S. equities (SPY) over the trailing 63 trading days. Stocks and bonds can move in opposite directions during deflationary shocks, as in 2020, and together during inflation or rate shocks, as in 2022. Observational context only. Engine v4.6.5 remains frozen.",
  );
  const table =
    '<table class="study-comparison"><caption>Reading the two correlations</caption><thead><tr><th>State</th><th>SPY–IEF</th><th>SPY–GLD</th></tr></thead><tbody>' +
    [
      ["Bonds Diversifying", "&lt; −0.15", "Any"],
      ["Bonds Co-Moving · Gold Low-Corr", "≥ −0.15", "&lt; +0.15"],
      ["Hedges Co-Moving w/ Stocks", "≥ −0.15", "≥ +0.15"],
    ]
      .map(
        ([label, bond, gold]) =>
          '<tr><th scope="row">' +
          label +
          "</th><td>" +
          bond +
          "</td><td>" +
          gold +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table>";
  const delta = g
    ? "<h3>Δ vs. 63d ago</h3>" +
      row(
        "SPY vs. IEF",
        signedRho(m.corr_spy_ief_63d) +
          " · Δ " +
          signedRho(m.delta_spy_ief_vs_63d_ago),
      ) +
      row(
        "SPY vs. GLD",
        signedRho(m.corr_spy_gld_63d) +
          " · Δ " +
          signedRho(m.delta_spy_gld_vs_63d_ago),
      )
    : "";
  const locked = g?.month_end_state
    ? row(
        "Month-End: " + g.as_of_month_end,
        triangleNames[g.month_end_state][0],
      )
    : "";
  const overview =
    status +
    (g
      ? triangleBars(g) +
        row(
          "Treasuries",
          m.corr_spy_ief_63d < -0.15 ? "Offsetting" : "Co-Moving",
        ) +
        row("Gold", m.corr_spy_gld_63d < 0.15 ? "Low-Corr" : "Co-Moving") +
        locked +
        para(
          "Adjusted closes from " +
            (proof?.source === "Tiingo" ? "Tiingo" : "Yahoo Finance") +
            ". " +
            (proof?.checked
              ? "Closing prices checked with both vendors."
              : proof?.divergent
                ? "Price disagreement. Last available reading shown."
                : "Single-source reading."),
        )
      : "") +
    para(
      "Each bar runs from −1 to +1, with zero in the center. The 63-session span uses 64 aligned daily simple returns from 65 completed NYSE closes. The calculation uses Pearson correlation before rounding. This gauge has 0% allocation authority.",
    );
  const research =
    status +
    summary +
    delta +
    locked +
    table +
    "<h3>Completed month-ends</h3>" +
    triangleHistory(g) +
    '<aside class="study-verdict"><h3>Research context · 0% weight</h3><p>Source signal extracted from the CB+CA117 correlation triangle. The wrapper strategy is excluded from the dashboard (0.85 correlation to 2SC, 2022 return −18.4%, p = 0.800 vs. 2SC, Holm p = 1.000).</p></aside>';
  return {
    title: triangleTitle,
    html: panel("overview", overview) + panel("research", research),
  };
}
