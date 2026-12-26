// Drawer state is independent of both the allocation model and the simulator.
let deskTab = "research";
try {
  if (sessionStorage.getItem("hq_quant_tab") === "overview")
    deskTab = "overview";
} catch {}
function activeTab() {
  return (
    $("drawerTabs").querySelector('[aria-selected="true"]')?.dataset.tab ||
    "overview"
  );
}
function selectCardTab(tab, remember = false) {
  for (const button of $("drawerTabs").querySelectorAll("[data-tab]")) {
    const selected = button.dataset.tab === tab;
    button.tabIndex = selected ? 0 : -1;
    button.setAttribute("aria-selected", String(selected));
    $(button.getAttribute("aria-controls")).hidden = !selected;
  }
  if (remember && !clientView()) {
    deskTab = tab;
    try {
      sessionStorage.setItem("hq_quant_tab", tab);
    } catch {}
  }
}
function openCardTabs() {
  const bar = $("drawerTabs");
  bar.hidden = false;
  const options = [
    ["overview", "Overview"],
    ["research", clientView() ? "Research & History" : "Quant & Backtest"],
  ];
  const buttons = options.map(([id, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.id = id + "Tab";
    button.setAttribute("role", "tab");
    button.dataset.tab = id;
    button.setAttribute("aria-controls", id + "Panel");
    button.onclick = () => {
      selectCardTab(id, true);
      $("dialogBody").scrollTop = 0;
    };
    bar.append(button);
    return button;
  });
  bar.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? 1
          : 1 - buttons.indexOf(event.target);
    buttons[next]?.focus();
    buttons[next]?.click();
  };
  selectCardTab(clientView() ? "overview" : deskTab);
}
const panel = (key, body) =>
  '<div id="' +
  key +
  'Panel" class="card-panel" role="tabpanel" aria-labelledby="' +
  key +
  'Tab" tabindex="0" hidden>' +
  body +
  "</div>";
function meaning(key) {
  const { inputs: s, result: r, health: h, decision: d } = current;
  const ep = mode === "extra_patient_me";
  const count =
    r.lights === 1
      ? "1 of 2 signals passes."
      : r.lights + " of 2 signals pass.";
  switch (key) {
    case "share":
      if (h.withdraw)
        return "The confirmed allocation is unavailable. Wait for a verified decision.";
      if (h.stale || bundle.suspended || bundle.hold)
        return "New decisions are paused. The confirmed mix remains in effect.";
      if (ep)
        return "This is a comparison. Only the Month-End model sets the live allocation.";
      if (!sim && d.pending)
        return (
          "The confirmed " +
          d.pending.share +
          "% equity target takes effect at the next trading day’s close."
        );
      return (
        count +
        " That points to " +
        r.projected_share_pct +
        "% equity if these readings hold at month-end. The current allocation stays in effect until the next confirmed change."
      );
    case "trend":
      return ep
        ? passCount(s) +
            " closes met the trend test. The comparison needs at least 26."
        : "SPY is " +
            (r.trend_diff === 0
              ? "at"
              : fmt(Math.abs(r.trend_diff)) +
                "% " +
                (r.trend ? "above" : "below")) +
            " its 200-day average. The trend signal " +
            (r.trend ? "passes." : "does not pass.");
    case "credit":
      if (s.ratioInput)
        return (
          "This scenario tests a credit ratio against its average. Its credit signal " +
          (r.credit ? "passes." : "fails.")
        );
      return (
        "After the interest-rate adjustment, the return gap is " +
        pct(r.credit_spread) +
        ". " +
        (r.credit
          ? "The positive gap passes the credit test."
          : "The gap must be positive to pass.")
      );
    case "score":
      return (
        count +
        " The score is " +
        r.score +
        " out of 100, in the " +
        r.tier.toLowerCase() +
        " band. This number is separate from the percentage invested in stocks."
      );
    case "move":
      if (r.move_status.endsWith("MISSING"))
        return "One of the volatility readings is missing. A new observation window cannot start.";
      if (r.move_status === "DANGER")
        return "Volatility is elevated in both markets. The allocation still depends on trend and credit.";
      if (r.t11Start)
        return (
          r.t11SessionsRemaining +
          (r.t11SessionsRemaining === 1
            ? " trading day remains"
            : " trading days remain") +
          " in this observation window. " +
          (r.t11_tailwind
            ? "The earlier rise in stock volatility came with relatively calm bonds."
            : "The yield is high enough to cancel the favorable reading.")
        );
      return "There is no active volatility window. This reading leaves the stock allocation unchanged.";
    case "gate":
      return (
        "The yield sits " +
        fmt(s.t65, 1) +
        "% of the way up its recent range. " +
        (r.t65_gate
          ? "One primary signal passes, so the rate warning is active."
          : s.t65 > 80
            ? "The yield is high in its range, but the one-signal condition is absent."
            : "It is within the 80% warning threshold.")
      );
    case "breadth":
      if (!Number.isInteger(breadth?.count))
        return "A complete set of same-day prices is unavailable. No participation reading is shown.";
      return (
        breadth.count +
        " of 9 sectors closed above their own 50-day averages. " +
        (breadth.state === "WASHOUT"
          ? "Participation is unusually weak."
          : "This is above the unusually weak range of zero or one.")
      );
    case "calendar":
      return r.t18
        ? "September keeps the score at the bottom of its band without changing the allocation."
        : r.t62
          ? "The first six months of the third presidential year add the full 15 calendar points."
          : "The ordinary calendar setting contributes 10 of 15 points.";
  }
}
function overviewContent(key, item) {
  const { decision: d, result: r, inputs: s, health: h } = current;
  const ep = mode === "extra_patient_me",
    core = key === "trend" || key === "credit";
  const weight = ep
    ? "Comparison only · 0% live weight"
    : key === "share"
      ? "Applies to 20% of the portfolio"
      : core
        ? "50% of the allocation decision"
        : "Observation only · 0% weight";
  const metric = {
    share: h.withdraw ? "Unavailable" : d.share_in_force_pct + "% equity",
    trend: ep ? passCount(s) : pct(r.trend_diff),
    credit: signed(r.credit_bps, 0) + " bps",
    score: r.score + " / 100",
    calendar: r.calPts + " / 15",
    move: "VIX " + fmt(s.vix, 1) + " · MOVE " + fmt(s.move, 1),
    gate: sim ? fmt(s.t65, 1) + "% of range" : fmt(s.y10, 3) + "%",
    breadth: breadth?.count == null ? "Unavailable" : breadth.count + " of 9",
  }[key];
  const note =
    key === "share" ? '<p class="plot-label">Underlying equity trend</p>' : "";
  const notice =
    key === "share"
      ? para(
          "The two signals rank short-term downside risk. They do not forecast returns. This reading is not an order.",
        )
      : "";
  return (
    '<div class="overview-callout"><div class="reading-line"><strong>' +
    esc(metric) +
    "</strong><span>" +
    esc(weight) +
    "</span></div>" +
    para(meaning(key)) +
    "</div>" +
    '<section class="overview-text"><h3>What it measures</h3>' +
    para(item.definition) +
    "</section>" +
    note +
    '<div class="history" id="plot">Retrieving observations…</div>' +
    notice
  );
}
function allocationStudy() {
  const { drawdowns, losses, delays } = research.share;
  return (
    '<div class="study-box"><h4>' +
    (clientView() ? "Largest peak-to-trough loss" : "Maximum drawdown") +
    '</h4><table class="drawdowns"><thead><tr><th scope="col">Timing</th><th scope="col">' +
    (clientView() ? "Month-End" : "Base") +
    '</th><th scope="col">' +
    (clientView() ? "Low-Turnover" : "Extra-Patient") +
    "</th></tr></thead><tbody>" +
    drawdowns
      .map(
        ([label, a, b], i) =>
          "<tr" +
          (i === 1 ? ' class="planning"' : "") +
          '><th scope="row">' +
          esc(label) +
          "</th><td>" +
          esc(a) +
          "</td><td>" +
          esc(b) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table>" +
    para(
      "The planning estimate averages maximum losses across 21 calendar offsets.",
    ) +
    "</div>" +
    '<div class="study-box"><h4>Loss of at least 5% within 21 sessions</h4><div class="loss-rates">' +
    losses
      .map(
        ([label, rate]) =>
          "<div><span>" +
          esc(label) +
          ' days</span><strong class="' +
          label.toLowerCase() +
          '">' +
          esc(rate) +
          "</strong></div>",
      )
      .join("") +
    "</div>" +
    para("Share of days in each group followed by a loss of that size.") +
    "</div>" +
    '<div class="study-box"><h4>' +
    (clientView()
      ? "Month-End losses by trading time"
      : "Base drawdown by execution time") +
    "</h4>" +
    delays
      .map(([label, value]) =>
        row(
          clientView()
            ? label
                .replace("T+1", "Next day")
                .replace("T+2", "Second day")
                .replace("T+3", "Third day")
            : label,
          value,
        ),
      )
      .join("") +
    "</div>"
  );
}
function evidence(key, item) {
  const table = key === "share" ? allocationStudy() : "";
  const controls =
    key === "move" && !clientView()
      ? '<div class="study-box"><h4>63-session washout tests</h4>' +
        item.controls.map((pair) => row(...pair)).join("") +
        para(
          "The confidence interval for the joint control was strictly positive. The portfolio overlay reduced out-of-sample Sharpe versus a same-risk control.",
        ) +
        "</div>"
      : "";
  return (
    (key === "share"
      ? '<p class="study-label">' + esc(item.sample) + "</p>"
      : "") +
    (controls ? "" : para(item.history)) +
    table +
    controls
  );
}
function researchContent(key, item, detail) {
  if (clientView()) {
    return (
      "<section><h3>How it works</h3>" +
      para(item.rule) +
      "</section>" +
      "<section><h3>What the research found</h3>" +
      evidence(key, item) +
      "</section>" +
      "<section><h3>Why it matters</h3>" +
      para(item.governance) +
      "</section>" +
      '<p class="source-note">Source · Market Regime HQ research summary. Historical results do not guarantee future performance.</p>'
    );
  }
  const reference = {
    share: modeName(mode),
    trend: modeName(mode) + " · SPY",
    credit: "HYG / LQD",
    move: "T11",
    gate: "T65",
    breadth: "C06",
    calendar: "T62 / T18",
  }[key];
  const extra = {
    share:
      "Two equal 50% signals determine the month-end target. Execute at T+1 close, 3:45–3:55 PM ET on regular sessions, with defensive cash in FDRXX.",
    trend:
      "The study uses total-return closes. Live SPY trend uses the closing price, including equality. The comparison counts qualifying sessions without requiring a streak.",
    gate: "The rate warning requires exactly one passing signal and a position above 80%.",
    move: "A yield above 80% of its range neutralizes the tailwind.",
  }[key];
  const formula = detail.calculation + (extra ? para(extra) : "");
  const input =
    key === "score"
      ? detail.measure
      : '<details class="live-inputs"><summary>Current inputs</summary>' +
        detail.measure +
        "</details>";
  const backtest =
    (key === "move"
      ? para(
          "Fresh 63-session windows were tested against VIX-only and joint VIX + MOVE controls.",
        )
      : "") +
    (key === "gate"
      ? para(
          "In the amber regime, T65 lost to a strictly causal, expanding-window control using 20-day realized volatility (RV20).",
        )
      : evidence(key, item)) +
    '<p class="source-note">Source · Supplied Protocol v2.14 research summary. Historical results do not guarantee future performance.</p>';
  const governance =
    para(item.governance) +
    detail.authority +
    "<details><summary>Execution and disclosures</summary>" +
    detail.run +
    (key === "share" ? "" : executionNotes(current.decision, current.health)) +
    "</details>";
  const body = [
    ["Exact Formula & Rule", formula + input],
    ["Verified Historical Backtest", backtest],
    ["Protocol v2.14 Governance", governance],
  ]
    .map(
      ([heading, content]) =>
        '<section class="inspect-section"><h3>' +
        heading +
        "</h3>" +
        content +
        "</section>",
    )
    .join("");
  return (
    body +
    (reference
      ? '<p class="reference-id">Reference ID: ' + esc(reference) + "</p>"
      : "") +
    (key === "share"
      ? '<a class="audit-link" href="/files/">Open full audited CSVs &amp; SHA-256 receipts</a>'
      : "")
  );
}
function personaCard(key, detail) {
  const item = research[key];
  const title =
    key === "share" && mode === "extra_patient_me"
      ? "Low-Turnover Allocation"
      : item.title;
  return {
    title: !clientView() && labTags[key] ? title + " · " + labTags[key] : title,
    chart: detail.chart || (mode === "extra_patient_me" ? "EP" : "CORE_TREND"),
    html:
      panel("overview", overviewContent(key, item)) +
      panel("research", researchContent(key, item, detail)),
  };
}
