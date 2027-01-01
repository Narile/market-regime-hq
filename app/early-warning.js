// Quant research only. This reader has no reference to the allocation,
// simulator, warning, notification or verification writers.
const earlyWarningView=(()=>{
  const ui=hqParts;
  const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+"%":"Not estimated";
  const num=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):"Unavailable";
  const reasons={SD2_DISABLED:"Verification only",VERIFICATION_FAILED:"Source verification failed",STALE_INPUT:"Late or missing input",INSUFFICIENT_HISTORY:"Incomplete price history",INSUFFICIENT_SAMPLE:"No eligible sample"};
  let loaded,loading,request;
  function refresh(key){
    request=key;
    loading=true;
    loaded=null;
    fetch("/api/research/early-warning",{cache:"no-store",signal:hqDeadline(12000)})
      .then(async r=>{
        if(r.ok)return r.json();
        if(r.status===503){
          const failure=await r.json();
          if(request===key&&failure.status==="UNVERIFIED")loaded={fault:failure.fault||"STORE_UNAVAILABLE"};
        }
        return null;
      }).then(x=>{
        if(request!==key||x?.schema_version!=="hq-ew-v1.0.0"||x.allocation_authority_pct!==0||
          x.changes_the_share!==false||x.engine_contract?.overlay_live_weight!==0)return;
        if(x.telemetry&&x.telemetry.record_meta?.as_of_close_date!==x.day)return;
        loaded=x;
      }).catch(()=>{}).finally(()=>{
        if(request===key){loading=false;window.dispatchEvent(new Event("hq:warning-study"));}
      });
  }
  const studyName=id=>id==="sd-1"?"First study":id==="sd-2"?"Second study":"Escalation";
  const readable=r=>({
    NO_CONTIGUOUS_ANCHOR:"Missing price anchor",NO_MATCHED_VIX:"Volatility check failed",
    NO_ELIGIBLE_TARGET:"No eligible target",ALREADY_BREACHED:"Loss level already reached",
    NO_MATURE_FIT:"No mature fit",INVALID_FIT:"Fit unavailable",CAPTURE_FAILED:"Record incomplete",
    PRICE_OR_BENCHMARK_CONFLICT:"Price or benchmark conflict",DUAL_READER_DISABLED:"Research proof paused",
    DUAL_RESEARCH_DELTA:"Research tolerance exceeded",DUAL_EXACT_SPY:"Index prices disagree"
  })[r]||reasons[r]||(r?.startsWith("MISSING_")?"Missing model inputs":
    r?.startsWith("HOLDING_")?"Holding unverified":r?"Close evidence incomplete":"");
  const faultText=key=>({
    RETRY_CONFLICT:"Conflicting receipts after retry",MISSING_VERIFICATION:"Missing verification",
    RECEIPT_MISMATCH:"Receipt mismatch",CORRUPT_RECORD:"Record failed validation",
    LATE_WRITE:"Outside the recording window",MISSING_RECORD:"Missing record",
    WRITE_FAILED:"Write failed",STORE_UNAVAILABLE:"Ledger unavailable"
  })[key]||"Check unavailable";
  function studyRows(x){
    const coverage=x?.coverage;
    const known=n=>n==null?"Unknown":String(n);
    const flag=b=>b===true?"Yes":b===false?"No":"Unknown";
    if(!coverage)return (x?.records||[]).map(r=>ui.row({name:studyName(r.model_id),
      value:r.status==="FORECAST"?"Recorded":"Abstained",basis:reasons[r.abstention_reason]||"Post-close",
      note:r.verification_passed?"Volatility checked":"Verification failed"}));
    return coverage.totals.map((summary,i)=>{
      const id=summary.model_id,r=coverage.latest.find(a=>a.model_id===id);
      if(!r&&!summary.observations)return "";
      const shadow=r?.mode==="SHADOW_VERIFY";
      const roll=summary.checks;
      const detail=r?[
        ui.facts([["Spot VIX matched",flag(r.matched_vix)],["Macro inputs",flag(r.macro_coverage)],
          ["Receipt stored",flag(r.durable_receipt)],["Read back",flag(r.readback)],
          ["Close proof",flag(r.governing_close_proof)],["Holding proof",flag(r.holding_proof)],
          ["Price available",flag(r.price_available)],["Price anchor",r.anchor_date?ui.day(r.anchor_date):flag(r.usable_anchor)],
          ["Eligible",flag(r.eligible)],["Issued",known(r.issued)],["Shadow only",known(r.shadow_calculated)]]),
        r.shadow_price_carried_from?ui.soft("Price continuity verified from "+ui.day(r.shadow_price_carried_from)+"."):"",
        Object.keys(r.reason_counts).length?ui.list(Object.entries(r.reason_counts).map(([reason,count])=>readable(reason)+" · "+count)):"",
      ]:[];
      const totals=Object.entries(summary.reasons).map(([reason,count])=>readable(reason)+" · "+count);
      return ui.fold({key:"ew-proof-"+i,name:studyName(id),
        value:r&&r.usable!=null?r.usable+" of "+r.possible+" usable":"Unknown",
        basis:r?readable(r.reason)||"Eligible close":"No record for this close",
        note:r?shadow?"Shadow only":known(r.issued)+" issued":""},
        ...detail,
        ui.soft(ui.day(coverage.from)+" to "+ui.day(coverage.through)+" · "+summary.observations+" records"),
        ui.facts([["Issued",known(summary.issued)],["Shadow only",known(summary.shadow_calculated)],
          ["Matched volatility",known(roll.matched_vix.pass)],["Macro complete",known(roll.macro_coverage.pass)],
          ["Close proof failed",known(roll.governing_close_proof.fail)],["Holding proof failed",known(roll.holding_proof.fail)],
          ["Anchors available",known(roll.usable_anchor.pass)],["Eligible closes",known(roll.eligible.pass)]]),
        totals.length?ui.list(totals):"");
    });
  }
  const modelNames={benchmark:"Simple benchmark",candidate:"Candidate",smoothed_rate:"Smoothed base rate",trend_distance:"Trend distance",continuous:"Three continuous inputs"};
  const horizons=["18% in 126","17% in 126","20% in 126","15% in 63","20% in 252"];
  const comparisonReasons={NO_PRICE_ANCHOR:"No verified price anchor",NO_TRIGGER:"No first crossing",DIRECT_JUMP_10:"Already down 10% at crossing",
    TOO_FEW_MATURE:"Too few mature episodes",ONE_CLASS:"One outcome class",OUTSIDE_STRATUM:"Outside study exposure",
    STALE_OR_DELAYED_INPUT:"Late or missing inputs",BEFORE_REGISTRATION:"Before registration",VERIFICATION_FAILED:"Source check failed"};
  function conflicts(x){
    if(x?.order===false)return "Order check paused.";
    const reviews=Object.values(x?.order_review||{});
    if(!reviews.length)return "Order check unavailable.";
    const n=reviews.reduce((s,r)=>s+r.count,0),checks=reviews.reduce((s,r)=>s+r.checked.length,0);
    return !checks?"No comparable probabilities.":n?n+" ordering "+(n===1?"conflict":"conflicts")+" in the original estimates. See Forecast comparison.":"No conflicts in "+checks+" available comparisons.";
  }
  function comparison(x){
    if(!x)return "";
    const obs=x.observation;
    const label={AWAITING_OBSERVATION:"Awaiting observation",AWAITING_REGISTRATION:"Awaiting registration",
      SOURCE_WITHHELD:"Source withheld",ISSUED:"Issued",ABSTAINED:"Abstained",DISABLED:"Collection paused"}[x.status]||"Unavailable";
    const primary=x.evaluation?.raw?.[0];
    const current=Object.entries(x.order_review||{}).filter(([,r])=>r.raw.some(Number.isFinite)).map(([m,r])=>
      ui.fold({key:"ew-order-"+m,name:modelNames[m],value:r.count?r.count+(r.count===1?" conflict":" conflicts"):"Both estimates",
        basis:r.checked.length+" comparisons",note:r.count?"Order conflict":"Checked"},
        ui.list(horizons.map((h,k)=>h+" · "+pct(r.raw[k])+" original · "+pct(r.constrained[k])+" constrained")),
        r.count?ui.list(r.violations.map(v=>v.replace(/(\d+)\/(\d+)/g,"$1% in $2 sessions").replace(" < "," below "))):""));
    const scores=(a,label)=>!a?"":ui.fold({key:"ew-summary-"+label,name:label+" scores",value:a.tested+" matched",
      basis:a.unique_events+" events · "+a.groups+" groups",note:a.pending+" pending"},
      !a.tested?ui.soft("No matched mature outcomes yet."):Object.entries(a.scores).map(([m,s])=>
        ui.row({name:modelNames[m],value:"Brier "+num(s.brier,4),basis:"Predicted "+pct(s.predicted)+" · observed "+pct(s.observed),
          note:"Log loss "+num(s.logLoss,4)})));
    return ui.section("Forecast comparison",ui.soft(conflicts(x)),
      ui.fold({key:"ew-controls",name:"Five models",value:label,basis:"Full and half exposure stay separate",
        note:obs?.issued?obs.share+"% sample":comparisonReasons[obs?.abstentions[0]]||"Research only"},
        ui.soft("A lower error on the same completed episodes favors a model. Overlapping windows share evidence. No model changes the target."),
        current,current.length?ui.soft("Each pair shows the original probability and a separate estimate adjusted to respect the order of the loss thresholds and horizons."): "",
        obs?.issued&&x.order===false&&obs.raw?ui.list(Object.entries(obs.raw).map(([m,p])=>modelNames[m]+" · "+pct(p[0]))):"",
        ui.soft("Primary comparison · 18% loss within 126 sessions at full exposure."),
        primary?scores(primary,"Original"):ui.soft("No full-exposure comparison available yet."),
        scores(x.evaluation?.constrained?.[0],"Constrained"),
        primary?.support==="INSUFFICIENT_SUPPORT"?ui.soft("Too few independent outcomes to judge a winner."):""));
  }
  // Say what the study found first. Show only readings that exist, and keep the
  // method and the record keeping one tap away.
  function render(x,close){
    const t=x?.telemetry,a=t?.channel_1_escalation_prob,m=t?.record_meta,c=t?.context_state;
    const shown=m?.status==="FORECAST"&&m.verification_passed===true;
    const fast=t?.channel_2_two_speed?.fast_shock_cluster,slow=t?.channel_2_two_speed?.slow_erosion_context;
    const rho=c?.stocks_bonds_corr_63d,known=Number.isFinite(rho?.value),day=x?.day?ui.day(x.day):close;
    const tier=shown&&a.confidence_tier!=="LOW_POWER_EXPLORATORY"?"Exploratory":"Low power, exploratory";
    const withheld=x?.issues?.find(r=>r.model_id==="ew_bench_lights_sma200_vix"&&r.as_of_close_date===x.day);
    const why=x?.fault?faultText(x.fault)+". Estimates are withheld.":withheld?"Escalation estimate withheld for the "+day+" close. "+faultText(withheld.status)+".":!x?(loading?"Reading the study…":"The study can’t be read right now."):!m?(x.status==="GAP_PRESERVED"?"The study has no record for the "+day+" close.":"The study runs after the close.")
      :m.abstention_reason==="INSUFFICIENT_SAMPLE"&&!c.first_crossing?"Stocks have not just fallen 5% from their high, so there is nothing to estimate at the "+day+" close."
      :(reasons[m.abstention_reason]||"No estimate")+" at the "+day+" close.";
    const answer=ui.big(shown?{value:pct(a.candidate_prob),text:"The chance this 5% drop reaches 18% within 126 sessions. The 95% range is "+pct(a.ci_95[0])+" to "+pct(a.ci_95[1])+". "+tier+"."}
      :{value:!x&&loading?"Checking":"No estimate",text:why});
    const past=ui.section("What history shows",
      ui.row({name:"Since 2007",value:"22.7%",basis:"Historical rate of an 18% decline",note:"Study reference"}),
      ui.row({name:"Since 1956",value:"12.9%",basis:"The longer record",note:"Study reference"}),
      ui.row({name:"Past warnings",value:"4 of 14",basis:"Went on to fall 18%",note:"10 did not"}));
    const light=(k)=>k==="GREEN"?"Passing":"Not passing",inverted=(k)=>slow?.curve_12m_inv?.[k]?.inverted;
    const readings=[
      Number.isFinite(fast?.percentile)&&ui.row({name:"Fast shock",value:fast.percentile+" of 100",basis:"Volatility against its own history",note:"One reading"}),
      Number.isFinite(fast?.vix_spot)&&ui.row({name:"VIX",value:num(fast.vix_spot),basis:Number.isFinite(fast.vix_vix3m)?num(fast.vix_vix3m)+" of 3-month VIX":"",note:Number.isFinite(fast.rv20)?"20-day volatility "+num(fast.rv20)+"%":""}),
      c?.trend_light&&c.credit_light&&ui.row({name:"Slow erosion",value:c.trend_light===c.credit_light?light(c.trend_light):"Mixed",basis:"Trend "+light(c.trend_light).toLowerCase()+", credit "+light(c.credit_light).toLowerCase()}),
      typeof inverted("T10Y3M")==="boolean"&&ui.row({name:"Yield curve inverted in the past year",value:inverted("T10Y3M")||inverted("T10Y2Y")?"Yes":"No",basis:"3-month "+(inverted("T10Y3M")?"yes":"no")+", 2-year "+(inverted("T10Y2Y")===true?"yes":inverted("T10Y2Y")===false?"no":"unknown")}),
      typeof macroCoverageView==="function"&&macroCoverageView(x?.macroCoverage),
      known&&ui.row({name:"Treasury cushion",value:rho.value>=.15?"Reduced":"In place",basis:"Stocks and long bonds "+ui.number(rho.value),note:"Reduced at +0.15"}),
    ].filter(Boolean);
    const now=ui.section("At the "+day+" close",readings.length?readings:ui.soft("Volatility, credit and Treasury readings appear here with the next record."));
    const details=ui.section("Behind the study",
      ui.fold({key:"ew-method",name:"How it works",value:" ",basis:"What counts, and how sure it can be"},
        shown?ui.facts([["Simple benchmark",pct(a.benchmark_prob_lights_sma200_vix)],["Separate past episodes",String(a.n_effective_positive_episodes)]]):"",
        ui.list(["Fast shock is a single reading. Rounded mean of three historical ranks on a 0–100 scale.","Loss is measured from the active 252-session high. A tied or higher high resets the episode. Only the first close down 5% and still short of 10% qualifies.",
          "Full and half equity samples stay separate. The candidate replaces spot volatility with the credit spread. It has no demonstrated advantage.",
          "The interval comes from resampling overlapping episode groups. Fewer than five positive groups or an interval wider than 35 percentage points means low power."])),
      x&&ui.fold({key:"ew-record",name:"Record keeping",value:x.consecutive==null?"Unknown":x.consecutive+" of 10",basis:"Clean sessions in a row before the second study can run"},
        ui.row({name:"Verification progress",value:x.consecutive==null?"Unknown":x.consecutive+" / 10",basis:"Second study · consecutive clean sessions",note:"Separate from forecasts"}),
        x.issues?.length?ui.list(x.issues.map(r=>studyName(r.model_id)+" · "+ui.day(r.as_of_close_date)+" · "+faultText(r.status)+". Estimates withheld.")):"",
        studyRows(x),
        x.original?.reason==="LOCK_OR_VENDOR_DISAGREEMENT"?ui.soft("Dec 29. The first study abstained after a source disagreement. The original entry is preserved."):"",
        x.gaps?.length?[ui.soft("Days with no record, kept as gaps"),ui.list(x.gaps.map(g=>ui.day(g.as_of_close_date)+", "+studyName(g.model_id).toLowerCase()))]:""));
    return ui.page({view:"warning-study",title:"Early warning",intro:"A study of when a small drop becomes a big one. It never changes the target or sends an alert."},
      answer,ui.columns(past,now),comparison(x?.comparison),details,ui.more(ui.link("Independence","research/independence")));
  }
  function page(s){
    const key=s.day+"|"+(s.as_of||"");
    if(request!==key)refresh(key);
    return render(loaded,ui.day(s.day));
  }
  return {page,render};
})();
