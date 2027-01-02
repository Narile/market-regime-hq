// Presentation only. The live dashboard and the read-only replay each own
// their snapshot. Routes hold locations and focus keys, never market data.
(() => {
  const root = document.documentElement,
    archive = historicalPanels;
  const shell = document.createElement("div");
  shell.id = "reader";
  $("workspace").before(shell);
  // Keep the board controls below the replay date strip, even when it
  // grows to multiple lines at large text sizes.
  const dateStrip = archive && document.querySelector(".replay-strip");
  if (dateStrip && typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      shell.style.setProperty("--replay-height", dateStrip.offsetHeight + "px");
    }).observe(dateStrip);
  }
  const chevron = ovIcon("right", 16);
  const sectionNames = {
    trend: "Trend",
    credit: "Credit",
    breadth: "Breadth",
    vol: "Volatility",
    rates: "Rates",
    liquidity: "Liquidity",
    hedge: "Correlations",
  };
  const legacy = {
    "what-if": "today/what-if",
    why: "today/why",
    past: "today/past",
    calendar: "today/calendar",
    overview: "today",
    levelNav: "today",
    domains: "signals",
    domainList: "signals",
    fullBoard: "signals/board",
    researchLinks: "research",
    marketBackdrop: "signals/backdrop",
    intelligence: "signals/attention",
    contextMap: "signals/context",
    radar: "signals/context",
    "context-title": "signals/context",
    "core-title": "signals/drivers",
    macroForecasts: "research/macro",
    workbench: "today/workbench",
    sim: "research/sandbox",
    positionRecord: "today/position",
    hero: "today/position",
    continuity: "more/verification",
    simToggle: "research/simulator",
    macroMatrix: "research/matrix",
    intelEvidence: "research/analogues",
  };
  const dateLabel = (d, full = false) =>
    d
      ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", {
          timeZone: "UTC",
          month: "short",
          day: "numeric",
          year: full ? "numeric" : undefined,
        })
      : "—";
  const q = (s) => document.querySelector(s);
  const external = (path) =>
    path +
    "?" +
    keepTodayView(new URLSearchParams({
      mode: root.dataset.viewMode,
      theme: root.dataset.theme || "original",
    }));
  const act = (key, name, sub = "", tone = "") =>
    '<button class="nav-item ' +
    tone +
    '" type="button" data-tool="' +
    key +
    '"><span>' +
    name +
    (sub ? "<small>" + sub + "</small>" : "") +
    "</span>" +
    chevron +
    "</button>";
  const link = (path, name, sub = "", tone = "") =>
    '<a class="nav-item ' +
    tone +
    '" href="' +
    esc(path.startsWith("/") ? path : "#" + path) +
    '"><span>' +
    name +
    (sub ? "<small>" + sub + "</small>" : "") +
    "</span>" +
    chevron +
    "</a>";
  const label = (name, aside = "") =>
    '<div class="nav-label">' + name + "<span>" + aside + "</span></div>";
  const heading = (name, aside = "") =>
    '<div class="nav-heading"><h2 tabindex="-1">' +
    name +
    "</h2>" +
    aside +
    "</div>";
  const note = (text) => '<p class="nav-note">' + text + "</p>";
  const back = (path, title) =>
    '<a class="nav-back" href="#' +
    path +
    '">' +
    ovIcon("right", 15) +
    title +
    "</a>";
  const price = () => $("eodStatus")?.textContent || "Checking";
  // Explain the exceptions from the same session-scoped board used by attention.
  // During market hours, attention and the price recheck still describe the
  // last completed session. Keep their dates distinct from preview inputs.
  const reportDay = (b) =>
    b?.s.settled ? b.s.day : b?.item?.as_of_et || bundle?.lastLocked;
  function sideGaps(b) {
    if (!b || archive || b.s.day !== bundle?.day) return [];
    return (bundle?.quality?.faults || []).map((k) => {
      const symbol = k === "10Y" ? "^TNX" : "^" + k;
      const d = bundle.diagnostics?.price_dates?.[symbol];
      const label =
        {
          MOVE: "Bond volatility",
          VIX: "Stock volatility",
          "10Y": "Treasury yield",
        }[k] || k;
      const name = label + (clientView() ? "" : " (" + k + ")");
      return {
        short: clientView() ? label : k,
        text:
          name +
          (d && d !== b.s.day ? " last observed " + d : " unavailable") +
          ". Excluded from the " +
          b.s.day +
          " reading.",
      };
    });
  }
  function gaps(b) {
    if (!b) return [];
    const { item, rows } = b;
    if (!item || item.as_of_et !== reportDay(b))
      return ["Market attention unavailable for this close."];
    const late = new Map(
      (item.stale_sources || []).map((x) => [x.id, x.as_of]),
    );
    return [...new Set([...(item.missing_inputs || []), ...late.keys()])].map(
      (k) => {
        const why = late.has(k) ? "delayed · " + late.get(k) : "missing";
        if (k === "breadth")
          return (
            "Sector participation " +
            why +
            ". All nine sector closes must pass verification."
          );
        if (k === "THREEFYTP10") {
          const real = rows.find((r) => r.key === "real");
          return (
            "Term premium " +
            why +
            ". Real yield forecast excluded." +
            (real?.current != null
              ? " Observed 126-session change " +
                boardValue(real, real.current).replace(
                  / bps$/,
                  clientView() ? " basis points" : " bps",
                ) +
                "."
              : "")
          );
        }
        return researchLabel(k) + " " + why + " · excluded";
      },
    );
  }
  function paintIssues(b) {
    const block = $("closeIssues");
    if (!block || archive) return;
    const coverage = b && homeView.coverage(b);
    const issues = gaps(b);
    const side = sideGaps(b);
    const close = reportDay(b);
    const preview = b && !b.s.settled;
    const matching = eod && b && eod.day === close;
    const correction = matching && liveCorrectionNotice;
    const detail =
      matching && eod.earlier_check
        ? "Recheck incomplete · " +
          prettyTime(eod.checked_at) +
          ". Yahoo prices missing. Tiingo matched the earlier three model prices."
        : b?.f.held
          ? "Decision on hold. " + feedScope()
          : b?.f.provisional
            ? (preview ? "Intraday preview. " : "Provisional close. ") +
              feedScope()
            : feedScope();
    const content =
      (preview
        ? "<h3>Intraday preview · " +
          esc(dateLabel(b.s.day)) +
          "</h3>" +
          para(
            (now()-instant(bundle.as_of)>120 ? "Late preview. Over 120 seconds since the snapshot. " : "")+
            "Prices can change before the close. Market attention uses the last completed session. " +
            "Snapshot " + prettyTime(bundle.as_of) + ". ETF times are daily bars. Tick freshness is unavailable.",
          )
        : "") +
      side.map((x) => para(x.text)).join("") +
      (preview && bundle.quality?.vol ? para("Joint volatility signal suspended. Valid inputs remain available in Compare."):"") +
      (preview && bundle?.diagnostics?.observedAt ?
        "<details><summary>Source clocks · "+esc(b.s.day)+"</summary>"+
        ["SPY","HYG","LQD","^VIX","^MOVE","^TNX"].map(symbol=>{
          const t = bundle.diagnostics.observedAt[symbol];
          return para(symbol.replace("^","")+" · "+(t ?
            (symbol==="^TNX" ? "print " : "daily bar ")+t.replace("T"," ").replace(".000Z"," UTC"):"missing"));
        }).join("")+"</details>" : "") +
      "<h3>Price check" +
      (preview && matching ? " · " + esc(dateLabel(close)) : "") +
      "</h3>" +
      para(detail) +
      (coverage ? hqParts.soft(coverage) : "") +
      (matching && eod.earlier_check
        ? para(
            "All 12 funds matched at " +
              prettyTime(eod.earlier_check.checked_at) +
              " on " +
              eod.day +
              ".",
          )
        : "") +
      (correction
        ? "<details><summary>Correction record · " +
          esc(eod.day) +
          "</summary>" +
          para(correction) +
          "</details>"
        : "") +
      (issues.length
        ? "<h3>Data gaps" +
          (preview && close ? " · " + esc(dateLabel(close)) : "") +
          "</h3>" +
          issues.map((x) => para(x)).join("") +
          (b?.item?.attention_uncertain
            ? para("Missing data may understate risk.")
            : "")
        : "") +
      para(
        "The ledger seal checks saved records separately from current prices and inputs.",
      );
    if (content !== block._content) {
      block.innerHTML = content;
      block._content = content;
    }
  }
  const strip = (s, f) => {
    if (archive || !$("eodStatus") || $("eodStatus").hidden) return "";
    const b = s && lastBoard;
    const issues = gaps(b);
    const side = sideGaps(b);
    const preview = s && !s.settled;
    const sideText = side.length
      ? side.map((x) => x.short).join(", ") + " missing"
      : "";
    const newHome = typeof homeChosen === "function" && homeChosen();
    const named = b && (newHome || document.documentElement.dataset.layout === "guide" ? homeView.gaps(b) : homeView.coverage(b));
    // Attention can also have model-specific gaps outside the factor list.
    // Report those separately without adding or double-counting factors.
    const problem = named || (issues.length ? "Attention inputs incomplete" : "");
    const held = f?.held || !s;
    const provisional =
      f?.provisional || !s?.agree;
    const tone = held ? "stop" : provisional || side.length ? "warn" : "pass";
    const title = held
      ? "Decision on hold"
      : preview
        ? now()-instant(bundle.as_of)>120 ? "Late preview"
          : sideText && clientView() ? "Intraday" : "Intraday preview"
        : provisional ? "Provisional close" : "Verified close";
    const cause =
      eod?.earlier_check && s && eod.day === reportDay(b)
        ? preview
          ? dateLabel(eod.day) + " recheck incomplete"
          : "Recheck incomplete"
        : held || provisional
          ? price().replace("Saved close", "Recheck pending")
          : "";
    return (
      '<button type="button" data-tool="eodStatus" class="price-note ' +
      tone +
      (problem ? " gaps" : "") +
      '">' +
      ovIcon(tone === "pass" && !problem ? "check" : "info", 19) +
      "<span><b>" +
      title +
      (sideText
        ? " · " + esc(sideText)
        : named && cause
          ? " · " + esc(cause)
          : "") +
      "</b><small>" +
      esc(
        [sideText || !named ? cause : "", problem].filter(Boolean).join(" · ") ||
          (s?.agree ? dateLabel(s.day, true) : price()),
      ) +
      "</small></span>" +
      chevron +
      "</button>"
    );
  };
  const clock = (s) =>
    '<div class="nav-clock"><span>' +
    dateLabel(s?.day, true) +
    "<small>" +
    esc($("marketDay")?.textContent?.split(" · ").slice(-1)[0] || "") +
    "</small></span>" +
    '<button type="button" data-tool="sync" aria-label="Refresh close" title="Refresh close">' +
    ovIcon("shift", 19) +
    "</button></div>";
  const dateTag = (s, f) =>
    '<span class="nav-stamp">' +
    dateLabel(s?.day) +
    (s?.shadow ? " · Comparison" : "") +
    " · " +
    (archive
      ? "Read-only"
      : f?.held
        ? "Held"
        : f?.provisional
          ? "Provisional"
          : s?.agree ? "Verified close" : esc(price())) +
    "</span>";
  const marketName = (s) =>
    s.shadow ? "Low-Turnover · Comparison only" : "Month-End model";
  const rowName = (r) =>
    r.key === "trend" && clientView()
      ? "Stocks vs. average"
      : r.key === "trend"
        ? "SPY vs. average"
        : r.key === "credit"
          ? "Credit spread"
          : r.name;
  const value = (r, n) =>
    esc(
      boardValue(r, n).replace(
        / bps$/,
        clientView() ? " basis points" : " bps",
      ),
    );
  const metric = (r, body, cls = "") =>
    '<a class="nav-metric ' +
    cls +
    '" href="#signals/reading/' +
    r.key +
    '">' +
    body +
    "</a>";
  const accent = (r) => (r.current == null ? "warn" : r.risk ? "fail" : "pass");
  function driverSummary(f, drivers) {
    const prior = lastBoard.item?.prior_attention;
    const unknown = drivers.some((r) => r.current == null);
    const incomplete =
      drivers.length !== 2 ||
      drivers.some((r) => r.then == null || r.was == null);
    const headline = f.held
      ? "Decision on hold."
      : f.movement.startsWith("Change ")
        ? f.movement + "."
        : "";
    const changed = drivers.filter((r) => r.flip);
    const verdict = changed
      .map(
        (r) =>
          sectionNames[r.domain] + (r.risk ? " turned weak." : " recovered."),
      )
      .join(" ");
    return [
      headline,
      verdict,
      unknown
        ? "Signal data unavailable."
        : incomplete
          ? "Prior close unavailable."
          : !verdict
            ? "Neither signal changed status."
            : "",
      f.a && prior && prior !== f.a.level
        ? "Attention moved from " + prior + " to " + f.a.level + "."
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const motion = (r) =>
    r.current == null || r.then == null || r.flip || r.current === r.then
      ? ""
      : '<span class="trend-cue">' +
        (r.current > r.then
          ? "Improved"
          : r.key === "trend" && !r.risk
            ? "Narrowed"
            : "Weakened") +
        "</span> ";
  const driver = (r) =>
    metric(
      r,
      "<span>" +
        sectionNames[r.domain] +
        " <small>· " +
        (lastBoard.s.shadow ? "Comparison" : "50%") +
        '</small></span><b class="' +
        accent(r) +
        '">' +
        motion(r) +
        esc(r.condition) +
        " " +
        (r.current > 0 && r.key !== "count" ? "+" : "") +
        value(r, r.current) +
        "</b>" +
        chevron,
      "nav-driver",
    );
  // Option A is a projection of Brief's validated facts. The scales below
  // are view bounds only. All four decisions come from the native record.
  const missingPrior = "Prior close missing. No comparison.";
  function crossingNumber(n, precision = 2) {
    if (!Number.isFinite(n)) return "Unavailable";
    const abs = Math.abs(n);
    const value = abs && abs < 0.000001 ? abs.toExponential(2)
      : abs.toFixed(abs && abs < 0.01 ? Math.max(precision, Math.ceil(-Math.log10(abs)) + 1) : precision)
           .replace(/(\.\d\d\d*?)0+$/, "$1");
    return (n < 0 ? "−" : n > 0 ? "+" : "") + value;
  }
  function movement(key, a, b) {
    const trend = key === "trend";
    const unit = trend ? "%" : " bps";
    const diff = b - a;
    const digits = [a,b,diff].some(x=>x!==0 && Math.abs(x)<.01) ? 3 : 2;
    return {
      then: crossingNumber(a, digits) + unit,
      now: crossingNumber(b, digits) + unit,
      change: crossingNumber(diff, digits) + (trend ? " pp" : " bps"),
      full: crossingNumber(diff, digits) + (trend ? " percentage points" : " basis points"),
    };
  }
  function numericColumns(key, a, b, left, right) {
    if (!Number.isFinite(a)) return '<p class="ca-missing">'+missingPrior+'</p>';
    if (!Number.isFinite(b)) return '<p class="ca-missing">Current reading unavailable. No comparison.</p>';
    const v = movement(key,a,b);
    return '<dl class="ca-numbers">'+[[left,v.then],[right,v.now],["Change",v.change]].map(
      ([date,value],i)=>'<div><dt>'+esc(date)+'</dt><dd'+(i===2?' aria-label="'+esc(v.full)+'"':"")+'>'+esc(value)+'</dd></div>'
    ).join("")+'</dl>';
  }
  function crossingPlot(key, reading, left, right) {
    const trend = key==="trend", limit = trend ? .5 : 60;
    const {prior:a,now:b}=reading, v=movement(key,a,b);
    const name=trend ? "Trend" : "Credit";
    const head='<div class="ca-scale"><strong>'+name+'</strong><span>Change '+esc(v.full)+'</span></div>';
    const label=name+". "+left+" "+v.then+". "+right+" "+v.now+". Change "+v.full+".";
    if (Math.min(a,b)>limit || Math.max(a,b)<-limit)
      return '<div class="ca-study"><strong>'+name+'</strong>'+numericColumns(key,a,b,left,right)+'</div>';
    const x=n=>50+50*Math.max(-1,Math.min(1,n/limit));
    const marker=(n,c)=>'<i class="'+c+'" style="left:'+x(n)+'%"></i>';
    const out=n=>Math.abs(n)>limit ? " (off scale)" : "";
    const bounds = trend ? ["−0.50%","+0.50%"] : ["−60 bps","+60 bps"];
    return '<div class="ca-study" role="img" aria-label="'+esc(label+' Scale '+bounds.join(' to ')+'.')+'">'+head+
      '<div class="ca-plot" aria-hidden="true"><i class="ca-stroke" style="left:'+Math.min(x(a),x(b))+'%;width:'+Math.abs(x(b)-x(a))+'%"></i>'+
      marker(a,"ca-ring")+marker(b,"ca-gem")+'</div>'+
      '<div class="ca-axis"><span>'+bounds[0]+'</span><span>0</span><span>'+bounds[1]+'</span></div>'+
      '<div class="ca-pair"><span><i class="ca-ring"></i>'+esc(left)+'<b>'+v.then+out(a)+'</b></span>'+
      '<span><i class="ca-gem"></i>'+esc(right)+'<b>'+v.now+out(b)+'</b></span></div></div>';
  }
  function crossingStory(t) {
    const x=t.crossing;
    if (t.blocked) return "New decisions suspended. Projection withheld.";
    if (!x.previous) return missingPrior;
    const {trend,credit}=x;
    const tr = trend.now===0 ? "Trend passes at equality." :
      trend.pass !== (trend.prior>=0) ? (trend.pass ? "Trend crossed above its average." : "Trend crossed below its average.") :
      trend.pass ? "Trend remains above its average." : "Trend remains below its average.";
    const diff=credit.now-credit.prior, flipped=credit.pass!==(credit.prior>0);
    const cr = credit.now===0 ? "Credit fails at zero." :
      !diff ? "Credit is unchanged." :
      "Credit "+(diff>0 ? "improved " : "fell ")+crossingNumber(Math.abs(diff),Math.abs(credit.now)<.01 || Math.abs(credit.prior)<.01 ? 3 : 2).slice(1)+
      " bps"+(flipped ? " and now " : (diff>0)!==credit.pass ? " but still " : " and still ")+(credit.pass?"passes.":"fails.");
    return tr+" "+cr;
  }
  function crossingSummary(t, risks) {
    const x=t.crossing, hold=t.blocked, known=Number.isFinite(x.equity);
    const line=hold ? t.detail : [
      t.stamp==="Late preview"?"Delayed preview":t.stamp,
      x.recheck ? x.observed+" recheck unresolved" : !x.verifiedPrices ? "Price check incomplete" : "",
      t.notice && !x.recheck ? (/unresolved/i.test(t.notice) ? "Correction unresolved" : "Correction recorded") : "",
      t.side ? t.side+" unavailable" : "",
    ].filter(Boolean).join(" · ");
    const status=hold?'<div class="ca-stop" role="alert"><strong>Decision on hold · '+esc(line)+'</strong>'+
      '<p>'+crossingStory(t)+'</p><button id="brief-recheck" data-tool="eodStatus" type="button">Review failed check'+chevron+'</button></div>':"";
    const capture=t.received.startsWith(t.day+" · ") ? t.received : t.day+" · "+t.time;
    const heading='<div class="ca-date"><h2 tabindex="-1">Month-End model</h2><button type="button" id="brief-sync" data-tool="sync" aria-label="Refresh reading · '+esc(capture)+'">'+
      esc(capture)+ovIcon("shift",15)+'</button></div>';
    const verification=hold?"":'<button type="button" class="ca-check" data-tool="eodStatus" id="ca-status" data-warn="'+(x.recheck||!x.verifiedPrices||t.exception||t.stamp==="Late preview")+'">'+
      '<span>'+esc(line)+'</span>'+chevron+'</button>';
    const allocation=known ? '<div class="ca-row ca-split"><span><strong>'+x.equity+'%</strong> '+(hold?'equity':'equity now')+
      '</span><span>'+(100-x.equity)+'% T-bills<small>Decided '+esc(t.decided)+'</small></span></div>' :
      '<strong class="ca-unknown">Unknown</strong>';
    const prior= !hold && x.priorShare!=null && x.priorShare+"% equity"!==t.projection ? ' <small>(was '+x.priorShare+'%)</small>' : "";
    const next= x.pending ? '<b>'+esc(x.pending)+'</b>' :
      '<span>'+(t.finalPending ? esc(x.asOf)+" decision" : "Confirmed change")+'</span><b>'+esc(t.pending)+'</b>';
    const card='<a id="brief-position" href="#today/position" class="ca-card">'+
      '<div class="ca-row ca-cap"><b>'+(hold?(known?"Last verified target":"Model target"):"Model target in force")+'</b>'+
      '<span>'+(hold?"Verification hold":x.effective?"Effective today":x.equity===0?"Defensive":x.equity===50?"Balanced":"Full equity")+'</span></div>'+
      allocation+'<div class="ca-row ca-confirm">'+next+'</div><div class="ca-row ca-project"><span>'+esc(t.review)+' projection</span>'+
      '<b>'+esc(t.projection.replace(" equity",""))+prior+'</b></div></a>';
    const driver=key=>{
      const d=x[key], trend=key==="trend";
      const spoken=crossingNumber(d.now).replace("+","plus ").replace("−","minus ")+(trend?" percent":" basis points");
      return '<a class="ca-driver" id="ca-'+key+'" aria-label="'+(trend?'Trend':'Credit')+' · '+(d.pass?"Pass":"Fail")+' · '+spoken+'" href="#signals/reading/'+key+'"><span>'+(trend?'Trend':'Credit')+
        '</span><b data-pass="'+d.pass+'">'+(d.pass?"Pass":"Fail")+'</b><strong>'+crossingNumber(d.now)+(trend?"%":" bps")+'</strong></a>';
    };
    const story=hold?"":'<div class="ca-verdicts">'+driver("trend")+driver("credit")+'</div>'+
      '<p class="ca-story">'+esc(crossingStory(t))+'</p>';
    const named=lastBoard && dailyContext.applicable(lastBoard.s) && homeView.coverage(lastBoard);
    const coverage=named || (t.partial?"Partial coverage. Missing inputs can understate risk.":x.attention?"No reported coverage gaps.":"Coverage unknown.");
    const warning=t.critical && risks.find(r=>r.tone==="danger" && r.text);
    const attention='<a id="brief-alert" class="ca-attention" data-critical="'+t.critical+'" aria-describedby="ca-coverage" href="#signals/attention">'+
      '<span><b>Market attention · '+esc(x.attention||"Unavailable")+'</b>'+(warning?'<small>'+esc(warning.text)+'</small>':'')+'<small>'+
      esc((x.observed?x.observed+" close":"Date unavailable")+" · 0% allocation weight")+'</small>'+
      '<small id="ca-coverage">'+esc(coverage)+'</small></span>'+chevron+'</a>';
    const right=(t.phase==="preview"?"Preview · ":t.phase==="verified"?"Close · ":"Provisional · ")+x.asOf;
    const plots=hold||!x.previous?"":'<section class="ca-plots" aria-label="Driver movement">'+
      ["trend","credit"].map(key=>crossingPlot(key,x[key],x.previous,right)).join("")+'</section>';
    return status+heading+verification+card+story+attention+plots;
  }

  // The summary renderer reads immutable, validated facts. Preserve the
  // native position record, verification sheet, and guarded deep links.
  function todayPanel(b) {
    const {s,f,today:t}=b;
    const risk=t.family==="blocked", plain=t.plain;
    const pos=(name,value)=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(value)+'</dd></div>';
    const goTo=(id,path,text)=>'<a id="brief-'+id+'" href="#'+path+'">'+esc(text)+chevron+'</a>';
    const paragraph=x=>x?'<p>'+esc(x)+'</p>':"";
    const row=(id,title,answer,body,attention=false)=>
      '<details data-question="'+id+'"><summary id="brief-'+id+'"'+(attention?' class="attention"':'')+'>'+
      '<span><b>'+title+'</b><span>'+esc(answer)+'</span></span><i aria-hidden="true"></i></summary>'+
      '<div class="brief-body">'+body+'</div></details>';
    const exception=sideGaps(b).map(x=>x.text).concat(gaps(b));
    const verified= t.first ? "Matched at "+t.first+". Recheck incomplete at "+t.timeOfCheck+".":
      t.timeOfCheck ? "Price check at "+t.timeOfCheck+"." : "No matched price check time.";
    const concern=t.critical?'<a class="brief-critical" href="#signals/attention" id="brief-alert">'+
      ovIcon("alert",18)+'<span>'+esc(t.context)+' · 0% allocation weight.'+
      (t.partial?" Missing evidence can understate risk.":"")+'</span>'+chevron+'</a>':"";
    const priceCheck='<button type="button" data-tool="eodStatus" id="brief-prices">Review price checks'+chevron+'</button>';
    const core=t.blocked?paragraph("The underlying evidence is on hold. No conditional allocation is available."):
      paragraph(t.marginDetail+" · "+t.dollar+".")+paragraph(t.trend+". "+t.credit+".")+
      paragraph("Trend and credit each carry 50% of the model decision.");
    const margin=t.closeCall?'<strong class="brief-margin">'+esc((t.family==="fragile"?"":"Current projection · ")+t.closeCall)+'.</strong>':"";
    const liveRisks=f.risks.filter(x=>!["credit","trend"].includes(x.metric));
    const moves=liveRisks.map(x=>'<li>'+esc(x.change+" · "+x.text)+'</li>').join("");
    const attentionChange=liveRisks.find(x=>x.metric);
    const a=t.crossing;
    const missing=a && !t.blocked && !a.previous;
    const changeSummary=missing ? missingPrior : a && a.effective ? t.title : t.changes+(attentionChange && !t.blocked && t.family!=="changed" &&
      !t.changes.includes("unavailable") ? " · "+attentionChange.text : "");
    return '<section class="brief-today'+(a?' crossing-today':'')+'" data-family="'+t.family+'" data-mirror="'+t.mirror+'" data-age="'+!!t.ageNote+'" data-frame="'+
      [plain?"client":"quant",t.mode,t.session].join("-")+'" aria-label="Today">'+
      (a?'<div class="brief-grid"><div class="brief-overview">'+crossingSummary(t, liveRisks):
      '<header><div><h2 tabindex="-1">Today</h2><button type="button" id="brief-sync" data-tool="sync" aria-label="Refresh reading">'+
      esc(t.day+" · "+t.time)+ovIcon("shift",17)+'</button></div>'+
      '<p>Month-End model · '+esc(t.stamp)+'</p></header>'+
      '<div class="brief-grid"><div class="brief-overview">'+
      '<a href="#today/position" id="brief-position" class="brief-card">'+
      '<span class="brief-kicker">'+ovIcon(risk?"stop":t.family==="fragile"?"alert":t.family==="changed"?"shift":"check",17)+esc(t.lead)+'</span>'+
      '<h3>'+esc(t.title)+margin+'</h3>'+paragraph(t.detail)+paragraph(t.activationWindow)+
      paragraph(t.ageNote && (plain?"Reading delayed · Last observation "+t.day:t.ageNote.replace("· 0h since capture","· Under an hour since capture")))+
      '<dl>'+pos(risk && t.active!=="Unavailable"?"Last verified · "+t.decided:"In force",t.active)+
      pos(t.finalPending ? "Month-end check" : "Confirmed pending",t.pending)+pos("Conditional · "+t.review,t.projection)+'</dl>'+
      '<span class="brief-record">Position record'+chevron+'</span></a>'+
      concern+
      (risk?'<div class="brief-recovery">'+(t.invalid?goTo("native","today/position","Inspect the native decision"):"")+
        '<button id="brief-recheck" type="button" data-tool="eodStatus">Check the hold'+chevron+'</button></div>':"")
      )+'</div><div class="brief-questions">'+
      row("trust","Can I trust this reading?",a && /unresolved/i.test(t.notice)?t.trust.replace("Correction recorded","Correction unresolved"):t.trust,
        paragraph("Input snapshot · "+t.received+". "+(t.phase==="preview"?"Daily bars cannot establish tick freshness.":""))+
        (a ? paragraph(t.activationWindow)+paragraph(t.ageNote) : "")+
        paragraph(t.clock+" · "+verified)+paragraph(t.notice)+exception.map(paragraph).join("")+
        paragraph("A ledger seal verifies a stored record. It cannot verify a later price.")+priceCheck+
        (!plain?goTo("checks","more/verification","Verification history"):""), t.exception || risk)+
      row("why","Why this projection?",t.driverSummary,core+
        (a && !risk?paragraph(t.closeCall):"")+
        paragraph("Decision · "+t.decided+". The model target does not establish a trade or actual holdings.")+
        goTo("trend","signals/reading/trend",plain?"Stock trend":"Equity trend")+
        goTo("credit","signals/reading/credit",plain?"Credit health":"Credit spread")+
        goTo("position-detail","today/position","Position and decision dates"))+
      row("limits","What would change it?",a && !risk ? "Trend at zero passes. Credit at zero fails." : t.condition,
        (!risk?paragraph(t.marginDetail+". "+t.credit+"."):"")+
        (a ? paragraph("Trend passes at or above its 200-session average, including a zero gap. Credit must be strictly positive. A zero spread fails.")+
          paragraph("With valid inputs, neither passing projects 0% equity, either alone 50% and both 100%. Distance to zero does not measure forecast confidence.") :
        paragraph("Trend passes when SPY closes at or above its 200-session average, including the current close. That average moves with prices.")+
        paragraph("Credit passes only when its 63-session adjusted spread is above zero. A margin does not forecast a crossing."))+
        (!plain?goTo("workbench","today/workbench","Decision workbench"):""))+
      row("changes","What changed?",changeSummary,(missing?"":paragraph(t.changeDetail))+
        (a && !missing && !risk?paragraph(crossingStory(t)):"")+
        (a && !t.blocked && a.pending?paragraph(a.pending+". This later projection cannot cancel the confirmed change."): "")+
        (a && !t.blocked && a.effective?paragraph(t.detail):"")+
        (moves?"<ul>"+moves+"</ul>":"")+goTo("compare","signals/compare","Compare closes")+
        goTo("developments","signals/developments","All developments"))+
      row("context","What else matters?",t.context+" · 0% allocation weight",
        paragraph(t.partial?"Coverage is incomplete. The reading may understate risk.":"")+
        paragraph("Shared inputs can move several measures together. They do not provide independent confirmation.")+
        goTo("attention","signals/attention","Market attention")+
        goTo("groups","signals","Seven signal groups")+goTo("overlap","signals/domains","Shared inputs")+
        (plain?"":goTo("board","signals/board","All 24 readings")+goTo("research","research","Research tools")),t.critical)+
      '</div></div></section>';
  }
  const briefStates=new Map();
  const briefAnnouncement=document.createElement("div");
  briefAnnouncement.className="brief-announcement";
  briefAnnouncement.setAttribute("role","status");
  briefAnnouncement.setAttribute("aria-atomic","true");
  shell.after(briefAnnouncement);
  function rememberBrief(){
    const frame=shell.querySelector("[data-frame]");
    if (!frame) return;
    const ids=Array.from(frame.querySelectorAll("details[open]"),d=>d.dataset.question);
    briefStates.set(frame.dataset.frame,ids);
    try {sessionStorage.setItem("hq-brief-"+frame.dataset.frame, JSON.stringify(ids));} catch {}
  }
  function restoreBrief(b){
    const frame=shell.querySelector("[data-frame]");
    if (!frame) {briefAnnouncement.textContent="";return;}
    const id=frame.dataset.frame;
    let ids=briefStates.get(id);
    if(!ids) try {ids=JSON.parse(sessionStorage.getItem("hq-brief-"+id));} catch {}
    if(Array.isArray(ids)) for(const q of frame.querySelectorAll("details")) q.open=ids.includes(q.dataset.question);
    const t=b.today;
    const announcement=[t.lead,t.blocked?t.detail:t.stamp,t.closeCall?"Near threshold":"",t.active+(t.blocked?" last verified":" in force"),"Pending "+t.pending,
      "Conditional "+t.projection,t.driverSummary,t.critical||t.crossing?t.context:"",t.exception?t.trust:"",
      t.crossing?crossingStory(t):""].join(". ");
    if (announcement!==briefAnnouncement.textContent) briefAnnouncement.textContent=announcement;
  }
  shell.addEventListener("toggle",e=>{if(e.target.dataset.question)rememberBrief()},true);
  // A past close, read in the same order as Home: target, the two tests, the
  // market around them, then the full record. Read-only.
  function pastClose(s, f, rows) {
    const ui = hqParts, position = q(".ov-position"), state = q(".ov-state");
    const read = (node, selector) => node.querySelector(selector)?.textContent.trim() || "";
    const amount = position.querySelector(".ov-amount,.ov-no-position").textContent.trim(), share = /^(\d+)%/.exec(amount)?.[1];
    const next = read(position, "[data-state=projection] > span:last-child"), pending = read(position, "[data-state=pending] > span:last-child");
    const count = f.risks.length + f.more.length, level = read(state, ".ov-attention strong");
    return '<div class="hm" data-view="past"><a class="hm-hero nav-position"' + (share ? "" : " data-unknown") + ' href="#today/position"><span><h2 tabindex="-1">' + esc(marketName(s)) + " equity target</h2><strong>" + esc(share ? share + "%" : amount || "Unknown") + "</strong><em>" +
      esc(share ? (share === "0" ? "All in T-bills" : share === "100" ? "Fully invested" : 100 - share + "% in T-bills") + " at this close. Next decision " + ui.day(s.review) + "." : "No verified record for this close.") + '</em></span><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="41"/><circle class="on" cx="50" cy="50" r="41" stroke-dasharray="' + (share || 0) * 2.576 + ' 258"/></svg></a>' +
      '<div class="hm-groups">' + ui.section("The two tests", rows.filter((r) => r.auth).map((r) => ui.row({ name: r.key === "count" ? "Trend" : r.key[0].toUpperCase() + r.key.slice(1), to: "signals/reading/" + r.key,
        value: r.current == null ? "No data" : (r.current > 0 && r.key !== "count" ? "+" : "") + ui.words(boardValue(r, r.current)), basis: "Half the target", note: r.current == null ? "" : r.risk ? "Not passing" : "Passing", noteTone: r.risk ? "bad" : "good" })),
        ui.facts([["If readings held to " + ui.day(s.review), ui.words(next)], ...(/^none$/i.test(pending) ? [] : [["Change pending", ui.words(pending)]])])) +
      ui.section("The market that day", ui.row({ name: level || "Market attention", basis: [read(state, ".ov-regime"), "Doesn’t change the target"].filter(Boolean).join(". "), to: "signals/attention" }),
        ui.row({ name: "What changed", basis: count ? count + (count === 1 ? " development" : " developments") : "No material changes", to: "signals/developments" }),
        ui.row({ name: "Compare closes", basis: "This close against the one before", to: "history/compare" })) +
      ui.section("The full record", ui.row({ name: "Factors", basis: "Each risk group at this close", to: "signals" }), ui.row({ name: "All readings", basis: rows.length + " readings", to: "signals/board" }),
        ui.row({ name: "Threshold Radar", basis: "How close each reading was to its line", to: "signals/thresholds" }), ui.row({ name: "Decision details", basis: "What moved and what stayed the same", to: "today/workbench" }),
        ui.row({ name: "Committee briefing", basis: "A dated summary to share", tool: "committee" })) + "</div></div>";
  }
  function today(s, f, rows, compact = false) {
    const position = q(".ov-position"),
      state = q(".ov-state");
    const read = (node, selector) =>
      esc(node.querySelector(selector)?.textContent || "");
    const pending = position.querySelector(
      "[data-state=pending] > span:last-child",
    ).innerHTML;
    const projection = position.querySelector(
      "[data-state=projection] > span:last-child",
    ).innerHTML;
    const drivers = rows.filter((r) => r.auth);
    const count = f.risks.length + f.more.length;
    const level = read(state, ".ov-attention strong");
    const partial = read(state, ".ov-partial");
    const title = archive
      ? heading(
          "History",
          link("history/compare", "Compare closes", "", "nav-text"),
        )
      : heading("Today", clock(s));
    return (
      (compact ? "" : title) +
      strip(s, f) +
      '<div class="daily-layout"><div><a class="nav-position" href="#today/position">' +
      '<span class="nav-label">' +
      marketName(s) +
      " " +
      (s.shadow ? "" : " / " + read(position, ".ov-main .ov-cap")) +
      chevron +
      "</span>" +
      '<span class="nav-amount">' +
      position.querySelector(".ov-amount,.ov-no-position").outerHTML +
      "</span>" +
      '<span class="nav-data">Confirmed pending <b>' +
      pending +
      "</b></span>" +
      '<span class="nav-data">Conditional · ' +
      dateLabel(s.review) +
      " review <b>" +
      projection +
      "</b></span></a>" +
      '<a class="nav-state" href="#signals/attention"><span>' +
      read(state, ".ov-regime") +
      '</span><b data-tone="' +
      esc(state.querySelector(".ov-attention").dataset.tone) +
      '">' +
      (f.a ? "Why " + level.toLowerCase() + "?" : level) +
      "</b><small>" +
      [
        !s.settled && f.a && lastBoard.item?.as_of_et
          ? "Attention at " + dateLabel(lastBoard.item.as_of_et) + " close."
          : "",
        partial || read(state, ".ov-caption"),
        s.settled || !f.a ? read(state, ".ov-hit > small") : "",
      ]
        .filter(Boolean)
        .join(" ") +
      "</small></a></div>" +
      '<div><div class="nav-line"><h3>Model signals</h3><a href="#' +
      (archive ? "history/compare" : "signals/compare") +
      '">Compare' +
      chevron +
      "</a></div>" +
      '<p class="nav-change">' +
      esc(driverSummary(f, drivers)) +
      "</p>" +
      drivers.map(driver).join("") +
      '<div class="daily-links">' +
      link(
        "signals/developments",
        count
          ? count + (count === 1 ? " development" : " developments")
          : "Review changes",
        "",
        "nav-text " + (f.critical ? "warn" : ""),
      ) +
      link(
        clientView() ? "signals" : "signals/board",
        clientView() ? "All groups" : rows.length + " readings",
        "",
        "nav-text",
      ) +
      "</div>" +
      (!clientView()
        ? link(
            "today/workbench",
            archive ? "Historical changes" : "Decision workbench",
            "",
            "nav-text",
          )
        : "") +
      (!archive && !$("eodStatus")?.hidden
        ? act("eodStatus", "Verification history", "", "nav-text")
        : "") +
      (archive
        ? thresholdRadar.link()+link("signals", "Historical signals", "", "nav-cta") +
          (clientView() ? "" : act("committee", "Committee briefing")) +
          link(external("/"), "Return to Today", "", "nav-text")
        : "") +
      "</div></div>"
    );
  }
  function groups(s, f, rows) {
    const part = (core) =>
      f.domains
        .filter((d) => !!d.core === core)
        .map((d) => {
          const r = rows.find((r) => r.domain === d.id);
          return (
            '<a class="nav-metric nav-group" href="#signals/group/' +
            d.id +
            '"><span>' +
            sectionNames[d.id] +
            "</span>" +
            (d.core
              ? '<b class="' +
                accent(r) +
                '">' +
                esc(r.condition) +
                "　" +
                value(r, r.current) +
                "</b>"
              : '<b data-tone="' +
                d.tone +
                '">' +
                esc(d.notices.length ? "Limited data" : d.condition) +
                "</b>") +
            chevron +
            "</a>"
          );
        })
        .join("");
    return (
      heading(archive ? "Historical signals" : "Signals", dateTag(s, f)) +
      '<div class="nav-groups"><div>' +
      '<div class="group-heading">' +
      label("Model drivers", s.shadow ? "Comparison only" : "50% each") +
      '<a href="#' +
      (archive ? "history/compare" : "signals/compare") +
      '">Compare closes</a></div>' +
      part(true) +
      '<div class="group-heading">' +
      label("Market context", "0% weight") +
      '<a href="#signals/domains">Shared inputs</a></div>' +
      part(false) +
      thresholdRadar.watch(s,clientView()) + thresholdRadar.link() +
      "</div><div>" +
      (!archive && dailyContext.applicable(s) ? note(homeView.coverage(lastBoard) || "Daily studies · 0% weight") +
        dailyContext.tiles(s,"vol")+dailyContext.tiles(s,"rates") : "") +
      (clientView()
        ? ""
        : link(
            "signals/board",
            "Full Signal Board　·　" + rows.length + " readings",
            "",
            "nav-cta",
          )) +
      note(
        "Signals can share the same market inputs. Only trend and credit set the model allocation.",
      ) +
      link("signals/developments", "Developments & thresholds") +
      link("signals/attention", "Attention breakdown") +
      link("signals/backdrop", "Market backdrop") +
      link("signals/context", "Observational context") +
      link("signals/macro", "Macro readings") +
      link("signals/drivers", "Allocation drivers") +
      (archive && !clientView() ? link("research", "Historical studies") : "") +
      "</div></div>"
    );
  }
  function table(rows, s, compare = false) {
    const prev = dates[indexByDay.get(s.day) - 1];
    return (
      '<div class="nav-table">' +
      label(
        "Reading",
        "<i>" +
          (compare ? dateLabel(prev) : dateLabel(s.day)) +
          "</i><i>" +
          (compare ? dateLabel(s.day) : "Prior") +
          "</i>",
      ) +
      rows
        .map((r) =>
          metric(
            r,
            "<span>" +
              esc(rowName(r)) +
              (r.key === "small" ? " · 63 sessions" : "") +
              "</span><b>" +
              value(r, compare ? r.then : r.current) +
              "</b><b>" +
              value(r, compare ? r.current : r.then) +
              "</b>",
          ),
        )
        .join("") +
      "</div>"
    );
  }
  function comparePage(b, preview) {
    const {s, rows, closed, reports=[]}=b;
    const intraday = !s.settled;
    const right = preview || !intraday ? s.day : dates[indexByDay.get(s.day)-1];
    const left = dates[indexByDay.get(right)-1];
    const pair = datedReports(right,...reports);
    const saved = day => indexByDay.has(day) && closed && day<=closed;
    const previous = savedColumn(left,saved(left) ? pair.prior : null,s.shadow,s.prev);
    const completed = savedColumn(right,saved(right) ? pair.current : null,s.shadow,s.prev);
    const toggle = intraday ?
      '<div class="close-choice" aria-label="Comparison period">' +
      [["","Completed closes"],["/preview","Intraday preview"]].map(([url,name])=>
        '<a href="#signals/compare'+url+'"'+(preview===!!url?' aria-current="page"':'')+'>'+name+'</a>').join("")+
      "</div>" : "";
    const stamp = t => Number.isFinite(Date.parse(t)) ?
      new Date(t).toISOString().slice(0,19).replace("T"," ")+" UTC" : "";
    const render = (r,x) =>
      '<b class="session-cell"'+(x.n!=null?' data-number="'+x.n+'"':'')+'>'+
      (x.n==null?"":value(r,x.n))+
      (x.state?'<small>'+esc(x.state)+'</small>':"")+'</b>';
    const timing = (r, x, d) => {
      const times = [...new Set(x.times.map(stamp).filter(Boolean))];
      const info = [
        x.state || (preview && d===right ? "Provisional" : "Closing study"),
        x.date && x.date!==d ? "Observation "+x.date:null,
        times.length ? (r.key==="yieldRange"?"Print ":"Daily bar ")+times.join(", ") : null,
        stamp(x.at) ? (r.key==="btc"?"Usable ":"Captured ")+stamp(x.at):null,
        stamp(x.captured) ? "Snapshot "+stamp(x.captured):null,
        preview && d===right && stamp(bundle?.serverTime) ? "Server reply "+stamp(bundle.serverTime):null,
        preview && d===right && ["trend","count","credit","equityVol","bondVol"].includes(r.key)
          ? "Daily series · tick time unverified" : null,
        x.term ? "Window end "+(x.term.windowEnd||"missing")+" · baseline "+(x.term.baseline||"missing"):null,
        x.term?.delivery ? x.term.delivery.result+" · "+stamp(x.term.delivery.received):null,
        !times.length && x.n!=null && r.key!=="cycle" ? "Source time unavailable" : null,
      ].filter(Boolean);
      return '<p><strong>'+esc(dateLabel(d,true))+'</strong> · '+esc(info.join(" · "))+'</p>';
    };
    const cells = rows.map(r=>{
      const a = previous(r);
      let c = preview || !intraday ? priceColumn(r,right,preview) : completed(r);
      // A value stored at the close can be inspected during a later grid
      // interruption. Never promote it to a fresh sector check or alert.
      if (!preview && !intraday && ((r.key==="sectors" && c.n==null) ||
        (r.key==="slope" && pair.current?.display_evidence?.dates?.t10y3m))) c=completed(r);
      if (r.key==="sectors" && c.state==="Stored" && (!breadth || breadth.day!==right || breadth.count!==c.n))
        c={...c,state:"Stored · Excluded"};
      const enhanced=b.today?.crossing && !s.shadow && !archive && ["trend","credit"].includes(r.key);
      const field = r.key==="small"?" · 63 sessions":"";
      const visible=enhanced && b.today.blocked && (preview || !intraday)
        ? {...c,n:null,state:"Withheld"}:c;
      const columns=enhanced && Number.isFinite(a.n) && Number.isFinite(visible.n);
      const head=columns ? '<span>'+esc(rowName(r))+field+(visible.state?" · "+esc(visible.state):"")+'</span>'+
          numericColumns(r.key,a.n,visible.n,dateLabel(left)+" close",dateLabel(right)+(preview?" preview":" close")) :
          '<span>'+esc(rowName(r))+field+'</span>'+render(r,a)+render(r,visible);
      return '<details data-study="'+r.key+'"><summary class="nav-metric'+(columns?' ca-comparison':'')+'">'+
        head+'</summary><div class="study-source">'+(enhanced && a.n==null ? '<p>'+missingPrior+'</p>':"")+'<strong>'+
        esc(r.source+" · "+r.period)+'</strong>'+timing(r,a,left)+timing(r,c,right)+
        (r.key==="sectors"?'<p>Stored participation is historical only. An excluded reading cannot support attention because all nine same-session closes did not pass the current comparison.</p>':"")+
        (["equityVol","bondVol"].includes(r.key)?'<p>Both volatility inputs must qualify for the joint signal. A daily bar cannot establish tick freshness.</p>':"")+
        '<a href="#signals/reading/'+r.key+'">'+(intraday?'Open preview detail':'Open reading')+'</a></div></details>';
    });
    if (typeof homeChosen === "function" && homeChosen() && !archive)
      return evidencePages.compare(b, { left, right, preview, intraday, rows: rows.map((r) => {
        const now = preview || !intraday ? priceColumn(r,right,preview) : completed(r);
        const saved = !preview && !intraday && now.n == null ? completed(r) : now, old = homeView.last(r);
        // The same dated value every other page shows for this close.
        const dated = (cell, day) => {
          if (cell.n != null || ["Late", "Conflict"].includes(cell.state)) return cell;
          const same = old?.date === day && r.key !== "btc" ? old.n :
            r.sourceSession === day && Number.isFinite(r.current) ? r.current : null;
          return same == null ? cell : { ...cell, n: same, state: "Stored", date: day };
        };
        const stored = preview ? saved : dated(saved, right);
        return { r, was: dated(previous(r), left), now: s.blocked && r.auth && (preview || !intraday) ? { ...stored, n: null, state: "Withheld" } : stored };
      }) });
    return heading(preview?"Intraday preview":"Compare closes")+toggle+
      note(preview?"Provisional readings can change. Daily bars do not establish live quote freshness.":
        marketName(s)+" · "+(s.blocked ? "Decision on hold. " :
          !intraday && !s.agree ? dateLabel(right)+" provisional close · Awaiting verification. " :
          "Completed sessions. ")+"Stored observations do not confirm a decision.")+
      '<div class="nav-table close-table" data-column="'+(preview?"preview":"close")+'">'+
      label("Reading","<i>"+dateLabel(left)+"</i><i>"+dateLabel(right)+"</i>")+
      cells.join("")+"</div>";
  }
  function group(s, f, rows, id) {
    const d = f.domains.find((d) => d.id === id);
    if (!d) return groups(s, f, rows);
    const list = rows.filter((r) => r.domain === id);
    const graph = id === "hedge" || id === "credit";
    const awaiting = !s.settled && !s.replay && id==="hedge";
    const series =
      id === "credit"
        ? [
            ["Prior", list[0].then],
            [dateLabel(s.day), list[0].current],
          ]
        : list.slice(0, 3).map((r) => [r.name, r.current]);
    const scale =
      id === "credit" ? Math.max(...series.map((x) => Math.abs(x[1]))) : 1;
    return (
      heading(
        sectionNames[id],
        '<span class="nav-stamp">' +
          (d.core && !s.shadow ? "50% driver" : "0% live weight") +
          "</span>",
      ) +
      '<div class="nav-summary"><strong data-tone="' +
      d.tone +
      '">' +
      esc(d.condition) +
      "</strong><p>" +
      esc(
        [...new Set([d.meaning, d.link, ...d.notices].filter(Boolean))].join(
          " ",
        ),
      ) +
      "</p></div>" +
      (awaiting ? note(dateLabel(s.day) + " awaiting close · Prior column " +
        dateLabel(dates[indexByDay.get(s.day)-1]) + " close") : "") +
      table(list, s) +
      (archive ? "" : dailyContext.tiles(s,id)) +
      (id === "rates" &&
      lastBoard.item?.macro?.tile10?.halted &&
      list.some((r) => r.key === "premium" && r.current == null)
        ? note(
            "Term premium unavailable. Real yield forecast excluded. Any observed changes above are readings only.",
          )
        : "") +
      link("signals/domains/" + id, "Shared inputs", "", "nav-text") +
      sixRow(id, s) +
      label("How to read it") +
      note(esc([d.overlap, d.clears].filter(Boolean).join(" "))) +
      (graph && scale > 0 && series.every((x) => Number.isFinite(x[1]))
        ? '<div class="nav-graph">' +
          label(
            id === "credit"
              ? "Spread relative to zero"
              : "Correlation around zero",
          ) +
          series
            .map(
              ([name, n]) =>
                "<div>" +
                esc(name) +
                '<span><i style="left:' +
                Math.min(50, 50 + (50 * n) / scale) +
                "%;width:" +
                Math.abs((50 * n) / scale) +
                '%"></i></span></div>',
            )
            .join("") +
          "</div>"
        : "") +
      (clientView()
        ? ""
        : link("signals/board", "Open Full Signal Board", "", "nav-cta"))
    );
  }
  function board(s, f, rows, piece, filter) {
    const chosen =
      filter === "changed"
        ? (r) => r.flip
        : filter === "missing"
          ? (r) => r.current == null
          : filter === "risk"
            ? (r) => r.risk
            : (r) => !filter || filter === "all" || r.domain === filter;
    const list = rows.filter(chosen);
    const all = piece === "detail";
    const paged = list.length > 14;
    const page =
      paged && (piece === "2" || (all && currentPath.endsWith("/2"))) ? 2 : 1;
    const suffix =
      filter && filter !== "all" ? "/" + encodeURIComponent(filter) : "";
    const compactPath = "signals/board/" + page + suffix;
    const detailPath =
      "signals/board/detail" +
      (page === 2 ? (suffix || "/all") + "/2" : suffix);
    let showing = 0;
    const blocks = f.domains.map((d, i) => {
      const set = list.filter((r) => r.domain === d.id);
      if (!set.length || (paged && i < 4 !== (page === 1))) return "";
      showing += set.length;
      return (
        '<section class="nav-mini"><a href="#signals/group/' +
        d.id +
        '">' +
        sectionNames[d.id] +
        "<small>" +
        (d.core ? "Driver" : "Context") +
        chevron +
        "</small></a>" +
        set
          .map((r) =>
            metric(
              r,
              "<span>" +
                esc(rowName(r)) +
                "</span><b>" +
                value(r, r.current) +
                "</b>",
            ),
          )
          .join("") +
        "</section>"
      );
    });
    const controls =
      '<div class="nav-tools"><select id="navFilter" aria-label="Filter readings">' +
      Object.entries({
        all: "All groups",
        changed: "Reversals",
        risk: "Under stress",
        missing: "Missing",
        ...sectionNames,
      })
        .map(
          ([k, t]) =>
            '<option value="' +
            k +
            '" ' +
            (filter === k ? "selected" : "") +
            ">" +
            t +
            "</option>",
        )
        .join("") +
      '</select><a data-board-switch href="#' +
      esc(all ? compactPath : detailPath) +
      '">' +
      (all ? "Compact" : "Full detail") +
      "</a></div>";
    return (
      heading("Full Signal Board", "") +
      '<div class="nav-page">' +
      "<span>" +
      (all ? list.length : showing) +
      " of " +
      list.length +
      (list.length === 1 ? " reading" : " readings") +
      "</span>" +
      (!all && paged
        ? '<a href="#signals/board/' +
          (page === 1 ? "2" : "1") +
          esc(suffix) +
          '">' +
          (page === 1 ? "Next " : "Previous ") +
          (list.length - showing) +
          chevron +
          "</a>"
        : "") +
      "</div>" +
      controls +
      (!list.length ? note("No matching readings for this close.") : "") +
      (all ? "" : '<div class="nav-minis">' + blocks.join("") + "</div>") +
      '<p class="nav-note">Select a reading for prior values, thresholds and evidence.</p>'
    );
  }
  function research(s) {
    const lock =
      !archive &&
      (!$("caseTab") || $("caseTab").disabled || $("workbench")?.hidden);
    return (
      heading(archive ? "Historical studies" : "Research") +
      note(
        (archive
          ? "Read-only · " + dateLabel(s?.day, true)
          : "Studies and scenarios") + (typeof homeChosen === "function" && homeChosen() ? ". Nothing here changes the target." : "　 /　 0% model weight"),
      ) +
      '<div class="nav-columns"><section>' +
      label("Interpret") +
      (archive || sim ? "" : link("research/early-warning","Early warning","When a small drop becomes a big one")) +
      (archive ? "" : link("research/independence","Independence","Shared signals, disagreements and evidence")) +
      act(
        "macroMatrix",
        "Macro forecast matrix",
        "Agreement, conflicting evidence and overlap",
      ) +
      link(
        "research/macro",
        "Macro forecasters",
        "Inflation, real yields, dollar, gold and Bitcoin",
      ) +
      act(
        "intelEvidence",
        "Analogues & forecast validation",
        "Past regimes and subsequent outcomes",
      ) +
      "</section><section>" +
      label("Test") +
      link(
        external("/stress-test"),
        "Stress Test",
        "Explore historical drawdowns and recoveries",
      ) +
      (archive
        ? ""
        : link(
            "research/comparison",
            "Low-Turnover comparison",
            "Compare with the governing Month-End model",
          ) +
          link(
            "research/sandbox",
            "Scenario Sandbox",
            lock
              ? "Locked until the close is verified"
              : "Test changes against the verified close",
          ) +
          link(
            "research/simulator",
            "Simulator & Checks",
            "Review model behavior under test inputs",
          )) +
      "</section></div>" +
      note("Hypothetical results stay separate from Today.")
    );
  }
  function more(s, f) {
    return (
      heading("More") +
      // The header already owns the close status on Home and Guide.
      (archive || (typeof homeChosen === "function" && root.dataset.layout) ? "" : strip(s, f) ||
        '<div role="status" class="price-note more-pending">Checking the latest close…</div>') +
      '<div class="nav-columns"><div>' +
      (!archive && typeof homeChosen === "function" && homeChosen()
        ? label("Study") +
          link("research", "Research", "Stress test, forecasts and scenarios")
        : "") +
      (!clientView()
        ? label("Records") +
          link(
            external("/files/"),
            "Audit & Files",
            "Decision record, ledger, methods and exports",
          ) +
          act(
            "alerts",
            "Active alerts &amp; history",
            "Current conditions and delivery records",
          )
        : "") +
      label("Share") +
      (!clientView()
        ? act(
            "committee",
            "Committee briefing",
            "Prepare the latest decision summary",
          ) + act("copy", "Copy summary")
        : "") +
      act(
        "brief",
        "Print view",
        "Include the date, model and verification state",
      ) +
      "</div><div>" +
      label("Preferences") +
      link(
        "more/appearance",
        "View and appearance",
        typeof homeChosen === "function" && (homeChosen() || document.documentElement.dataset.layout === "guide") ? "Guide or Quant, four themes" : "Guide or Quant　 ·　 Four themes",
      ) +
      (clientView()
        ? ""
        : act("settings", "Settings", "Workspace and display preferences")) +
      act("sync", "Refresh close", esc($("marketDay").textContent)) +
      "</div></div>" +
      '<p class="nav-note">' +
      esc(
        Array.from(
          document.querySelectorAll(".release span"),
          (n) => n.textContent,
        ).join(typeof homeChosen === "function" && homeChosen() ? ", " : "　 /　 "),
      ) +
      "</p>"
    );
  }
  const keyFor = (tab) => "hq-route-" + root.dataset.viewMode + "-" + tab;
  const recalled = (tab) => {
    try {
      return JSON.parse(sessionStorage.getItem(keyFor(tab))) || {};
    } catch {
      return {};
    }
  };
  let lastCompactFocus = "",
    currentPath = "",
    tab = "",
    resume,
    entered = "",
    lastURL = "",
    activeReading = "",
    readingStamp = "",
    legacyModal = "";
  const scene = (id, on = true) => {
    if (on) $(id)?.classList.add("nav-visible");
  };
  function focusKey(el) {
    if (!el || el === document.body || el.closest("#destinations")) return "";
    if (el.id) return "#" + el.id;
    // Home and Guide controls. A background refresh redraws the page under them.
    for (const kind of ["hm", "gd"])
      if (el.dataset[kind])
        return '#reader [data-' + kind + '="' + el.dataset[kind] + '"]' +
          (el.dataset.key ? '[data-key="' + el.dataset.key.replace(/["\\]/g, "\\$&") + '"]' : "");
    if (el.dataset.metric)
      return '.sb-row[data-metric="' + el.dataset.metric + '"]';
    if (el.dataset.tool) return '[data-tool="' + el.dataset.tool + '"]';
    if (el.matches("summary") && el.parentNode.dataset.key)
      return '[data-key="' + el.parentNode.dataset.key + '"]>summary';
    const path = el.getAttribute("href");
    return path?.startsWith("#") ? '#reader a[href="' + path + '"]' : "";
  }
  const find = (selector) => {
    try {
      return selector ? q(selector) : null;
    } catch {
      return null;
    }
  };
  function save(origin) {
    if (!tab || !currentPath || activeReading || (!archive && sim)) return;
    rememberBrief();
    const old = recalled(tab);
    const state = {
      tab,
      ...(currentPath === tab && old.bookmark
        ? { bookmark: old.bookmark }
        : {}),
      path: currentPath,
      y: window.scrollY,
      focus:
        focusKey(origin || document.activeElement) ||
        (old.path === currentPath ? old.focus : ""),
      day: lastBoard?.s.day,
      comparison: lastBoard?.s.shadow,
      opens: Array.from(
        document.querySelectorAll("#domainList details[open]"),
        (el) => el.dataset.key,
      ),
    };
    try {
      history.replaceState({ ...history.state, place: state }, "");
      sessionStorage.setItem(keyFor(tab), JSON.stringify(state));
    } catch {}
  }
  function rememberBoard(on) {
    boardOpen = on;
    try {
      localStorage.setItem(boardKey, on ? "open" : "closed");
    } catch {}
  }
  const tabs = ["today", "signals", "research", "more"];
  function resolve(path) {
    if (!path && !archive && !clientView()) {
      const route=({"/signals/independence":"research/independence","/signals/thresholds":"signals/thresholds",
        "/signals/macro":"signals/macro","/signals/capital":"signals/capital","/sandbox":"research/sandbox"})[location.pathname];
      if(route)return route;
    }
    if (path==="signals/reading/score" || path==="audit") return archive ? "signals/thresholds" : "signals/crossings";
    if (!path) return archive ? "history" : "today";
    if (path === "macroForecasts" && clientView()) return "signals/macro";
    if (Object.hasOwn(legacy, path)) return legacy[path];
    const reading = lastBoard?.rows.find((r) => r.id === path);
    if (reading) return "signals/reading/" + reading.key;
    if (Object.hasOwn(ovNames, path)) return "signals/context";
    if (!tabs.includes(path.split("/")[0]) && !path.startsWith("history"))
      return archive ? "history" : "today";
    if (
      clientView() &&
      /^(research|today\/workbench|signals\/board)/.test(path)
    )
      return archive
        ? "history"
        : path.startsWith("signals")
          ? "signals"
          : "today";
    return path;
  }
  function go(path, origin, restore, replace = false) {
    save(origin);
    const url = new URL(location.href);
    if (!archive && (path === "today" || restore?.comparison === false))
      url.searchParams.delete("model");
    if (
      !archive &&
      (path === "research/comparison" ||
        (restore?.comparison && path !== "today"))
    )
      url.searchParams.set("model", "low-turnover");
    if(!archive&&(url.pathname.startsWith("/signals/")||url.pathname==="/sandbox"||url.pathname==="/today")) url.pathname="/";
    url.hash = path;
    history[replace ? "replaceState" : "pushState"](
      {
        place: restore || null,
        from: currentPath,
        ...(path.startsWith("signals/board/detail") &&
        origin?.hasAttribute("data-board-switch")
          ? {
              compact: {
                ...history.state?.place,
                focus: lastCompactFocus || focusKey(origin),
              },
            }
          : {}),
      },
      "",
      url,
    );
    resume = restore || { focus: "#reader h2", y: 0 };
    draw();
  }
  function renderPage(page, piece, key, filter, b) {
    if (!archive && typeof homeView !== "undefined") homeView.prepare(b);
    const { s, f, rows } = b || {};
    const home = !archive && typeof homeChosen === "function" && homeChosen();
    const guide = !archive && root.dataset.layout === "guide" && typeof guideView !== "undefined";
    if (page === "more") {
      if (piece === "appearance")
        return (
          back("more", "More") +
          heading("View and appearance") +
          label("View") +
          ["Client", "Quant"]
            .map((t) =>
              act(
                "view" + t,
                t === "Client" ? "Guide" : t,
                root.dataset.viewMode === t.toLowerCase() ? "Selected" : "",
              ),
            )
            .join("") +
          label("Theme") +
          Array.from(
            document.querySelectorAll("#themeMenu [data-choice]"),
            (btn) =>
              act(
                "theme-" + btn.dataset.choice,
                btn.textContent,
                btn.dataset.choice === root.dataset.theme ? "Selected" : "",
              ),
          ).join("")
        );
      return more(s, f);
    }
    if (page === "research" && !piece) return research(s);
    if (page === "research" && ["matrix", "analogues"].includes(piece))
      return research(s);

    if (!b) {
      if (archive) return "";
      if ($("workspace").hidden) return "";
      if (home || (guide && page === "today")) return evidencePages.unavailable(page);
      scene("overview", page === "today");
      scene("domains", page === "signals");
      scene("macroForecasts", piece === "macro");
      scene("contextZone", piece === "context");
      scene("intelligence", page === "signals");
      return (
        heading(
          page === "today"
            ? "Today"
            : page === "signals"
              ? "Signals"
              : "Research",
          clock(),
        ) +
        strip() +
        note(page==="today" && typeof todayCrossings==="function" && todayCrossings()
          ? "Model target unknown. No verified position record. New decisions suspended. Projection withheld."
          : "A verified reading is unavailable. Decisions remain suspended.") +
        link(external("/history"), "Read-only historical evidence") +
        (page === "signals"
          ? link("signals/context", "Available observational studies") +
            link("signals/macro", "Macro readings")
          : "")
      );
    }
    const via = history.state?.from;
    if (home && !sim && !s.shadow) {
      if (page === "signals" && !piece) return homeView.factors(b);
      if (page === "today" && piece === "what-if") return homeView.whatIf(b);
      if (page === "today" && piece === "calendar") return homeView.calendar(b);
    }
    if (guide && page === "today" && ["why", "past"].includes(piece) && b.today?.crossing && b.today.plain)
      return piece === "why" ? guideView.why(b) : guideView.past(b);
    const origin = archive ? "history" : "today";
    const daily = (page === "signals" || (home && page === "research")) && piece && via === origin;
    const viaGroup =
      piece === "domains" &&
      key &&
      via === "signals/group/" + key &&
      Object.hasOwn(sectionNames, key);
    const up = viaGroup
      ? back(via, "Back to " + sectionNames[key])
      : daily
        ? back(origin, archive ? "Back to History" : home ? "Home" : "Back to Today")
        : page === "signals" && piece
          ? back("signals", home ? "Factors" : "Signals overview")
          : back(
              archive ? "history" : page,
              archive
                ? "History"
                : page === "signals"
                  ? "Signals"
                  : page === "today"
                    ? home ? "Home" : "Today"
                    : "Research",
            );
    const top =
      '<div class="nav-line">' +
      up +
      (daily && !home ? back("signals", "Signals overview") : dateTag(s, f)) +
      "</div>";
    if (!archive && !sim && page==="signals" && piece==="regime")
      return (guide?'<div class="nav-line">'+back("today","Today")+"</div>":top)+regimeView720.page(b);
    if (!archive && !sim && home && page==="signals" && piece==="matrix") return top+signalBoard.page(b);
    if (!archive && !sim && page==="signals" && piece==="crossings")
      return (guide?'<div class="nav-line">'+back("today","Today")+"</div>":top)+attentionFeed.page(b,key);
    if (!archive && !sim && page==="research" && piece==="early-warning")return top+earlyWarningView.page(s);
    if (!archive && !sim && page==="research" && piece==="independence")
      return top+independenceView.page(s);
    if (home && !sim) {
      const own = page === "research" && piece === "comparison" ? evidencePages.comparison(b)
        : page === "research" && piece === "macro" ? evidencePages.macro(b)
        : page === "today" && piece === "position" && !s.shadow ? evidencePages.position(b)
        : page !== "signals" ? null
        : piece === "board" || (!piece && s.shadow) ? evidencePages.board(b, key, filter)
        : piece === "group" ? evidencePages.group(b, key)
        : piece === "domains" ? evidencePages.inputs(b, key)
        : piece === "capital" ? evidencePages.capital(b)
        : piece === "macro" || piece === "context" ? evidencePages.macro(b)
        : piece === "thresholds" ? evidencePages.thresholds(b)
        : piece === "attention" ? evidencePages.attention(b) : null;
      if (own && page === "today") scene("positionRecord");
      if (own) return top + own;
    }
    if (page === "signals") {
      if (!piece) return (archive ? up : "") + groups(s, f, rows);
      if (piece === "thresholds") return top+thresholdRadar.watch(s,clientView())+thresholdRadar.historyNote(s)+thresholdRadar.board(b);
      if (piece === "group") return top + group(s, f, rows, key);
      if (piece === "board" && !clientView()) {
        const detail = key === "detail";
        if (detail) {
          paintBoard(true);
          scene("domains");
          root.dataset.detail = "board";

          for (const section of document.querySelectorAll(".sb-section")) {
            let visible = 0;
            for (const line of section.querySelectorAll(".sb-row")) {
              const r = rows.find((r) => r.key === line.dataset.metric);
              line.hidden =
                !!filter &&
                filter !== "all" &&
                !(
                  { changed: r.flip, risk: r.risk, missing: r.current == null }[
                    filter
                  ] ?? r.domain === filter
                );
              if (!line.hidden) visible++;
            }
            section.hidden = !visible;
          }
        }
        return top + board(s, f, rows, key, filter);
      }
      if (piece === "macro") {
        scene("macroForecasts");
        return top + heading("Macro readings");
      }
      if (piece === "compare" && !archive)
        return top + comparePage(b, !s.settled && key === "preview");
      if (piece === "compare")
        return (
          top +
          heading("Compare closes") +
          note(marketName(s) + " · Previous session and selected close") +
          table(rows, s, true)
        );
      const parts = {
        drivers: ["dashboard", "Allocation drivers"],
        developments: ["overview", "Developments"],
        backdrop: ["marketBackdrop", "Market backdrop"],
        attention: ["intelligence", "Market attention"],
        context: ["contextZone", "Observational context"],
        domains: ["domains", "Evidence & overlap"],
      };
      if (Object.hasOwn(parts, piece)) {
        const [id, name] = parts[piece];
        if (id === "domains") paintBoard(false);
        scene(id);
        root.dataset.detail = piece;
        if (
          piece === "developments" &&
          q("#overview .ov-more") &&
          entered !== currentPath
        )
          q("#overview .ov-more").open = true;
        if (
          piece === "attention" &&
          $("intelFactors") &&
          entered !== currentPath
        )
          $("intelFactors").open = true;
        if (
          piece === "domains" &&
          Object.hasOwn(sectionNames, key) &&
          entered !== currentPath
        ) {
          const group = q('#domainList details[data-key="' + key + '"]');
          if (group) {
            group.open = true;
            if (!resume?.y)
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  if (root.dataset.detail !== "domains") return;
                  group.querySelector("summary").focus({ preventScroll: true });
                  group.scrollIntoView({ block: "start", behavior: "instant" });
                }),
              );
          }
        }
        return (
          top +
          heading(piece === "developments" ? "Material developments" : name) +
          (piece === "attention"
            ? note(
                "The four risk groups can share inputs. Their count does not measure independent evidence.",
              ) + (archive || sim ? "" : independenceView.glance(s))
            : "") +
          ($(id)?.hidden
            ? note(
                "Unavailable for this close. " +
                  (archive
                    ? "Select another historical date."
                    : "Inspect the price check for details."),
              )
            : "")
        );
      }
      return groups(s, f, rows);
    }
    if (piece === "compare")
      return (
        top +
        heading("Compare closes") +
        note(
          "Read-only · " +
            marketName(s) +
            " · Prior trading session and selected close",
        ) +
        table(rows, s, true)
      );
    if (piece === "position") {
      scene("positionRecord");
      $("positionRecord").open = true;
      return (
        top +
        heading("Position record") +
        note(dateLabel(s.day, true) + "　/　" + marketName(s)) +
        strip(s, f) +
        note(
          "The model allocation does not confirm portfolio holdings or executed trades.",
        ) +
        link("signals", "See the model signals", "", "nav-text")
      );
    }
    if (piece === "workbench" || piece === "sandbox") {
      scene("workbench");
      const locked = piece === "sandbox" && $("caseTab")?.disabled;
      if (
        !archive &&
        entered !== currentPath &&
        $("workbench") &&
        !$("workbench").hidden
      ) {
        if (!locked && piece === "sandbox") workbench.openScenario(home ? homeView.scenario(s) : null);
        else if (piece === "workbench") $("deltaTab").click();
      }
      return (
        top +
        heading(
          piece === "sandbox"
            ? "Scenario Sandbox"
            : archive
              ? "Historical changes"
              : "Decision workbench",
        ) +
        (locked || $("workbench")?.hidden
          ? note(home ? "It opens when the full price check passes. Until then, this is what changed at the last close." : "Locked until the close is verified. No scenario is active.")
          : "")
      );
    }
    if (piece === "macro") {
      scene("macroForecasts");
      return (
        top +
        heading("Macro forecasters") +
        ($("macroForecasts").hidden
          ? note("Forecasts unavailable for this date.")
          : "")
      );
    }
    if (piece === "simulator" && !archive) {
      if ($("sim").hidden && !$("simToggle").disabled) {
        $("sim").hidden = false;
        $("simToggle").setAttribute("aria-expanded", "true");
      }
      scene("sim");
      root.dataset.detail = "simulator";
      return (
        top +
        heading("Simulator & Checks") +
        ($("sim").hidden ? note("Unavailable until a valid close loads.") : "")
      );
    }
    if (piece === "comparison" && !archive) {
      return (
        top +
        heading("Low-Turnover") +
        (s.shadow
          ? note("Comparison only · Month-End governs") +
            today(s, f, rows, true) +
            link("signals", "Compare model evidence", "", "nav-cta")
          : note("Comparison withheld. No model change.")) +
        link("today", "Return to Month-End", "", "nav-text")
      );
    }
    if (!archive && page==="today" && !piece && !sim && b.today && b.today.plain===clientView()) {
      try { return home ? homeView.panel(b) : guide ? guideView.panel(b) : dailyContext.radar(s,clientView()) + todayPanel(b); } catch { /* Preserve the native overview. */ }
    }
    if (archive && root.dataset.layout === "home" && !clientView()) return thresholdRadar.watch(s,false)+thresholdRadar.historyNote(s)+pastClose(s, f, rows);
    return (archive?thresholdRadar.watch(s,clientView())+thresholdRadar.historyNote(s):"")+today(s, f, rows);
  }
  // A copied signal URL must identify the comparison if one was selected.
  // This controls the view only. The saved governing policy is never written.
  function reflectModel(shadow) {
    const u = new URL(location.href);
    if (shadow) u.searchParams.set("model", "low-turnover");
    else if (u.searchParams.get("model") === "low-turnover")
      u.searchParams.delete("model");
    if (u.href !== location.href) history.replaceState(history.state, "", u);
  }
  function draw() {
    if (!shell.isConnected || typeof location === "undefined") return;
    const raw = location.hash.slice(1);

    const b =
      $("workspace").classList.contains("no-snapshot") || (archive && !view)
        ? null
        : lastBoard;
    let path = resolve(raw);
    if (
      clientView() &&
      /^(research|today\/workbench|signals\/board)/.test(path)
    )
      path = archive ? "history" : "today";
    const isReading = path.startsWith("signals/reading/");
    const metricKey = isReading ? path.split("/")[2] : "";
    const row = b?.rows.find((r) => r.key === metricKey);
    if (isReading)
      path =
        history.state?.from ||
        (row ? "signals/group/" + row.domain : "signals");
    if (
      clientView() &&
      /^(research|today\/workbench|signals\/board)/.test(path)
    )
      path = "signals";
    if (!archive && path.startsWith("history")) path = "today";
    const [page, piece, key, filter] = path.split("/");
    if (
      !archive &&
      b &&
      !sim &&
      !clientView() &&
      (path !== currentPath ||
        isReading ||
        path === "research/comparison" ||
        (new URLSearchParams(location.search).get("model") === "low-turnover" &&
          !b.s.shadow))
    ) {
      const selected = new URLSearchParams(location.search).get("model");
      const comparison =
        path === "research/comparison" ||
        (selected === "low-turnover" && path !== "today");
      if (comparison !== b.s.shadow) {
        const control = $(comparison ? "btnEP" : "btnBase");
        if (control && !control.disabled) {
          control.click();
          return;
        }
      }
    }
    if (!archive && b && !sim) reflectModel(b.s.shadow);
    if (activeReading && !isReading) {
      activeReading = "";
      if ($("sheet").open) $("sheet").close();
    }

    if (path !== currentPath) {
      if (!archive && piece !== "simulator" && sim) {
        reset();
        return;
      }
      if (
        !archive &&
        piece !== "simulator" &&
        $("sim") &&
        !$("sim").hidden &&
        location.hash !== "#sim"
      )
        setSimulatorExpanded(false);
      if (
        !archive &&
        piece !== "sandbox" &&
        piece !== "workbench" &&
        $("sandboxBanner") &&
        !$("sandboxBanner").hidden
      )
        $("exitSandbox")?.click();

      entered = "";
    }
    const came = entered ? currentPath : undefined;
    currentPath = path;
    tab = archive ? "history" : page;
    root.dataset.tab = tab;
    if (page === "today" && ["what-if", "calendar", "why", "past"].includes(piece)) root.dataset.page = piece;
    else delete root.dataset.page;
    root.dataset.detail = "";
    root.classList.add("hq-shell");
    delete root.dataset.moreLanding;
    document
      .querySelectorAll(".nav-visible")
      .forEach((el) => el.classList.remove("nav-visible"));
    if (!archive && sim) {
      for (const id of ["positionRecord", "sim", "dashboard", "contextZone"])
        scene(id);
      root.dataset.detail = "simulator";
      shell._prior = null;
      shell.innerHTML =
        back("research", "Research") + heading("Hypothetical scenario");
      return;
    }
    if (archive && !view) {
      ["dashboard", "contextZone", "macroForecasts", "intelligence"].forEach(
        (id) => scene(id),
      );
      shell._prior = null;
      shell.innerHTML = "";
      return;
    }
    if (!archive && $("sheet").open) paintIssues(b);
    if (!archive) attentionFeed.update(b);
    let html = renderPage(page, piece, key, filter, b);
    // Independent owner prices remain reachable when the decision is withheld.
    if(!archive&&page==="today"&&!piece&&!sim&&typeof ownerTape!=="undefined"&&ownerTape.allowed&&
       typeof homeChosen==="function"&&homeChosen()&&!html.includes('id="ownerQuotes"')){
      html='<div class="hm" data-view="home">'+ownerTape.panel(true)+'</div>'+html;
    }
    if (!archive && !piece && ["signals", "more", "research"].includes(page)) {
      const prev = recalled(page);
      const bm = prev.path === page ? prev.bookmark : prev;
      if (
        bm?.path?.startsWith(page + "/") &&
        bm.day === b?.s.day &&
        !clientView()
      ) {
        const key = bm.path.split("/")[1];
        const title =
          key === "group"
            ? sectionNames[bm.path.split("/")[2]]
            : {
                board: "Signal Board",
                thresholds: "Threshold Radar",
                domains: "Shared inputs",
                comparison: "Low-Turnover",
                developments: "Developments",
                macro: "Macro readings",
                compare: "Compare closes",
                appearance: "Appearance",
                attention: "Market attention",
                context: "Context",
                backdrop: "Market backdrop",
                drivers: "Allocation drivers",
              }[key];
        if (title) {
          html +=
            '<a data-resume class="nav-item nav-text" href="#' +
            esc(bm.path) +
            '">Resume ' +
            esc(title) +
            chevron +
            "</a>";
          try {
            sessionStorage.setItem(
              keyFor(page),
              JSON.stringify({
                ...prev,
                bookmark: { ...bm, bookmark: undefined },
              }),
            );
          } catch {}
        }
      }
    }
    if (shell._prior !== html) {
      const old = focusKey(document.activeElement);
      rememberBrief();
      const restoreSix = sixPreserve(shell), restoreFolds = typeof hqParts === "undefined" ? () => {} : hqParts.keepOpen(shell);
      shell.innerHTML = html;
      shell._prior = html;
      if (!archive && typeof hqMotion !== "undefined") hqMotion.enter(shell, came, path);
      restoreSix();
      restoreFolds();
      restoreBrief(b);
      if (
        old &&
        (!document.activeElement || document.activeElement === document.body)
      )
        find(old)?.focus({ preventScroll: true });
    }
    thresholdRadar.draw(shell,b);
    if (!archive && typeof homeChosen === "function" && homeChosen()) {
      homeView.mount(shell, b);
      for (const el of [shell, ...document.querySelectorAll(".nav-visible")]) if (!el.querySelector(".hm")) hqParts.tidy(el);
    }
    if (!archive && typeof guideView !== "undefined") guideView.mount(shell, b);
    if (!archive && typeof regimeView720 !== "undefined") regimeView720.mount(shell,b);
    if (b && !archive && page!=="today" && typeof signalBoard !== "undefined") signalBoard.mount(shell,b);
    if (b) {
      entered = currentPath;
      if (archive) {
        try {
          sessionStorage.setItem(
            keyFor(tab),
            JSON.stringify({
              ...recalled(tab),
              day: b.s.day,
              comparison: b.s.shadow,
            }),
          );
        } catch {}
      }
      if (
        !isReading &&
        legacyModal !== raw &&
        ["macroMatrix", "intelEvidence", "continuity"].includes(raw) &&
        !clientView()
      ) {
        legacyModal = raw;
        const control = raw === "continuity" ? "eodStatus" : raw;
        if ($(control)) $(control).click();
        else explainGap(control);
      }
      // When a shared link lands before its independent study resolves,
      // reconcile the visible detail with the same dated board observation.
      const stamp =
        row &&
        JSON.stringify([
          row.asOf,
          row.current,
          row.then,
          row.reason,
          row.state,
          row.model,
        ]);
      if (
        row &&
        (activeReading !== metricKey ||
          (readingStamp !== stamp && $("sheet").open))
      ) {
        readingStamp = stamp;
        activeReading = metricKey;
        if (clientView() && row.id === "intelEvidence") {
          const info =
            "<p>" +
            esc(dateLabel(row.asOf, true)) +
            " · " +
            value(row, row.current) +
            "</p><p>Prior close · " +
            value(row, row.then) +
            "</p><p>" +
            esc(
              row.reason ||
                "This measure describes recent stock market fluctuations. It has no allocation weight.",
            ) +
            "</p>";
          if (archive) openResearchSheet(row.name, info, row.asOf, true);
          else dialog(row.name, info+lineage7.sheet(row.key));
        } else openReading(row.id, row.key, null);
      }
    }
    if (resume && (b || !["signals", "history", "today"].includes(page))) {
      const place = resume;
      resume = null;
      if (place.opens && piece === "domains")
        for (const el of document.querySelectorAll("#domainList details"))
          el.open = place.opens.includes(el.dataset.key);
      requestAnimationFrame(() => {
        if (currentPath !== path || activeReading) return;
        const focus = find(place.focus);
        focus?.focus({ preventScroll: true });
        if (typeof window.scrollTo === "function" && window.scrollY !== place.y)
          window.scrollTo({ top: place.y || 0, behavior: "instant" });
      });
    }
    lastURL = location.href;
  }
  $("dashboard").querySelector(".context-zone").id = "contextZone";
  if (!archive) $("dashboard").after($("continuity"));
  const restore = () => {
    if (lastURL === location.href) return;
    const requested = new URLSearchParams(location.search);
    if (
      archive &&
      view &&
      requested.get("date") &&
      (requested.get("date") !== view.day ||
        (!clientView() && modelQuery() !== mode))
    ) {
      mode = clientView() ? "base_me" : modelQuery();
      show(requested.get("date"));
    }
    resume = history.state?.place || { y: 0, focus: "#reader h2" };
    draw();
  };
  if (!archive && typeof homeView !== "undefined") homeView.open = guideView.open = (path) => go(path);
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (!archive) window.addEventListener("storage",e=>{if(e.key===attentionFeed.storageKey)draw();});
  window.addEventListener("popstate", restore);
  window.addEventListener("hashchange", restore);
  if(!archive) window.addEventListener("hq:warning-study",()=>{if(currentPath==="research/early-warning")draw();});
  if(!archive) window.addEventListener("hq:dimensions",()=>{
    if(currentPath==="research/independence"||currentPath==="signals/attention"||currentPath==="today"&&root.dataset.layout==="home")draw();
  });
  // A completed dated supplement changes evidence, never the current route.
  if (archive) window.addEventListener("hq:dated-radar", e => {
    if (lastBoard?.s.day === e.detail && location.hash.startsWith("#signals/thresholds"))
      draw();
  });
  window.addEventListener("pagehide", () => save());
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      resume = history.state?.place;
      draw();
    }
  });
  $("sheet").addEventListener("close", () => {
    if (!activeReading) return;
    activeReading = "";
    if (history.state?.from) history.back();
    else go(currentPath, null, null, true);
  });
  shell.addEventListener("focusin", (e) => {
    if (e.target.closest(".nav-mini")) lastCompactFocus = focusKey(e.target);
    else if (!e.target.hasAttribute("data-board-switch")) lastCompactFocus = "";
  });
  shell.addEventListener("change", (e) => {
    if (e.target.id !== "navFilter") return;
    const filter = e.target.value;
    go(
      "signals/board/" +
        (root.dataset.detail === "board" ? "detail" : "1") +
        (filter === "all" ? "" : "/" + filter),
      e.target,
      { focus: "#navFilter", y: 0 },
    );
  });
  document.addEventListener(
    "click",
    (e) => {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        e.button > 0
      )
        return;
      const button = e.target.closest("a,button");
      if (!button) return;
      if (!archive && button.dataset.ack) {
        e.preventDefault();
        attentionFeed.acknowledge(button.dataset.ack);
        draw();
        const next=shell.querySelector("[data-ack], [data-fold=attention-feed] summary, [data-view=crossings] h2");
        next?.focus({preventScroll:true});
        return;
      }
      if (button.matches("#destinations a")) {
        const dest = button.dataset.page;
        if (
          dest === "today" &&
          !archive &&
          currentPath === "today" &&
          mode !== "base_me" &&
          !sim
        )
          $("btnBase")?.click();
        const saved = recalled(dest);
        if (dest === "signals" && dest === tab) rememberBoard(false);
        const path =
          dest === "today" ||
          dest === tab ||
          (currentPath === "today" && dest !== "history")
            ? dest
            : saved.path ||
              (dest === "signals" && boardOpen && !clientView()
                ? "signals/board"
                : dest);
        if ((dest === "history") !== archive) {
          if (dest !== "today" && dest !== tab && saved.path) {
            const url = new URL(button.href);
            url.hash = saved.path;
            if (saved.comparison) url.searchParams.set("model", "low-turnover");
            button.href = url;
          }
          save();
          return;
        }
        e.preventDefault();
        go(
          path,
          button,
          dest === tab || dest === "today" || currentPath === "today"
            ? null
            : saved.path
              ? saved
              : null,
        );
        return;
      }

      const target = button.dataset.tool;
      if (target) {
        if (target.startsWith("theme-")) {
          q('#themeMenu [data-choice="' + target.slice(6) + '"]').click();
          draw();
          find('[data-tool="' + target + '"]')?.focus();
          return;
        }
        const control = $(target);
        if (!control || control.disabled || control.hidden) {
          if (target === "intelEvidence" || target === "macroMatrix")
            explainGap(target);
          else if (!archive)
            dialog(
              "Unavailable",
              para(
                "This action requires a valid close. Review price verification or open History for dated evidence.",
              ),
            );
        } else {
          control.click();
          if (target === "eodStatus")
            paintIssues(
              $("workspace").classList.contains("no-snapshot")
                ? null
                : lastBoard,
            );
        }
        return;
      }
      const href = button.getAttribute("href");
      const detail = button.closest("#levels") && button.dataset.metric;
      if (detail && lastBoard?.rows.some((r) => r.key === detail)) {
        e.preventDefault();
        e.stopPropagation();
        go("signals/reading/" + detail, button);
        return;
      }
      if (
        href?.startsWith("#") &&
        !button.closest("dialog") &&
        (button.closest("#reader") ||
          Object.hasOwn(legacy, href.slice(1)) ||
          lastBoard?.rows.some((r) => r.id === href.slice(1)))
      ) {
        e.preventDefault();
        if (href === "#signals/board") rememberBoard(true);
        if (href === "#signals") rememberBoard(false);
        const compact = history.state?.compact;
        if (
          button.hasAttribute("data-board-switch") &&
          compact &&
          compact.day === lastBoard.s.day &&
          compact.comparison === lastBoard.s.shadow &&
          (compact.path === href.slice(1) ||
            (compact.path === "signals/board" && href === "#signals/board/1"))
        ) {
          go(compact.path, button, compact);
        } else if (
          button.matches(".nav-back") &&
          href.slice(1) === history.state?.from
        ) {
          history.back();
        } else if (button.hasAttribute("data-resume")) {
          go(href.slice(1), button, recalled(tab).bookmark);
        } else go(href.slice(1), button);
      }
      if (button.id === "returnLive" && !archive)
        setTimeout(() => go("today"), 0);
      if (button.id === "exitSandbox" && e.isTrusted)
        setTimeout(() => go("today"), 0);
    },
    true,
  );
  // Also preserve the state of expanded, in-place evidence after a reload.
  document.addEventListener(
    "toggle",
    (event) => {
      if (event.target.closest?.("#domainList")) save();
    },
    true,
  );
  const observe = new MutationObserver(() => draw());
  for (const id of [
    "overview",
    "marketDay",
    "eodStatus",
    "notice",
    "overviewAlert",
    "domainList",
    "simFrame",
  ]) {
    const node = $(id);
    if (node)
      observe.observe(node, {
        childList: true,
        subtree: true,
        characterData: true,
      });
  }
  // showOverview republishes the board even when a late individual input
  // doesn't change any domain summary. Observe that write, too. Mutations
  // in the same render are delivered together before the next paint.
  if ($("levels")) observe.observe($("levels"), {
    attributes: true,
    attributeFilter: ["data-close-key"],
  });
  observe.observe(root, {
    attributes: true,
    attributeFilter: ["data-view-mode", "data-theme"],
  });
  observe.observe($("workspace"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  if (
    archive &&
    new URL(location.href).searchParams.get("evidence") === "board" &&
    !clientView()
  )
    history.replaceState(
      null,
      "",
      location.pathname + location.search + "#signals/board/detail",
    );
  if (
    archive &&
    new URL(location.href).searchParams.get("evidence") === "marketBackdrop"
  )
    history.replaceState(
      null,
      "",
      location.pathname + location.search + "#signals/backdrop",
    );
  resume =
    history.state?.place ||
    (location.hash &&
    recalled(archive ? "history" : location.hash.slice(1).split("/")[0])
      .path === location.hash.slice(1)
      ? recalled(archive ? "history" : location.hash.slice(1).split("/")[0])
      : null);
  draw();
})();
