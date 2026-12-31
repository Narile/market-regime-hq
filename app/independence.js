// Display-only. Research can neither unlock a held close nor raise attention.
const independenceView=(()=>{
  const ui=hqParts, b=benchmark7;
  const scenarios=[
    ["One equity shock","At least two of trend, credit, stock volatility and realized volatility show stress. Count the group once.","Fewer than two remain under stress."],
    ["Weak participation","Both tests pass, but small companies lag or at most one sector is above the 50-day average.","Small companies catch up and more sectors participate, or either test fails."],
    ["Funding pressure","Credit fails or business loan growth rolls over while the stock trend still holds. Check funding first.","Trend breaks, or credit passes and loan growth recovers."],
    ["Bonds stop cushioning","Volatility is high in both markets and stock and bond correlation reaches +0.15.","Joint stress clears or correlation falls below +0.15."],
    ["Washout without stability","At most one sector is above the 50-day average, stocks are below trend and near-term volatility is at least as high as three-month volatility. A bounce can fail.","The curve returns below one, breadth improves or the trend recovers."],
    ["Breadth improves","More sectors clear their averages than yesterday while credit still fails. Credit has yet to confirm the rally.","Breadth stops improving or credit passes."],
    ["Signals converge","At most 3.65 effective dimensions. Separate markets may reflect one shock.","The reading moves above 3.65 on matched observations."],
    ["Incomplete evidence","A missing input or a failed comparison prevents a complete assessment. Available observations remain dated evidence only.","All required sources pass their checks for the same close."],
  ];
  const pretty=n=>Number.isFinite(n)?n.toFixed(2):"Unavailable";
  const pct=n=>Number.isFinite(n)?(100*n).toFixed(1)+"%":"Unavailable";
  // Load only on request. Discard responses for superseded closes.
  let forReport=null,last7=null,loading7=false;
  function study(item){
    if(!item)return null;
    if(forReport!==item){
      forReport=item;
      last7=null;
      loading7=true;
      void (async()=>{
        let v=null;
        try{
          const response=await fetch(closeURL704("/api/independence"),{cache:"no-store",signal:hqDeadline(12000)});
          if(response.ok)v=await response.json();
        }catch{}
        if(forReport!==item)return;
        last7=v;
        loading7=false;
        window.dispatchEvent(new Event("hq:dimensions"));
      })();
    }
    return last7;
  }
  function historyBasis(s){
    if(!s||s.replay||sim||!bundle||bundle.offline||bundle.suspended||quarantineReason)return null;
    const day=intelligenceClose(bundle);
    if(!day)return null;
    const x=study(latestIntel?.as_of_et===day?latestIntel:bundle);
    if(x?.verified!==false||x.basis!=="Historical basis"||x.metrics?.through!==day||
       x.matchedWindow?.through!==day||x.matchedWindow?.complete!==63||
       x.changes_the_share!==false||x.allocation_authority_pct!==0||x.alert_authority_pct!==0||x.confidence_change!==0)return null;
    return ["full","calm","drawdown","window"].every(k=>Number.isFinite(x.metrics[k]?.effective)&&Number.isFinite(x.metrics[k]?.entropy))?x:null;
  }
  function recent(s){
    if(!s||s.replay||s.blocked||sim||!bundle)return null;
    const day=intelligenceClose(bundle),item=day&&latestIntel?.as_of_et===day?latestIntel:null;
    const x=study(item);
    if(x?.matchedWindow?.revision!=null&&x.matchedWindow.revision!==item?.display_evidence?.revision)return null;
    if(!x||x.metrics?.through!==day||!x.verified||x.changes_the_share!==false||x.allocation_authority_pct!==0||
      x.alert_authority_pct!==0||x.confidence_change!==0||x.matrix?.states?.length!==8||
      !Array.isArray(x.matrix?.missing)||!Array.isArray(x.matrix?.families)||!x.journal)return null;
    if(s.settled&&currentIntelEvidence(day)?.display_inputs?.c06_cnt==null){
      const missing=[...new Set([...x.matrix.missing,"Sector breadth"])];
      return {...x,matrix:{...x.matrix,missing,primary:7,thin:null,bounce:null,
        states:x.matrix.states.map((v,j)=>j===7?true:[1,4,5].includes(j)?null:v),
        families:x.matrix.families.map((v,j)=>j===1?null:v)}};
    }
    return x;
  }
  const gap=()=>{
    if(typeof homeChosen==="function"&&homeChosen()&&!(loading7&&forReport===latestIntel))return ui.soft("No comparison is available for this close.");
    if(loading7&&forReport===latestIntel)return ui.soft("Checking the dated evidence…");
    const a=forReport===latestIntel?last7?.matrix?.missing:null;
    return ui.soft("No matching verified close for this comparison. "+(Array.isArray(a)&&a.length?"Missing or disputed · "+a.map(k=>ui.words(researchLabel(k))).join(", ")+". ":"Check the price, breadth and daily evidence records. ")+"No calm reading is inferred.");
  };
  function primary(x,full=true){
    if(!x)return gap();
    const {matrix:m}=x;
    return ui.row({name:m.primary==null?"No pattern matched":scenarios[m.primary][0],value:m.stress+" of 4",
      basis:ui.day(x.metrics.through)+" close",note:"Equity stress readings"})+
      (full&&m.missing.length?ui.soft("No reading: "+m.missing.map(k=>ui.words(researchLabel(k))).join(", ")+"."):"");
  }
  // Reconstructed closes still show how much the readings overlap. Say so once.
  const basis=(h)=>ui.soft("Rebuilt from past closes through "+ui.day(h.metrics.through)+". The live check has not confirmed it.");
  function glance(s){
    if(clientView()||s?.replay||sim)return "";
    const x=recent(s),h=!x&&historyBasis(s);
    return ui.linked({title:"Shared evidence",text:"Independence",to:"research/independence"},h?ui.row({name:"Eight market readings",value:"Act like "+pretty(h.metrics.window.effective),basis:"Over the last 63 matched closes",to:"research/independence"}):primary(x,false),
      ui.soft("Trend, credit and both stock volatility readings can reflect one shock. They count once here."));
  }
  const two=(flag,yes,no)=>flag===null?"Unavailable":flag?yes:no;
  function evidence(x){
    if(!x)return ui.soft("The comparison is held. The historical tests below remain available.");
    const m=x.matrix, names=["equity stress","participation","lending","joint volatility","hedge pressure"];
    const active=names.filter((_,j)=>m.families[j]);
    return ui.points([
      ["Already in the model",two(m.down,"Trend fails","Trend passes")+". "+two(m.credit,"Credit fails","Credit passes")+"."],
      ["Other evidence",[two(m.thin,"Few sectors participate","More than one sector participates"),two(m.loans,"Loan growth is slowing","No loan rollover"),two(m.hedge,"Bonds move with stocks","No hedge break")].join(". ")+"."],
      ["Where readings disagree",m.states[5]?"Participation improved without credit confirmation.":m.states[2]?"Funding is weaker than the stock trend.":m.states[1]?"Participation is weaker than the primary signals.":m.down!==m.credit&&m.down!=null&&m.credit!=null?"Only one primary signal passes.":m.missing.length?"Some comparisons cannot be made.":"No specified disagreement."],
      ["Stressed groups",active.length?active.length+" observed · "+active.join(", ")+". Some share a cause.":"None detected among available readings."],
      ["Independent confirmations","Unknown. Correlation can identify overlap. It cannot prove incremental forecasting skill."],
      ["Decision authority","Only trend and credit set the monthly target. Research has 0% weight and cannot change alerts or confidence."]]);
  }
  function matrix(x){
    return ui.section("Eight patterns to check",scenarios.map(([name,why,stop],j)=>{
      const hit=x?.matrix.states[j]??(j===7?true:null);
      const n=b.table.find(z=>z.name==="scenario"+j)?.actual.episodes;
      const sample=j===7?"No return estimate for missing evidence.":j===2?"Credit-only replay. A full lending history is unavailable.":n+" separated episodes. "+(n<15?"Too few for a conditional return estimate.":"Event windows can overlap. No independent validation yet.");
      return ui.fold({key:"case-"+j,name,value:two(hit,"Present","Absent"),tone:hit?"watch":"",basis:j===7&&x?.matrix.missing.length?x.matrix.missing.map(k=>ui.words(researchLabel(k))).join(", "):""},
        ui.points([["What it means",why],["What ends it",stop],["Evidence",sample]]));
    }),ui.soft("Incomplete data takes priority. Check for funding pressure while trend holds. Current conditions alone cannot show which changed first. An unavailable input cannot count as agreement."));
  }
  function overlapPairs(list){
    const names={trend:"trend",credit:"credit",breadth:"breadth",vol:"volatility",rates:"rates",liquidity:"liquidity",hedge:"hedging",
      trend_diff:"stock trend",credit_spread:"credit spread",vix_gap:"stock volatility gap",rv20:"realized volatility",
      move_gap:"bond volatility gap",t10y3m:"yield curve",xli_xlu:"industry leadership",spy_ief:"stock and bond correlation"};
    return list?.length?list.map(p=>names[p.a]+" and "+names[p.b]+" "+ui.number(p.rho)).join(" · "):"No complete comparison";
  }
  function pairedView(x) {
    if(x?.pairEvidence?.disabled)return "";
    const report=x?.pairEvidence, archive=report?.archive??b.paired;
    const fmt=d=>ui.day(d,{month:"short",day:"numeric",year:"numeric"});
    const comparable=v=>Number.isFinite(v?.levels?.effective)&&Number.isFinite(v?.changes?.effective);
    const pair=v=>pretty(v.levels.effective)+" / "+pretty(v.changes.effective);
    const evidence=v=>ui.points([["Levels",pretty(v.levels.meanAbs)+" average absolute correlation. "+overlapPairs(v.levels.largest)],
      ["Daily changes",pretty(v.changes.meanAbs)+" average absolute correlation. "+overlapPairs(v.changes.largest)]]);
    const dates=v=>ui.points([["Same end dates",fmt(v.from)+" to "+fmt(v.through)+" · "+v.matched+" pairs over "+v.sessions+" sessions."],
      ["Excluded dates",v.excluded.length?v.excluded.map(fmt).join(", "):"None"]]);
    const latest=report?.latest, archived=archive?.last;
    const fresh=comparable(latest)&&latest.through===x.metrics?.through&&["verified","mixed","historical"].includes(latest.status);
    const basis=fresh?latest.status==="verified"?"Verified closes":latest.status==="historical"?"Historical evidence":
      latest.archived+" historical pairs · "+(63-latest.archived)+" verified pairs":"No matching close";
    const group=(key,title,v)=>ui.fold({key:"paired-"+key,name:title,value:pair(v),
      basis:v.windows.toLocaleString("en-US")+" historical windows",note:"Median dimensions"},evidence(v));
    return ui.section("Levels and daily changes",
      ui.soft("Effective dimensions on the same 63 dates, levels first. Each change needs the prior session. A gap excludes both dates."),
      fresh?ui.fold({key:"paired-current",name:fmt(latest.through),value:pair(latest),basis,note:"Levels / changes"},
        dates(latest),evidence(latest)):ui.soft("Latest comparison unavailable. "+(latest?.reason||"A matched, dated reading is required.")),
      comparable(archived)?ui.fold({key:"paired-history",name:"Historical comparison",value:pair(archived),
        basis:"Archive through "+fmt(archived.through),note:"Levels / changes"},
        dates(archived),evidence(archived),
        ui.soft(archive.windows.toLocaleString("en-US")+" overlapping windows. The split uses the closing price relative to its running high since "+fmt(archive.from)+". Correlations below are medians, ranked by magnitude."),
        group("normal","Less than 10% below the high",archive.normal),
        group("stress","At least 10% below the high",archive.stress),
        ui.soft("In declines, stock trend and the volatility gap moved in opposite directions even in daily changes. Treat them as overlapping evidence. The gap differs from spot volatility. More dimensions alone cannot change the target.")):
        ui.soft("Historical comparison unavailable."));
  }
  function comparison(x){
    const a=b.reference,m=x?.metrics,fmt=d=>ui.day(d,{month:"short",day:"numeric",year:"numeric"});
    const w=x?.matchedWindow, current=w?.status==="verified"||x?.basis==="Historical basis"?m?.window?.effective:null;
    const details=w||(forReport&&forReport===latestIntel?last7?.matchedWindow:null);
    const previous=details?.prior??{through:a.referenceEnd,effective:a.archivedEight};
    const span=w?fmt(w.from)+" to "+fmt(w.through):"";
    const reason=details?.reason||"No matching verified close";
    const position=Number.isFinite(current)&&m.through>=a.referenceEnd?
      a.distribution.filter(v=>v<=Math.round(current*1e5)).length/a.distribution.length:null;
    const study=b.table.find(z=>z.name==="scenario6").actual;
    return ui.section("Two ways to measure overlap",
      ui.row({name:"Seven warnings",value:pretty(a.rank)+" of 7",basis:"Archive to "+fmt(a.through)+", "+a.matched+" of 756 closes",note:"Usually "+pretty(a.median)}),
      ui.row({name:"Eight market readings",value:Number.isFinite(current)?pretty(current)+" of 8":pretty(current),basis:Number.isFinite(current)?span+", 63 closes":reason,
        note:Number.isFinite(current)?"":pretty(previous.effective)+" on "+fmt(previous.through)}),
      ui.soft("The goal of six applies only to the seven warnings. Neither measure changes the target."),
      ui.fold({key:"same-dates",name:"Compare on the same dates",value:String(a.paired),basis:fmt(a.from)+" to "+fmt(a.through)},
        ui.points([["Same closes","Seven warnings scored "+pretty(a.pairedSeven)+" and eight readings scored "+pretty(a.pairedEight)+" on the "+a.paired+" shared dates. These are historical comparisons."],
          ["Seven warnings","Each date records whether trend, credit, breadth, volatility, rates, liquidity and hedging showed stress. At least 719 complete, undisputed dates are required. Each series must vary."],
          ["Coverage","The final window excludes "+(756-a.matched)+" dates with incomplete records. "+a.atSix+" of "+a.windows+" eligible windows reached six. The stress sample starts 10% below the trailing 252-session high."],
          ["Eight readings","These are measured values. Gaps can stretch 63 matched closes beyond 63 sessions. The stress sample uses the running high since July 2007."] ])),
      ui.fold({key:"shared-moves",name:"Which readings move together?",value:" ",basis:"Largest correlations in each window"},
        ui.points([["Seven warnings · "+fmt(a.through),overlapPairs(a.strongest)],
          ["Eight readings"+(Number.isFinite(current)?" · "+fmt(w.through):""),Number.isFinite(current)?overlapPairs(w.largest):reason],
          ["Recent coverage",details?details.complete+" of "+details.required+" matched closes. "+details.excluded+" sessions excluded, including "+details.rejected+" rejected records.":"The current window is unavailable."],
          ["Shared stress","Positive correlations mean readings tend to move together. Negative ones indicate opposite moves. A shared shock can raise correlation while weakening several markets. Treat related warnings as one explanation."] ])),
      ui.fold({key:"convergence-context",name:"How common is convergence?",value:Number.isFinite(position)?pct(position):"Unavailable",basis:"Retrospective percentile · eight readings"},
        ui.points([["Where this falls","Share of archived windows at or below the displayed reading. The "+a.distribution.length.toLocaleString("en-US")+" windows through "+fmt(a.referenceEnd)+" had a median of "+pretty(a.medianEight)+"."],
          ["Historical reference","At or below 3.65 on "+(study.tp+study.fp).toLocaleString("en-US")+" of "+study.total.toLocaleString("en-US")+" benchmark dates, in "+study.episodes+" separated runs. This common pattern describes overlap. It cannot establish an early warning."] ])));
  }
  function ranks(x){
    const m=x?.metrics;
    return ui.section("Eight readings in detail",ui.fold({key:"ranks",name:"Compared with the past",value:m?"Usually "+pretty(m.full?.effective):" ",basis:"Calm markets, declines and the full history"},ui.soft("Higher values mean less overlap. Entropy rank is a separate measure of how widely variation is spread."),
      [["window","Latest 63 matched closes"],["full","Full history"],["calm","Less than 10% below peak"],["drawdown","At least 10% below peak"]].map(([key,name])=>
        ui.row({name,value:pretty(m?.[key]?.effective),basis:"Entropy rank · "+pretty(m?.[key]?.entropy),note:m?m[key].n.toLocaleString("en-US")+" closes":""}))),
      ui.fold({name:"How to read the numbers",key:"method",value:" "},ui.points([
        ["Series","Stock trend, credit, stock and bond volatility gaps, realized volatility, the yield curve, industrial leadership and stock versus bond correlation."],
        ["Dates","Use only dates with all eight observations. The running stock price peak starts in July 2007. The latest window needs a complete new close. "+(m?m.full.skipped+" incomplete observations excluded. "+m.gaps+" breaks in the session record.":"")],
        ["Method","Square the sum of the correlation eigenvalues and divide by their sum of squares. Entropy rank uses the exponential of the entropy of their normalized shares."],
        ["Archive check","A cap of five would clip 262 of 1,442 windows for seven warnings. Six of those 262 ended in a drawdown. Only two of 4,711 eight-reading windows were above five. These overlapping samples cannot measure the benefit of removing a signal."],
        ["Separate reference","The supplied study reports 4.03 overall, 5.19 in calm markets and 3.63 in drawdowns. Its exact panel and calm definition were not supplied. This calculation uses the eight series above."],
        ["Noise check","A synthetic column raised historical dimensions from "+pretty(b.noise.original)+" to "+pretty(b.noise.rank)+" without changing the control forecasts. It earns no credit and is absent from the live panel."]])));}
  const accuracy=r=>pct(r.precision)+" precision · "+pct(r.recall)+" recall";
  function benchmark(){
    return ui.section("Can a warning beat realized volatility?",
      ui.soft("Historical test from 2013 through 2026. A loss is a close at least 5% below the observation price in the next 21 sessions. Precision measures how often warnings were right. Recall measures how many loss windows were identified."),
      ui.fold({name:"How the comparison works",key:"audit-method",value:" "},ui.list([
        "Rank 20-session volatility against all prior prints, with at least 252 observations. The fixed warning starts at the 80th percentile.",
        "Each outer year also faces a control chosen on earlier years. Only outcomes already known at the start of the year enter selection between the 80th and 90th percentiles.",
        "Both precision and recall must rise against both controls on matched dates. A 21-session separation groups repeated warnings. Fewer than 15 groups is insufficient.",
        "These are exploratory comparisons. The same loss may affect many dates. No multiple-testing or independent review clearance has been granted."])),
      b.table.filter(r=>r.name!=="20-day control").map(r=>{
        const x=r.actual,id=r.name.startsWith("scenario")?Number(r.name.slice(8)):null;
        const name=id===null?r.name:scenarios[id][0]+(id===2?" · Credit only":"");
        return ui.fold({name,key:"study-"+r.name,value:" ",basis:x.episodes+" episodes",note:x.episodes<15?"Limited sample":r.both?"Both higher in replay":"No clear gain"},
          ui.points([["Warning",accuracy(x)],["Fixed control",accuracy(r.base)],["Yearly control",accuracy(r.tuned)],
            ["Matched sample",x.total+" dates · "+x.events+" loss windows · "+x.fp+" false alarms."]]));
      }),ui.soft("Unavailable histories, including private issuance and a complete capital cycle, are excluded. No warning earns decision authority."));
  }
  function page(s){
    const x=recent(s),h=!x&&historyBasis(s),j=x?.journal||h?.journal;
    return ui.page({view:"independence",title:"Independence",intro:"Which warnings describe the same shock, and which add information?"},
      h?ui.big({value:pretty(h.metrics.window.effective)+" of 8",text:"The eight market readings are moving like "+pretty(h.metrics.window.effective)+" separate ones. The lower the number, the more they repeat each other."})+basis(h):primary(x),comparison(x||h),pairedView(x||h),h?ranks(h):"",x?ui.columns(ui.section("What the close tells us",evidence(x)),ranks(x)):"",x?matrix(x):"",
      ui.section("Stress and recovery",ui.fold({name:"Stress tests",key:"stress-comparisons",basis:"Compare each warning on the same dates",value:" "},benchmark()),
        ui.fold({name:"Recovery checks",key:"recovery",value:" "},ui.soft("From a drawdown of at least 10%, how often was the index higher 21 sessions later? Each check uses only what was known at the close, without a future low."),
          b.recovery.map((r,i)=>ui.row({name:["Sector participation rises","Trend returns","Credit returns"][i],value:r.n<15?"Limited sample":r.higher+" of "+r.n,basis:r.n+" observations"})),
          ui.soft("Overlapping observations are not independent cycles. These counts do not measure the cost of delaying re-entry."))),
      ui.section("Research record",ui.fold({name:"Sources and decisions",key:"register",value:"34",basis:"Purpose, overlap and what removal could hide"},lineage7.register()),
        ui.fold({name:"Prospective evidence",key:"journal",value:" ",basis:j?.status||"Journal unavailable"},
          j?ui.facts([["Accepted closes",j.accepted],["Missing closes",j.gaps],["Separate bear markets",j.bears]]):"",
          ui.soft("Only original records from 2027 count. Ten years and two declines of at least 20%, separated by a recovery to the high, are required. Replays cannot qualify. The independent reviewer is unassigned."))),
      ui.more(ui.link("Market attention","signals/attention"),ui.link("Threshold Radar","signals/thresholds")));
  }
  return {page,glance,summary(s){
    const x=recent(s);
    if(!x){
      const h=historyBasis(s);
      return h?"Eight readings act like "+pretty(h.metrics.window.effective):loading7?"Checking":"Awaiting evidence";
    }
    return x.matchedWindow?.status==="verified"&&Number.isFinite(x.metrics?.window?.effective)
      ? "Eight readings act like "+pretty(x.metrics.window.effective) : x.matrix.stress+" of 4 warning groups stressed";
  }};
})();

// One sealed observation per date, independent of the number of models.
function macroCoverageView(v) {
  if(v?.disabled)return "";
  const ui=hqParts;
  if(!v||v.changes_the_share!==false||v.allocation_authority_pct!==0||
    v.alert_authority_pct!==0||v.confidence_change!==0||!Array.isArray(v.eligible)||
    v.denominator!==v.eligible.length||v.eligible.filter(t=>t.reason==="MACRO_ONLY").length!==v.blocked)
    return ui.soft("Macro coverage unavailable. No missing forecast count can be inferred.");
  const date=d=>ui.day(d,{month:"short",day:"numeric",year:"numeric"});
  const missing=x=>x.series==="DGS10"?"10-year Treasury history missing or stale":
    x.reason==="STALE_VINTAGE"?"Term premium too old":"Term premium unavailable by cutoff";
  return ui.section("Missing context",
    ui.fold({key:"ew-macro",name:"Blocked by macro data alone",
      value:v.denominator?v.blocked+" of "+v.denominator:"No eligible dates",
      basis:date(v.from)+" to "+date(v.through),note:"18% decline · 126 sessions"},
      ui.soft("Both forecast models omit these macro inputs. This count checks the other requirements without changing the publication gate."),
      ui.soft(v.first_crossings+" first crossings recorded. "+v.excluded.length+" excluded by other checks. Each date counts once."),
      v.eligible.length?ui.list(v.eligible.map(t=>date(t.day)+" · "+t.exposure+"% equity · "+
        (t.missing.length?t.missing.map(missing).join(", "):"Issued"))):""));
}
