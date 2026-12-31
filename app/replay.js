// Dedicated historical document. Nothing here opens a live dashboard session.
const $ = (id) => document.getElementById(id);
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const para = (text) => "<p>" + esc(text) + "</p>";
const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "—");
const pill = (label, tone = "sky") =>
  '<span class="pill ' + tone + '">' + esc(label) + "</span>";
const money = (x) => "$" + fmt(x);
const dateFormat = (options) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const fullDate = dateFormat({
  year: "numeric",
  month: "short",
  day: "numeric",
  weekday: "short",
});
const mediumDate = dateFormat({
  year: "numeric",
  month: "short",
  day: "numeric",
});
const compactDate = dateFormat({ month: "short", day: "numeric" });
const dateText = (d, f = mediumDate) =>
  d ? f.format(new Date(d + "T12:00:00Z")) : "—";
const unavailable = "Data unavailable for this date";
const client = () => document.documentElement.dataset.viewMode === "client";
let replay,
  view,
  highlightInterval = null,
  pinnedDate = {},
  copyTimer;
const modelQuery = () =>
  new URL(location.href).searchParams.get("model") === "low-turnover"
    ? "extra_patient_me"
    : "base_me";
let mode = client()?"base_me":modelQuery();
const ep = () => mode === "extra_patient_me";
const modelLabel = () => (ep() ? "Low-Turnover" : "Month-End");
const labels = {
  share: "Equity allocation",
  trend: "Equity Trend",
  credit: "Credit Spread",
  score: "Context Score",
  calendar: "Calendar Seasonality",
  move: "Volatility Divergence",
  gate: "10-Year Rate Stress",
  breadth: "Sector Breadth",
};
const icons = {
  audit: "M3 18a9 9 0 1 1 18 0M12 15l5-6M4 18h16",
  move: "M2 12h5l3-9 4 18 3-9h5",
  gate: "M3 17 10 10l4 4 7-9M14 5h7v7",
  breadth: "M3 20h18M5 16V9m5 7V4m5 12v-5m5 5V7",
  calendar: "M3 6h18v15H3zM7 3v5m10-5v5M3 11h18M8 16h3",
};
const tag = (id, value) => ($(id).textContent = value);
function urlFor(day) {
  const q = new URLSearchParams();
  keepTodayView(q);
  if (day) q.set("date", day);
  q.set("mode", client() ? "client" : "quant");
  if (day && ep()) q.set("model", "low-turnover");
  const theme = document.documentElement.dataset.theme;
  if (theme !== "original" || new URL(location.href).searchParams.has("theme"))
    q.set("theme", theme);
  return (day ? "/history" : "/") + "?" + q;
}
const uiVersion = document.querySelector('meta[name="application-version"]').content;
const showDesk = createHqDeskToggle();
showDesk(client());
function drawHeader(day) {
  syncHqLinks();
  for (const b of document.querySelectorAll("[data-view]"))
    b.setAttribute(
      "aria-pressed",
      b.dataset.view === document.documentElement.dataset.viewMode,
    );
  for (const b of document.querySelectorAll("[data-model]"))
    b.setAttribute("aria-pressed", b.dataset.model === mode);
  $("returnLive").href = urlFor();
  tag("asOf", "· As of " + dateText(day, fullDate));
  document.title = `Historical Snapshot · ${day} · Market Regime HQ · ${uiVersion}`;
  for (const b of document.querySelectorAll("[data-date]"))
    b.setAttribute("aria-pressed", b.dataset.date === day);
  const steps = machine.steps(day);
  for (const [id, target] of Object.entries(steps)) {
    const b = $(id);
    b.disabled = !target || target > replay.last || target < machine.first;
    b.title = b.disabled ? "Outside replay range" : dateText(target, fullDate);
    b.onclick = () => show(target);
  }
}
function allocation() {
  const { share, review, decided, effective, next, result: r, day } = view;
  const pass = r.projected_share_pct;
  tag(
    "sifModeLabel",
    share == null
      ? "Awaiting first target"
      : (ep() ? "Comparison only" : "In force") + " · " + modelLabel(),
  );
  tag(
    "posture",
    share == null
      ? "No prior decision"
      : share === 0
        ? "Out of market"
        : share === 50
          ? "Half invested"
          : "Fully invested",
  );
  $("posture").className =
    "pill " + (share === 100 ? "green" : share === 50 ? "amber" : "sky");
  tag("sifValue", share == null ? "—" : share + "%");
  tag("cashLabel", share == null ? "—" : 100 - share + "%");
  $("allocationBar").hidden = share == null;
  $("allocationBar").style.setProperty(
    "--confirmed-equity",
    (share ?? 0) + "%",
  );
  $("targetReason").textContent =
    share == null
      ? decided
        ? "Prior month-end close unavailable."
        : "First ETF-era decision pending."
      : "Model target at this close";
  tag("sifDecided", dateText(decided));
  $("sifDecided").dateTime = decided || "";
  tag("decisionEra", decisionEra(decided));
  tag("pendingEra", decisionEra(day === review && day));
  tag(
    "targetCaveat",
    "Effective " + dateText(effective) + " · Execution not verified in HQ",
  );
  tag(
    "projectionTitle",
    day === review ? "Month-end decision" : "Month-end projection",
  );
  tag("signalCount", r.lights + " of 2 signals");
  tag("projectedPct", pass + "%");
  tag("projectedCash", 100 - pass + "%");
  tag(
    "projectionNote",
    day === review
      ? "Decided at this close. Takes effect at the next close."
      : "If signals hold through month-end.",
  );
  tag("sifNext", dateText(review));
  $("sifNext").dateTime = review;
  tag("nextWindow", dateText(next) + " close");
  $("hero").hidden = false;
}
function driver(key) {
  const { inputs: s, result: r } = view,
    credit = key === "credit";
  const pass = credit ? r.credit : r.trend;
  const k = credit ? "CORE_CREDIT" : ep() ? "EP" : "CORE_TREND";
  const spark = sparkPath(replay.series(view, k, 63));
  const b = $(key);
  if (client()) {
    const { position } = driverGauge(
      s,
      r,
      credit,
      !credit && ep(),
      s.epPassCount,
    );
    return clientDriverCard(b, pass, position, spark);
  }
  const metric = credit
    ? precise(r.credit_bps, 2, true) + " bps"
    : ep()
      ? s.epPassCount + " / 126"
      : precise(r.trend_diff, 2, true) + "%";
  const line = credit
    ? "HYG − 0.42 × LQD · 63 sessions"
    : "SPY " + money(s.spy) + " / 200-day avg " + money(s.sma);
  const note = credit
    ? "Pass above 0 bps"
    : ep()
      ? "26 days required"
      : "Pass at " + money(s.sma);
  b.dataset.tone = pass ? "green" : "red";
  b.innerHTML =
    '<span class="driver-header"><strong>' +
    labels[key] +
    "</strong>" +
    pill(pass ? "PASS" : "FAIL", b.dataset.tone) +
    "</span>" +
    '<span class="driver-metric"><b>' +
    metric +
    '</b><span class="spark">' +
    spark +
    "</span></span>" +
    '<span class="market-label">' +
    line +
    '</span><span class="boundary"><span>' +
    note +
    "</span><span>"+(ep()?"50% model · 0% live":"50% weight")+"</span></span>";
}
function changesAtClose() {
  const { prior, result: r } = view;
  tag(
    "previousDay",
    prior
      ? dateText(prior.day, compactDate) +
          " → " +
          dateText(view.day, compactDate)
      : "",
  );
  if (!prior) {
    tag("diff", "No prior replay is available.");
    return;
  }
  const p = prior.result;
  const rows = [
    ep()
      ? ["trend", view.inputs.epPassCount - prior.inputs.epPassCount, "d"]
      : ["trend", r.trend_diff - p.trend_diff, "pp"],
    ["credit", r.credit_bps - p.credit_bps, "bps"],
    [
      "score",
      r.score == null || p.score == null ? null : r.score - p.score,
      "pts",
    ],
  ];
  $("diff").innerHTML = rows
    .map(([key, n, unit]) => {
      const label =
        n == null
          ? "Unavailable"
          : client()
            ? n > 0
              ? "Improved"
              : n < 0
                ? "Weakened"
                : "Unchanged"
            : precise(n, unit === "d" || unit === "pts" ? 0 : 2, true) + " " + unit;
      return (
        '<button type="button" class="difference" data-inspect="' +
        key +
        '" aria-haspopup="dialog"><span>' +
        (unit === "d" ? "Equity Trend · Qualifying closes" : labels[key]) +
        "</span><b>" +
        label +
        '</b><span aria-hidden="true">↗</span></button>'
      );
    })
    .join("");
}
function contextCards() {
  const { inputs: s, result: r, breadth: b, hasVol, hasRate, day } = view;
  const c = client();
  const cell = (id, key, status, line, tone = "sky") => {
    $(id).innerHTML =
      '<svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="' +
      icons[id] +
      '"/></svg>' +
      '<span class="signal-head"><span class="signal-title">' +
      labels[key] +
      "</span>" +
      pill(status ?? "—", tone) +
      '</span><span class="signal-data">' +
      esc(status == null ? unavailable : line) +
      "</span>";
  };
  cell(
    "audit",
    "score",
    hasRate ? r.score + " " + r.tier : null,
    c
      ? {
          AMBER: "Mixed conditions",
          RED: "Unfavorable conditions",
          GREEN: "Favorable conditions",
        }[r.tier]
      : scoreAttribution(r),
    hasRate ? r.tier.toLowerCase() : "sky",
  );
  cell(
    "calendar",
    "calendar",
    r.t18 ? "SEPTEMBER" : r.t62 ? "YEAR 3" : "NEUTRAL",
    dateFormat({ month: "long" }).format(new Date(day)) +
      " · Cycle year " +
      (Number(day.slice(0, 4)) % 4 || 4),
    r.t18 ? "amber" : r.t62 ? "green" : "sky",
  );
  const active =
    r.move_status === T11_ACTIVE || r.move_status === T11_NEUTRALIZED;
  const danger = r.move_status === "DANGER";
  const vol = active
    ? "ACTIVE · " + r.t11SessionsRemaining + "d"
    : danger
      ? "DANGER"
      : "IDLE";
  cell(
    "move",
    "move",
    hasVol ? vol : null,
    (active ? volatilityPhase(r,c) + " · " : "") +
      (c
        ? danger
          ? "Both volatility measures elevated"
          : active
            ? "Equity and bond volatility diverged"
            : "No active divergence"
        : "VIX " + fmt(s.vix, 1) + " / MOVE " + fmt(s.move, 1)) +
      (active && !hasRate ? " · Rates unavailable" : ""),
    danger ? "red" : active ? "amber" : "sky",
  );
  $("move").dataset.state = hasVol ? r.move_status : "UNAVAILABLE";
  paintBackdrop(r, hasRate && hasVol, true);
  cell(
    "gate",
    "gate",
    hasRate ? (r.t65_gate ? "ACTIVE" : "CLEAR") : null,
    fmt(s.y10, 3) + "% · " + boardNumber("yieldRange", s.t65, 1) + "% of range",
    r.t65_gate ? "amber" : "sky",
  );
  cell(
    "breadth",
    "breadth",
    b == null ? null : b <= 1 ? "WASHOUT" : "NORMAL",
    b + " of 9 sectors " + (c ? "above the 50-day average" : "> 50-day avg"),
    b != null && b <= 1 ? "amber" : "sky",
  );
}
function explain(key) {
  const {
    inputs: s,
    result: r,
    hasVol,
    hasRate,
    share,
    breadth,
    decided,
    effective,
  } = view;
  const tr = precise(r.trend_diff, 2, true) + "%";
  return {
    share: [
      share == null
        ? "No prior target"
        : share + "% equities · " + (100 - share) + "% T-Bills",
      share == null
        ? "No complete prior month-end decision is available."
        : "Decided " +
          dateText(decided) + " · " + decisionEra(decided) +
          " · Effective " +
          dateText(effective) +
          " at the close. Standalone model target. Actual trades are unverified.",
    ],
    trend: [
      money(s.spy) + " / " + money(s.sma) + " · " + tr,
      "SPY price close versus its 200-session simple average, excluding distributions. " +
        (ep()
          ? s.epPassCount + " of 126 closes qualified. The threshold is 26."
          : "A close at or above the average passes.") +
        " · "+(ep()?"50% comparison · 0% live.":"50% weight."),
    ],
    credit: [
      precise(r.credit_bps, 2, true) + " bps · " + (r.credit ? "Pass" : "Fail"),
      "HYG " +
        precise(s.hyg, 3, true) +
        "% − 0.42 × LQD " +
        precise(s.lqd, 3, true) +
        "%. Both returns include reinvested distributions over 63 trading sessions. A positive spread passes. · "+(ep()?"50% comparison · 0% live.":"50% weight."),
    ],
    score: [
      hasRate ? r.score + " / 100 · " + r.tier : unavailable,
      hasRate
        ? "Tier floor " +
          r.floor +
          " + round(" +
          r.rawCtx +
          " ÷ 30 × " +
          r.span +
          ") = " +
          r.score +
          ". The score has no independent allocation vote."
        : "The rate window is incomplete.",
    ],
    calendar: [
      dateText(view.day) +
        " · Presidential year " +
        (Number(view.day.slice(0, 4)) % 4 || 4),
      r.calPts +
        " of 15 seasonal points. September and the first half of presidential year three affect context only.",
    ],
    move: [
      hasVol ? $("move").querySelector(".pill").textContent : unavailable,
      hasVol
        ? "VIX " +
          fmt(s.vix) +
          " vs. " +
          fmt(s.vixMA) +
          " · MOVE " +
          fmt(s.move) +
          " vs. " +
          fmt(s.moveMA) +
          ". Each average uses 756 published observations. " +
          (r.t11Start
            ? "Started " +
              r.t11Start +
              " · " +
              r.t11SessionsRemaining +
              " sessions left · Last trigger " +
              r.t11LastTrigger +
              ". "
            : "") +
          (r.move_status === T11_NEUTRALIZED
            ? "Rate stress neutralized the tailwind."
            : "")
        : "No value was substituted for the missing close.",
    ],
    gate: [
      hasRate
        ? fmt(s.y10, 3) + "% · " + boardNumber("yieldRange", s.t65, 1) + "% of range"
        : unavailable,
      hasRate
        ? "The 10-year Treasury yield ranged from " +
          fmt(view.lo, 3) +
          "% to " +
          fmt(view.hi, 3) +
          "% over 63 sessions. The stress flag applies only above 80% in the amber tier."
        : "A complete 63-session range is required.",
    ],
    breadth: [
      breadth == null ? unavailable : breadth + " of 9 above the 50-day average",
      "Each sector ETF is compared with its own 50-session moving average. Zero or one above average signals a washout.",
    ],
  }[key];
}
historyPanels.TARGET = [["Equity target", 1, "%", []]];
bases.TARGET =
  "Target in force at the close · Month-end decisions apply at the following close";
function inspect(key) {
  $("drawerTabs").hidden=true;
  $("drawerTabs").replaceChildren();
  $("dialogBody").removeAttribute("data-tab");
  if(Object.hasOwn(historicalCards,key))return historicalDrawer(key);
  if (!view) return;
  if(client()){
    tag("dialogTitle",plainNames[key]);
    tag("dialogContext","Historical close · "+briefDate(view.day));
    $("dialogBody").innerHTML=plainDetail(activeBrief,key);
    $("sheet").showModal();$("dialogBody").scrollTop=0;return;
  }
  const chart = {
    trend: ep() ? "EP" : "CORE_TREND",
    credit: "CORE_CREDIT",
    score: ep() ? "SCORE_EP" : "SCORE",
    calendar: "CALENDAR",
    move: "T11",
    gate: "T65",
    breadth: "C06",
    share: "TARGET",
  }[key];
  const [value, detail] = explain(key);
  tag("dialogTitle", labels[key]);
  tag(
    "dialogContext",
    "Historical snapshot · " + dateText(view.day, fullDate) + " · Read-only",
  );
  const body = $("dialogBody");
  body.innerHTML =
    '<div class="historical-reading"><span class="eyebrow">Overview</span><strong>' +
    esc(value) +
    "</strong>" +
    para(detail) +
    (["trend", "credit", "share"].includes(key)
      ? ""
      : para("Context only · 0% allocation weight.")) +
    '</div><div id="plot"></div>';
  const rows = replay.series(view, chart);
  pinnedDate = {};
  mountHistory($("plot"), chart, rows);
  $("sheet").showModal();
  body.scrollTop = 0;
}
function show(request) {
  try {
    const day = machine.snap(request);
    $("asOfDate").value = day;
    if(client())mode="base_me";
    drawHeader(day);
    const evidence=new URL(location.href).searchParams.get("evidence");
    const url = urlFor(day);
    const requested = new URL(location.href).searchParams.get("date");
    const changeDate = view && day !== view.day && day !== requested;
    if (changeDate) history.pushState(null, "", url + location.hash);
    else history.replaceState(history.state, "", url + location.hash);
    $("dateNote").hidden = request === day;
    tag(
      "dateNote",
      request === day
        ? ""
        : dateText(request) +
            " was not a trading day — showing prior close (" +
            dateText(day, fullDate) +
            ").",
    );
    const early=day<replay.first;
    document.body.classList.toggle("context-only",early);
    $("hero").hidden = document.querySelector(".projection").hidden = early;
    view=early?null:replay.snapshot(request,mode);
    renderHistoricalPanels(day);
    historical67(day,early);
    const intel=machine.intelligence.get(day);
    const report = intel ? intelligenceSnapshot(intel,intelEvidence) : null;
    paintIntelligence(report ?? (early?{macro:macroUnpack(day,machine.macroWarmup[machine.index.get(day)])}:null),client(),{historical:true,early});
    $("levels").hidden = $("positionRecord").hidden = early;
    if(early){
      $("marketBackdrop").hidden = true;
      activeBrief=null;
      for (const id of ["projectedPct","projectedCash","signalCount","sifValue","cashLabel","projectionNote"])
        tag(id,"");
      if($("committee"))$("committee").disabled=true;
      sharedLabels(client());
      $("workspace").hidden=$("dashboard").hidden=false;
      $("notice").hidden=false;
      tag("notice","Market context only · Allocation history begins "+briefDate(replay.first)+".");
      tag("sourceLine","Historical closes. Prices and yields may reflect later vendor corrections.");
      return;
    }
    allocation();
    driver("trend");
    driver("credit");
    if (!client()) changesAtClose();
    renderLiving(snapshotBrief(view), client());
    contextCards();
    sharedLabels(client());
    const prevReport = machine.intelligence.get(dates[indexByDay.get(day)-1]);
    const previousSession=dates[indexByDay.get(day)-1];
    const justActivated=view.effective===day && previousSession>=replay.first &&
      replay.snapshot(previousSession,mode).share!==view.share;
    showOverview(activeBrief,view,report,prevReport?intelligenceSnapshot(prevReport,intelEvidence):null,client(),{justActivated});
    if(evidence && !$("levels").dataset.deepLink && (Object.hasOwn(ovNames,evidence) ||
        ["macroMatrix","intelEvidence","marketBackdrop","board"].includes(evidence))){
      $("levels").dataset.deepLink="opened";
      requestAnimationFrame(()=>{
        if(evidence==="board" && !client()){
          paintBoard(true);
          $("fullBoard").focus();
        } else if(evidence==="marketBackdrop" && !$("marketBackdrop").hidden) $("marketBackdrop").scrollIntoView();
        else if($(evidence)?.tagName==="BUTTON" && !$(evidence).disabled && !$(evidence).hidden) $(evidence).click();
        else explainGap(evidence);
      });
    }
    if(client())plainSurface(activeBrief,view.breadth);
    else {tag("nextLabel","Earliest T+1");$("sifNext").previousElementSibling.textContent="Review";}
    tag(
      "sourceLine",
      client()?(view.captured?"Saved market close.":"Rebuilt from past prices. Historical values can reflect later corrections."):view.captured
        ? "Captured close · Yahoo Finance with ETF cross-checks by Tiingo."
        : "Reconstructed from market closes and FRED spreads. Historical readings may reflect vendor revisions.",
    );
    $("workspace").hidden = $("dashboard").hidden = false;
    $("notice").hidden = true;
  } catch (err) {
    console.error("Historical view unavailable",err);
    $("workspace").hidden = true;
    if ($("committee")) $("committee").disabled = true;
    $("notice").hidden = false;
    tag("sourceLine", "");
    tag(
      "notice",
      "Replay unavailable for this date. Choose another verified trading session.",
    );
    view = null;
  }
}
async function bootReplay() {
  $("returnLive").href = urlFor();
  const res = await fetch("/data/history_daily_v465.json.gz");
  ensure(res.ok);
  const raw = res.body.pipeThrough(new DecompressionStream("gzip"));
  const data = await new Response(raw).json();
  data.authorized=JSON.parse(res.headers.get("X-HQ-Authorized") || "[]");
  replay = createReplay(data);
  const picker = $("asOfDate");
  const compressed=Uint8Array.from(atob(historicalBytes),c=>c.charCodeAt(0));
  const columns=new Response(compressed).body.pipeThrough(new DecompressionStream("gzip"));
  const historyColumns=await new Response(columns).json();
  machine=createObservationalArchive(historyColumns,data.captured,replay);
  machine.thresholds=radarArchive82(data,historyColumns.thresholds);
  machine.macroWarmup=historyColumns.macroWarmup;
  machine.gold=historyColumns.gold;
  machine.coins=historyColumns.coins;
  machine.lastSeed67=historyColumns.dates[machine.gold.length-1];
  machine.monthDates67=historyColumns.dates.filter((d,i,a)=>a[i+1]&&a[i+1].slice(0,7)!==d.slice(0,7));
  machine.intelligence=new Map(historyColumns.intelligence.map(row=>[row.day,row]));
  for(const c of data.captured)if(c.intelligence?.day===c.day)machine.intelligence.set(c.day,c.intelligence);
  picker.min = machine.first;
  picker.max = replay.last;
  function enter() {
    if (!picker.validity.valid) {
      picker.reportValidity();
      return;
    }
    show(picker.value);
  }
  picker.onchange = () => {
    if (picker.validity.valid) enter();
  };
  picker.onkeydown = (e) => {
    if (e.key === "Enter") enter();
  };
  picker.onblur = () => {
    if (!picker.validity.valid) picker.value = view?.day || replay.last;
  };
  for (const button of document.querySelectorAll("[data-date]"))
    button.onclick = () => show(button.dataset.date);
  for (const button of document.querySelectorAll("[data-model]"))
    button.onclick = () => {
      mode = button.dataset.model;
      show(view?.request ?? picker.value);
    };
  for (const button of document.querySelectorAll("[data-view]"))
    button.onclick = () => {
      document.documentElement.dataset.viewMode = button.dataset.view;
      rememberHqView(button.dataset.view);
      showDesk(client());
      try {
        localStorage.setItem("hq_view_mode", button.dataset.view);
      } catch {}
      show(view?.request ?? picker.value);
    };
  $("copyDate").onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      clearTimeout(copyTimer);
      $("copyDate").querySelector("span").textContent = "Copied";
      copyTimer = setTimeout(
        () => ($("copyDate").querySelector("span").textContent = "Copy link"),
        1750,
      );
    } catch {
      tag("dateNote", "Copy the link from your address bar.");
      $("dateNote").hidden = false;
    }
  };
  $("workspace").onclick = (e) => {
    const b = e.target.closest("[data-inspect]");
    if (b) inspect(b.dataset.inspect);
  };
  $("dismiss").onclick = () => $("sheet").close();
  $("sheet").onclick = (e) => {
    if (e.target === $("sheet")) {
      const r = e.target.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        e.target.close();
    }
  };
  $("browseDate").onclick = () => {
    const controls = $("timeControls");
    controls.hidden = !controls.hidden;
    $("browseDate").setAttribute("aria-expanded",String(!controls.hidden));
    $("browseDate").textContent = controls.hidden ? "Change date" : "Done";
    if(!controls.hidden) controls.scrollIntoView?.({block:"nearest"});
  };
  const requested =
    new URL(location.href).searchParams.get("date") || replay.last;
  try {
    machine.snap(requested);
    show(requested);
  } catch {
    show(replay.last);
    tag(
      "dateNote",
      "Choose a date between " +
        machine.first +
        " and " +
        replay.last +
        ". Showing the latest verified close.",
    );
    $("dateNote").hidden = false;
  }
}
bootReplay().catch(() => {
  tag("asOf", "· Unavailable");
  tag(
    "notice",
    "The historical archive could not be loaded. Reload this page or return to the live dashboard.",
  );
  $("notice").hidden = false;
});
