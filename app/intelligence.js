// Same presentation for cached EOD readings and Time Machine. No allocation input.
const intelLabels = {
  where: "Where we are",
  changing: "What changed",
  focus: "What to watch",
  confirm_vs_contradict: "Agreement & conflict",
  historical_next: "What followed",
  strengthen_vs_invalidate: "What would change it",
  misread_risk: "Top misread risk",
};
const intelGroups = {
  A_trend_vol: "Trend & volatility",
  B_credit_breadth: "Credit & breadth",
  C_rates_bondvol: "Rates & bond volatility",
  D_hedge_efficacy: "Diversification",
};
const clientLevels = ["Routine", "Monitor", "Elevated", "Critical"];
function researchLabel(key) {
  const names = {
    "options.vix":"Stock volatility","options.vix3m":"Three-month volatility",
    "options.move":"Bond volatility",rv20:"Recent market swings",credit:"Credit",
    breadth:"Sector participation", T10Y3M:"Long and short rates",yield_range:"Yield range",
    "IWM/SPY":"Small companies","XLI/XLU":"Industrials and utilities",hedge_triangle:"Diversification",
    DFII10:"Real yields",THREEFYTP10:"Term premium",GLD:"Gold",DBC:"Commodities",
    SPY:"Stocks",HYG:"High-yield credit",LQD:"Investment-grade credit"
  };
  const [id,part] = String(key).split(/\.(?=change$|baseline$)/);
  return (names[id] || id.replaceAll("_"," ")) + (part ? " "+part : "");
}
function validIntelligence(s) {
  const a = s?.attention;
  return (
    s?.allocation_authority_pct === 0 &&
    /^\d{4}-\d\d-\d\d$/.test(s.as_of_et) &&
    Number.isInteger(a?.level_id) &&
    a.level_id >= 0 &&
    a.level_id <= 3 &&
    ["Routine", "Monitor", "Elevated", "Critical"][a.level_id] === a.level &&
    Number.isInteger(a.days_in_state) &&
    a.days_in_state > 0 &&
    Object.keys(intelLabels).every(
      (k) => typeof s.seven_questions?.[k] === "string",
    ) &&
    Object.keys(intelGroups).every((k) => {
      const g = s.clusters?.[k];
      return (
        g &&
        [true, false, null].includes(g.stressed) &&
        Array.isArray(g.primary) &&
        Array.isArray(g.nested) &&
        [...g.primary, ...g.nested].every((v) => typeof v === "string")
      );
    })
  );
}
function intelBadge(a, plain, incomplete = false) {
  return (
    '<span class="intel-badge"><span aria-hidden="true" class="intel-meter">' +
    [0, 1, 2, 3]
      .map((i) => '<i class="' + (i <= a.level_id ? "filled" : "") + '"></i>')
      .join("") +
    "</span>" +
    esc(
      plain
        ? incomplete && !a.level_id
          ? "Limited data"
          : clientLevels[a.level_id]
        : a.level,
    ) +
    "</span>"
  );
}
function evidenceNotice(s) {
  const failed = s?.evidence_status !== "COMPLETE";
  if (!failed) return "";
  const detail = (s?.missing_inputs ?? ["intelligence snapshot"]).map((k) =>
    researchLabel(k) + " missing",
  );
  for (const x of s?.stale_sources ?? []) {
    detail.push(
      researchLabel(x.id) +
        " · " +
        x.as_of +
        " · " +
        x.lag_sessions +
        " sessions late" +
        (x.lag_calendar_days != null
          ? " · " + x.lag_calendar_days + " calendar days"
          : "") +
        (x.baseline_lag > 2 ? " · comparison lag " + x.baseline_lag : "") +
        " · excluded",
    );
  }
  return (
    '<div class="evidence-notice" role="status"><strong>INCOMPLETE EVIDENCE</strong> ' +
    (s?.attention_uncertain
      ? "A missing or delayed input could make the attention level too low. "
      : "") +
    esc(detail.join(" · ")) +
    "</div>"
  );
}
function intelNotice(s) {
  return (
    evidenceNotice(s) +
    (s.conflict_banner
      ? '<div role="status" class="intel-conflict"><strong>Conflicting signals</strong> <a href="#breadth">Narrow sector breadth</a> and <a href="#curve">inverted volatility curve</a> at the same close.</div>'
      : "")
  );
}
function clientIntelligence(s) {
  const a = s.attention;
  const step = a.up_streak
    ? "Higher for " + a.up_streak + " of 2 closes."
    : a.dn_streak
      ? "Lower for " + a.dn_streak + " of 3 closes."
      : "Day " + a.days_in_state + " at this level.";
  return (
    "<header><h2>Market outlook</h2>" +
    intelBadge(a, true, s.evidence_status !== "COMPLETE") +
    "</header>" +
    intelNotice(s) +
    '<div class="intel-client">' +
    [
      briefDate(s.as_of_et, false) + " close · " + s.observed,
      step,
      "Your long-term portfolio rules remain unchanged.",
    ]
      .map((x) => "<p>" + esc(x) + "</p>")
      .join("") +
    "</div>"
  );
}
const intelSources = {
  A_trend_vol: [
    ["trend", "Equity Trend"],
    ["curve", "Fast-Crash Radar"],
  ],
  B_credit_breadth: [
    ["credit", "Credit Health"],
    ["breadth", "Sector Breadth"],
    ["smallcap", "Small-Cap Breadth"],
  ],
  C_rates_bondvol: [
    ["slope", "Yield Curve"],
    ["gate", "10-Year Yield"],
    ["move", "Volatility Stress"],
    ["macro10", "Real Yield Pressure"],
  ],
  D_hedge_efficacy: [["triangle", "Stocks, Bonds & Gold"]],
};
function echoLine(k) {
  return (
    '<div class="intel-echo">Same source as ' +
    intelSources[k]
      .map(([id, name]) => '<a href="#' + id + '">' + name + "</a>")
      .join(" · ") +
    "</div>"
  );
}
function intelSession(s) {
  const a = s.attention;
  return (
    "<section><h3>Why this reading</h3>" +
    evidenceNotice(s) +
    "<p>" +
    esc(s.observed) +
    "</p>" +
    row(
      "Previous close → now",
      (s.prior_attention ?? "First close") + " → " + a.level,
    ) +
    row(
      "Passing signals · previous → now",
      (s.prior_lights ?? "—") + " → " + (+s.trend_ok + +s.credit_ok) + " of 2",
    ) +
    row("Unsmoothed reading", a.raw_level) +
    row(
      "Current streak",
      a.up_streak
        ? a.up_streak + " of 2 higher closes"
        : a.dn_streak
          ? a.dn_streak + " of 3 lower closes"
          : "Day " + a.days_in_state + " at this level",
    ) +
    "<p>" +
    esc(s.seven_questions.strengthen_vs_invalidate) +
    " " +
    esc(s.attention_note) +
    "</p></section>"
  );
}
function intelCluster(s, k) {
  const g = s.clusters[k],
    warn =
      k === "B_credit_breadth" &&
      !["ok", "verified", "historical"].includes(g.iwm_status)
        ? g.iwm_status === "divergent"
          ? "Small-company prices disagree"
          : "Small-company check unavailable"
        : "";
  const tone =
    g.stressed === null ? "missing" : g.stressed ? "pressure" : "normal";
  return (
    '<article class="intel-cluster"><div class="intel-cluster-head"><h3>' +
    intelGroups[k] +
    '</h3><span class="' +
    tone +
    '">' +
    (g.stressed === null ? "Unavailable" : g.stressed ? "Stressed" : "Clear") +
    "</span></div>" +
    '<div class="intel-readings">' +
    echoLine(k) +
    (k === "D_hedge_efficacy" ? [] : g.primary)
      .map(
        (x) =>
          "<span>" +
          esc(x.replace(/^C06 /, "Breadth ").replace(/^T65 /, "Yield range ")) +
          "</span>",
      )
      .join("") +
    "</div>" +
    (g.context_badge
      ? '<span class="' +
        (g.real_yield_available ? "intel-context" : "intel-caution") +
        '">' +
        esc(g.context_badge.replace(/\bDFII10\b/g, "Real yield")) +
        "</span>"
      : "") +
    (warn ? '<span class="intel-caution">' + warn + "</span>" : "") +
    '<details class="intel-nested"><summary>Details</summary>' +
    g.nested.map((x) => "<p>" + esc(x) + "</p>").join("") +
    "</details></article>"
  );
}
function intelEvidenceBody(s, historical) {
  const m = s.matched_config;
  const safe =
    m &&
    m.suppressed === false &&
    m.oos_sign_flip !== true &&
    Number.isInteger(m.n_ep) &&
    m.n_ep >= 15;
  const measures = [
    ["n_ep", "Independent episodes"],
    ["oos_n_ep", "Out-of-sample episodes · 2019–26"],
    ["ret5", "5-session return"],
    ["ret21", "21-session return"],
    ["ret63", "63-session return"],
    ["ret126", "126-session return"],
    ["mae63", "63-session adverse excursion"],
    ["mfe63", "63-session favorable excursion"],
    ["dd10_pct", "Chance of a 10% drawdown"],
    ["vol21", "21-session volatility"],
    ["ci95_low", "95% interval · lower"],
    ["ci95_high", "95% interval · upper"],
  ];
  const stats = !safe
    ? '<p class="intel-suppressed">Insufficient Historical Evidence — Suppressed</p>'
    : "<p>" +
      (m.reference_only
        ? "Handoff example for zero passing signals. The complete audited table was not supplied."
        : "De-clustered episodes for this configuration.") +
      "</p>" +
      measures
        .filter(([k]) => Number.isFinite(m[k]))
        .map(([k, label]) => row(label, m[k] + (k.endsWith("ep") ? "" : "%")))
        .join("");
  const logs = Array.isArray(s.shadow_log)
    ? s.shadow_log.filter((r) => r && typeof r === "object")
    : [];
  return (
    '<div class="intel-evidence">' +
    intelSession(s) +
    '<section class="conditional-study"><h3>Conditional evidence</h3>' +
    stats +
    "<p>Fewer than 15 independent episodes, a reversal out of sample or missing research prevents a published estimate. No values are interpolated.</p></section>" +
    macroMatrix(s.macro) +
    "<section><h3>How attention changes</h3><p>Each group counts once. Trend and credit groups drive attention. Rates and diversification add context. The higher level normally needs two closes. Critical can take effect immediately when the volatility ratio reaches 1.05 and the critical rule is met.</p>" +
    "<p>Three consecutive lower closes reduce attention by one level. The count resets when the reading returns to the current level.</p>" +
    "<p>Provisional reconstruction. RV20 percentile uses 20 log returns, sample standard deviation (divisor 19) and an expanding history since July 2007. The research distribution has not been reproduced.</p></section>" +
    "<section><h3>Prospective Model-Only Ledger (Jan 2027+)</h3>" +
    (historical
      ? "<p>Historical reconstruction. Prospective records are available from the live dashboard.</p>"
      : !logs.length
        ? "<p>No prospective closes recorded. Entries start with verified 2027 sessions.</p>"
        : logs
            .map(
              (r) =>
                "<details><summary>" +
                esc(r.market_date) +
                " · " +
                esc(r.attention_level) +
                "</summary>" +
                Object.values(intelGroups)
                  .map((v, i) =>
                    row(
                      v,
                      ["Clear", "Stressed"][r["cluster_" + "abcd"[i]]] ??
                        "Unavailable",
                    ),
                  )
                  .join("") +
                row("Joint leadership", r.joint_state) +
                row("Real yield", r.dfii10_badge) +
                (r.macro
                  ? row("Real yield pressure", r.macro.tile10.state) +
                    row(
                      "Term premium",
                      r.macro.tile10.termPremBadge ?? "Unavailable",
                    ) +
                    row("Physical inflation shock", r.macro.tile11.state)
                  : "") +
                "</details>",
            )
            .join("")) +
    "</section></div>"
  );
}
function openIntelEvidence(s, historical) {
  openResearchSheet(
    "Market evidence",
    intelEvidenceBody(s, historical) + (historical || clientView() || typeof independenceView==="undefined" ? "" : independenceView.glance(lastBoard?.s)),
    s.as_of_et,
    historical,
  );
}
function openResearchSheet(title, html, day, historical) {
  if (!historical)
    return dialog(title, "<p>" + briefDate(day) + " close</p>" + html);
  $("drawerTabs").hidden = true;
  $("drawerTabs").replaceChildren();
  $("dialogTitle").textContent = title;
  $("dialogContext").textContent = "Historical close · " + briefDate(day);
  $("dialogBody").innerHTML = html;
  $("dialogBody").scrollTop = 0;
  $("sheet").showModal();
  $("dismiss").focus();
}
let paintedIntel;
function paintIntelligence(
  s,
  plain,
  { early = false, historical = false, waiting = false } = {},
) {
  paintMacro(
    early || validIntelligence(s) ? s?.macro : null,
    plain,
    historical,
  );
  const root = $("intelligence");
  root.hidden = early || waiting;
  if (root.hidden) {
    root.replaceChildren();
    paintedIntel = null;
    return;
  }
  if (!validIntelligence(s)) {
    root.innerHTML =
      evidenceNotice(null) +
      '<p class="intel-off">Market outlook unavailable for this close. Portfolio rules remain unchanged.</p>';
    paintedIntel = null;
    return;
  }
  const identity =
    mode + "|" + s.as_of_et + "|" + plain + "|" + JSON.stringify(s);
  if (paintedIntel === identity) return;
  paintedIntel = identity;
  const a = s.attention;
  root.dataset.level = a.level_id;
  root.classList.toggle("intel-plain", plain);
  if (plain) {
    root.innerHTML = clientIntelligence(s);
    return;
  }
  const progress = a.up_streak
    ? "1 of 2 higher closes"
    : a.dn_streak
      ? a.dn_streak + " of 3 lower closes"
      : a.level_id === 0
        ? "2 closes to rise"
        : "3 lower closes to ease";
  const stressed = Object.values(s.clusters).filter((g) => g.stressed).length;
  root.innerHTML =
    "<header><h2>Market attention</h2>" +
    intelBadge(a, false) +
    '<span class="intel-progress">' +
    briefDate(s.as_of_et, false) +
    " close · Day " +
    a.days_in_state +
    " · " +
    progress +
    '</span><span class="intel-weight">0% allocation weight</span>' +
    '<button id="intelEvidence" type="button" aria-haspopup="dialog">' +
    glyph("M4 5h16v15H4zM8 9h8M8 13h8M8 17h4", 16) +
    "Evidence</button></header>" +
    intelNotice(s) +
    '<dl class="intel-brief">' +
    Object.entries(intelLabels)
      .map(
        ([k, v]) =>
          "<div><dt>" +
          v +
          "</dt><dd>" +
          esc(s.seven_questions[k]) +
          "</dd></div>",
      )
      .join("") +
    "</dl>" +
    '<details id="intelFactors"><summary><span>Four risk groups</span><span>' +
    stressed +
    " stressed</span></summary>" +
    '<div class="intel-factors">' +
    Object.keys(intelGroups)
      .map((k) => intelCluster(s, k))
      .join("") +
    "</div></details>" +
    '<div class="intel-foot"><span>' +
    (mode === "extra_patient_me"
      ? "Low-Turnover model · comparison"
      : "Month-End model") +
    " · " +
    esc(s.as_of_et) +
    "</span><span>Provisional · Attention uses Month-End inputs" +
    "</span></div>";
  $("intelEvidence").onclick = () => openIntelEvidence(s, historical);
}
