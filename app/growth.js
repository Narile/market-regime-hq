// The live gauge is isolated from the model, historical replay and all what-ifs.
const growthNames = {
  Q1: [
    "Expansion / Easing USD",
    "Growth Leading · Easier Conditions",
    "green",
    "50% SPY / 20% IWD / 20% GLD / 10% IEF",
  ],
  Q2: [
    "Expansion / Tight USD",
    "Growth Leading · Stronger Dollar",
    "sky",
    "55% SPY / 15% UUP / 15% GLD / 15% BIL",
  ],
  Q3: [
    "Slowdown / Easing USD",
    "Defensive Shift · Easier Dollar",
    "amber",
    "35% SPY / 30% GLD / 25% IEF / 10% BIL",
  ],
  Q4: [
    "Slowdown / Tight USD",
    "Cooling Growth · Tighter Dollar",
    "red",
    "25% SPY / 25% GLD / 25% UUP / 25% BIL",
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
    [
      "2001–2026 · 50/50 with 2-Signal Core",
      "8.86% CAGR · 9.3% vol",
      "Sharpe 0.769 · p=0.126 vs 100% Core",
      "MaxDD −16.6% · 2022 −6.1%",
    ],
  ],
  verdict:
    "Did not clear Protocol v2.15 (p=0.361 vs REF_B). Paper tracking and observational context only through December 2027.",
};
let growthData = null,
  growthRequest = 0,
  growthPending = true;
function validateGrowth(data) {
  const g = data?.growth_dollar_quad,
    m = g?.metrics,
    h = g?.last_12_month_ends;
  const quad = (k) => typeof k === "string" && Object.hasOwn(growthNames, k);
  if (
    !g ||
    g.id !== "ca266_growth_dollar" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== g.stale_days >= 2 ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !Number.isFinite(m?.xli_xlu_63d_pct) ||
    !Number.isFinite(m?.uup_dist_ma126_pct) ||
    m.xli_xlu_63d_pct <= -100 ||
    m.uup_dist_ma126_pct <= -100 ||
    m.cyc_up !== m.xli_xlu_63d_pct > 0 ||
    m.usd_up !== m.uup_dist_ma126_pct > 0 ||
    g.live_quad !==
      (m.cyc_up ? (m.usd_up ? "Q2" : "Q1") : m.usd_up ? "Q4" : "Q3") ||
    !Array.isArray(h) ||
    h.length > 12
  )
    return null;
  const ends = monthEnds.filter((d) => d <= g.as_of_live).slice(-12);
  if (
    h.some(
      (v, i) =>
        !quad(v?.quad) ||
        !ends.some((d) => d.slice(0, 7) === v.month) ||
        (i > 0 && v.month <= h[i - 1].month),
    ) ||
    g.as_of_month_end !==
      (ends.find((d) => d.slice(0, 7) === h.at(-1)?.month) ?? null) ||
    g.month_end_quad !== (h.at(-1)?.quad ?? null)
  )
    return null;
  return data;
}
async function refreshGrowth() {
  const id = ++growthRequest;
  let data = null;
  try {
    const response = await fetch("/api/growth-dollar", {
      cache: "no-store",
      signal: hqDeadline(16000),
    });
    if (response.ok) data = validateGrowth(await response.json());
  } catch {
    /* No error from an observational endpoint can quarantine Core. */
  }
  if (id !== growthRequest) return;
  growthPending = false;
  growthData = data;
  if (bundle) {
    renderGrowth();
    if (inspected === "growth" && $("sheet").open) updateInspection("growth");
  }
}
function shownGrowth() {
  const g = growthData?.growth_dollar_quad;
  if (!g) return null;
  // On a sleeping tab, only increase the lag. Never advance a stored state.
  const end = sessions.findLast(
    (s) => s[2] + 900 <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (g.as_of_live > end) return null;
  const days = Math.max(
    g.stale_days,
    indexByDay.get(end) - indexByDay.get(g.as_of_live),
  );
  return { ...g, stale: days >= 2, stale_days: days };
}
const growthPercent = (n) =>
  n === 0
    ? "0.00%"
    : (n < 0 ? "−" : "+") +
      (Math.abs(n) < 0.005 ? "<0.005" : Math.abs(n).toFixed(2)) +
      "%";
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
    "</strong><p>Tracks whether industrial companies are outperforming utilities and whether the U.S. dollar is strengthening or easing. Informational only and does not change the core portfolio plan.</p>" +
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
    '<section><h3>Paper reference mixes · 0% authority</h3><div class="quad-grid">' +
    Object.entries(growthNames)
      .map(
        ([key, [name, , color, mix]]) =>
          '<div class="study-kpi">' +
          badge(key, color) +
          "<strong>" +
          name +
          "</strong><span>" +
          mix +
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
    "Reads cyclical equity leadership (XLI/XLU 63d) and U.S. dollar trend (UUP vs 126d MA) — 0.66 correlation to 2-Signal Core. Observational context only. Engine v4.6.5 remains frozen.",
  );
  const overview =
    status +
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
            (proof?.checked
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
          tearSheet("growth") +
          '<p class="source-note">CA266 · Historical research only. UUP began trading in 2007. The longer study predates the live fund. Historical results do not guarantee future performance.</p>',
      ),
  };
}
