// Read-only dashboard panel. Payloads never enter the model or simulation.
const triangleTitle = "Stocks, Bonds & Gold";
const triangleNames = {
  BOTH_INVERSE: "Bonds & gold opposite",
  BOND_INVERSE: "Bonds opposite stocks",
  GOLD_INVERSE: "Gold opposite stocks",
  WEAK_LINK: "Near Zero / Weak Link",
  CO_MOVE: "Moving together",
};
const trianglePlain =
  "This compares how stocks, Treasury bonds and gold moved over about three months. Moving in opposite directions does not guarantee a gain when stocks fall. Informational only and does not change the core portfolio plan.";
const movement = (r) => r < -0.15 ? "Opposite" : r < 0.15 ? "Near Zero / Weak Link" : "Together";
const rhoValue = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(3);
function validDownside(d) {
  const count = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  return d && count(d.down_sessions, 64) && d.worst_sessions === 7 &&
    count(d.matched_months, 12) && count(d.down_months, d.matched_months) &&
    [d.IEF, d.GLD].every(a => a && (a.beta === null ||
      (Number.isFinite(a.beta) && d.down_sessions > 1)) &&
      Number.isFinite(a.worst_mean_pct) && count(a.cash_wins, d.down_months));
}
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
  const valid = (state, bond, gold, pair, downside) =>
    [bond, gold, pair].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) &&
    1 + 2 * bond * gold * pair - bond ** 2 - gold ** 2 - pair ** 2 >= -1e-9 &&
    state === triangleState(bond, gold) && validDownside(downside);
  if (
    g?.id !== "corr_triangle_63d" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== g.stale_days >= 2 ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !valid(g.live_state, m?.corr_spy_ief_63d, m?.corr_spy_gld_63d, m?.corr_ief_gld_63d, g.downside) ||
    ![m.delta_ief_gld_vs_63d_ago, m.delta_spy_ief_vs_63d_ago, m.delta_spy_gld_vs_63d_ago].every(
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
        !valid(r?.state, r?.corr_spy_ief, r?.corr_spy_gld, r?.corr_ief_gld, r?.downside) ||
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
  function bar(name, n) {
    const role = movement(n);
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
      rhoValue(n) +
      "</b></span>"
    );
  }
  return bar("SPY vs. IEF", m.corr_spy_ief_63d) +
    bar("SPY vs. GLD", m.corr_spy_gld_63d) +
    bar("IEF vs. GLD", m.corr_ief_gld_63d);
}
function triangleStatus(g) {
  return g
    ? triangleNames[g.live_state]
    : trianglePending
      ? "Checking"
      : "Unavailable";
}
function renderTriangle() {
  const tile = $("triangle"),
    g = shownTriangle(),
    plain = clientView();
  const label = triangleStatus(g);
  const status = g?.stale ? (plain ? "Delayed" : "STALE") : label;
  tile.innerHTML =
    glyph("M4 18 12 4l8 14H4Zm0 0 8-5 8 5M12 4v9", 21) +
    signalCard(
      triangleTitle,
      badge(status, g?.stale ? "amber" : "sky"),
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
    triangleStatus(g) +
    "</strong>" +
    (g ? "<p>Bonds vs. stocks · " + movement(g.metrics.corr_spy_ief_63d) +
      "<br>Gold vs. stocks · " + movement(g.metrics.corr_spy_gld_63d) +
      "<br>Bonds vs. gold · " + movement(g.metrics.corr_ief_gld_63d) + "</p>" : "") + "<p>" +
    trianglePlain +
    "</p></div>"
  );
}
function triangleHistory(g) {
  const months = g?.last_12_month_ends ?? [];
  if (!months.length) return para("Month-end history unavailable.");
  const caption = (h) =>
    h.month + " · " + triangleNames[h.state] +
    " · SPY–IEF " + rhoValue(h.corr_spy_ief) + " (" + movement(h.corr_spy_ief) + ")" +
    " · SPY–GLD " + rhoValue(h.corr_spy_gld) + " (" + movement(h.corr_spy_gld) + ")" +
    " · IEF–GLD " + rhoValue(h.corr_ief_gld);
  return (
    '<div class="rho-months">' +
    months
      .map((h) => {
        const tip = caption(h);
        return (
          '<button type="button" title="' +
          tip +
          '" aria-label="' +
          tip +
          '"><time datetime="' +
          h.month +
          '">' +
          h.month +
          "</time>" +
          badge(triangleNames[h.state], "sky") +
          "</button>"
        );
      })
      .join("") +
    '</div><p id="rhoCaption" aria-live="polite">' +
    caption(months.at(-1)) +
    '</p><div id="rhoPayoff">' + payoffTable(months.at(-1).downside) + '</div>'
  );
}
// A keyboard or touch selection exposes the same figures as mouse hover.
for (const event of ["focusin", "click", "pointerover"])
  document.addEventListener(event, (e) => {
    const chip = e.target.closest?.(".rho-months button");
    if (chip && $("rhoCaption") && $("rhoCaption").textContent !== chip.title) {
      const month = shownTriangle()?.last_12_month_ends.find(h => h.month === chip.querySelector("time").dateTime);
      if (!month) return;
      $("rhoCaption").textContent = chip.title;
      $("rhoPayoff").innerHTML = payoffTable(month.downside);
    }
  });
function payoffTable(d) {
  const stat = (label, fn) => '<tr><th scope="row">' + label + "</th><td>" +
    fn(d.IEF) + "</td><td>" + fn(d.GLD) + "</td></tr>";
  return '<table class="study-comparison"><caption>Downside results</caption><thead><tr><th>Measure</th><th>IEF</th><th>GLD</th></tr></thead><tbody>' +
    stat("Downside beta · " + d.down_sessions + " days", a => signedRho(a.beta)) +
    stat("Mean return · worst " + d.worst_sessions + " SPY days", a => signedRho(a.worst_mean_pct) + "%") +
    stat("Beat cash · down months", a => d.down_months ?
      (100 * a.cash_wins / d.down_months).toFixed(1) + "% (" + a.cash_wins + "/" + d.down_months + ")" : "—") +
    "</tbody></table>" + para(d.matched_months + " of 12 completed months matched. A dash means insufficient data.");
}
function triangleInspection() {
  const g = shownTriangle(),
    m = g?.metrics,
    proof = triangleData?.verification;
  const status = para(
    (g?.stale ? "STALE · " + g.stale_days + " sessions behind · " : "") +
      triangleStatus(g) +
      (g ? " · " + g.as_of_live : ""),
  );
  const summary = para(
    "Each pair uses the same 64 aligned daily simple returns from 65 adjusted closes. Pearson correlations below −0.15 indicate opposite movement. From −0.15 to below +0.15 the link is weak. A negative correlation alone does not establish downside protection.",
  ) + para(
    "Downside beta is the regression slope on days SPY fell. The worst decile uses the seven lowest SPY returns, rounding up. Cash comparisons use matched month-ends when SPY fell, against compounded 13-week bill returns net of 0.37% per year. All measures have 0% allocation weight.",
  );
  const table = g ? payoffTable(g.downside) : "";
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
      ) + row("IEF vs. GLD", signedRho(m.corr_ief_gld_63d) +
        " · Δ " + signedRho(m.delta_ief_gld_vs_63d_ago))
    : "";
  const locked = g?.month_end_state
    ? row(
        "Month-End: " + g.as_of_month_end,
        triangleNames[g.month_end_state],
      )
    : "";
  const overview =
    status +
    (g
      ? triangleBars(g) +
        row("Bonds vs. stocks", movement(m.corr_spy_ief_63d)) +
        row("Gold vs. stocks", movement(m.corr_spy_gld_63d)) +
        row("Bonds vs. gold", movement(m.corr_ief_gld_63d)) +
        table +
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
    summary;
  const research =
    status +
    (g ? triangleBars(g) : "") +
    table +
    delta +
    locked +
    summary +
    "<h3>Completed month-ends</h3>" +
    triangleHistory(g) +
    '<aside class="study-verdict"><h3>Research context · 0% weight</h3><p>Source signal extracted from the CB+CA117 correlation triangle. The wrapper strategy is excluded from the dashboard (0.85 correlation to 2SC, 2022 return −18.4%, p = 0.800 vs. 2SC, Holm p = 1.000).</p></aside>';
  return {
    title: triangleTitle,
    html: panel("overview", overview) + panel("research", research),
  };
}
