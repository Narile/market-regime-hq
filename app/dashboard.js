const $ = (id) =>
  document.getElementById(id) || deskControls.getElementById(id);
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : "—");
const head = (title, v, c) =>
  '<div class="line">' + esc(title) + badge(v, c) + "</div>";
const para = (x) => '<div class="detail">' + esc(x) + "</div>";
const now = () => Math.floor(Date.now() / 1000);
const prettyTime = (str) =>
  new Date(str).toLocaleTimeString("en-US", {
    timeZone: "America/New_York",
    hour12: false,
  }) + " ET";
const presets = [
  "Dec 24 · Split",
  "Jan 1 · Year 3",
  "Two lights",
  "Rate stress",
  "September",
  "Fail + Rate Stress",
];
const fixture = spec.qa_parity_test_vectors;
const storeKey = "regime:630:verified";
let bundle,
  mode = "base_me",
  sim = null,
  current,
  eod = null,
  validatedClose = null,
  eodRetry,
  syncing = false,
  toasting,
  dialogId = 0;
const getCache = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
function cache(k, v) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}
function note(text) {
  clearTimeout(toasting);
  $("toast").textContent = text;
  $("toast").hidden = false;
  toasting = setTimeout(() => ($("toast").hidden = true), 3400);
}
// Use the same display precision as the settlement archive. Keep vendor inputs intact.
const feedBps = (value) => fmt(value, 5) + " bps";
function decisionReviewRows(review) {
  return [review.original, review.yahoo, review.tiingo].filter(Boolean).map(x =>
    row(x.source + " · trend / credit / target",
      pct(x.trend_diff, 4) + " / " + pct(x.credit_spread, 4) + " / " + x.projected_share_pct + "%")
  ).join("") + (review.missing.length ? row("Missing evidence", review.missing.join(" · ")) : "") +
    (review.priceIssues.length ? row("Price review", review.priceIssues.join(", ")) : "") +
    (review.changed.length ? row("Changed", review.changed.join(", ")) : "") +
    (review.checked_at ? row("Comparison", prettyTime(review.checked_at)) : "");
}
function usesPrimary717(q){return q?.policy==="tiingo_primary_15_v1";}
function confirmedPrimary717(q){return usesPrimary717(q)&&q.state==="verified"&&q.confirmation_status==="confirmed_tiingo_primary";}
function primaryMessage717(q){
  if(q.missing?.length)return "Tiingo close incomplete · "+q.missing.join(", ");
  if(q.state==="warning")return "Tiingo close on hold · Check price or distribution differences";
  if(!confirmedPrimary717(q))return "Tiingo close · Final verification pending";
  return q.yahoo_missing.length?"Yahoo cross-check delayed — confirmed via Tiingo primary":"Tiingo close confirmed · Yahoo within 15 bps";
}
function eodLabel(data) {
  if (bundle?.hold?.details?.decision_review && data?.day === bundle.hold.day)
    return "Decision on hold · Vendor review required";
  if(usesPrimary717(data))return primaryMessage717(data);
  if(data?.state==="verified" && (data.yahoo_reuse||data.yahoo_provenance_unknown))
    return (data.yahoo_reuse?"Matched · Earlier Yahoo observations":"Matched · Yahoo observation time unknown")+" · max "+feedBps(data.max_core_bps);
  switch (data?.state) {
    case "verified":
      return (
        "Dual-Feed Verified (Yahoo + Tiingo) · max " +
        feedBps(data.max_core_bps)
      );
    case "unconfigured":
      return "Tiingo key not configured — single-feed mode";
    case "waiting":
      return "1-Feed (Yahoo only) · Awaiting EOD check";
    case "checking":
      return "Checking EOD prices…";
    case "warning":
      return "Yahoo + Tiingo · Check required";
    case "single":
      return data.earlier_check
        ? "Earlier Yahoo + Tiingo check passed · Yahoo recheck incomplete"
        : "ETF comparison incomplete";
    default:
      return "EOD check unavailable";
  }
}
function renderEod(brief) {
  const el = $("eodStatus");
  el.hidden = false;
  // Reuse is provenance. Validation and decision holds have already been
  // applied to the same close consumed by Today, History and the Workbench.
  const verified = brief?.agree === true && eod?.state === "verified" && brief.day === eod.day;
  el.dataset.sourceLabel =
    eodLabel(eod) + (verified ? " · " + eod.day + " EOD" : "");
  el.textContent = verified
    ? usesPrimary717(eod) ? confirmedPrimary717(eod)?"Tiingo confirmed":"Checking" : eod.yahoo_reuse || eod.yahoo_provenance_unknown ? "Verified close" : "Feeds Healthy"
    : eod?.earlier_check && bundle?.locked
      ? "Saved close"
    : eod?.state === "checking"
      ? "Checking"
      : eod?.state === "warning"
        ? "Review data"
        : "Unverified";
  el.setAttribute(
    "aria-label",
    el.textContent +
      " · " +
      readerText(el.dataset.sourceLabel) +
      " · Inspect market data and ledger",
  );
  el.title = el.getAttribute("aria-label") + " · " + feedScope();
  el.replaceChildren(
    Object.assign(document.createElement("span"), {
      textContent: el.textContent,
    }),
  );
  if ($("sheet").open && $("clientFeeds"))
    $("clientFeeds").innerHTML = clientFeedText();
  if ($("sheet").open && $("verificationFeeds")) {
    const detailsOpen = $("verificationFeeds").querySelector("details")?.open;
    $("verificationFeeds").innerHTML = verificationFeeds();
    const details = $("verificationFeeds").querySelector("details");
    if (details) details.open = !!detailsOpen;
  }
  el.className =
    "pill " +
    (verified ? "green" : eod?.state === "checking" ? "sky" : "amber");
}
$("eodStatus").onclick = showVerification;
function feedScope() {
  const scope = usesPrimary717(eod) ? "Tiingo primary · Yahoo secondary within 15 bps when available" : eod?.yahoo_provenance_unknown ? "Yahoo observation time unknown" : eod?.yahoo_reuse ? "Includes saved Yahoo prices" :
    eod?.state === "verified"
      ? "Latest closes dual-verified: SPY, HYG, LQD"
      : "Dual verification unavailable";
  const reason =
    quarantineReason ? readerText(quarantineReason) : bundle?.staleSeries?.map(lagLabel).join(" · ");
  return [scope, "VIX, MOVE, 10Y · Single-Source", reason]
    .filter(Boolean)
    .join(" · ");
}
function governing(m = mode) {
  return (bundle?.governingPolicy ?? "base_me") === m;
}
function policyName(m) {
  return m === "base_me" ? "Month-End Model" : "Low-Turnover Model";
}
function closeNote() {
  if(usesPrimary717(eod))return eod.yahoo_missing.length?
    para("Yahoo prices unavailable for "+eod.yahoo_missing.join(", ")+". No difference is calculated for a missing price."):"";
  if (eod?.earlier_check) return para(
    "All 12 funds matched at " + prettyTime(eod.earlier_check.checked_at) +
    " on " + eod.day + ". Yahoo returned missing prices on the later check. Tiingo’s three Core prices still match the saved Yahoo close. The full recheck remains incomplete.");
  if (eod?.yahoo_provenance_unknown) return para("Comparison time "+prettyTime(eod.checked_at)+". Original Yahoo observation time unavailable.");
  if (eod?.yahoo_reuse) return para(
    "Compared Tiingo with same-session Yahoo prices saved at " +
    prettyTime(eod.yahoo_reuse.observed_at) + " for " + eod.yahoo_reuse.symbols.join(", ") + ".");
  return "";
}
function eodDetails() {
  return (
    para(feedScope()) + closeNote() +
    row("ETF cross-check", eodLabel(eod)) +
    row("Low-Turnover · Comparison only", bundle?.quality?.comparison || "not checked") +
    (eod?.checked_at
      ? row(
          "Checked",
          et(Date.parse(eod.checked_at) / 1000).day +
            " · " +
            prettyTime(eod.checked_at),
        )
      : "") +
    (eod?.checks
      ? "<details><summary>Adjusted close differences · 12 ETFs</summary>" +
        para(
          usesPrimary717(eod)?"Largest absolute difference from Tiingo across raw and adjusted prices. More than 15 bps requires review.": "Absolute difference from Tiingo. Verify Core differences above 10 bps and sector differences above 25 bps.",
        ) +
        eod.checks
          .map((c) =>
            row(
              c.symbol + (c.pending.length ? " · Ex-dividend pending" : ""),
              c.bps == null
                ? "Unavailable"
                : feedBps(c.bps) + (c.divergent ? " · Verify" : ""),
            ),
          )
          .join("") +
        "</details>"
      : "")
  );
}
let waitingForClose = false;
function warningBar(v) {
  const w = $("warnings");
  w.hidden = !v.warnings.length;
  w.innerHTML = v.warnings
    .filter(
      (t) =>
        !bundle?.hold ||
        !(
          t === bundle.hold.message ||
          t.startsWith("STALE — NEW LOCKS SUSPENDED · 0 missed")
        ),
    )
    .map(
      (t) =>
        '<div class="warning' +
        (t.startsWith("SIMULATOR") ||
        t.startsWith("NEAR-TIE") ||
        t.startsWith("EX-DIV") ||
        (waitingForClose && t.startsWith("STALE —"))
          ? " caution"
          : "") +
        '">' +
        esc(displayWarning(t, waitingForClose)) +
        (t.startsWith("SIMULATOR")
          ? '<button id="exitSim">Exit simulator</button>'
          : "") +
        "</div>",
    )
    .join("");
  if ($("exitSim")) $("exitSim").onclick = reset;
}
function context() {
  if (!current) {
    $("dialogContext").textContent =
      "Decision Withheld — Hold Prior Allocation";
    return;
  }
  const v = current;
  if (clientView()) {
    clientContext(v);
    return;
  }
  $("dialogContext").innerHTML =
    (v.warnings.length
      ? '<div class="amber">' +
        esc(
          v.warnings.map((x) => displayWarning(x, waitingForClose)).join(" · "),
        ) +
        "</div>"
      : "") +
    "<b>Share in Force · " +
    (v.health.withdraw
      ? "WITHDRAWN"
      : v.decision.share_in_force_pct + "% Equity") +
    "</b> · " +
    readerText(modeName(mode)) +
    "<br>Decided " +
    esc(v.decision.decision_date_et) +
    " · Next decision " +
    esc(v.decision.next_decision_date_et);
  prependContext(v);
  if(v.status?.held)$("dialogContext").textContent=v.status.message;
  if (typeof homeChosen === "function" && homeChosen()) hqParts.tidy($("sheet"));
}
// Cards format the current view only. A tap opens the same values and their provenance.
function t11Card(s, r) {
  const active =
    r.move_status === T11_ACTIVE || r.move_status === T11_NEUTRALIZED;
  const tone =
    r.move_status.endsWith("MISSING") || r.move_status === "DANGER"
      ? "red"
      : active
        ? "amber"
        : "sky";
  const state =
    r.move_status === T11_NEUTRALIZED ? "NEUTRALIZED BY RATES" : "ACTIVE";
  if (clientView()) {
    const description = {
      [T11_ACTIVE]: "Equity and bond volatility diverged",
      [T11_NEUTRALIZED]: "Rate pressure offsets the divergence",
      DANGER: "Stock and bond volatility are elevated",
      QUIET: "No active divergence",
      "VIX MISSING": "Stock volatility unavailable",
      "MOVE MISSING": "Bond volatility unavailable",
    };
    return signalCard(
      "Volatility Divergence",
      badge(active ? state : readerText(r.move_status), tone),
      description[r.move_status] || "Volatility reading unavailable",
    );
  }
  return signalCard(
    "Volatility Divergence (VIX/MOVE)",
    badge(
      active
        ? state + " · " + r.t11SessionsRemaining + "d"
        : readerText(r.move_status),
      tone,
    ),
    (active ? volatilityPhase(r) + " · " : "") +
      "VIX " + fmt(s.vix, 1) + " / MOVE " + fmt(s.move, 1),
  );
}
function coreSource() {
  if (sim) return "SIMULATOR — INVENTED INPUTS";
  if (current.health.stale)
    return "Last verified input set · " + current.inputs.day;
  if(usesPrimary717(eod)&&eod.day===bundle.day)return primaryMessage717(eod)+" · iShares ex-dates checked";
  return eod?.state === "verified" && eod.day === bundle.day
    ? "Yahoo + Tiingo · Adjusted closes · iShares ex-dates verified"
    : bundle.diagnostics.sources.HYG +
        " · Free feed · Adjusted closes · iShares ex-dates verified";
}
function passCount(s) {
  return Math.round(s.epPct * 1.26) + "/126";
}
function creditLine(s) {
  return s.ratioInput
    ? "Test ratio " + fmt(s.credit, 4) + " / " + fmt(s.credit_sma200, 6)
    : "HYG " + pct(s.hyg) + " / LQD " + pct(s.lqd);
}
function allocationText(d) {
  return (
    d.share_in_force_pct +
    "% Equity / " +
    (100 - d.share_in_force_pct) +
    "% T-Bills"
  );
}
let rejectedAge7=null,coreRecovery7=false;
try{coreRecovery7=localStorage.getItem("hq_core_recheck")==="required";}catch{}
// This is solely a description of an older certified edition. It never
// qualifies the pending session or clears a clock, dispute or allocation hold.
function pendingEdition704(){
  const e=bundle?.vintage?.official,q=validatedClose;
  if(!e?.pending_session||sim||bundle.offline||bundle.suspended||bundle.hold||quarantineReason||
     bundle.issues.length||bundle.staleSeries.length||bundle.quality?.faults?.length||
     !bundle.locked||bundle.day!==e.day||e.day!==q?.day||q.state!=='verified'||
     q.checked_at!==e.checked_at||!indexByDay.has(e.pending_session)||
     indexByDay.get(e.pending_session)-indexByDay.get(e.day)!==1)return null;
  return e;
}
function render() {
  const delay=$("coreDelay");
  if(delay){
    const hold=coreDelay7(bundle,closingSession(),eod,indexByDay,rejectedAge7);
    delay.hidden=!hold;
    const wasHeld=coreRecovery7;
    if(hold?.hard)coreRecovery7=true;
    if(coreRecovery7&&!hold&&bundle&&!bundle.suspended&&!bundle.offline&&eod?.state==="verified"&&eod.day===closingSession())coreRecovery7=false;
    if(coreRecovery7!==wasHeld)try{
      if(coreRecovery7)localStorage.setItem("hq_core_recheck","required");
      else localStorage.removeItem("hq_core_recheck");
    }catch{}
    if(coreRecovery7&&!hold){
      delay.hidden=false;
      delay.className="warning";
      delay.textContent="Fail-Closed Halt · Waiting for the required close checks.";
    }else{
    delay.className=hold?.hard?"warning":"warning caution";
    const official=pendingEdition704(),pending=official?.pending_session;
    const incident=continuity91(bundle);
    if(incident){
      delay.hidden=false;
      delay.textContent=incident;
    }else if(pending&&!hold?.hard){
      delay.hidden=false;
      delay.textContent="Verified Close: "+briefDate(official.day,false)+" · Pending "+briefDate(pending,false)+" Dual-Feed Lock";
    }else delay.textContent=hold?.text||"";
    }
  }
  if (!bundle) {
    $("levels").hidden = $("overviewAlert").hidden = true;
    $("workspace").hidden = true;
    $("decisionLine").hidden=$("clockNote").hidden=true;
    if (quarantineReason) $("marketDay").textContent = "No verified reading";
    if (quarantineReason) {
      $("loading").hidden = true;
      $("hero").hidden = $("dashboard").hidden = true;
      renderEod();
      paintLiveIntel();
      warningBar({
        warnings: [
          quarantineReason===versionMessage?versionMessage:
          "Decision held due to " + quarantineReason + ". Target unavailable.",
        ],
      });
    }
    return;
  }
  if (breadth && breadth.day !== officialDay704(bundle)) breadth = null;
  if(bundle.quality?.shadow && mode==="extra_patient_me" && !sim) mode=liveMode="base_me";
  $("btnEP").disabled=!!bundle.quality?.shadow && !sim;
  $("epPolicy").title=$("btnEP").disabled?"Low-Turnover reading inconsistent. Comparison withheld.":"";
  const time=instant(bundle.serverTime);
  const governingLine=decisionLine(bundle,now(),quarantineReason||(coreRecovery7?"a delayed Core close pending verification":""),mode!=="base_me",!!sim);
  current=viewOf(bundle,mode,time,sim);
  // Retain the original validation outcome. Translate technical field names only for display.
  current.status = governingLine.held
    ? { ...governingLine, message: readerText(governingLine.message) }
    : governingLine;
  current.decision={...current.decision,next_decision_date_et:governingLine.review};
  if(current.decision.pending?.share===current.decision.share_in_force_pct)delete current.decision.pending;
  if(!sim){
    current.health.withdraw=false;
    current.withheld=governingLine.held ? current.status.message : "";
    current.health.stale=governingLine.held;
    current.warnings=current.warnings.filter(t=>!t.startsWith("NEAR-TIE")&&!t.startsWith("STALE —")&&!t.startsWith("Decision Withheld")&&t!==bundle.hold?.message&&!/^(MOVE|VIX) MISSING/.test(t));
    const near = bundle.daily.nearTies;
    if(isME(bundle.day)&&(near[mode]||near.credit))current.warnings.push("NEAR-TIE · VERIFY QUOTE");
  }
  // A sealed price decision is distinct from single-source index coverage.
  // Keep side faults visible and never certify any missing observation.
  const priceOnly=confirmedPrimary717(eod)&&
    finalEvidence711(bundle,eod)&&
    bundle.vintage?.core?.status==="confirmed_tiingo_primary"&&
    bundle.vintage.core.checked_at===eod.checked_at&&bundle.vintage.core.day===eod.day&&
    bundle.staleSeries.every(x=>["10Y","VIX","MOVE","^VIX","^MOVE","^TNX"].includes(x.ticker))&&
    (bundle.quality?.faults||[]).every(x=>["10Y","MOVE","VIX"].includes(x));
  if (
    eod?.state === "verified" &&
    ((confirmedPrimary717(eod)&&!finalEvidence711(bundle,eod)) ||
      (!priceOnly&&(bundle.staleSeries.length || bundle.quality?.faults.length)) ||
      bundle.hold || governingLine.waiting ||
      bundle.issues.length ||
      breadthFromCache ||
      bundle.offline ||
      !bundle.locked ||
      bundle.day !== eod.day ||
      eod.day !== officialDay704(bundle) ||
      (!sim && current.health.stale))
  ) {
    // Withhold verification without reversing the providers in the evidence sheet.
    eod = usesPrimary717(eod)&&eod.day===bundle.day
      ? {state:"single",policy:eod.policy,day:eod.day,yahoo_missing:eod.yahoo_missing}
      : {state:"single"};
  }
  if (eod?.divergent?.length)
    current.warnings.push(
      "DATA DIVERGENCE — VERIFY BEFORE T+1 · " + eod.divergent.join(", "),
    );
  if (eod?.pending?.length)
    current.warnings.push("EX-DIV SYNC PENDING · " + eod.pending.join(", "));
  const v = current,
    s = v.inputs,
    r = v.result,
    ep = mode === "extra_patient_me";
  for (const id of ["copy", "settings", "alerts", "feedback"])
    $(id).disabled = false;
  $("loading").hidden = true;
  $("dashboard").hidden = false;
  $("hero").hidden = false;
  $("simToggle").disabled = false;
  $("basePolicy").textContent = governing("base_me")
    ? "Governing Policy"
    : "Comparison Only";
  $("epPolicy").textContent = governing("extra_patient_me")
    ? "Governing Policy"
    : "Comparison Only";
  $("btnBase").setAttribute("aria-pressed", String(!ep));
  $("btnEP").setAttribute("aria-pressed", String(ep));
  waitingForClose = !sim && governingLine.waiting;
  warningBar(v);
  if (!sim) {
    activeBrief = snapshotBrief(v, bundle, eod, instant(bundle.serverTime), liveCorrectionNotice);
    v.decision = {...v.decision, pending: activeBrief.pending};
  }
  renderEod(activeBrief);
  renderAllocation(v);
  renderDesk(v);
  if ($("alertWatch")) $("alertWatch").innerHTML = watchMarkup();
  if ($("settingsFeed")) $("settingsFeed").innerHTML = eodDetails();
  renderBreadth();
  renderGrowth();
  renderTriangle();
  renderCurve();
  renderSlope();
  decorateContext(v);
  renderPilot(v);
  if(!sim)applyExperience(activeBrief,clientView());
  presentStatus(v);
  paintLiveIntel();
  $("decisionEra").textContent = decisionEra(v.decision.decision_date_et);
  $("pendingEra").textContent = decisionEra(!sim && v.decision.pending?.day);
  if(!sim) for(const [id,missing] of [["move",bundle.quality?.vol],["gate",bundle.quality?.rate],["breadth",!breadth]]){
    const el=$(id);
    if(missing){
      if(!clientView())el.innerHTML=signalCard(signalNames[id],badge("UNAVAILABLE","inactive"),"Current reading unavailable");
      el.dataset.state="UNAVAILABLE";
    }else if(id!=="move")delete el.dataset.state;
  }
  if ($("sheet").open) {
    context();
    if (inspected) updateInspection(inspected);
  }
}
// Breadth is a completed-session observation, independent of both execution modes.
const sectorNames = {
  XLB: "Materials",
  XLE: "Energy",
  XLF: "Financials",
  XLI: "Industrials",
  XLK: "Technology",
  XLP: "Consumer staples",
  XLU: "Utilities",
  XLV: "Health care",
  XLY: "Consumer discretionary",
};
let breadth = null,
  breadthBusy = false,
  breadthFromCache = false;
const breadthKey = "regime:465:breadth";
function renderBreadth() {
  const b = breadth;
  const valid = Number.isInteger(b?.count);
  const label = valid ? b.state : breadthBusy ? "CHECKING" : "UNAVAILABLE";
  const tone =
    label === "WASHOUT" ? "amber" : label === "NORMAL" ? "sky" : "inactive";
  const stamp = breadthFromCache ? "Cached · " : sim ? "Observed · " : "";
  $("breadth").innerHTML = signalCard(
    signalNames.breadth,
    badge(label, tone),
    valid
      ? stamp +
          b.count +
          (clientView()
            ? " of 9 sectors above the 50-day "+(b.basis==="adjusted_close"?"adjusted ":"")+"average"
            : " of 9 sectors > 50-day "+(b.basis==="adjusted_close"?"adjusted ":"")+"avg")
      : "Awaiting nine same-session closes",
  );
}
function sectorTable(b) {
  if (!b) return para("Waiting for all nine dated closes.");
  const rows = b.sectors
    .map((x) => {
      const flag =
        x.above == null
          ? "Missing"
          : x.above
            ? "Above"
            : x.close === x.sma50
              ? "Equal"
              : "Below";
      return (
        '<tr><th scope="row">' +
        esc(x.symbol) +
        "<small>" +
        esc(sectorNames[x.symbol]) +
        "</small></th><td>" +
        fmt(x.close) +
        "</td><td>" +
        fmt(x.sma50, 4) +
        '</td><td class="' +
        (x.above ? "sky" : "") +
        '">' +
        flag +
        "</td></tr>"
      );
    })
    .join("");
  return (
    "<details><summary>View all nine sectors</summary>" + (b.basis==="adjusted_close"?"Adjusted closes · 50 sessions":"Historical price closes · 50 sessions") +
    '<table class="sector-table"><thead><tr><th scope="col">ETF</th><th scope="col">Close</th><th scope="col">50-day avg</th><th scope="col">Status</th></tr></thead><tbody>' +
    rows +
    "</tbody></table></details>"
  );
}
function closeURL704(path,source=bundle){
  if(path==="eod-cross-check"&&source?.vintage?.price_day===source?.day&&source?.day)
    return "price-evidence?day="+encodeURIComponent(source.day);
  const id=source?.vintage?.official?.id;
  return id&&id.split('.')[0]===source.day ? path+'?edition='+encodeURIComponent(id):path;
}
function officialDay704(source){
  const e=source?.vintage?.official;
  return e?.day&&source.locked&&source.day===e.day&&indexByDay.has(e.day)&&
    indexByDay.get(closingSession())-indexByDay.get(e.day)<=1?e.day:closingSession();
}
async function api(path, post) {
  const resp = await fetch("/api/" + path, {
    cache: "no-store",
    signal: hqDeadline(25000),
    ...(post
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(post),
        }
      : {}),
  });
  if (!resp.ok) {
    if (path === "regime-snapshot" && resp.status === 422) {
      const error = await resp.json();
      check(
        false,
        typeof error?.error === "string" ? error.error : "Invalid snapshot",
      );
    }
    throw Error("Unavailable");
  }
  const primary = [
    "price-evidence",
    "sector-breadth",
    "eod-cross-check",
    "regime-snapshot",
  ].includes(path.split("?")[0]);
  try {
    const data = await resp.json();
    if (primary) return data;
    if (path.startsWith("chart/")) {
      validateHistory(data, path.slice(6).split("?")[0]);
    } else if (path === "alerts" || path === "alert-preview") {
      const validChanges = (c) =>
        Array.isArray(c) &&
        c.every((x) =>
          ["signal", "before", "after", "reading"].every(
            (k) => typeof x?.[k] === "string",
          ),
        );
      check(
        indexByDay.has(data.day) && data.day <= et(now()).day,
        "Alert date",
      );
      if (path === "alert-preview")
        check(validChanges(data.changes), "Preview events");
      else
        check(
          Array.isArray(data.events) &&
            data.events.every(
              (x) =>
                typeof x?.phase === "string" &&
                typeof x.day === "string" &&
                x.day <= et(now()).day &&
                validChanges(x.changes),
            ) &&
            Array.isArray(data.channels) &&
            data.channels.every((x) => typeof x === "string") &&
            typeof data.paused === "boolean" &&
            data.watch &&
            Object.values(data.watch).every((x) => typeof x === "string"),
          "Active alerts & history",
        );
    } else if (path === "policy")
      check(
        modes.includes(data?.governingPolicy) &&
          data.governingPolicy === post.mode,
        "Governing Policy",
      );
    else if (path === "feedback") check(data?.ok === true, "Feedback response");
    else
      check(
        path === "vendor-review" &&
          data?.verified === true &&
          data.day === post.day,
        "Vendor review",
      );
    return data;
  } catch (e) {
    const error = e.invalidPayload
      ? e
      : Object.assign(Error(path + " JSON"), { invalidPayload: true });
    if (!primary) {
      quarantine(error.message);
      render();
    }
    throw error;
  }
}
const closingSession = () => sessions.findLast((r) => r[2] + 900 <= now())?.[0];
let liveCorrectionNotice = "";
let lastValid = null,
  quarantineReason = "",
  liveMode = "base_me";
function quarantine(reason) {
  if(sim)reset();
  $("reviewChange").hidden=true;
  quarantineReason = reason;
  bundle = lastValid ? { ...displayBundle(lastValid), suspended: true } : null;
  eod = { state: "single" };
}
async function refresh(manual = false) {
  if (syncing) return;
  if (sim && (manual || baseline?.day !== closingSession())) reset();
  syncing = true;

  clearTimeout(eodRetry);
  $("sync").disabled = true;
  breadthBusy = true;
  const [live] = await Promise.allSettled([api("regime-snapshot")]);
  const [comparison,sectors]=await Promise.allSettled(
    ["eod-cross-check","sector-breadth"].map(p=>api(closeURL704(p,live.value??null))),
  );
  // Operational text is never part of the verified comparison or its cache.
  liveCorrectionNotice = "";
  if (comparison.status === "fulfilled" && comparison.value?.correction_notice !== undefined) {
    const {correction_notice, ...prices} = comparison.value;
    comparison.value = prices;
    liveCorrectionNotice = typeof correction_notice === "string" && correction_notice.length <= 8192
      ? correction_notice : "Correction log unavailable. Check the automation receipts.";
  }
  const day = officialDay704(live.value);
  let candidate,
    verified,
    computed,
    failed = "";
  const test = (res, fn, side=false) => {
    if (res.status === "rejected") {
      if (!side && res.reason?.invalidPayload) failed ||= res.reason.message;
      return;
    }
    try {
      return fn(res.value);
    } catch (e) {
      if(!side) failed ||= e.invalidPayload ? e.message : "response schema";
    }
  };
  try {
    candidate = test(live, (b) => {
      const clock=instant(b?.serverTime);
      check(Number.isFinite(clock),"serverTime");
      // Server time bounds lock chronology, including when the device lags.
      const observedAge=coreAge7(b,closingSession(),indexByDay);
      if(observedAge)rejectedAge7=observedAge;
      assessReading(b,clock,lastValid);
      if (b.staleSeries.some(x=>coreSymbols.includes(x.ticker)))
        check(false,b.staleSeries.map(lagLabel).join(" · "));
      check(b.mode === "base_me", "Unexpected authority");
      const issue = b.issues.find((x) => x.startsWith("DATA QUARANTINED"));
      check(
        !issue,
        issue?.replace("DATA QUARANTINED — INVALID PAYLOAD · ", ""),
      );
      return b;
    });
    // Never promote a partial ETF check to verified. Sector-only failures
    // disable participation but cannot change the verified core inputs.
    const quotes=comparison.value;
    const partial=quotes?.checks;
    const sectorOnly = Array.isArray(partial) &&
      coreSymbols.every(symbol=> {
        const row=partial.find(q=>q?.symbol===symbol);
        return sameSession(row,day)&&row.bps<=10&&!row.divergent&&!row.pending.length;
      }) && sectorsExpected.some(k=>!partial.some(q=>q?.symbol===k && sameSession(q,day)));
    verified = test(comparison, (q) => {
      check(
        !q?.quarantine,
        typeof q?.quarantine === "string" ? q.quarantine : "ETF evidence",
      );
      if (q.earlier_check) return validateEarlierClose(q, day, now(), candidate);
      if (q.yahoo_reuse) {
        // A pinned older edition can carry valid reuse evidence for its own
        // session. It cannot verify a different session or diagnose its feed.
        if(indexByDay.has(q.day)&&indexByDay.has(day)&&q.day<day)
          check(false,"missing close confirmation for "+day+" (received evidence for "+q.day+")");
        const {observed_at, symbols,provider,compared_at} = q.yahoo_reuse;
        check(provider==="Yahoo Finance" && compared_at===q.checked_at,"Yahoo provenance");
        check(q.slot === 2 && instant(observed_at) < instant(q.checked_at) &&
          instant(observed_at) >= sessions[indexByDay.get(day)][2] + 900 &&
          Array.isArray(symbols) && symbols.length > 0 && symbols.every(k => twelve.includes(k)),
          "invalid timing or symbols in the Yahoo price record");
      }
      return validateComparison(q, day, now());
    },sectorOnly || (!!quotes?.missing?.length && quotes.missing.every(k=>sectorsExpected.includes(k))));
    computed = test(sectors, (b) => {
      if (b?.checking === true && b.day === day && !b.sectors) return null;
      // Keep the independently recounted reading. Basis is presentation
      // metadata and cannot supply a value or bypass a missing close.
      const checked = recount(b, day);
      return b.basis==="adjusted_close" ? {...checked,basis:b.basis} : checked;
    }, true);
    breadth = computed || null;
    breadthFromCache = false;
    // No cached sector stand-in for a failed current reading.
    if(verified?.divergent?.some(k=>sectorsExpected.includes(k))) breadth=null;
    if (comparison.status === "fulfilled" && (!verified || verified.earlier_check)) {
      const rows = comparison.value?.checks;
      if (
        !Array.isArray(rows) ||
        sectorsExpected.some(
          (symbol) =>
            !rows.some((q) => q?.symbol === symbol && sameSession(q, day)),
        )
      )
        breadth = null;
    }
    // A sector outage is contextual. Never infer breadth from a partial grid.
    // A completed EOD check can discover a dispute while the first snapshot
    // is in flight. Re-read the gated snapshot before any promotion.
    if (
      !failed &&
      candidate &&
      !candidate.hold &&
      candidate.day === verified?.day &&
      candidate.locked &&
      verified.tiingoPrints &&
      candidate.diagnostics.yahoo_prints
    ) {
      const p = verified.tiingoPrints;
      const complete = coreSymbols.every(
        (k) => p[k]?.day === candidate.day && p[k].source === "Tiingo EOD",
      );
      if (complete) {
        try {
          const primary = candidate.daily.results.base_me;
          const secondary = {
            trend_diff: percentChange(p.SPY.spy, p.SPY.sma),
            credit_spread: adjustedSpread(p.HYG.return_pct, p.LQD.return_pct),
          };
          if (thresholdDispute(primary, secondary)) {
            const held = await api("regime-snapshot");
            assessReading(held, now(), lastValid);
            check(
              held.hold &&
                held.day === candidate.day &&
                held.mode === "base_me",
              "Disputed credit or trend · Pending verified lock",
            );
            candidate = held;
          }
        } catch {
          failed = "Disputed credit or trend · Awaiting verified close";
        }
      }
    }
    if (failed || (!candidate && quarantineReason)) {
      const observed=live.value?.vintage?.official?.day??live.value?.day;
      const expected=closingSession(), reason=failed||quarantineReason;
      const dated=indexByDay.has(observed)&&observed<expected&&!reason.includes(observed);
      const missing=coreSymbols.map(k=>k+" · last missing · expected "+expected).join(" · ");
      const detail=reason===missing?"SPY, HYG, LQD missing · expected "+expected:reason;
      quarantine(detail+(dated?(detail.includes(expected)?"":" · Expected "+expected)+" · Earlier evidence "+observed:""));
    } else {
      quarantineReason = "";
      if (candidate) {
        if(verified?.state==="verified"&&verified.day===day&&!coreAge7(candidate,day,indexByDay))rejectedAge7=null;
        if (
          sim &&
          (candidate.hold || candidate.suspended || candidate.day !== baseline?.day ||
            candidate.lockedAt !== baseline?.lockedAt ||
            candidate.governingPolicy !== lastValid.governingPolicy)
        )
          reset();
        if (
          !lastValid ||
          (lastValid.governingPolicy !== candidate.governingPolicy && !sim)
        ) {
          liveMode = candidate.governingPolicy;
          if (!sim) mode = liveMode;
        }
        lastValid = candidate;
        bundle = displayBundle(candidate, verified);
        bundle.clockWarning=exchangeClock(candidate,now()).drift;
        if(!bundle.quality.shadow&&!bundle.quality.scores.size&&!bundle.quality.faults.length)
          cache(storeKey, JSON.stringify(candidate));
      } else {
        if (!lastValid) {
          quarantine("Live snapshot unavailable");
          return;
        }
        if(sim) reset();
        bundle = { ...displayBundle(lastValid), offline: true, suspended: true };
      }
      if (computed) cache(breadthKey, JSON.stringify(computed));
      // The current preview can never display yesterday's green verification.
      // Retain the validated close separately for the sealed CSV comparison.
      validatedClose = candidate && verified?.state === "verified" ? verified : null;
      eod = verified || { state: "single" };
      if (manual)
        note(
          candidate
            ? "Reading checked · " + candidate.day
            : "Showing the last available reading.",
        );
    }
    if (
      verified?.state === "checking" ||
      computed === null ||
      candidate?.refreshing
    )
      eodRetry = setTimeout(() => refresh(), 8000);
    else if (!verified || !computed)
      eodRetry = setTimeout(() => refresh(), 60000);
  } finally {
    breadthBusy = false;
    syncing = false;
    $("sync").disabled = false;
    if (bundle && !sim && !$("editor").hidden && !$("simError").textContent)
      populateLive();
    if (
      bundle &&
      sim &&
      !sim.stale &&
      scenarioBreadth == null &&
      matchesLive(sim.inputs)
    ) {
      clearBaseline();
      sim = null;
      populateLive();
    }
    recordAvailability(live,comparison,candidate,verified,failed);
    render();
    void refreshGrowth();
    void fetchContext67();
    void refreshTriangle();
    void refreshIntelligence();
    void refreshCurve();
    void refreshSlope();
    if (candidate && !failed) loadReference(candidate);
  }
}
function setMode(m) {
  closePolicy();
  mode = m;
  if (!sim) liveMode = m;
  render();
}
$("btnBase").onclick = () => setMode("base_me");
$("btnEP").onclick = () => setMode("extra_patient_me");
$("sync").onclick = () => refresh(true);
// The expanded tools can put the dock near the top of a phone screen.
// Position the menu on the side with room when focus enters it.
$("themeMenu").addEventListener("focusin", (event) => {
  const menu = event.currentTarget;
  if (menu.contains(event.relatedTarget)) return;
  const { top, bottom } = $("themePicker").getBoundingClientRect();
  menu.classList.toggle(
    "open-below",
    top < menu.offsetHeight + 8 && innerHeight - bottom > top,
  );
});
$("simToggle").onclick = () => setSimulatorExpanded($("sim").hidden);
$("sim").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("sheet").open) {
    event.preventDefault();
    setSimulatorExpanded(false);
  }
});
function dialog(title, html) {
  inspected = null;
  delete $("dialogBody").dataset.tab;
  $("drawerTabs").hidden = true;
  $("drawerTabs").replaceChildren();
  const box = $("sheet");
  if (!box.open) captureReturn();
  dialogId++;
  $("dialogTitle").textContent = title;
  $("dialogBody").innerHTML = html;
  $("dialogBody").scrollTop = 0;
  context();
  if (!box.open) box.showModal();
  $("dismiss").focus();
  return dialogId;
}
function closeSheet() {
  if ($("sheet").open) {
    dialogId++;
    inspected = null;
    $("sheet").close();
    restoreReturn();
  }
}
$("dismiss").onclick = closeSheet;
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("sheet").open) {
    event.preventDefault();
    closeSheet();
  }
});
$("sheet").addEventListener("click", (e) => {
  if (e.target === $("sheet")) {
    const b = e.target.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      closeSheet();
  }
});
$("copy").onclick = async () => {
  if (!current) return;
  const text = (!sim && continuity91(bundle)?continuity91(bundle)+"\n":"") + (
    !sim && (activeBrief?.disputed || activeBrief?.blocked)
      ? committeeText(activeBrief)
      : deskSummary() +
        (sim || !activeBrief ? "" : "\n\n" + committeeText(activeBrief)));
  try {
    await navigator.clipboard.writeText(text);
    note("Summary copied");
  } catch {
    dialog(
      "Copy summary",
      '<textarea aria-label="Summary" readonly rows="10" id="copyArea">' +
        esc(text) +
        "</textarea>",
    );
    $("copyArea").select();
  }
};
const definitions = [
  ["date", "ET date", "date"],
  ["spy", "SPY ($)"],
  ["spy_sma200", "200d SMA ($)"],
  ["epPct", "126-day pass rate (%)"],
  ["hyg", "63d HYG TR (%)"],
  ["lqd", "63d LQD TR (%)"],
  ["credit", "Test credit ratio"],
  ["credit_sma200", "Test average"],
  ["t65_pct", "10Y range (%)"],
  ["vix", "VIX"],
  ["vixMA", "VIX 756d MA"],
  ["move", "MOVE"],
  ["moveMA", "MOVE 756d MA"],
];
const ids = definitions.map((d) => d[0]);
$("fields").innerHTML =
  '<label>Credit input<select id="basis"><option value="tr">Adjusted returns</option><option value="ratio">Test ratio</option></select></label>' +
  definitions
    .map(
      ([id, l, t]) =>
        "<label>" +
        l +
        '<input type="' +
        (t || "number") +
        '" id="in_' +
        id +
        '" step="any"></label>',
    )
    .join("");
$("presets").innerHTML = presets
  .map(
    (p, i) =>
      '<button data-preset="' + i + '">V' + (i + 1) + " · " + p + "</button>",
  )
  .join("");
// Round the presentation only. Reading the editor must never move a boundary.
const originals = new WeakMap();
function formatInput(input, value) {
  const precision = ["in_credit", "in_credit_sma200"].includes(input.id)
    ? 4
    : 2;
  input.value = Number.isFinite(value) ? value.toFixed(precision) : "";
  originals.set(input, { display: input.value, exact: value ?? null });
}
function fieldNumber(input) {
  const saved = originals.get(input);
  if (saved?.display === input.value) return saved.exact;
  return input.value === "" ? null : Number(input.value);
}
$("fields").addEventListener("focusout", (event) => {
  const input = event.target;
  if (input.type === "number" && input.validity.valid)
    formatInput(input, fieldNumber(input));
});
function populate(s) {
  const vals = {
    ...s,
    date: s.day ?? s.date,
    spy_sma200: s.sma ?? s.spy_sma200,
    t65_pct: s.t65 ?? s.t65_pct,
  };
  $("basis").value = s.ratioInput ? "ratio" : "tr";
  for (const key of ids) {
    const input = $("in_" + key);
    if (key === "date") input.value = vals[key] ?? "";
    else formatInput(input, vals[key]);
  }
}
function matchesLive(s) {
  return (
    !s.ratioInput &&
    [
      "day",
      "spy",
      "sma",
      "epPct",
      "hyg",
      "lqd",
      "t65",
      "vix",
      "vixMA",
      "move",
      "moveMA",
    ].every((k) => (s[k] ?? null) === (bundle.inputs[k] ?? null))
  );
}
function populateLive() {
  populate({
    ...bundle.inputs,
    credit: fixture[0].credit,
    credit_sma200: fixture[0].credit_sma200,
  });
}
function edit() {
  const ratio = $("basis").value === "ratio",
    v = { mode };
  for (const k of ids) {
    const inp = $("in_" + k);
    inp.parentElement.hidden =
      (["hyg", "lqd"].includes(k) && ratio) ||
      (["credit", "credit_sma200"].includes(k) && !ratio);
    if (!inp.parentElement.hidden)
      v[k] = k === "date" ? inp.value : fieldNumber(inp);
  }
  try {
    ensure(["date", "spy_sma200", "t65_pct"].every((k) => v[k] != null));
    const candidate = simulation(v, bundle.inputs);
    if (!sim && !matchesLive(candidate.inputs)) startBaseline();
    sim =
      matchesLive(candidate.inputs) && scenarioBreadth == null
        ? null
        : candidate;
    if (!sim) clearBaseline();
    $("simError").textContent = "";
  } catch {
    $("simError").textContent =
      "Check the date, positive prices and input ranges. The previous scenario remains displayed.";
  }
  render();
}
function begin() {
  if (!bundle) return;
  if (!sim) populateLive();
  $("editor").hidden = false;
  $("edit").textContent = "Hide inputs";
  edit();
}
function reset() {
  clearBaseline();
  sim = null;
  mode = liveMode;
  $("editor").hidden = true;
  $("edit").textContent = "Edit inputs";
  $("simError").textContent = "";
  document
    .querySelectorAll("[data-preset]")
    .forEach((b) => b.classList.remove("active"));
  render();
}
$("edit").onclick = () => {
  if ($("editor").hidden) begin();
  else {
    $("editor").hidden = true;
    $("edit").textContent = "Edit inputs";
  }
};
$("fields").oninput = (event) => {
  const input = event.target;
  saveUndo();
  originals.delete(input);
  // Re-entering a displayed live value must restore its unrounded source.
  // Keep truly distinct edits at full precision, even after focusout.
  if (input.type === "number" && input.value !== "") {
    const key = input.id.slice(3);
    const real =
      bundle.inputs[{ spy_sma200: "sma", t65_pct: "t65" }[key] || key];
    if (
      Number.isFinite(real) &&
      Number(input.value) === Number(real.toFixed(2))
    )
      originals.set(input, { display: input.value, exact: real });
  }
  document
    .querySelectorAll("[data-preset]")
    .forEach((b) => b.classList.remove("active"));
  edit();
};
function preset(i) {
  saveUndo();
  scenarioBreadth = null;
  // Test vectors specify the Month-End test. The EP button then uses its own trend rule.
  mode = "base_me";
  const x = fixture[i];
  populate({
    ...bundle.inputs,
    ...x,
    ratioInput: true,
    day: x.date,
    sma: x.spy_sma200,
    t65: x.t65_pct,
  });
  document
    .querySelectorAll("[data-preset]")
    .forEach((b, k) => b.classList.toggle("active", k === i));
  edit();
  window.scrollTo({ top: 0, behavior: "instant" });
}
document
  .querySelectorAll("[data-preset]")
  .forEach((b, i) => (b.onclick = () => preset(i)));
$("staleTest").onclick = () => {
  saveUndo();
  startBaseline();
  begin();
  if (!sim) startBaseline();
  sim ??= { inputs: { ...bundle.inputs } };
  sim.stale = true;
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
};
$("moveTest").onclick = () => {
  saveUndo();
  begin();
  $("in_move").value = "";
  edit();
  $("move").focus();
};
// Parse the last actual CSV record, including escaped JSON and quoted notes.
// The tail query uses the same column order and serializer as a full download.
function ledgerTail(text) {
  const records = [];
  let line = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      line.push(field);
      field = "";
      if (c === "\n") {
        records.push(line);
        line = [];
      }
    } else if (quoted || c !== "\r") field += c;
  }
  const [keys, data] = records;
  ensure(!quoted && records.length === 2 && keys.length === data.length);
  return Object.fromEntries(keys.map((k, i) => [k, data[i]]));
}
async function verifyHeader() {
  const response = await fetch("/api/ledger.csv?latest=1", {
    cache: "no-store",
    signal: hqDeadline(12000),
  });
  ensure(response.ok);
  const last = ledgerTail(await response.text());
  const seal = await verifiedLedger();
  // Compare a prior receipt only with its own strictly validated EOD evidence.
  // A preview retains its unverified label. No promotion, lock or extra fetch.
  const preview = bundle.locked === false;
  const evidence = preview ? validatedClose : eod;
  if (preview && (!evidence || evidence.state !== "verified" ||
      evidence.day !== closingSession() || evidence.day !== bundle.lastLocked ||
      evidence.day !== dates[indexByDay.get(bundle.day) - 1] ||
      evidence.day !== seal.latest.reading_date_et ||
      bundle.hold || bundle.stale || current.health.stale || quarantineReason ||
      bundle.issues.length || bundle.staleSeries.length || bundle.quality?.faults.length))
    return false;
  const pill = preview ? eodLabel(evidence) : $("eodStatus").dataset.sourceLabel;
  const primary=confirmedPrimary717(evidence)&&pill.startsWith(primaryMessage717(evidence));
  const dual = pill.startsWith("Dual-Feed Verified (Yahoo + Tiingo)") || pill.startsWith("Matched · ");
  const warning = pill.startsWith("Yahoo + Tiingo · Check required");
  const single =
    evidence?.state==="single" || pill.startsWith("1-Feed (Yahoo only)") ||
    pill.startsWith("Tiingo key not configured");
  // Compare the validated live engine and the sealed CSV, independent of UI releases.
  return (
    (dual || warning || single || primary) &&
    !$("eodStatus").hidden &&
    last.reading_date_et === evidence?.day &&
    !bundle.offline &&
    !bundle.suspended &&
    "v" + bundle.version === spec.engineVersion &&
    "v" + last.version === spec.engineVersion &&
    last.version === seal.latest.version &&
    last.mode === "base_me" &&
    last.row_sha256 === seal.latest.row_sha256 &&
    (!primary || last.checkedAt===evidence.checked_at&&
      (evidence.max_core_bps===null?last.maxCrossCheckBps==="":Number(last.maxCrossCheckBps)===evidence.max_core_bps)) &&
    last.vendors === (primary?(evidence.yahoo_missing.length===12?"tiingo":"tiingo+yahoo"):single ? "yahoo" : "yahoo+tiingo") &&
    last.indexVendor === "yahoo" &&
    last.crossCheckStatus ===
      (dual || primary ? "verified" : warning ? "divergence" : "1-feed-degraded") &&
    (!dual ||
      (last.maxCrossCheckBps !== "" &&
        pill.includes("max " + feedBps(Number(last.maxCrossCheckBps)))))
  );
}
$("qa").onclick = async () => {
  $("qa").disabled = true;
  $("qaResult").hidden = false;
  $("qaResult").textContent = "Checking the latest ledger entry…";
  let matches = false;
  try {
    matches = await verifyHeader();
  } catch {
    /* No pass without an actual CSV. */
  } finally {
    $("qa").disabled = false;
  }

  const checks = fixture.map((x) => {
    const r = simulation(x, fallback.inputs).result;
    return [
      x.id + " · " + r.projected_share_pct + "% projected",
      r.score === x.expected_score &&
        r.tier === x.expected_tier &&
        r.projected_share_pct === x.expected_projected_pct,
    ];
  });
  const t = Date.parse("2026-12-24T21:15:00Z") / 1000;
  const test = viewOf(fallback, modes[0], t);
  const stale = viewOf(
    fallback,
    modes[0],
    sessions[indexByDay.get(fallback.day) + 1][2],
  );
  const move = viewOf(
    { ...fallback, inputs: { ...fallback.inputs, move: null } },
    modes[0],
    t,
  );
  // A4 exercises both missing data and the actual card with a calm latest close.
  const calm = { ...fallback.inputs, vix: 14.82 };
  const hold = model(calm);
  const panel = document.createElement("div");
  panel.innerHTML = t11Card(calm, hold);
  const display =
    // "Tightening" is valid in the new research panels, never in a Core status.
    [$("hero"), $("dashboard"), $("warnings")]
      .map((e) => {
        const content = e.cloneNode(true);
        content.querySelectorAll(".context67").forEach((node) => node.remove());
        return content.textContent;
      })
      .join(" ") + summary(current);
  checks.push(
    [
      "A1 · Share and dates",
      !!$("sifValue").textContent &&
        $("sifDecided").dateTime === current.decision.decision_date_et &&
        $("sifDecided").textContent ===
          shortDate(current.decision.decision_date_et) &&
        $("sifNext").dateTime === current.decision.next_decision_date_et &&
        $("sifNext").textContent ===
          shortDate(current.decision.next_decision_date_et) &&
        (current.health.stale || current.status?.waiting || current.status?.unchanged ||
          mode === "extra_patient_me" ||
          inspection("share").run.includes(
            esc(executionText(current.decision)),
          )) &&
        executionText(test.decision).includes("T+1 close, 3:45–3:55 PM ET") &&
        test.decision.share_in_force_pct === 0 &&
        viewOf(fallback, modes[1], t).decision.share_in_force_pct === 50,
    ],
    [
      "A2 · Display terms",
      summary(test).includes("T+1 close, 3:45–3:55 PM ET") &&
        !/\b(OPEN|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Constructive|Full Risk-On|Macro Overlay|T63|T02|Vol-Target Washout|Volatility washout|Momentum thrust|Max RV|SPY 28d)\b/i.test(
          display,
        ),
    ],
    [
      "A3 · First missed close · A4 · Missing MOVE and volatility hold after calm VIX",
      stale.health.missed === 1 &&
        !stale.health.withdraw &&
        summary(stale).startsWith("STALE — NEW LOCKS SUSPENDED") &&
        move.result.move_status === "MOVE MISSING" &&
        hold.vix_gap < 0 &&
        hold.t11SessionsElapsed === 10 &&
        panel.querySelector(".pill")?.textContent === "ACTIVE · 53d" &&
        panel.textContent.includes("VIX 14.8 / MOVE 82.7") &&
        windowNote(hold).includes(
          "started 2026-12-10 · last re-triggered 2026-12-16",
        ),
    ],
    ["Ledger CSV · Engine, SHA-256 seal, vendors and status verified" +
      (matches && !bundle.locked ? " · " + bundle.lastLocked + " close only" : ""), matches],
  );
  const count = checks.filter((c) => c[1]).length;
  $("qaResult").hidden = false;
  $("qaResult").textContent =
    count +
    "/10 dashboard checks passed. " +
    (matches
      ? "See Verification & files for the two backend checks."
      : "The latest settlement is unavailable or differs from the live engine or feed. Each sealed row keeps its original version. Check Verification & files for details.") +
    "\n" +
    checks.map((c) => (c[1] ? "✓ " : "× ") + c[0]).join("   ");
};
// Inspect the selected view without changing its inputs, mode or lock.
let inspected = null;
const sectionNames = [
  "What It Measures",
  "How It's Calculated",
  "Authority & Weight",
  "How to Run It & Disclosures",
];
const modelScope =
  "Standalone market-regime research tool. Users decide how or whether to apply the signal.";
const taxes =
  "Historical backtests are pre-tax. Historical after-tax return gap vs. SPY: 1.2%–2.4%/yr (primarily cash drag; taxes add under 1.0%/yr).";
const tieNote =
  "Tiingo sets the close. A missing Yahoo price does not block it. A price difference above 15 bps or a conflicting signal suspends confirmation.";
function executionNotes(d, h) {
  if(current?.status?.held || current?.status?.unchanged || current?.status?.waiting)
    return para(current.status.message);
  const state = h.withdraw
    ? "Waiting for a verified month-end reading."
    : h.stale
      ? "New locks suspended. Last confirmed share retained."
      : sim
        ? "The simulator leaves the confirmed share unchanged."
        : d.pending
          ? "The pending target does not apply before the T+1 close."
          : "The projection is provisional until the " +
            d.next_decision_date_et +
            " close.";
  return (
    para(state + " This reading is not an order.") +
    '<p class="detail" id="fill">' +
    esc(executionText(d)) +
    "</p>" +
    '<p class="detail" id="modelScope">' +
    esc(modelScope) +
    "</p>" +
    para(
      "Model signal: 0%, 50%, or 100% Equities vs. Short-Term T-Bills.",
    ) +
    para(taxes)
  );
}
function windowNote(r) {
  if (!r.t11Start) return "No current 63-session hold.";
  return (
    r.t11SessionsRemaining +
    (r.t11SessionsRemaining === 1 ? " session left" : " sessions left") +
    " (started " +
    r.t11Start +
    (r.t11LastTrigger && r.t11LastTrigger !== r.t11Start
      ? " · last re-triggered " + r.t11LastTrigger
      : "") +
    ")" +
    (r.t11_tailwind
      ? " · Rates clear · conditional tailwind"
      : r.move_status === T11_NEUTRALIZED
        ? " · Rate stress · no tailwind"
        : "")
  );
}
function inspection(key) {
  const { inputs: s, result: r, health: h, decision: d, date } = current;
  const ep = mode === "extra_patient_me",
    diagnostics = bundle.diagnostics;
  const authority =
    policyName(bundle.governingPolicy) +
    " is the Governing Policy." +
    (governing() ? "" : " This model is Comparison Only.");
  const creditMethod =
    "Each 63-session total return is 100 × (latest adjusted close ÷ adjusted close 63 sessions ago − 1). HYG return − 0.42 × LQD return must be strictly positive.";
  const trendMethod = ep
    ? "Over the last 126 sessions, count how often SPY closed at or above its own 200-session average. At least 26 passes are required."
    : "SPY passes at or above its 200-session simple moving average. Gap = 100 × (SPY ÷ SMA − 1).";
  const observed = coreSource();
  const weight =
    "50% Core light · Each pass adds 50 percentage points to projected equity. " +
    authority;
  const dateSource = sim ? "Simulator date" : "New York calendar";
  const rates =
    "The 63-session range earns 15 points below 60%, 8 from 60% through 80%, and 0 above 80%.";
  const calendar =
    "Year 3 (year modulo 4 = 3) earns 15 points from January through June. Other months earn 10, except September, which sets all context points to zero.";
  const gaps = diagnostics.radar?.move?.gaps || [];
  const values = sim ? "Scenario" : s.day + " ET";
  switch (key) {
    case "share":
      return {
        title: "Share in Force",
        measure:
          para(
            "The confirmed equity and cash split comes from the last effective month-end decision.",
          ) +
          para(
            "The two primary signals rank near-term downside risk, not expected return.",
          ) +
          row(modeName(mode), h.withdraw ? "Withdrawn" : allocationText(d)) +
          row(
            sim ? "Scenario projection" : "Projected",
            !sim && activeBrief?.blocked ? "Unavailable" : r.lights + " of 2 lights · " + r.projected_share_pct + "%",
          ),
        calculation:
          para("Equity = 50% × passing Core lights. T-Bills = 100% − equity.") +
          para(trendMethod) +
          para(creditMethod) +
          para(
            "Source · " +
              observed +
              ". Decisions use verified month-end closes.",
          ),
        authority: para(
          authority +
            " Trend and credit each carry 50%. The calendar and radar carry 0%.",
        ),
        run: executionNotes(d, h),
      };
    case "trend":
      return {
        title: ep ? "Low-Turnover trend" : "SPY Trend",
        measure:
          head(
            "SPY vs. its 200-session average",
            r.trend ? "PASS" : "FAIL",
            r.trend ? "green" : "red",
          ) +
          row("SPY / 200-day avg", "$" + fmt(s.spy) + " / $" + fmt(s.sma)) +
          row("Gap", pct(r.trend_diff, 4)) +
          row(
            "Sessions at or above",
            passCount(s) + " · " + fmt(s.epPct, 2) + "%",
          ),
        calculation:
          para(trendMethod) +
          para(
            "The average includes the current session. " +
              (ep
                ? "Month-End uses the latest close alone."
                : "Low-Turnover requires at least 26 of the last 126 closes at or above their respective averages."),
          ) +
          para(
            sim
              ? "Source · Scenario inputs."
              : "Source · "+bundle.diagnostics.sources.SPY+" SPY prices. " + eodLabel(eod) + ".",
          ),
        authority: para(weight),
        run: para(tieNote),
        chart: ep ? "EP" : "CORE_TREND",
      };
    case "credit":
      return {
        title: "HYG/LQD Credit",
        measure:
          head(
            "Hedged credit spread",
            r.credit ? "PASS" : "FAIL",
            r.credit ? "green" : "red",
          ) +
          row(
            "Gap",
            signed(r.credit_bps, 2) + " bps · " + pct(r.credit_spread, 4),
          ) +
          row(s.ratioInput ? "Scenario" : "63-session returns", creditLine(s)),
        calculation:
          para(creditMethod) +
          (s.ratioInput
            ? para(
                "This preset uses the test ratio. Gap = 100 × (ratio ÷ test average − 1).",
              )
            : "") +
          para(
            "Returns include dividends. "+bundle.diagnostics.sources.HYG+" supplies the adjusted closes and iShares supplies ex-dates.",
          ) +
          '<p class="detail" id="feedLine">' +
          esc(observed) +
          "</p>",
        authority: para(weight),
        run: para(tieNote + " Check any ex-dividend warning before acting."),
        chart: "CORE_CREDIT",
      };
    case "calendar":
      return {
        title: "Calendar",
        chart: "CALENDAR",
        measure:
          para(
            "The Eastern date sets the seasonal window.",
          ) +
          row(dateSource, date + " ET") +
          row("Calendar points", r.calPts + "/15") +
          row("Presidential Year 3", cycleLabel(date)) +
          row("September", r.t18 ? "VETO · Tier floor" : "OFF"),
        calculation:
          para(calendar) +
          para(
            "The calendar follows America/New_York. Year 3 switches off at midnight ET on July 1.",
          ),
        authority: para(
          "0% allocation weight. September leaves both Core lights unchanged.",
        ),
        run: para(
          "Check the date when comparing readings. A calendar change alone never calls for a trade.",
        ),
      };
    case "move":
      return {
        title: "Volatility Divergence (VIX/MOVE)",
        measure:
          head(
            values,
            r.move_status,
            r.move_status === "DANGER" || r.move_status.endsWith("MISSING")
              ? "red"
              : "sky",
          ) +
          para(
            "The signal compares equity and bond volatility to their own baselines.",
          ) +
          row("VIX vs. 756d MA", fmt(s.vix) + " vs. " + fmt(s.vixMA)) +
          row("MOVE vs. 756d MA", fmt(s.move) + " vs. " + fmt(s.moveMA)) +
          row(
            "VIX / MOVE gaps",
            [r.vix_gap, r.move_gap]
              .map((x) => (Number.isFinite(x) ? signed(x) : "—"))
              .join(" / "),
          ) +
          para(windowNote(r)),
        calculation:
          para(
            "For each of the last 63 NYSE sessions, compare Yahoo ^VIX and ^MOVE with their respective 756 published closes. VIX more than 5 above its mean and MOVE below its mean starts a 63-session hold. Repeats do not extend it.",
          ) +
          para(
            "With VIX more than 5 above its mean, MOVE more than 15 above its mean signals DANGER. Missing closes cannot trigger a new hold.",
          ) +
          (gaps.length
            ? para(
                gaps.length +
                  " MOVE " +
                  (gaps.length === 1 ? "gap" : "gaps") +
                  " in 252 sessions · " +
                  gaps.join(", ") +
                  ". These gaps affect the radar only.",
              )
            : ""),
        authority: para(
          "Shadow-Tracked Radar · 0% Live Weight. No change to Share in Force.",
        ),
        run: para(
          "A yield range position above 80% neutralizes the tailwind. The study attributes most of the historical effect to calm MOVE alone.",
        ),
        chart: "T11",
      };
    case "gate":
      return {
        title: "10-Year Rate Stress",
        measure:
          head(
            "10-year Treasury yield",
            r.t65_gate ? "ACTIVE" : "CLEAR",
            r.t65_gate ? "amber" : "sky",
          ) +
          row("Range position", boardNumber("yieldRange", s.t65, 1) + "%") +
          (sim
            ? para("Hypothetical range position.")
            : row(
                "Yahoo Finance · ^TNX",
                fmt(s.y10, 3) + "% · " + prettyTime(diagnostics.tnx_at),
              ) +
              row(
                "63-session low / high",
                fmt(diagnostics.rates_min, 3) +
                  "% / " +
                  fmt(diagnostics.rates_max, 3) +
                  "%",
              )),
        calculation:
          para(
            "Position = 100 × (yield − low) ÷ (high − low) over 63 sessions. Live ^TNX must be from the same NYSE session before the closing bell.",
          ) + para(rates),
        authority: para(
          "Non-binding context · 0% weight. Not an operational crash alarm.",
        ),
        run: para(
          "The shadow warning requires exactly one passing Core light and a range position above 80%. Above 80%, the volatility tailwind is neutralized regardless of the light count.",
        ),
        chart: "T65",
      };
    case "breadth":
      return {
        title: spec.c06.title,
        chart: "C06",
        measure:
          para(
            "Breadth counts sectors trading above their own 50-session averages.",
          ) +
          (breadth
            ? row(
                (breadthFromCache ? "Cached · " : "") + breadth.source,
                breadth.day + " ET",
              ) +
              head(
                breadth.count + " / 9 > 50-day avg",
                breadth.state,
                breadth.state === "NORMAL" ? "sky" : "amber",
              )
            : "") +
          sectorTable(breadth),
        calculation:
          para(
            "Use Yahoo Finance closes for the same session across the 9 legacy SPDRs. Each average includes the latest close. Only prices strictly above the unrounded average count. Zero or one above signals WASHOUT.",
          ) +
          para(
            "The 1998 sector set excludes XLRE and XLC. Any missing or mismatched close suppresses this reading.",
          ),
        authority: para(
          "0% live weight · 0 pts. Simulator inputs do not change observed breadth.",
        ),
        run: para(spec.c06.caption),
      };
    case "sim":
      return {
        title: "What-if simulator",
        measure:
          para(
            "Preview hypothetical readings alongside the last confirmed share.",
          ) +
          row("Inputs", sim ? "Invented scenario" : "Live preview") +
          row("Projected equity", !sim && activeBrief?.blocked ? "Unavailable" : r.projected_share_pct + "%"),
        calculation:
          para(
            "Scenarios start from the displayed data or a V1–V6 preset. Equity = 50% × passing lights. " +
              trendMethod,
          ) +
          para(creditMethod) +
          para(
            "Presets use a test credit ratio and average. The live feed uses adjusted returns.",
          ),
        authority: para(
          "0% live weight. Simulations do not write to the ledger, send alerts or change the confirmed share.",
        ),
        run: para(
          "Choose a preset or edit inputs. The simulator banner appears when a value changes. Exit the simulator to restore the live view. The first missed close suspends new locks and retains the confirmed share.",
        ),
      };
  }
}
function inspectionContent(key) {
  if (key==="slope")return slopeInspection();
  if (key==="curve")return curveInspection();
  if (key==="triangle")return triangleInspection();
  if (key==="growth")return growthInspection();
  if(!sim && (
      key==="gate" && bundle.quality?.rate || key==="move" && bundle.quality?.vol))
    return {title: signalNames[key],
      html:para("Reading unavailable for this close. The two allocation signals are independent of this panel.")};
  const detail = inspection(key);
  if (key !== "sim") return personaCard(key, detail);
  const disclosures =
    "<details><summary>Execution and tax details</summary>" +
    executionNotes(current.decision, current.health) +
    "</details>";
  const parts = [
    detail.measure,
    detail.calculation,
    detail.authority,
    detail.run + disclosures,
  ];
  const html = parts
    .map(
      (part, i) =>
        '<section class="inspect-section"><h3>' +
        sectionNames[i] +
        "</h3>" +
        part +
        "</section>",
    )
    .join("");
  return { ...detail, html };
}
function updateInspection(key) {
  if(clientView()){
    const body=$("dialogBody"),keep=body.querySelector("details")?.open;
    body.innerHTML=plainDetail(activeBrief,key);
    if(keep)body.querySelector("details").open=true;
    return;
  }
  const detail = inspectionContent(key);
  const body = $("dialogBody"),
    reading = body.querySelector(".sb-observation")?.dataset.reading,
    opened = Array.from(body.querySelectorAll("details"), (el) => el.open);
  const tab = activeTab();
  const plot = $("plot"),
    scroll = body.scrollTop,
    focus = [...body.querySelectorAll("summary")].indexOf(
      document.activeElement,
    );
  $("dialogTitle").textContent = detail.title;
  body.innerHTML = detail.html;
  // A verification refresh can finish after a shared evidence link opens.
  // Restore only the selected observation from the current dated board.
  if (reading && lastBoard?.rows.some(row => row.key === reading &&
        row.id === key && row.asOf === lastBoard.s.day)) {
    showObservation(reading, $("sheet"));
  }
  if (plot && $("plot")) $("plot").replaceWith(plot);
  if (key !== "sim") selectCardTab(tab);
  body.querySelectorAll("details").forEach((el, i) => {
    el.open = !!opened[i];
  });
  if (focus >= 0)
    body.querySelectorAll("summary")[focus]?.focus({ preventScroll: true });
  body.scrollTop = scroll;
}
document.querySelectorAll("[data-inspect]").forEach((btn) => {
  btn.onclick = async () => {
    const key = btn.dataset.inspect;
    if(!bundle && key==="breadth"){
      dialog(plainNames.breadth,para("Independent sector study · "+(breadth?.day||"No complete session"))+sectorTable(breadth));
      return;
    }
    if(clientView()){
      dialog(plainNames[key],plainDetail(activeBrief,key));
      inspected=key;return;
    }
    const detail = inspectionContent(key);
    const id = dialog(detail.title, detail.html);
    inspected = key;
    if (key !== "sim") {
      openCardTabs();
      if (forceOverview) selectCardTab("overview");
      forceOverview = false;
    }
    if (!detail.chart) return;
    try {
      const data = await api("chart/" + detail.chart + "?sessions=1260");
      if (dialogId === id) mountHistory($("plot"), detail.chart, data.recent);
    } catch {
      if (dialogId === id)
        $("plot").textContent = "Chart unavailable. Check your connection.";
    }
  };
});
function watchMarkup() {
  return Object.entries(visibleWatch(bundle.daily))
    .map(([k, x]) =>
      k === "T11"
        ? '<div id="alertVolatility" data-state="' +
          esc(bundle.daily.results.base_me.move_status) +
          '">' +
          row("Volatility Divergence (VIX/MOVE)", [readerText(x), volatilityPhase(bundle.daily.results.base_me), "Observational only"].filter(Boolean).join(" · ")) +
          "</div>"
        : row(readerText(k), readerText(x)),
    )
    .join("");
}
$("alerts").onclick = async () => {
  if (!bundle) return;
  const id = dialog("Active alerts & history", para("Retrieving server activity…"));
  try {
    const f = await api("alerts");
    if (dialogId !== id) return;
    if (
      f.day !== bundle.day ||
      f.as_of !== bundle.as_of ||
      JSON.stringify(f.watch) !== JSON.stringify(visibleWatch(bundle.daily))
    ) {
      $("dialogBody").innerHTML = para(
        "The reading changed. Refresh to view alerts for the latest snapshot.",
      );
      return;
    }
    const items = f.events
      .map(
        (e) =>
          '<div class="notice"><b>' +
          esc(e.phase) +
          " · " +
          esc(e.day) +
          "</b>" +
          e.changes
            .map(
              (x) =>
                row(
                  readerText(x.signal),
                  readerText(x.before + " → " + x.after),
                ) + para(readerText(x.reading)),
            )
            .join("") +
          "</div>",
      )
      .join("");
    $("dialogBody").innerHTML =
      para(
        "Actual readings only. The pre-close watch runs 30 minutes before the final session close of the month for the Month-End Model.",
      ) +
      (typeof f.decision_status === "string" ? para(readerText(f.decision_status)) : "") +
      (typeof f.correction_notice === "string" && f.correction_notice ? para(f.correction_notice) : "") +
      row("Delivery", ["In-app", ...f.channels].join(" · ")) +
      (bundle.stale || bundle.suspended
        ? badge("Check feed warnings", "red")
        : "") +
      "<h3>Monitored readings</h3>" +
      '<div id="alertWatch">' +
      watchMarkup() +
      "</div>" +
      "<h3>Recent changes</h3>" +
      (items || para("No changes recorded yet.")) +
      '<button id="alertPreview">Preview a rate change</button><div id="previewOut" role="status"></div>';
    $("alertPreview").onclick = async () => {
      const x = sim?.inputs ?? {
        ...bundle.inputs,
        t65: bundle.daily.previewRate,
      };
      const v = { ...x, mode };
      if (!x.ratioInput) {
        delete v.credit;
        delete v.credit_sma200;
      }
      try {
        const test = await api("alert-preview", v);
        if (dialogId === id)
          $("previewOut").innerHTML =
            badge("SIMULATOR — INVENTED INPUTS", "amber") +
            para("No alert sent.") +
            (test.changes
              .map((c) => row(readerText(c.signal), readerText(c.after)))
              .join("") || "No crossings.");
      } catch {
        if (dialogId === id) $("previewOut").textContent = "Check connection.";
      }
    };
  } catch {
    if (dialogId === id)
      $("dialogBody").textContent = "Alert history unavailable.";
  }
};
$("settings").onclick = () => {
  if (!bundle) return;
  const d = bundle.diagnostics;
  dialog(
    "Settings",
    '<p id="settingsStatus" class="detail">'+esc(current.status.message)+'</p><h3>Governing Policy</h3>' +
      (bundle.can_set_policy && !bundle.offline && !bundle.suspended
        ? '<div class="policy-choices">' +
          modes
            .map(
              (m) =>
                '<button type="button" data-policy="' +
                m +
                '" aria-pressed="' +
                governing(m) +
                '">' +
                policyName(m) +
                "</button>",
            )
            .join("") +
          '</div><button id="savePolicy" disabled>Save policy</button><div role="status" id="policyResult"></div>'
        : row("Governing Policy", policyName(bundle.governingPolicy)) +
          '<a href="/signin-with-chatgpt?return_to=%2F%3Fmode%3Dquant" target="_top">Sign in as owner to change</a>') +
      para(
        "The other model is for comparison only. This setting changes labels for everyone. It places no orders.",
      ) +
      "<h3>Feed status</h3>" +
      row("Reading", bundle.day + " ET") +
      row("Primary", d.sources.HYG + " · Free feed") +
      '<div id="settingsFeed">' +
      eodDetails() +
      "</div>" +
      row("Near-tie quotes", usesPrimary717(eod)?"Tiingo EOD · Yahoo if available":"Yahoo Finance + Tiingo EOD") +
      row("Independent check", "Nasdaq prices + iShares distributions") +
      row("^TNX · " + fmt(bundle.inputs.y10, 3) + "%", bundle.quality?.rate?"Unavailable":prettyTime(d.tnx_at)) +
      row("HYG / LQD", "Adjusted closes · iShares checks") +
      row(
        "Near-tie check",
        bundle.hold ? bundle.hold.message : d.cross_check.status,
      ) +
      (bundle.hold
        ? '<div class="notice">' +
          row("Review required", bundle.hold.day) +
          (bundle.hold.details.decision_review
            ? decisionReviewRows(bundle.hold.details.decision_review)
            : [
            ["Yahoo", bundle.hold.details.primary],
            [
              bundle.hold.details.secondary.source === "Tiingo EOD"
                ? "Tiingo"
                : "Nasdaq",
              bundle.hold.details.secondary,
            ],
          ]
            .map(([name, x]) =>
              row(
                name + " · SPY gap / credit / EP",
                pct(x.trend_diff, 4) +
                  " / " +
                  pct(x.credit_spread, 4) +
                  " / " +
                  fmt(x.epPct, 2) +
                  "%",
              ),
            )
            .join("")) +
          (bundle.can_review
            ? '<label>Manual review note<textarea id="resolution" maxlength="220"></textarea></label><button id="reviewPrices">Recheck both sources and confirm if they agree</button><div id="reviewOutcome" role="status"></div>'
            : '<a href="/signin-with-chatgpt?return_to=%2F">Site owner sign-in for review</a>') +
          "</div>"
        : "") +
      '<a class="action" href="/api/ledger/verify">Verify ledger integrity</a>' +
      para(
        "A missing decision keeps the last verified stock target in effect. The next regular review is at month-end. Half-day locks are scheduled for 1:15 PM ET.",
      ) +
      '<a class="action primary" download href="/api/ledger.csv">Download Regime Ledger (CSV)</a><a class="action" href="/files/">Verification &amp; files</a><button id="share">Share app link</button>' +
      "<h3>iPhone or iPad</h3>" +
      para(
        "In Safari, tap Share, then Add to Home Screen. The same address works for existing installations.",
      ) +
      '<h3>Home Screen widget preview</h3><div class="notice">' +
      esc(readerText(summary(current))) +
      "</div>" +
      para(
        "Market data can be delayed. Verify important readings with your broker.",
      ),
  );
  if ($("savePolicy")) {
    const choices = Array.from(document.querySelectorAll("[data-policy]"));
    const save = $("savePolicy"),
      status = $("policyResult");
    let selected = bundle.governingPolicy;
    for (const button of choices)
      button.onclick = () => {
        selected = button.dataset.policy;
        choices.forEach((b) =>
          b.setAttribute("aria-pressed", String(button === b)),
        );
        save.disabled = governing(selected);
      };
    save.onclick = async () => {
      save.disabled = true;
      choices.forEach((b) => (b.disabled = true));
      try {
        const answer = await api("policy", { mode: selected });
        if (answer.governingPolicy !== selected) throw Error();
        await refresh();
        if (!governing(selected)) throw Error();
        $("sheet").close();
        restoreReturn();
        note("Governing Policy · " + policyName(selected));
      } catch {
        status.textContent =
          "Unable to verify the policy. Refresh and check Settings.";
        choices.forEach((b) => (b.disabled = false));
      }
    };
  }
  if ($("reviewPrices"))
    $("reviewPrices").onclick = async () => {
      const reason = $("resolution").value.trim(),
        out = $("reviewOutcome");
      if (reason.length < 3) {
        out.textContent = "Enter a review note first.";
        return;
      }
      $("reviewPrices").disabled = true;
      try {
        await api("vendor-review", { day: bundle.hold.day, reason });
        $("sheet").close();
        restoreReturn();
        await refresh();
        note("Decision confirmed after both sources agreed.");
      } catch {
        out.textContent = "Unable to verify. The decision remains on hold.";
        if ($("reviewPrices")) $("reviewPrices").disabled = false;
      }
    };
  $("share").onclick = async () => {
    try {
      const url = location.origin + "/";
      if (navigator.share)
        await navigator.share({ title: document.title, url });
      else {
        await navigator.clipboard.writeText(url);
        $("share").textContent = "Link copied";
      }
    } catch {
      $("share").textContent = location.origin + "/";
    }
  };
};
$("feedback").onclick = () => {
  if (!bundle) return;
  dialog(
    "Feedback",
    para(
      "Only the site owner can read your feedback. Please omit personal or financial details.",
    ) +
      '<label>Category<select id="category"><option>Idea</option><option>Bug</option><option>Numbers</option><option>Other</option></select></label><label>Your feedback<textarea maxlength="1200" rows="5" id="message"></textarea></label><button class="primary" id="submit">Send feedback</button><div role="status" id="sent"></div>',
  );
  const key = crypto.randomUUID();
  $("submit").onclick = async () => {
    const content = $("message").value.trim();
    if (content.length < 3) {
      $("sent").textContent = "Please add a few words.";
      return;
    }
    $("submit").disabled = true;
    try {
      await api("feedback", {
        id: key,
        message: content,
        day: bundle.day,
        score: current.result.score,
        mode: mode === "base_me" ? "base" : "extra_patient",
        simulation: !!sim,
        category: $("category").value,
      });
      $("sheet").close();
      restoreReturn();
      note("Feedback saved");
    } catch {
      if ($("sent")) {
        $("sent").textContent = "Unable to save. Please try again.";
        $("submit").disabled = false;
      }
    }
  };
};
function boot() {
  for (const id of ["copy", "settings", "alerts", "feedback"])
    $(id).disabled = true;

  mode = liveMode;
  installViewPicker();
  installDesk();
  const saved = getCache(storeKey);
  if (saved) {
    try {
      const cached = JSON.parse(saved);
      lastValid = assessReading(cached, now());
      mode = liveMode = lastValid.governingPolicy;
    } catch (e) {
      quarantine(e.invalidPayload ? e.message : "Cached snapshot");
    }
  }
  void refresh();
  // Refresh before the 3-minute expiry on the execution afternoon.
  setInterval(() => {
    if(!bundle || bundle.offline || now()-instant(bundle.serverTime)>=exchangeClock(bundle,now()).ttl-60 ||
       (!bundle.locked && now()-instant(bundle.as_of)>=120)) void refresh();
  }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      render();
      void refresh();
    }
  });
  window.addEventListener("online", () => refresh());
  let status = "", previewLate = false;
  setInterval(() => {
    if (!bundle) return;
    const t = now(),
      clock=exchangeClock(bundle,t),
      key =
        clock.stale+"|"+(clock.close && t>=clock.close-1800)+"|"+(t>clock.close+1800)+"|"+
        et(t).day +
        "|" +
        sessions.findLastIndex((s) => s[2] <= t) +
        "|" +
        sessions.findLastIndex((s) => s[2] + 900 <= t) +
        "|" +
        sessions.findLastIndex((s) => s[1] <= t);
    if (!bundle.locked && !sim) {
      const overdue = t-instant(bundle.as_of)>120;
      if (activeBrief && previewLate!==overdue) {
        previewLate=overdue;
        if (overdue) paintLiveIntel();
      }
    }
    if (status !== key) {
      render();
      if (status) void refresh();
      status = key;
    }
  }, 1000);
  if ("serviceWorker" in navigator && location.protocol === "https:")
    navigator.serviceWorker.register("/beta-sw.js").catch(() => {});
}
// The reason a close is not final, in the order a reader asks: what is on
// screen, what went wrong, what happens next. Wording only. continuity91 still
// decides whether there is anything to say.
function closeReason711(b,observed){
  if(!continuity91(b))return null;
  const r=b.vintage.continuity.latest,core=b.vintage.core,day=hqParts.day(r.day);
  if(r.confirmed&&(r.policy!=="tiingo_primary_15_v1"||finalEvidence711(b,observed)))
    return [day+" prices passed their check. The research archive is still updating."];
  const clock=(h,m)=>(h%12||12)+":"+m+(h>11?" PM":" AM")+" ET";
  const timeMatches=firstTimeMatches711(r);
  const ran=timeMatches && / (\d\d):(\d\d)/.exec(r.run_at||""),at=ran?" at "+clock(+ran[1],ran[2]):"";
  const later=/(\d\d):(\d\d)/.exec(r.next||"");
  const next=r.next==="Escalated"?" Its scheduled retries are used up, so it needs a person to look.":later?" The next one is at "+clock(+later[1],later[2])+".":"";
  const funds=(n)=>n+" of 12 funds",last="No new decision can come from this close until the check passes.";
  // A first-pass Tiingo receipt is distinct from the final decision.
  // An older research edition cannot date the prices currently displayed.
  if(firstCheckPending711(b,observed)){
    const next=r.next==="20:15 ET"?" Next check 8:15 PM ET.":r.next==="20:20 ET recovery"?
      " Recovery check at 8:20 PM ET.":r.next==="Escalated"?" The final check needs a person to review it.":"";
    return [day+" prices passed the first check"+at+" · 12 of 12 funds verified.",
      "Tiingo provides the closing prices. "+(r.yahoo_missing?.length?"The Yahoo cross-check is delayed.":"Yahoo checked all 12."),
      "The final decision is pending."+next,
      "The previous allocation remains in force."];
  }
  // Since December 31 Tiingo sets the close. A late Yahoo price is worth
  // saying, but it is not the reason a close is held.
  if(r.policy==="tiingo_primary_15_v1"){
    const late=r.yahoo_missing?.length,gone=r.tiingo_missing?.length;
    const cause=!r.run_at?"The final check hasn’t run yet.":gone?"The check"+at+" was missing Tiingo prices for "+funds(gone)+"."
      :r.conflict?.length?"At the check"+at+", the two price sources were more than 15 bps apart on "+funds(r.conflict.length)+"."
      :r.pending?.length?"The check"+at+" is waiting for a distribution to show in the prices.":"The check"+at+" isn’t confirmed yet.";
    return [b.day===r.day?day+" prices are in, but not final.":day+" prices aren’t final. HQ is showing "+hqParts.day(b.day)+" until they are.",
      cause+next,...(late&&r.run_at&&!gone?["Yahoo is late for "+funds(late)+". That alone doesn’t hold the close."]:[]),last];
  }
  const matched=core?.status==="matched"&&core.day===b.day&&b.day===r.day,short=[...new Set([...(r.yahoo_missing||[]),...(r.tiingo_missing||[])])].length;
  const cause=!r.run_at?"The full check has not run yet.":short?"The full check"+at+" was missing prices for "+funds(short)+" from "+(r.yahoo_missing?.length&&r.tiingo_missing?.length?"its two sources":r.yahoo_missing?.length?"Yahoo":"Tiingo")+"."
    :r.conflict?.length?"At the full check"+at+", the two price sources disagreed on "+r.conflict.length+(r.conflict.length===1?" fund.":" funds."):"The full check"+at+" did not finish.";
  return [matched?"The three funds that set the target match in both price sources for "+day+"."
    :b.day===r.day?day+" prices are in, but have not passed their check."
    :day+" prices have not passed their check. HQ is showing "+hqParts.day(b.vintage.continuity.verified_through)+" until they do.",
    cause+next,last.replace("the check","the full check")];
}
// The live comparison is independently validated during refresh. Its slot can
// advance ahead of the receipt, but it must match this manifest's observation.
function sameEvidence711(r,q){
  return q?.state==="verified"&&!q.quarantine&&q.policy==="tiingo_primary_15_v1"&&
    r?.policy===q.policy&&r.day===q.day&&r.slot===q.slot&&r.checked_at===q.checked_at&&
    r.confirmation_status===q.confirmation_status&&r.secondary_status===q.secondary_status&&
    r.matched===q.checks.filter(x=>x.bps!==null&&!x.divergent&&!x.pending.length).length&&
    JSON.stringify(r.yahoo_missing)===JSON.stringify(q.yahoo_missing);
}
function finalEvidence711(b,q){
  const r=b?.vintage?.continuity?.latest,core=b?.vintage?.core;
  return r?.confirmed===true&&r.slot===2&&r.job==="correction_verification"&&r.receipt_count===12&&
    r.confirmation_status==="confirmed_tiingo_primary"&&core?.status===r.confirmation_status&&
    core.day===b.day&&r.day===b.day&&r.checked_at===core.checked_at&&sameEvidence711(r,q);
}
// Slot two can be newer than the first receipt. Bind the displayed time
// to slot one in New York, including on daylight-saving dates.
function firstTimeMatches711(r){
  if(r?.job!=="eod_verification"||r.first_verified===undefined)return true;
  const ms=Date.parse(r.first_checked_at);
  if(!Number.isFinite(ms))return false;
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",fractionalSecondDigits:3,hourCycle:"h23"}).formatToParts(ms);
  const f=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return r.run_at===f.year+"-"+f.month+"-"+f.day+" "+f.hour+":"+f.minute+":"+f.second+"."+f.fractionalSecond+" ET";
}
function firstCheckPending711(b,observed){
  const r=b?.vintage?.continuity?.latest;
  if(r?.policy!=="tiingo_primary_15_v1"||r.job!=="eod_verification"||r.status!=="verified"||
     r.day!==b.day||b.vintage.price_day!==b.day||!r.run_at?.startsWith(r.day+" ")||
     b.hold||b.offline||b.suspended||r.confirmed||r.conflict?.length||r.pending?.length||
     r.tiingo_missing?.length||r.confirmation_status!=="pending")return false;
  // Older summaries carried only the full matched count. Live observations
  // require the separate slot-one receipt and the validated comparison.
  if(r.first_verified===undefined)return observed===undefined&&!b.stale&&r.matched===12;
  // clockHealth also flags a missing month-end decision. Only the price
  // statement can pass here. The unchanged decision hold remains in force.
  if(!b.locked||b.lastLocked!==b.day||b.missed_closes!==0||!(Date.parse(b.serverTime)<b.expires_at*1000)||
     !b.issues.every(x=>x==="Final verification pending")||
     b.stale&&(!(b.decision_date_et<b.day)||b.decisions?.base_me?.pending))return false;
  const missing=r.yahoo_missing,first=Date.parse(r.first_checked_at),at=Date.parse(r.checked_at);
  return r.first_verified===true&&firstTimeMatches711(r)&&r.receipt_count===12&&Number.isFinite(first)&&
    (r.slot===1?first===at:r.slot===2&&first<at)&&at<=Date.parse(b.serverTime)&&
    Array.isArray(missing)&&new Set(missing).size===missing.length&&r.matched===12-missing.length&&
    (observed===undefined||sameEvidence711(r,observed));
}
function pendingPriceNote711(s){
  return !s.replay&&!sim&&!quarantineReason&&!coreRecovery7&&s.day===bundle?.day&&
    continuity91(bundle)&&firstCheckPending711(bundle,validatedClose)
    ? "The first price check passed. The final decision is pending." : "";
}
// Consolidate existing diagnostics without changing any safety check. Keep
// the source elements intact for the print view and the verification sheet.
function bindCloseSummary(){
  const action=$("closeSummary"), details=$("closeDetails"), reasons=$("closeReasons");
  if(!action)return;
  let opened=false;
  const fields=["coreDelay","overviewAlert","warnings","disputeNotice","marketNotice","decisionLine","clockNote"].map($).filter(Boolean);
  const draw=()=>{
    if(typeof document==="undefined"||!action.isConnected)return;
    const live=!!document.documentElement.dataset.layout;
    const gap=$("continuity");
    if(live&&gap&&gap.parentNode!==details)details.append(gap);
    action.hidden=!live;
    if(!live){details.hidden=true;return;}
    const t=lastBoard?.today, b=bundle, incident=continuity91(b);
    const notices=fields.filter(x=>!x.hidden&&x.textContent.trim()&&x.dataset.said!=="true");
    const primaryClose=confirmedPrimary717(eod)&&finalEvidence711(b,eod);
    const changed=b?.vintage?.core?.status==="confirmed_tiingo_primary"&&!finalEvidence711(b,validatedClose);
    const hard=coreRecovery7, held=!!(hard||changed||incident||quarantineReason||t?.blocked||b?.hold||b?.stale||b?.offline||b?.suspended);
    const verified=!held&&t?.phase==="verified"&&(!t.exception||primaryClose);
    const day=b?.day, pending=b?.vintage?.official?.pending_session;
    const date=day?hqParts.day(day):"";
    const time=b&&instant(b.serverTime);
    const session=time&&sessions[indexByDay.get(et(time).day)];
    const settling=session&&time>=session[2]&&time<session[2]+4500&&day!==session[0];
    const firstPending=incident&&firstCheckPending711(b,validatedClose);
    const label=hard?"Halted":quarantineReason?"Invalid data":settling||firstPending?"Pending":
      !b?.stale&&!b?.hold&&b?.vintage?.core?.status==="matched"&&!b.offline&&!b.suspended?"Provisional":
      // Waiting for a scheduled check is not a fault.
      incident&&usesPrimary717(b.vintage.continuity.latest)&&!b.vintage.continuity.latest.run_at&&!b.hold&&!b.stale&&!b.offline&&!b.suspended?"Pending":
      held?"On hold":verified?"Verified":"Pending";
    // The radars settle after the core. Say which part is verified.
    const radar=label==="Verified"&&typeof signalBoard!=="undefined"?signalBoard.coverage(day):null, partial=!!radar&&radar.ready<radar.total;
    const stamp=settling?hqParts.day(session[0]):!held&&pending?hqParts.day(pending):date;
    const shown=label==="Provisional"&&clientView()?"Being checked":partial?"Core verified":label;
    const title=day?shown+" · "+stamp:quarantineReason?"Check failed":"Checking";
    const plain=!hard&&!quarantineReason&&closeReason711(b,validatedClose);
    details.dataset.covered=String(!!plain&&/^Data availability · Full Yahoo \/ Tiingo agreement not established\.(Last verified|$)/.test(gap?.querySelector(".gap-notice")?.textContent.trim()||""));
    const text=plain?[...new Set([...plain,...notices.filter(x=>!["coreDelay","overviewAlert","decisionLine","clockNote"].includes(x.id)&&!/^Delayed · \d+h since capture/.test(x.textContent.trim())).map(x=>hqParts.words(x.textContent.trim()))])]:[...new Set([incident,quarantineReason,t?.detail, ...notices.map(x=>x.textContent.trim())].filter(v=>typeof v==="string"&&v.trim()))];
    if(primaryClose){
      if(b.quality?.faults.length)text.unshift("Unavailable market context · "+b.quality.faults.join(", "));
      if(eod.yahoo_missing.length)text.unshift(primaryMessage717(eod));
    }
    if(partial)text.unshift("The core prices passed their check. "+radar.text);
    action.dataset.ok=String(verified&&!settling);
    const prefix=hard?"New decisions halted":firstPending&&!quarantineReason?"Final decision pending":label==="Provisional"?"Core prices matched. Full verification pending":held?"New decisions paused":partial?"Core close verified, radar incomplete.":verified?"Verified close":"Close check pending";
    action.setAttribute("aria-label",prefix+" "+stamp+". Show close details");
    if(action.textContent!==title){
      action.replaceChildren(Object.assign(document.createElement("b"),{textContent:day?shown:title}),Object.assign(document.createElement("span"),{textContent:day?" · "+stamp:""}));
    }
    const gapVisible=gap&&!gap.hidden&&gap.dataset.routine==="false";
    if(gapVisible&&!verified&&label==="Checking"&&!b)action.setAttribute("aria-label","Data unavailable. Show details");
    const description=text.length?text.join("\n"):day?prefix+" · "+date:"Checking the latest close.";
    if(reasons.textContent!==description)reasons.textContent=description;
    // A halt opens the reasons. Once it clears, they fold away again.
    if(hard&&details.hidden&&$("loading")?.hidden!==false){details.hidden=false;opened=true;}
    else if(!hard&&opened&&b){details.hidden=true;opened=false;}
    action.setAttribute("aria-expanded",String(!details.hidden));
    $("closeEvidence").disabled=!b;
  };
  action.onclick=()=>{opened=false;details.hidden=!details.hidden;draw();};
  $("closeEvidence").onclick=()=>{$("eodStatus").click();};
  const observer=new MutationObserver(draw);
  for(const element of [...fields,$("reader"),$("loading"),$("continuity")].filter(Boolean))
    observer.observe(element,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden","data-said"]});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-layout","data-tab","data-radar"]});
  draw();
}
boot();
bindCloseSummary();
