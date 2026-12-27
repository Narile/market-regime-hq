// Presentation only. Nothing here writes a decision, calculates a live signal,
// or uses chart history to decide a trade.
let forceOverview = false,
  returnSpot,
  baseline = null,
  edits = [],
  scenarioBreadth = null;
const glyph = (path, size = 17) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
  path +
  '"/></svg>';
const arrowIcon = glyph("M6 18 18 6M7 6h11v11", 15);
const dayOf = (d) => sessions[indexByDay.get(d)];
const dayTime = (d) =>
  dayOf(d)
    ? (dayOf(d)[2] - dayOf(d)[1] === 12600 ? "1:00" : "4:00") + " PM ET"
    : "No scheduled close";
const dayLong = (d) =>
  d ? shortDate(d) + ", " + d.slice(0, 4) : "Date unavailable";
const isEP = () => mode === "extra_patient_me";

function precise(n, places = 2, sign = false) {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const digits =
    abs === 0
      ? places
      : Math.min(11, Math.max(places, 1 - Math.floor(Math.log10(abs))));
  return (
    (n < 0 ? "−" : sign && n > 0 ? "+" : "") +
    (abs > 0 && abs < 1e-11 ? abs.toExponential(3) : abs.toFixed(digits))
  );
}
const countOf = (s) =>
  s.epPassCount != null && s.epPct === (100 * s.epPassCount) / 126
    ? s.epPassCount
    : null;
const spreads = (r) => precise(r.credit_bps, 2, true) + " bp";
const trends = (s, r) =>
  isEP()
    ? countOf(s) != null
      ? countOf(s) + " / 126"
      : precise(s.epPct, 2) + "%"
    : precise(r.trend_diff, 2, true) + "%";
const modeText = () => (governing() ? "Governing Policy" : "Comparison Only");
function reviewInfo(d) {
  const when = d.pending?.day || d.next_decision_date_et;
  const next = dayOf(when) && sessions[indexByDay.get(when) + 1];
  const window = next
    ? (next[2] - next[1] === 12600 ? "12:45–12:55" : "3:45–3:55") + " PM ET"
    : "Unavailable";
  return { when, next, window };
}
function riskText(v, key) {
  const message = v.withheld || quarantineReason || "";
  const ticker = key === "credit" ? /HYG|LQD|credit/i : /SPY|SMA|trend/i;
  const dispute = (eod?.divergent || [])
    .concat(eod?.pending || [])
    .filter((x) => ticker.test(x));
  if (dispute.length)
    return "Verify " + dispute.join(", ") + " · Feed disagreement";
  if (message && ticker.test(message)) return readerText(message);
  if (v.health.stale || message) return "Prior reading · " + v.inputs.day;
  return "";
}
function threshold(v, key) {
  const { inputs: s, result: r } = v,
    credit = key === "credit",
    ep = !credit && isEP(),
    count = countOf(s);
  const pass = credit ? r.credit : r.trend;
  const note = credit
    ? "Spread > 0 bp"
    : ep
      ? "At least 26 of 126"
      : "SPY ≥ 200-day average";
  const diff = credit
    ? r.credit_bps
    : ep
      ? count === null
        ? s.epPct - 20
        : count - 26
      : r.trend_diff;
  const near = sim
    ? ep
      ? count === 25 || count === 26
      : Math.abs(diff) <= (credit ? 15 : 0.15)
    : bundle.daily.nearTies[credit ? "credit" : mode];
  const value = credit ? spreads(r) : trends(s, r);
  const scale = Math.max(credit ? 100 : ep ? 26 : 1, Math.abs(diff) * 1.2);
  const need = credit
    ? pass
      ? "Fails at 0 bp or below"
      : diff === 0
        ? "Needs a positive spread"
        : "Passes above 0 bp"
    : ep
      ? count === null
        ? "Scenario pass rate · 20% boundary"
        : pass
          ? "Fails at 25 qualifying closes"
          : "Needs " + (26 - count) + " more net passes"
      : (pass ? "Fails below $" : "Passes at $") +
        precise(s.sma, Math.abs(s.spy - s.sma) < 0.02 ? 6 : 2) +
        " at this average";
  return {
    value,
    pass,
    note,
    need,
    near,
    position: 50 + (diff / scale) * 50,
    credit,
    ep,
    diff,
  };
}
function renderDriver(key, v) {
  const t = threshold(v, key),
    warning = riskText(v, key),
    button = $(key);
  const client = clientView();
  const price = client
    ? t.credit
      ? "High-yield vs. investment-grade credit (3-month)"
      : t.ep
        ? "Days the S&P 500 held its long-term trend"
        : "S&P 500 vs. its 200-day average"
    : t.credit
      ? v.inputs.ratioInput
        ? "Test ratio"
        : "HYG − 0.42 × LQD · 63 sessions"
      : t.ep
        ? "SPY closes at or above average"
        : "SPY $" + fmt(v.inputs.spy) + " / $" + fmt(v.inputs.sma);
  let value = t.value,
    boundary = t.note,
    direction = t.need;
  if (client) {
    if (t.credit) {
      value = warning ? "On hold" : t.pass ? "Supportive" : "Cautious";
      boundary =
        t.diff === 0
          ? "At threshold"
          : t.pass
            ? "Above threshold"
            : "Below threshold";
      direction = t.pass
        ? "Credit supports equities"
        : "Credit must turn positive to pass";
    } else {
      boundary = t.ep
        ? "26 days required"
        : t.diff === 0
          ? "At average"
          : t.pass
            ? "Above average"
            : "Below average";
      direction = t.ep
        ? "Based on the last 126 trading days"
        : t.pass
          ? "Price must stay at or above average"
          : "Price must reach its average to pass";
    }
  }
  button.dataset.tone = warning ? "amber" : t.pass ? "green" : "red";
  button.innerHTML =
    '<span class="driver-header"><strong>' +
    research[key].title +
    "</strong>" +
    (t.near ? badge("Near-Tie", "amber") : "") +
    badge(warning ? "REVIEW" : t.pass ? "PASS" : "FAIL", button.dataset.tone) +
    "</span>" +
    '<span class="driver-metric"><b>' +
    esc(value) +
    '</b><span class="spark" id="' +
    key +
    'Trace"></span></span>' +
    '<span class="market-label">' +
    esc(price) +
    "</span>" +
    '<span class="needle" style="--pin:' +
    t.position +
    '%" aria-hidden="true"><i></i></span>' +
    '<span class="boundary"><span>' +
    boundary +
    "</span><span>50% weight</span></span>" +
    '<span class="distance">' +
    esc(warning || direction) +
    arrowIcon +
    "</span>";
}
function renderDesk(v) {
  const { inputs: s, result: r, decision: d, health: h } = v,
    shadow = !governing();
  const { when, next, window: windowText } = reviewInfo(d);
  const paused = v.withheld || h.stale || h.withdraw;
  $("workspace").hidden = false;
  document.body.dataset.roleView = shadow ? "comparison" : "governing";
  document.body.dataset.scenario = sim ? "active" : "live";
  $("policyToggle").innerHTML =
    "<span>" +
    (isEP() ? "Low-Turnover" : "Month-End") +
    "</span><strong>" +
    modeText() +
    "</strong>" +
    glyph("m6 9 6 6 6-6", 15);
  $("brief").disabled = false;
  $("policyToggle").disabled = document.body.classList.contains("briefing");
  $("marketDay").textContent =
    dayLong(bundle.day) +
    " · " +
    (bundle.locked
      ? dayTime(bundle.day)
      : prettyTime(bundle.as_of).slice(0, 5) + " ET · Provisional");
  $("briefEvidence").textContent = [
    sim ? "Simulation · No orders" : modeText(),
    policyName(mode),
    $("marketDay").textContent,
    eod?.state === "verified"
      ? "SPY, HYG and LQD verified by Yahoo and Tiingo"
      : "Yahoo Finance · " + $("eodStatus").textContent,
    "VIX, MOVE and 10Y single-source",
    "20% volatility-sensitive cohort only",
    "Holdings and fills unverified",
    "Engine " + spec.engineVersion,
  ].join(" · ");
  $("marketDay").title =
    "NYSE market session · " +
    bundle.day +
    " · Scheduled close " +
    dayTime(bundle.day) +
    " · Data captured " +
    prettyTime(bundle.as_of);
  const flag = shadow
    ? "Comparison Only"
    : paused
      ? "Prior model target"
      : "Confirmed model target";
  $("sifModeLabel").textContent = h.withdraw ? "Allocation unavailable" : flag;
  $("posture").textContent = shadow
    ? "NON-BINDING"
    : paused
      ? "ON HOLD"
      : "IN FORCE";
  $("posture").className = "policy-flag";
  $("targetCaveat").textContent =
    !paused &&
    fillTime(d.decision_date_et) &&
    et(fillTime(d.decision_date_et)).day === et(now()).day &&
    !shadow &&
    now() >= fillTime(d.decision_date_et)
      ? "Model Target Effective (Assumes Execution)"
      : "Execution unverified";
  $("targetReason").textContent = paused
    ? readerText(v.withheld || "New decisions suspended. Check the inputs.")
    : shadow
      ? "Comparison only. " + policyName(bundle.governingPolicy) + " governs."
      : sim
        ? "Live target locked · Scenario changes the projection only."
        : d.pending
          ? "The prior target holds until the next session’s close."
          : d.share_in_force_pct === r.projected_share_pct
            ? "Unchanged since last review. The signals still match this target."
            : "Target unchanged. Only a month-end close can reset it.";
  $("modelWeight").textContent = shadow
    ? "Comparison Only · 0% live"
    : "Two signals · 50% each";
  $("hero").classList.toggle("paused", !!paused);
  const pending = !sim && d.pending,
    same = !pending && !sim && d.share_in_force_pct === r.projected_share_pct;
  $("projectionTitle").textContent = paused
    ? "Decision withheld"
    : pending
      ? "Pending model target"
      : sim
        ? "Scenario projection"
        : shadow
          ? "Comparison projection"
          : "Month-end projection";
  $("projSummary").hidden = !!paused || same;
  $("signalCount").textContent = pending ? "Locked" : r.lights + " of 2 pass";
  $("signalCount").hidden = !!paused;
  $("projectionNote").textContent = paused
    ? "Hold prior allocation. New locks suspended."
    : pending
      ? "Model target effective " +
        (next
          ? shortDate(next[0]) + " at " + dayTime(next[0])
          : "at the next close") +
        " (assumes execution)."
      : sim
        ? "Illustration only · No orders"
        : same
          ? "No projected change."
          : shadow
            ? "Comparison only · No execution."
            : "If the signals hold at the review close.";
  $("sifNext").previousElementSibling.textContent = pending
    ? "Locked"
    : "Review";
  $("sifNext").parentElement.dataset.clock = dayTime(when);
  $("sifNext").hidden = !!pending;
  let locked = $("lockedDate");
  if (!locked) {
    locked = document.createElement("span");
    locked.id = "lockedDate";
    $("sifNext").after(locked);
  }
  locked.hidden = !pending;
  locked.textContent = shortDate(when);
  $("nextLabel").textContent = pending ? "T+1 window" : "Earliest T+1";
  $("nextWindow").textContent =
    shadow || sim
      ? "No orders"
      : next
        ? shortDate(next[0]) + " · " + windowText
        : "Await next session";
  $("nextWindow").title = next
    ? "Effective at " + dayTime(next[0]) + " · Assumes execution"
    : "";
  for (const k of ["trend", "credit"]) renderDriver(k, v);
  $("audit").innerHTML = signalCard(
    "Context Score (0–100)",
    '<span class="pill ' +
      r.tier.toLowerCase() +
      '"><strong id="scoreVal">' +
      r.score +
      "</strong> " +
      esc(r.tier) +
      "</span>",
    clientView()
      ? {
          RED: "Unfavorable market conditions",
          AMBER: "Mixed market conditions",
          GREEN: "Favorable market conditions",
        }[r.tier]
      : "Tier " + r.range.join("–") + " · " + r.rawCtx + "/30 pts",
  );
  const year = Number(v.date.slice(0, 4)) % 4 || 4;
  $("calendar").innerHTML = signalCard(
    signalNames.calendar,
    r.t18
      ? badge("SEPTEMBER", "amber")
      : r.t62
        ? badge("YEAR 3", "green")
        : badge("NEUTRAL", "sky"),
    clientView()
      ? r.t18
        ? "September caution"
        : r.t62
          ? "Favorable seasonal window"
          : "No seasonal effect"
      : "Cycle year " + year + " · " + r.calPts + "/15 pts",
  );
  $("gate").innerHTML = signalCard(
    signalNames.gate,
    badge(r.t65_gate ? "ACTIVE" : "CLEAR", r.t65_gate ? "amber" : "sky"),
    clientView()
      ? r.t65_gate
        ? "High yields add pressure"
        : r.ratePts === 0
          ? "Yields are high in their range"
          : "10-year yields within normal range"
      : (sim ? "Scenario" : fmt(s.y10, 3) + "%") +
          " · " +
          fmt(s.t65, 1) +
          "% of range",
  );
  $("move").innerHTML = t11Card(s, r);
  $("move").dataset.state = r.move_status;
  renderScenario();
}
function decorateContext(v) {
  if (sim && scenarioBreadth != null)
    $("breadth").innerHTML = signalCard(
      signalNames.breadth,
      badge("WASHOUT", "amber"),
      "Scenario · 1 of 9 above average",
    );
  for (const [id, icon] of Object.entries({
    audit: "M3 18a9 9 0 1 1 18 0M12 15l5-6M4 18h16",
    move: "M2 12h5l3-9 4 18 3-9h5",
    gate: "M3 17 10 10l4 4 7-9M14 5h7v7",
    breadth: "M3 20h18M5 16V9m5 7V4m5 12v-5m5 5V7",
    calendar: "M3 6h18v15H3zM7 3v5m10-5v5M3 11h18M8 16h3",
  })) {
    const b = $(id);
    b.insertAdjacentHTML("afterbegin", glyph(icon, 21));
  }
  paintCompare(v);
}
function deskSummary() {
  const { inputs: s, result: r, decision: d, health: h } = current;
  const { when, next, window: windowText } = reviewInfo(d);
  return [
    sim
      ? "SIMULATION · " + baseline?.day + " baseline · No live records changed"
      : null,
    "Market Regime HQ · " +
      $("marketDay").textContent +
      " · Engine " +
      spec.engineVersion,
    "Governing Policy · " +
      policyName(bundle.governingPolicy) +
      (governing() ? "" : "\nComparison Only · " + policyName(mode)),
    ...current.warnings.map((w) => displayWarning(w, waitingForClose)),
    $("sifModeLabel").textContent +
      " · " +
      (h.withdraw
        ? "Unavailable"
        : d.share_in_force_pct +
          "% Equities / " +
          (100 - d.share_in_force_pct) +
          "% T-Bills") +
      " · Decided " +
      d.decision_date_et,
    current.withheld
      ? "Decision withheld"
      : d.pending && !sim
        ? "Pending " + d.pending.share + "% Equities · Locked " + d.pending.day
        : (sim ? "Scenario " + s.day : "Month-end projection") +
          " · " +
          r.projected_share_pct +
          "% Equities · " +
          r.lights +
          " of 2 pass",
    "Equity Trend · " +
      trends(s, r) +
      " · " +
      (r.trend ? "Pass" : "Fail") +
      " · SPY $" +
      fmt(s.spy) +
      " vs. $" +
      fmt(s.sma),
    "Credit Spread · " +
      spreads(r) +
      " · " +
      (r.credit ? "Pass" : "Fail") +
      (s.ratioInput
        ? " · Test ratio"
        : " · HYG " +
          precise(s.hyg, 4, true) +
          "% / LQD " +
          precise(s.lqd, 4, true) +
          "% total return"),
    "Context Score (0–100) · " +
      r.score +
      " " +
      r.tier +
      " · 0% allocation weight",
    "Next review " +
      d.next_decision_date_et +
      " · " +
      dayTime(d.next_decision_date_et),
    next && !sim && governing()
      ? "T+1 close " + next[0] + " · " + windowText + " · Assumes execution"
      : null,
    eodLabel(eod) +
      " · Holdings and fills unverified. This reading is not an order.",
  ]
    .filter(Boolean)
    .join("\n");
}
function captureReturn() {
  returnSpot = { node: document.activeElement, y: window.scrollY };
}
function restoreReturn() {
  if (!returnSpot) return;
  const { node } = returnSpot;
  const target = node?.isConnected
    ? node
    : node?.id
      ? $(node.id)
      : node?.dataset.driver
        ? document.querySelector('[data-driver="' + node.dataset.driver + '"]')
        : null;
  target?.focus({ preventScroll: true });
  if (window.scrollY !== returnSpot.y)
    window.scrollTo({ top: returnSpot.y, behavior: "instant" });
  returnSpot = null;
}
function prependContext(v) {
  const text = [
    sim ? "Simulation · " + v.inputs.day + " · Locked " + baseline?.day : null,
    !governing() ? "Comparison Only" : null,
    v.withheld ? "Decision withheld" : null,
  ].filter(Boolean);
  if (text.length)
    $("dialogContext").insertAdjacentHTML(
      "afterbegin",
      '<b class="amber">' + esc(text.join(" · ")) + "</b> ",
    );
}
function closePolicy() {
  $("modes").hidden = true;
  $("policyToggle").setAttribute("aria-expanded", "false");
}
function showDriver(k) {
  forceOverview = true;
  $(k).click();
}
function startBaseline() {
  if (baseline) return;
  baseline = {
    day: bundle.day,
    lockedAt: bundle.lockedAt,
    source: bundle,
    channel: mode,
  };
}
function saveUndo() {
  edits.push({ sim, mode, breadth: scenarioBreadth });
  if (edits.length > 60) edits.shift();
}
function clearBaseline() {
  baseline = null;
  edits = [];
  scenarioBreadth = null;
}
function renderScenario() {
  $("simFrame").hidden = !sim;
  $("undoChange").disabled = !edits.length;
  for (const id of ["alerts", "settings", "feedback"]) $(id).disabled = !!sim;
  for (const id of ids) {
    const key = { date: "day", spy_sma200: "sma", t65_pct: "t65" }[id] || id;
    $("in_" + id).classList.toggle(
      "edited",
      !!sim && sim.inputs[key] !== baseline?.source.inputs[key],
    );
  }
  if (!sim) {
    $("simFrame").replaceChildren();
    return;
  }
  const base = baseline?.source || bundle;
  const live = base.daily.results[mode];
  const edited = Object.keys(sim.inputs)
    .filter((k) => ids.includes(k) || k === "day" || k === "sma" || k === "t65")
    .filter((k) => sim.inputs[k] !== base.inputs[k]);
  const names = edited.map(
    (k) =>
      ({
        day: "date",
        sma: "200-day avg",
        t65: "yield range",
        epPct: "pass rate",
        credit: "test credit",
        credit_sma200: "test average",
      })[k] || k.toUpperCase(),
  );
  if (sim.stale) names.push("missed close");
  if (scenarioBreadth != null) names.push("breadth");
  $("simFrame").innerHTML =
    "<strong>Simulation · " +
    esc(sim.inputs.day) +
    "</strong><span>Locked baseline · " +
    base.day +
    " · " +
    live.projected_share_pct +
    "% projected</span><span>Scenario · " +
    current.result.projected_share_pct +
    "% projected</span><small>Edited · " +
    esc(names.join(", ") || "test inputs") +
    " · No live records changed</small>";
}
function installDesk() {
  $("policyToggle").onclick = () => {
    $("modes").hidden = !$("modes").hidden;
    $("policyToggle").setAttribute("aria-expanded", String(!$("modes").hidden));
    if (!$("modes").hidden) $(isEP() ? "btnEP" : "btnBase").focus();
  };
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".model-chooser")) closePolicy();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("modes").hidden) {
      closePolicy();
      $("policyToggle").focus();
      return;
    }
    if (
      $("sheet").open ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) ||
      e.target.isContentEditable
    )
      return;
    if (e.key === "Escape" && document.body.classList.contains("briefing"))
      $("brief").click();
    if (e.key === "?" && current)
      dialog(
        "Keyboard shortcuts",
        row("Compare dates", "Alt + Shift + H") +
          row("Close detail", "Escape") +
          row("Inspect chart", "Arrow keys") +
          row("Earliest or latest point", "Home / End"),
      );
  });
  $("compareDates").accessKey = "h";
  $("compareDates").title = "Compare dates · Press ? for shortcuts";
  $("compareDates").onclick = showHistory;
  $("diff").onclick = (e) => {
    const el = e.target.closest("button");
    if (!el) return;
    el.focus({ preventScroll: true });
    if (el.id === "traceSeal") delete selectedVintage[mode];
    if (el.dataset.driver) {
      highlightInterval = priorReading()?.day;
      showDriver(el.dataset.driver);
    } else if (el.id === "why") showWhy();
    else showHistory();
  };
  $("brief").onclick = () => {
    const on = document.body.classList.toggle("briefing");
    $("brief").setAttribute("aria-pressed", String(on));
    $("brief").textContent = on ? "Exit briefing" : "Briefing";
    $("printPage").hidden = !on;
    for (const b of document.querySelectorAll("#workspace button,.mast button"))
      b.disabled = on;
    if (on) {
      closePolicy();
      $("themeMenu").hidden = true;
    }
    if (on) window.scrollTo({ top: 0, behavior: "instant" });
  };
  $("printPage").onclick = () => window.print();
  $("undoChange").onclick = () => {
    const last = edits.pop();
    if (!last) return;
    mode = last.mode;
    sim = last.sim;
    scenarioBreadth = last.breadth;
    if (sim) {
      populate(sim.inputs);
      render();
    } else {
      reset();
      begin();
    }
  };
  $("resetScenario").onclick = () => {
    reset();
    begin();
  };
  $("returnLive").onclick = () => {
    reset();
    setSimulatorExpanded(false);
    $("hero").focus();
  };
  const cases = [
    [
      "Credit crosses zero",
      (s) =>
        (s.hyg =
          0.42 * s.lqd + (bundle.daily.results[mode].credit ? -0.01 : 0.01)),
    ],
    ["Rate spike", (s) => (s.t65 = 95)],
    [
      "Breadth washout",
      (s) => {
        scenarioBreadth = 1;
      },
    ],
    [
      "Month-end flip",
      (s) => {
        s.day = bundle.decisions[mode].next_decision_date_et;
        s.spy = s.sma * (bundle.daily.results[mode].trend ? 0.98 : 1.02);
        s.epPct = bundle.daily.results[mode].trend ? 0 : 100;
        s.hyg = 0.42 * s.lqd + (bundle.daily.results[mode].credit ? -0.2 : 0.2);
      },
    ],
  ];
  for (const [name, apply] of cases) {
    const b = document.createElement("button");
    b.textContent = name;
    b.onclick = () => {
      saveUndo();
      startBaseline();
      scenarioBreadth = null;
      const s = { ...bundle.inputs };
      apply(s);
      sim = simulation(s, bundle.inputs);
      populate(sim.inputs);
      $("simError").textContent = "";
      render();
      $("simFrame").scrollIntoView({ block: "start" });
    };
    $("scenarioCases").append(b);
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && sim && baseline?.day !== closingSession()) reset();
  });
}
function worked(key) {
  const v = current,
    s = v.inputs,
    r = v.result,
    t = threshold(v, key),
    ep = t.ep;
  const statements = {
    trend: ep
      ? trends(s, r) +
        " qualifying sessions. Pass at 26 of 126. The oldest session rolls off each day."
      : "(" +
        precise(s.spy, 6) +
        " ÷ " +
        precise(s.sma, 6) +
        " − 1) × 100 = " +
        precise(r.trend_diff, 6, true) +
        "%. Equality passes.",
    credit: s.ratioInput
      ? "Test ratio ÷ test average − 1 = " + spreads(r)
      : "(" +
        precise(s.hyg, 6) +
        "% − 0.42 × " +
        precise(s.lqd, 6) +
        "%) × 100 = " +
        precise(r.credit_bps, 6, true) +
        " bp. Zero fails.",
    score:
      scoreEquation(r).replace(/<\/?b>/g, "") +
      " · Red 0–34, Amber 35–64, Green 67–100. The scale skips 65 and 66.",
    share:
      "Equity Trend " +
      (r.trend ? "50" : "0") +
      "% + Credit Spread " +
      (r.credit ? "50" : "0") +
      "% = " +
      r.projected_share_pct +
      "% projected equities. The confirmed decision is separate.",
    move:
      "VIX " +
      fmt(s.vix) +
      " vs. " +
      fmt(s.vixMA) +
      " + 5. MOVE " +
      fmt(s.move) +
      " vs. " +
      fmt(s.moveMA) +
      ". " +
      readerText(r.move_status) +
      ". " +
      windowNote(r),
    gate:
      "10-year yield position = (yield − 63-session low) ÷ (high − low) × 100 = " +
      precise(s.t65) +
      "%. Shadow stress requires >80% and one passing signal.",
    breadth:
      sim && scenarioBreadth
        ? "Illustration · 1 sector above its average."
        : breadth
          ? breadth.count +
            " of 9 sector ETFs closed above their own 50-day averages. Zero or one signals a washout."
          : "Nine same-session closes unavailable.",
    calendar:
      v.date +
      " · " +
      r.calPts +
      " of 15 calendar points. September forces the score to the tier floor.",
  };
  let text = statements[key] || "";
  if (["trend", "credit"].includes(key)) {
    const other = key === "credit" ? "Trend" : "Credit",
      ok = key === "credit" ? r.trend : r.credit;
    const need = t.credit
      ? "To flip, the 63-session spread must " +
        (t.pass ? "fall by at least " : "rise by more than ") +
        precise(Math.abs(t.diff), 6) +
        " bp. Both ETF returns roll daily."
      : t.ep
        ? t.need + ". The 126-session count is rolling."
        : "At the fixed average, SPY must " +
          (t.pass ? "fall by more than " : "rise by at least ") +
          "$" +
          precise(Math.abs(s.spy - s.sma), 6) +
          ". The 200-day average changes with the next close.";
    text +=
      " " +
      need +
      " " +
      other +
      " must " +
      (ok ? "continue to pass" : "continue to fail") +
      " for this flip alone to change the projection by 50 percentage points. Next review " +
      v.decision.next_decision_date_et +
      ".";
  }
  return (
    '<details class="study-notes calculation"><summary>How this is calculated</summary>' +
    para(
      (sim ? "Simulation" : $("marketDay").textContent) +
        " · " +
        readerText(text),
    ) +
    "</details>"
  );
}
function showWhy() {
  const v = current,
    d = v.decision;
  dialog(
    "Why this target holds",
    para($("targetReason").textContent) +
      row("Decision", d.decision_date_et) +
      row("Next review", d.next_decision_date_et) +
      para(
        "Only a verified month-end decision can schedule a target. The new model target takes effect at the following session’s close, assuming execution. Changes in the context score have no authority over it.",
      ) +
      worked("share") +
      worked("trend") +
      worked("credit"),
  );
}
