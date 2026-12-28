// The supplied audits use different samples and cost conventions. Keep their
// rows together and separate from both the dashboard study and live state.
const referenceReports = {
  trend: {
    title:
      "30-Year U.S. & Multi-Country Out-of-Sample Trend Audit (1996–2026) + 98-Year Century Check (1929–2026)",
    horizon: "1996–2026 · 5 bps per leg",
    kpis: [
      ["30Y Core Base", "9.93% CAGR"],
      ["Core MaxDD", research.trend.drawdowns30Y.base, "SPY " + research.trend.drawdowns30Y.spy],
      ["Low-Turnover CAGR", "11.24%", "0.707 Sharpe · p = 0.0087 vs. SPY"],
      ["Global OOS", "4/4 markets", "Beat buy & hold"],
    ],
    caption: "U.S. trend comparison · 1996–2026",
    last: "Offset tests",
    rows: [
      ["SPY Buy & Hold", "9.83%", "0.468", research.trend.drawdowns30Y.spy, "Baseline"],
      [
        "Month-End Model (Core Base)",
        "9.93%",
        "0.661",
        research.trend.drawdowns30Y.base,
        "21-date median DD " + research.trend.drawdowns30Y.median21,
      ],
      [
        "Low-Turnover Sleeve",
        "11.24%",
        "0.707",
        research.trend.drawdowns30Y.lowTurnover,
        "p = 0.43 vs. Base",
        "No significant advantage",
      ],
    ],
    weight: "50% · Binding Core leg",
    verdict:
      "The model more than halved the S&P 500 drawdown and beat buy & hold in all four international markets. In Japan’s 34-year bear market (1990–2024), the pure trend leg limited Core Base drawdown to -52.1%, versus -67.6% for Low-Turnover and -81.8% for the Nikkei.",
    pdf: "1hC73or35wicXiyJWhs9R-VXS8WyqOrp2",
  },
  credit: {
    title:
      "30-Year 2-Signal Core Sign-Off (1996–2026) & Live ETF Execution Audit (2007–2026)",
    horizon: "2007–2026 · 5 bps per leg",
    kpis: [
      ["Live month-end CAGR", "10.21%"],
      ["Live Sharpe", "0.773", "SPY 0.523"],
      ["Live MaxDD", "-17.1%", "21d median -26.7%"],
      ["Trade cadence", research.credit.tradeDaysPerYear.monthEnd + " days/yr"],
    ],
    caption: "Live ETF era · 63-session credit spread",
    last: "Trade days/yr",
    rows: [
      ["SPY Buy & Hold", "10.44%", "0.523", "-55.2%", "0.0"],
      ["2-Signal Core (Month-End)", "10.21%", "0.773", "-17.1%", research.credit.tradeDaysPerYear.monthEnd],
      ["2-Signal Core (21-Date Median)", "9.02%", "0.639", "-26.7%", research.credit.tradeDaysPerYear.median21],
      [
        "Daily Immediate Flip (Rejected)",
        "8.20%",
        "0.629",
        "-25.3%",
        research.credit.tradeDaysPerYear.daily,
        "49.4 bps/yr drag",
      ],
    ],
    weight: "50% · Binding Core leg",
    verdict:
      "The 63-session high-yield spread caught liquidity stress in 2008 and 2020 before the price averages turned. Pairing it with trend at month-end avoided the cost of daily reversals.",
    pdf: "1CuGSZmfsAaK0h61Y5mmeZtKqXEpVYhdf",
  },
  move: {
    title:
      "Isolated Volatility Divergence Backtest Audit (Live ETF Era, 2007–2026)",
    horizon: "2007–2026 · 2 bps round trip",
    kpis: [
      ["2008 GFC shield", "-6.0% DD", "SPY -55.2%"],
      ["2020 COVID shield", "-4.4% DD"],
      ["Treasury volatility", research.move.treasuryDays],
      ["Full era vs. Core", "p = 0.36–0.54", "Not significant"],
    ],
    caption: "Equity VIX vs. Treasury MOVE · " + research.move.controls[0][1] + " vs. VIX alone, depending on specification",
    last: "Control test",
    rows: [
      ["Core Base (Month-End)", "10.36%", "0.795", "-17.7%", "2022 DD -12.6%"],
      [
        "Core + Daily Systemic Override",
        "9.18%",
        "0.738",
        "-19.1%",
        "2022 DD -18.0%",
        "p = 0.359",
      ],
      [
        "Core + Calm-Bond Washout Only",
        "12.51%",
        "0.870",
        "-18.8%",
        "OOS Sharpe 0.995",
        "p = 0.288",
      ],
    ],
    weight: "0% · Risk and washout radar",
    verdict:
      "Divergence flagged the 2008 and 2020 liquidity crashes. Treasury volatility repeatedly pushed the override into cash in 2022. This signal provides context and leaves the Core allocation unchanged.",
    pdf: "1Dp_-zhJ7zsgIFwNsXpLSePe4n2Bmu-IG",
  },
  gate: {
    title:
      "v4.2 → v4.4 Evolution & Gated Rate-Stress Audit (Live ETF Era, 2007–2026)",
    horizon: "2007–2026 · Live ETF era",
    kpis: [
      ["Unconditional veto drag", research.gate.oldVeto.drag, "Reported in veto audit"],
      ["Amber-gated MaxDD", "-13.54%"],
      ["Amber-gated GFC DD", "-9.9%"],
      ["vs. Core Base", "p = 0.600", "Not significant"],
    ],
    caption: "10-year Treasury rate stress",
    last: "Switches/yr",
    rows: [
      ["Core Base (Locked)", "10.39%", "0.796", "-17.68%", "3.41"],
      ["Old Unconditional Rate Veto", research.gate.oldVeto.cagr, "—", research.gate.oldVeto.maxDD, "—"],
      [
        "Amber-Only Rate Gate (Shadow)",
        "10.50%",
        "0.819",
        "-13.54%",
        "5.99",
        "p = 0.600",
      ],
    ],
    weight: "0% · Observational context",
    verdict:
      "The veto audit reported a drag of " + research.gate.oldVeto.drag + ". The gated study found no statistically significant improvement over Core Base. Dashes indicate figures unavailable for the revised veto test.",
    pdf: "1LCKmBY7cdW_Ejx9tbnqesRAPAorlTG3C",
  },
  breadth: {
    title:
      "Protocol v2.13 Multi-Market Rescue Audit & Live ETF Shadow Test (1999–2026)",
    horizon: "1999–2026 · Multi-market audit",
    kpis: [
      ["Foreign bounce signal", "+2.03 pts", "Family p = 0.002"],
      ["Live shadow lift", "+44 bps/yr", "p = 0.595 · Not significant"],
      ["vs. plain 5% dip", "-0.004 Sharpe"],
      ["MaxDD impact", "-24% vs. -19%", "Mechanical buy rule"],
    ],
    caption: "Live ETF test · At most 1 of 9 sectors above its 50-day average",
    last: "Switches/yr",
    rows: [
      ["Core Base (Locked)", "10.39%", "0.796", "-17.68%", "3.41"],
      [
        "Core + Washout Boost (Shadow)",
        "10.83%",
        "0.808",
        "-17.68%",
        "3.51",
        "p = 0.595",
      ],
    ],
    weight: "0% · Context for waiting cash",
    verdict:
      "Breadth identifies short-term capitulation. A mechanical buy rule trailed a plain 5% dip control and deepened drawdowns. The shadow test gives no reason to change Core.",
    pdf: "1gfzZhsIgXRwT09GooRlYn4HUzhVpaUZl",
  },
  calendar: {
    title: "Protocol v2.13 Full-History Seasonal Audit (1928–2026)",
    horizon: "1928–2026 · 98 years",
    convention:
      "Model convention · Causal t+1 close, net of costs. The standalone September test excludes trading costs.",
    kpis: [
      ["Test horizon", "98 years", "1928–2026"],
      ["September exit vs. holding", research.calendar.septemberEdge, "Before costs"],
      ["Allocation authority", "0%"],
      ["Role", "Seasonal context"],
    ],
    caption: "Seasonality and Core policy",
    headings: ["Rule", "Finding"],
    rows: [
      ["Standalone September exit", research.calendar.septemberEdge + " ahead of holding"],
      ["September in the model", "Context score falls to its tier floor"],
      ["Core allocation", "Trend and credit retain full authority"],
    ],
    weight: "0% · Seasonal context",
    verdict:
      "Over 98 years, a standalone September exit finished ahead of holding before trading costs. The calendar carries 0% allocation weight.",
  },
};
function referenceFor(key) {
  if (key === "share") {
    const core = referenceReports.credit;
    return {
      ...core,
      caption: "Two-signal allocation · Live ETF era",
      weight: "100% · Two equal Core legs",
      verdict:
        "Trend and credit each determine half of the model allocation. The live ETF study compares month-end execution with daily trading and a median across 21 decision dates.",
    };
  }
  if (key === "score") {
    const r = current.result;
    return {
      title: "Context Score · Allocation and Tier Reference",
      horizon: (sim ? "Scenario" : "Reading") + " · " + current.inputs.day,
      convention: "Descriptive score · No standalone trades",
      kpis: [
        ["Core signals", r.lights + " of 2"],
        ["Tier", r.tier],
        ["Context points", r.rawCtx + " / 30"],
        ["Allocation weight", "0%"],
      ],
      caption: "How the score relates to Core",
      headings: ["Measure", "Reading"],
      rows: [
        ["Core projection", r.projected_share_pct + "% equities"],
        ["Tier floor", String(r.floor)],
        ["Context adjustment", "+" + r.bonus],
        ["Context score", r.score + " / 100"],
      ],
      weight: "0% · Market context",
      verdict:
        "The two signals set the tier. Calendar and rate conditions move the score inside that tier. The score has no independent trading rule or return series.",
    };
  }
  return referenceReports[key];
}

function quickView(key) {
  const report = referenceFor(key);
  const headings = report.headings || [
    "Strategy",
    "CAGR",
    "Sharpe",
    "MaxDD",
    report.last,
  ];
  const tiles = report.kpis
    .map(
      ([label, value, note]) =>
        "<div><dt>" +
        esc(label) +
        "</dt><dd>" +
        esc(value) +
        "</dd>" +
        (note ? '<dd class="ref-note">' + esc(note) + "</dd>" : "") +
        "</div>",
    )
    .join("");
  const rows = report.rows
    .map(([label, ...values]) => {
      const cells = headings
        .slice(1)
        .map(
          (name, i) =>
            '<td data-label="' +
            esc(name) +
            '">' +
            esc(values[i]) +
            (i === headings.length - 2 && values.length === headings.length
              ? "<small>" + esc(values.at(-1)) + "</small>"
              : "") +
            "</td>",
        )
        .join("");
      return '<tr><th scope="row">' + esc(label) + "</th>" + cells + "</tr>";
    })
    .join("");
  const scope =
    !governing() && ["share", "trend", "credit"].includes(key)
      ? '<p class="ref-note">Comparison Only · Weights describe the governing model.</p>'
      : "";
  const link = report.pdf
    ? '<a class="ref-link" target="_blank" rel="noopener noreferrer" href="https://drive.google.com/file/d/' +
      report.pdf +
      '/view?usp=drivesdk">Open Full Source PDF <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 13 3M4 3h9v9"/></svg></a>'
    : "";
  return (
    '<details class="quick-view"><summary>Research Reference — 1-Page Quick View <span aria-hidden="true">▾</span></summary>' +
    '<article class="ref-report"><div class="ref-head"><h3>' +
    esc(report.title) +
    "</h3><p>" +
    esc(report.horizon) +
    "</p><p>" +
    esc(report.convention || "Causal t+1 close, net of costs") +
    "</p></div>" +
    '<dl class="ref-kpis">' +
    tiles +
    '</dl><table class="ref-table' +
    (report.headings ? " qualitative" : "") +
    '"><caption>' +
    esc(report.caption) +
    "</caption>" +
    "<thead><tr>" +
    headings.map((h) => '<th scope="col">' + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows +
    "</tbody></table>" +
    '<aside class="ref-verdict"><h4>Protocol verdict · ' +
    esc(report.weight) +
    "</h4><p>" +
    esc(report.verdict) +
    "</p>" +
    scope +
    "</aside>" +
    link +
    "</article></details>"
  );
}
