// The live gauge is isolated from the model, historical replay and all what-ifs.
const growthNames = {
  Q1: [
    "Expansion / Easing USD",
    "Growth Leading · Easier Conditions",
    "green",
    "Industrials lead · Dollar easing",
  ],
  Q2: [
    "Expansion / Tight USD",
    "Growth Leading · Stronger Dollar",
    "sky",
    "Industrials lead · Dollar firming",
  ],
  Q3: [
    "Slowdown / Easing USD",
    "Defensive Shift · Easier Dollar",
    "amber",
    "Utilities lead · Dollar easing",
  ],
  Q4: [
    "Slowdown / Tight USD",
    "Cooling Growth · Tighter Dollar",
    "red",
    "Utilities lead · Dollar firming",
  ],
};
const growthStudy = {
  kpis: [
    ["Live Weight", "0%", "Observational"],
    ["2009–26 CAGR", "10.44%"],
    ["Full-period CAGR", "8.42%"],
    ["Core correlation", "0.66"],
  ],
  caption: "Historical benchmarks · Strict t+2 · 5 bps one-way cost",
  headings: ["Study", "Performance"],
  rows: [
    [
      "2009–2026 · Batch 9",
      "10.44% CAGR · 8.5% vol",
      "Sharpe 1.053 · Holdout 1.062",
      "MaxDD −9.6% · COVID −8.8% · 2022 −0.9%",
    ],
    [
      "2001–2026 · Full 26-year audit",
      "8.42% CAGR · Sharpe 0.721",
      "MaxDD −23.7% · GFC −9.8%",
      "Correlation to 2-Signal Core 0.66",
    ],
  ],
  verdict:
    "Did not clear the research threshold (p=0.361 against the study benchmark). Paper tracking and observational context only through December 2027.",
};
let growthData = null,
  growthRequest = 0,
  growthPending = true;
const growthPercent = (n) =>
  n === 0
    ? "0.00%"
    : (n < 0 ? "−" : "+") +
      (Math.abs(n) < 0.005 ? "<0.005" : Math.abs(n).toFixed(2)) +
      "%";
function dollarWarning(proof, plain, detail = false) {
  if (!proof?.uup_divergence_warning || !Number.isFinite(proof.uup_divergence_bps)) return "";
  const gap = proof.uup_divergence_bps.toFixed(2) + (plain ? " basis points" : " bps");
  const explanation = detail && Number.isFinite(proof.tiingo_distance_pct) && Number.isFinite(proof.yahoo_distance_pct)
    ? " · Tiingo " + pct(proof.tiingo_distance_pct,3) + " vs. Yahoo " + pct(proof.yahoo_distance_pct,3) +
      ". The two sources differ on how far the dollar is from its average. A distribution can change earlier adjusted prices even when today's closes agree. This reading uses Tiingo."
    : "";
  return '<span class="dollar-gap">' + esc("Feed adjustment review · Dollar data differs by " + gap + explanation) + '</span>';
}
function renderGrowth() {
  const tile = $("growth"),
    g = shownGrowth(),
    plain = clientView();
  const label = g
    ? growthNames[g.live_quad][plain ? 1 : 0]
    : "Reading unavailable";
  const title = plain
    ? "Growth vs. Dollar · How this works"
    : "Growth vs. Dollar · " + label;
  const status = !g
    ? growthPending
      ? "Checking"
      : "Unavailable"
    : g.stale
      ? plain
        ? "Delayed"
        : "STALE"
      : plain
        ? label
        : g.live_quad;
  tile.title = title;
  tile.innerHTML =
    glyph("M3 18l6-8 4 3 8-9M3 6l6 7 4-3 8 9", 21) +
    signalCard(
      "Growth vs. Dollar",
      badge(
        status,
        !g ? "sky" : g.stale ? "amber" : growthNames[g.live_quad][2],
      ),
      "",
    );
  const data = tile.querySelector(".signal-data");
  const line = (label, value = "") => {
    const span = document.createElement("span");
    const iso = label.match(/\d{4}-\d\d-\d\d$/);
    if (iso) {
      const time = document.createElement("time");
      time.dateTime = time.textContent = iso[0];
      span.append(label.slice(0, iso.index), time);
    } else span.textContent = label;
    if (value) {
      const b = document.createElement("b");
      b.textContent = value;
      span.append(" ", b);
    }
    data.append(span);
  };
  if (!g) {
    line(
      growthPending
        ? "Checking the latest close…"
        : "Waiting for complete prices.",
    );
    return;
  }
  const m = g.metrics;
  data.insertAdjacentHTML("beforeend", dollarWarning(growthData?.verification, plain));
  if (g.stale)
    line(
      (plain ? label : g.live_quad) + " · " + g.stale_days + " sessions behind",
    );
  if (plain) {
    line("Industrials vs. utilities", growthPercent(m.xli_xlu_63d_pct));
    line("Dollar vs. average", growthPercent(m.uup_dist_ma126_pct));
  } else {
    line("XLI/XLU (63d)", growthPercent(m.xli_xlu_63d_pct));
    line("UUP vs 126d MA", growthPercent(m.uup_dist_ma126_pct));
  }
  if (g.month_end_quad)
    line(
      plain
        ? "Month-end · " + briefDate(g.as_of_month_end, false)
        : "Month-End: " + g.month_end_quad + " · " + g.as_of_month_end,
    );
  line(
    (g.stale ? "Last close · " : "Close · ") +
      (plain ? briefDate(g.as_of_live) : g.as_of_live),
  );
}
function growthClientDetail() {
  const g = shownGrowth(),
    m = g?.metrics;
  return (
    '<div class="everyday"><h3>How this works</h3><strong>' +
    (g
      ? (g.stale ? "Delayed · " : "") + growthNames[g.live_quad][1]
      : "Reading unavailable") +
    "</strong><p>Tracks whether industrial companies are outperforming utilities and whether the U.S. dollar is strengthening or easing. Informational only and does not change the model signal.</p>" +
    dollarWarning(growthData?.verification,true,true) +
    "<details><summary>See the underlying numbers</summary>" +
    (g
      ? row(
          "Industrials vs. utilities over three months",
          growthPercent(m.xli_xlu_63d_pct),
        ) +
        row(
          "Dollar vs. six-month average",
          growthPercent(m.uup_dist_ma126_pct),
        ) +
        para("Market close · " + briefDate(g.as_of_live)) +
        (g.month_end_quad
          ? para(
              briefDate(g.as_of_month_end) +
                " · " +
                growthNames[g.month_end_quad][1],
            )
          : "")
      : para("Waiting for complete prices.")) +
    "</details></div>"
  );
}
function growthInspection() {
  const g = shownGrowth(),
    m = g?.metrics,
    proof = growthData?.verification;
  const h = g ? g.last_12_month_ends : [];
  const live = g
    ? g.live_quad + " · " + growthNames[g.live_quad][0]
    : "Reading unavailable";
  const status = para(
    (g?.stale ? "STALE · " + g.stale_days + " sessions behind · " : "") +
      live +
      (g ? " · " + g.as_of_live : ""),
  );
  const matrix =
    '<section><h3>Market conditions · 0% authority</h3><div class="quad-grid">' +
    Object.entries(growthNames)
      .map(
        ([key, [name, , color, conditions]]) =>
          '<div class="study-kpi">' +
          badge(key, color) +
          "<strong>" +
          name +
          "</strong><span>" +
          conditions +
          "</span></div>",
      )
      .join("") +
    "</div></section>";
  const history =
    '<section><h3>Completed month-ends</h3><div class="quad-months">' +
    h
      .map(
        ({ month, quad }) =>
          '<span title="' +
          growthNames[quad][0] +
          '"><time datetime="' +
          month +
          '">' +
          month +
          "</time>" +
          badge(quad, growthNames[quad][2]) +
          "</span>",
      )
      .join("") +
    "</div>" +
    (h.length ? "" : para("Month-end history unavailable.")) +
    "</section>";
  const summary = para(
    historicalPanels ? "Industrials vs. utilities over 63 sessions and the dollar vs. its 126-session average. Observational only." : "Reads cyclical equity leadership (XLI/XLU 63d) and U.S. dollar trend (UUP vs 126d MA) — 0.66 correlation to 2-Signal Core. Observational context only. Engine v4.6.5 remains frozen.",
  );
  const overview =
    status + dollarWarning(proof,false,true) +
    (g
      ? row(
          "XLI/XLU (63d)",
          growthPercent(m.xli_xlu_63d_pct) +
            " · " +
            (m.cyc_up ? "Cyclicals Leading" : "Utilities Leading"),
        ) +
        row(
          "UUP vs 126d MA",
          growthPercent(m.uup_dist_ma126_pct) +
            " · " +
            (m.usd_up ? "Tightening" : "Easing"),
        ) +
        row(
          "Month-end",
          g.month_end_quad
            ? g.month_end_quad + " · " + g.as_of_month_end
            : "Unavailable",
        ) +
        para(
          "Adjusted closes · XLI and XLU via Yahoo Finance · UUP via " +
            (proof?.dollar === "Tiingo" ? "Tiingo" : "Yahoo Finance") +
            ". " +
            (historicalPanels ? "Historical window." : proof?.checked
              ? "Both sources checked at the close."
              : "Dual-source check incomplete."),
        ) +
        (Number.isFinite(proof?.yahoo_distance_pct) &&
        Math.abs(proof.yahoo_distance_pct - m.uup_dist_ma126_pct) > 0.005
          ? para(
              "Yahoo’s adjusted UUP history gives " +
                growthPercent(proof.yahoo_distance_pct) +
                ". The gauge uses Tiingo’s full adjusted window. Distribution timing can affect the comparison.",
            )
          : "")
      : "") +
    para(
      "Compare the industrials-to-utilities ratio with its value 63 trading sessions ago. Compare the dollar close with the mean of the latest 126 closes, including today. Ties count as defensive and easing respectively.",
    );
  return {
    title: "Growth vs. Dollar",
    html:
      panel("overview", overview) +
      panel(
        "research",
        status +
          summary +
          matrix +
          history +
          (historicalPanels ? "" : tearSheet("growth") +
          '<p class="source-note">Historical research only. UUP began trading in 2007. The longer study predates the live fund. Historical results do not guarantee future performance.</p>'),
      ),
  };
}
