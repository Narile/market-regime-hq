// Fixed study results come from the supplied research summary. Session readings
// come directly from the current view and never write back to the model.
function tearSheetData(key) {
  const { result: r } = current;
  const { share, credit, move } = research;
  const { drawdowns: dd, losses, delays } = share;
  const { drawdowns30Y } = research.trend;
  const { monthEnd, median21, daily } = credit.tradeDaysPerYear;
  const { oldVeto } = research.gate;
  const historical = ["Live Weight", "50%", "Authority"];
  const observational = ["Live Weight", "0%"];
  const controls = move.controls;
  const currentCount = Number.isInteger(breadth?.count)
    ? breadth.count + " of 9"
    : "Unavailable";
  switch (key) {
    case "growth": return growthStudy;
    case "share":
      return {
        kpis: [
          ["Live Weight", "100%", "Month-End"],
          ["Low-Turnover CAGR", share.lowTurnoverCagr, "21d avg"],
          ["21-Day Avg MaxDD", dd[1][1], "Month-End"],
          ["30-Yr Core MaxDD", drawdowns30Y.base, "1996–2026"],
        ],
        caption: share.sample + " · Archived study (BIL) and 30-year comparison",
        headings: ["Model / test", "Drawdown and outcome"],
        rows: [
          [
            "Month-End Model (Base)",
            dd[0][1] + " month-end · " + dd[1][1] + " avg",
            dd[2][1] + " worst offset · " + share.trips + " defensive trips",
            "2008–09 saved " + share.savings,
          ],
          [
            "Low-Turnover Sleeve",
            dd[0][2] + " month-end · " + dd[1][2] + " avg",
            dd[2][2] + " worst offset · " + share.lowTurnoverCagr + " CAGR",
          ],
          [
            "30-Yr Core (1996–2026)",
            drawdowns30Y.base + " month-end MaxDD",
            drawdowns30Y.median21 + " median across 21 decision dates",
            drawdowns30Y.spy + " SPY buy & hold",
          ],
          [
            "Crash-Tail Triage",
            "≥5% loss within 21 sessions",
            losses
              .map(([label, value]) => label + "\u00a0" + value)
              .join(" · "),
          ],
        ],
        verdict:
          "The two primary signals rank near-term crash risk. A loss of at least 5% within 21 sessions was " +
          share.crashRatio +
          " as frequent on Red days as on Green days.",
        timing: delays
          .map(
            ([label, value]) => label.replace(" ", "\u00a0") + "\u00a0" + value,
          )
          .join(" → "),
      };
    case "trend":
      return {
        kpis: [
          historical,
          ["Horizon", "30-Yr (1996–2026)", "Live ETFs: 2007–2026"],
          ["30-Yr Core MaxDD", drawdowns30Y.base],
          ["Parameter Plateau", "Flat", "Pass"],
        ],
        caption: "U.S. trend study · 1996–2026 · 5 bp per leg",
        headings: ["Strategy", "30-Yr MaxDD"],
        rows: [
          ["Core Base · month-end", drawdowns30Y.base],
          ["Core Base · 21-date median", drawdowns30Y.median21],
          ["Low-Turnover Sleeve", drawdowns30Y.lowTurnover],
          ["SPY buy & hold", drawdowns30Y.spy],
        ],
        verdict:
          "The long-term trend filter carries half the allocation decision. Neighboring lookbacks produced similar results, with no sharp drop at the selected horizon.",
      };
    case "credit":
      return {
        kpis: [
          historical,
          ["Sample", "233", "Month-ends"],
          ["Raw-Price Flips Cut", credit.flips],
          ["Proxy Splice Error", credit.disagreement, "Excluded"],
        ],
        caption: "63-day spread · Dividend-adjusted returns",
        headings: ["Price series", "Control result"],
        rows: [
          [
            "Total-Return HYG/LQD",
            credit.errors + " dividend-drop errors",
            "Live ETFs since 2007",
          ],
          [
            "Raw-Price HYG/LQD",
            credit.flips + " false flips",
            "Dividend drops",
          ],
          [
            "Pre-2007 VWEHX/FBNDX proxy",
            credit.mismatches + " = " + credit.disagreement + " disagreement",
            "Excluded from live claims",
          ],
          [
            "Trade days per year",
            monthEnd + " month-end · " + median21 + " median across 21 dates",
            daily + " with daily switching",
          ],
        ],
        verdict:
          "High-yield credit relative to investment-grade credit can flag systemic stress early. The 50% credit signal requires total returns to avoid false flips on dividend dates.",
      };
    case "move":
      return {
        kpis: [
          observational,
          ["Washout Edge", controls[1][1]],
          ["OOS Sharpe Drag", controls[2][1]],
          ["Status", "Radar Only"],
        ],
        caption: "Fresh 63-day windows · Control tests",
        headings: ["Comparison", "Result"],
        rows: [
          ["Fresh start vs. VIX only", controls[0][1], "Varies by specification"],
          ["Fresh start vs. joint VIX + MOVE", controls[1][1], move.interval],
          [
            "Portfolio overlay, out of sample",
            controls[2][1] + " Sharpe",
            "vs. same-risk control",
          ],
          ["Treasury volatility", move.treasuryDays],
        ],
        verdict:
          "Fresh cross-asset stress signals beat both controls. Trading the overlay reduced out-of-sample Sharpe, so the signal remains on the radar with 0% allocation weight.",
      };
    case "gate":
      return {
        kpis: [
          ["Live Weight", "0%"],
          ["Control", "Causal RV20"],
          ["OOS Edge", "None"],
          ["Status", "Context Only"],
        ],
        caption: "10-year Treasury yield · Controlled audit",
        headings: ["Rate and volatility test", "Verdict"],
        rows: [
          ["Yield stress in the Amber regime", "Lost to RV20"],
          ["Strictly causal expanding RV20", "Stronger control"],
          ["Out-of-sample edge for yield stress", "None"],
          [
            "Old unconditional rate veto",
            oldVeto.drag + " reported drag",
            oldVeto.cagr + " CAGR · " + oldVeto.maxDD + " MaxDD",
          ],
        ],
        verdict:
          "Rate pressure helps explain market conditions. It failed to beat a simple causal volatility baseline and carries no allocation weight.",
      };
    case "breadth":
      return {
        kpis: [
          ["Live Weight", "0%"],
          [
            "Current",
            currentCount,
            Number.isInteger(breadth?.count) ? "Sectors" : "",
          ],
          ["Authority", "Observational"],
          ["Status", "Radar Only"],
        ],
        caption: breadth
          ? "Sector participation · " +
            breadth.day +
            (breadthFromCache ? " · Cached" : "")
          : "Sector participation · Awaiting data",
        headings: ["Participation measure", "Reading"],
        rows: [
          ["Above the 50-day average", currentCount],
          ["Washout threshold", "0 or 1 of 9"],
          ["Current status", breadth?.state || "Unavailable"],
        ],
        verdict:
          "Breadth tracks participation across nine S&P sectors. Only the two primary signals can change the allocation.",
      };
    case "calendar":
      return {
        kpis: [
          ["Live Weight", "0%"],
          ["Context Points", r.calPts + " / 15"],
          ["Sample Power", "Concentrated"],
          ["Status", "Context Only"],
        ],
        caption: "Presidential cycle · Calendar points",
        headings: ["Calendar window", "Score contribution"],
        rows: [
          ["Current window", r.calPts + " / 15"],
          ["Year 3, January through June", "15 / 15"],
          ["Ordinary window", "10 / 15"],
          ["September", "Tier floor"],
        ],
        verdict:
          "Over 98 years, the September exit finished " +
          research.calendar.septemberEdge +
          " ahead of holding before trading costs. Year 3 gains were concentrated in a few cycles. Calendar effects carry 0% allocation weight.",
      };
    case "score":
      return {
        kpis: [
          ["Live Weight", "0%"],
          ["Formula", "Piecewise Tier"],
          ["Current", r.score + " / 100", r.tier],
          ["Status", "Climate Gauge"],
        ],
        caption: sim
          ? "Scenario score · " + r.tier
          : "Score reconciliation · " + r.tier,
        headings: ["Score component", "Current value"],
        rows: [
          ["Tier floor", r.floor],
          ["Applied context", r.rawCtx + " / 30"],
          ["Tier width", r.span],
          ["Context score", r.score + "/100"],
        ],
        equation: scoreEquation(r),
        verdict:
          "The score summarizes market conditions within the tier set by the two primary signals. It has 0% weight and never changes portfolio allocation.",
      };
  }
}

function tearSheet(key) {
  const study = tearSheetData(key);
  const tiles = study.kpis
    .map(
      ([label, value, note], index) =>
        '<div class="study-kpi"><dt>' +
        esc(label) +
        "</dt><dd" +
        (index === 0
          ? ' class="' + (value === "0%" ? "observed" : "authority") + '"'
          : "") +
        ">" +
        esc(value) +
        "</dd>" +
        (note ? '<dd class="kpi-note">' + esc(note) + "</dd>" : "") +
        "</div>",
    )
    .join("");
  const rows = study.rows
    .map(
      ([label, value, ...notes]) =>
        '<tr><th scope="row">' +
        esc(label) +
        "</th><td><strong>" +
        esc(value) +
        "</strong>" +
        notes.map((note) => "<small>" + esc(note) + "</small>").join("") +
        "</td></tr>",
    )
    .join("");
  return (
    '<article class="tear-sheet" aria-label="Research summary">' +
    '<dl class="study-kpis">' +
    tiles +
    "</dl>" +
    (!governing() && ["share", "credit", "trend"].includes(key)
      ? '<p class="study-scope">Weights refer to the governing policy. This comparison has 0% live weight.</p>'
      : "") +
    '<table class="study-comparison"><caption>' +
    esc(study.caption) +
    "</caption><thead><tr>" +
    study.headings
      .map((text) => '<th scope="col">' + esc(text) + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    rows +
    "</tbody></table>" +
    (["share", "trend"].includes(key)
      ? '<p class="study-scope">' + esc(research.share.replayNote) + "</p>"
      : "") +
    (study.equation
      ? '<div class="score-equation">' + study.equation + "</div>"
      : "") +
    '<aside class="study-verdict"><h3>Protocol '+(key==="growth"?"v2.15":"v2.14")+' · Verdict</h3><p>' +
    esc(study.verdict) +
    "</p>" +
    (study.timing
      ? '<p class="delay-line"><b>Execution delay · Archived Base MaxDD (BIL)</b>' +
        esc(study.timing) +
        "</p>"
      : "") +
    '<a class="audit-link" href="/files/">'+(key==="growth"?"Audit &amp; files":"Research CSV &amp; ledger receipts")+' <span aria-hidden="true">→</span></a></aside></article>'
  );
}
