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
const clientLevels = ["Calm", "Watch", "High Caution", "Extreme Volatility"];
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
function intelBadge(a, plain) {
  return (
    '<span class="intel-badge"><span aria-hidden="true" class="intel-meter">' +
    [0, 1, 2, 3]
      .map((i) => '<i class="' + (i <= a.level_id ? "filled" : "") + '"></i>')
      .join("") +
    "</span>" +
    esc(plain ? clientLevels[a.level_id] : a.level) +
    "</span>"
  );
}
function clientIntelligence(s) {
  const a = s.attention,
    groups = s.clusters;
  const first = s.conflict_banner
    ? "Few sectors are doing well and investors are preparing for near-term swings."
    : groups.A_trend_vol.stressed && groups.B_credit_breadth.stressed
      ? "Prices and market participation both show signs of strain."
      : groups.B_credit_breadth.stressed
        ? "Lending or broad market participation looks weak."
        : groups.A_trend_vol.stressed
          ? "Stock prices or market swings call for attention."
          : "The main market checks show little strain.";
  const second = a.up_streak
    ? "Conditions have worsened for one close."
    : a.dn_streak
      ? "Signs of strain are easing. We wait for several closes before lowering caution."
      : "We look for lasting changes unless market swings are unusually sharp.";
  return (
    "<header><h2>Market outlook</h2>" +
    intelBadge(a, true) +
    '</header><div class="intel-client">' +
    [
      briefDate(s.as_of_et, false) + " close · " + first,
      second,
      "Your long-term portfolio rules remain unchanged.",
    ]
      .map((x) => "<p>" + esc(x) + "</p>")
      .join("") +
    "</div>"
  );
}
function intelCluster(s, k) {
  const g = s.clusters[k],
    warn =
      k === "B_credit_breadth" &&
      !["verified", "historical"].includes(g.iwm_status)
        ? g.iwm_status === "divergent"
          ? "IWM prices disagree"
          : "IWM check unavailable"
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
    g.primary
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
        esc(g.context_badge) +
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
    '<div class="intel-evidence"><section><h3>Conditional evidence</h3>' +
    stats +
    "<p>Fewer than 15 independent episodes, a reversal out of sample or missing research prevents a published estimate. No values are interpolated.</p></section>" +
    macroMatrix(s.macro) +
    "<section><h3>How attention changes</h3><p>Each group counts once. Trend and credit groups drive attention. Rates and diversification add context. The higher level normally needs two closes. Critical can take effect immediately when the volatility ratio reaches 1.05 and the critical rule is met.</p>" +
    "<p>Three consecutive lower closes reduce attention by one level. The count resets when the reading returns to the current level.</p>" +
    "<p>Provisional reconstruction. The volatility rank uses an expanding history of daily observations. No verified VB2 rule was supplied. The research distribution has not been reproduced.</p></section>" +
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
                (r.macro ? row("Real yield pressure",r.macro.tile10.state) + row("Term premium",r.macro.tile10.termPremBadge ?? "Unavailable") + row("Physical inflation shock",r.macro.tile11.state) : "") +
                "</details>",
            )
            .join("")) +
    "</section></div>"
  );
}
function openIntelEvidence(s, historical) {
  openResearchSheet("Protocol v2.15 · Evidence",intelEvidenceBody(s,historical),s.as_of_et,historical);
}
function openResearchSheet(title,html,day,historical){
  if(!historical)return dialog(title,"<p>"+briefDate(day)+" close</p>"+html);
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
  paintMacro(early || validIntelligence(s) ? s?.macro : null,plain,historical);
  const root = $("intelligence");
  root.hidden = early || waiting;
  if (root.hidden) {
    root.replaceChildren();
    paintedIntel = null;
    return;
  }
  if (!validIntelligence(s)) {
    root.innerHTML =
      '<p class="intel-off">Market outlook unavailable for this close. Portfolio rules remain unchanged.</p>';
    paintedIntel = null;
    return;
  }
  const identity = s.as_of_et + "|" + plain + "|" + JSON.stringify(s);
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
    (s.conflict_banner
      ? '<div role="status" class="intel-conflict"><strong>Conflicting signals</strong> ' +
        esc(s.conflict_banner) +
        "</div>"
      : "") +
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
    '<div class="intel-foot"><span>Month-End model · ' +
    esc(s.as_of_et) +
    "</span><span>Provisional · " +
    (!s.coverage?.vb2 ? "VB2 unavailable" : "Research review pending") +
    (!s.coverage?.breadth ? " · Breadth missing" : "") +
    (!s.coverage?.options ? " · Options missing" : "") +
    (!s.coverage?.rv20 ? " · Volatility history incomplete" : "") +
    "</span></div>";
  $("intelEvidence").onclick = () => openIntelEvidence(s, historical);
}
