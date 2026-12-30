// Display-only. Research can neither unlock a held close nor raise attention.
const independenceView=(()=>{
  const ui=hqParts, b=benchmark7;
  const scenarios=[
    ["One equity shock","At least two of trend, credit, stock volatility and realized volatility show stress. Count the group once.","Fewer than two remain under stress."],
    ["Breadth fades first","Both tests pass, but small companies lag or at most one sector is above trend.","Small companies catch up and more sectors participate, or either test fails."],
    ["Credit weakens first","Credit fails or business loan growth rolls over while the stock trend still holds. Check funding first.","Trend breaks, or credit passes and loan growth recovers."],
    ["Bonds stop cushioning","Volatility is high in both markets and stock and bond correlation reaches +0.15.","Joint stress clears or correlation falls below +0.15."],
    ["Washout without stability","At most one sector is above trend, stocks are below trend and near-term volatility is at least as high as three-month volatility. A bounce can fail.","The curve returns below one, breadth improves or the trend recovers."],
    ["Breadth recovers first","More sectors clear their averages than yesterday while credit still fails. Credit has yet to confirm the rally.","Breadth stops improving or credit passes."],
    ["Signals converge","Effective dimensions fall to 3.65 or fewer. Separate markets may reflect one shock.","The reading moves above 3.65 on matched observations."],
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
          const response=await fetch("/api/independence",{cache:"no-store",signal:hqDeadline(12000)});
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
  function recent(s){
    if(!s||s.replay||s.blocked||sim||!bundle)return null;
    const day=intelligenceClose(bundle),item=day&&latestIntel?.as_of_et===day?latestIntel:null;
    const x=study(item);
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
  function glance(s){
    if(clientView()||s?.replay||sim)return "";
    return ui.linked({title:"Shared evidence",text:"Independence",to:"research/independence"},primary(recent(s),false),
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
    }),ui.soft("Incomplete data takes priority. Credit weakening before trend is the first market pattern to investigate. An unavailable input cannot count as agreement."));
  }
  function ranks(x){
    const m=x?.metrics;
    return ui.section("How many different signals?",ui.soft("Effective dimensions measure how much readings move together. Six is the research goal. It is never a vote count."),
      [["window","Latest 63 matched closes"],["full","Full history"],["calm","Less than 10% below peak"],["drawdown","At least 10% below peak"]].map(([key,name])=>
        ui.row({name,value:pretty(m?.[key]?.effective),basis:"Entropy rank · "+pretty(m?.[key]?.entropy),note:m?m[key].n.toLocaleString("en-US")+" closes":""})),
      ui.fold({name:"How to read the numbers",key:"method",value:" "},ui.points([
        ["Series","Stock trend, credit, stock and bond volatility gaps, realized volatility, the yield curve, industrial leadership and stock versus bond correlation."],
        ["Dates","Use only dates with all eight observations. The running stock price peak starts in July 2007. The latest window needs a complete new close. "+(m?m.full.skipped+" incomplete observations excluded. "+m.gaps+" breaks in the session record.":"")],
        ["Method","Square the sum of the correlation eigenvalues and divide by their sum of squares. Entropy rank uses the exponential of the entropy of their normalized shares."],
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
    const x=recent(s),j=x?.journal;
    return ui.page({view:"independence",title:"Independence",intro:"Which warnings describe the same shock, and which add information?"},
      primary(x),x?ui.columns(ui.section("What the close tells us",evidence(x)),ranks(x)):"",x?matrix(x):"",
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
  return {page,glance};
})();
