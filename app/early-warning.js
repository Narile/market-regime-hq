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
      .then(r=>r.ok?r.json():null).then(x=>{
        if(request!==key||x?.schema_version!=="hq-ew-v1.0.0"||x.allocation_authority_pct!==0||
          x.changes_the_share!==false||x.engine_contract?.overlay_live_weight!==0)return;
        if(x.telemetry&&x.telemetry.record_meta?.as_of_close_date!==x.day)return;
        loaded=x;
      }).catch(()=>{}).finally(()=>{
        if(request===key){loading=false;window.dispatchEvent(new Event("hq:warning-study"));}
      });
  }
  function render(x){
    const t=x?.telemetry,a=t?.channel_1_escalation_prob,m=t?.record_meta,c=t?.context_state;
    const shown=m?.status==="FORECAST"&&m.verification_passed===true;
    const fast=t?.channel_2_two_speed?.fast_shock_cluster,slow=t?.channel_2_two_speed?.slow_erosion_context;
    const rho=c?.stocks_bonds_corr_63d,known=Number.isFinite(rho?.value);
    const tier=shown&&a.confidence_tier!=="LOW_POWER_EXPLORATORY"?"Exploratory":"Low power · exploratory";
    const gap=x?.status==="GAP_PRESERVED";
    const label=!x?(loading?"Reading the ledger…":"Ledger unavailable"):!m?(gap?"No timely record":"Awaiting the post-close run"):
      shown?c.scheduled_equity_pct+"% equity sample":m.abstention_reason==="INSUFFICIENT_SAMPLE"&&!c.first_crossing?
      "No qualifying first crossing":reasons[m.abstention_reason]||"No estimate";
    const note=shown?"95% interval "+pct(a.ci_95[0])+" to "+pct(a.ci_95[1]):"No interval";
    const reference=ui.section("18% decline within 126 sessions",
      ui.row({name:"Historical base rates",value:"22.7% · 12.9%",basis:"2007–2026 · 1956–2026",note:"Study references"}),
      ui.row({name:"Simple benchmark",value:shown?pct(a.benchmark_prob_lights_sma200_vix):"Not estimated",basis:"Two signals, trend gap, spot VIX and drawdown"}),
      ui.row({name:"Candidate",value:shown?pct(a.candidate_prob):"Not estimated",basis:note,note:tier}),
      ui.row({name:"Effective positive episodes",value:[50,100].includes(c?.scheduled_equity_pct)?String(a.n_effective_positive_episodes):"No sample",basis:"Overlapping windows count once"}),
      ui.soft("Historical warning budget · 4 of 14 escalated to −18%. The other 10 did not. These counts describe the reference study."),
      ui.fold({key:"ew-method",name:"How to read this",value:"First 5% decline"},
        ui.list(["Loss is measured from the active 252-session high. A tied or higher high resets the episode. Only the first close down 5% and still short of 10% qualifies.",
          "Full and half equity samples stay separate. The candidate replaces spot volatility with the credit spread. It has no demonstrated advantage.",
          "The interval comes from resampling overlapping episode groups. Fewer than five positive groups or an interval wider than 35 percentage points means low power."])));
    const speed=ui.section("Two speeds",
      ui.row({name:"Fast shock",value:Number.isFinite(fast?.percentile)?fast.percentile+" / 100":"Unavailable",basis:"One combined volatility reading",note:"Historical rank"}),
      ui.facts([["Spot VIX",num(fast?.vix_spot)],["20-day volatility",Number.isFinite(fast?.rv20)?num(fast.rv20)+"%":"Unavailable"],["VIX / 3-month VIX",num(fast?.vix_vix3m)]]),
      ui.row({name:"Slow erosion",value:c?.trend_light&&c.credit_light?[c.trend_light,c.credit_light].map(k=>k==="GREEN"?"Pass":"Fail").join(" · "):"Unavailable",basis:"Trend · Credit",note:"Close inputs"}),
      ui.soft("Prior-year curve inversion · "+["T10Y3M","T10Y2Y"].map((k,i)=>{
        const v=slow?.curve_12m_inv?.[k]?.inverted;
        return (i?"2-year":"3-month")+" "+(v===true?"yes":v===false?"no":"unknown");
      }).join(" · ")+". Context only."));
    const hedge=ui.section("Treasury cushion",ui.row({name:"Stocks and long bonds",value:known?ui.number(rho.value):"Unavailable",basis:"SPY and TLT · 63 daily returns",note:!known?"Unknown":rho.value>=.15?"Reduced cushion":"Below +0.15"}),
      ui.soft("A correlation of +0.15 or more flags a reduced cushion. It stays outside the probability model."));
    const journal=ui.section("Daily checks",ui.row({name:"Second study",value:(x?.consecutive??"—")+" / 10",basis:"Consecutive clean sessions",note:"Verification gate"}),
      (x?.records||[]).map((r,j)=>ui.row({name:r.model_id==="sd-1"?"First study":r.model_id==="sd-2"?"Second study":"Escalation",value:r.status==="FORECAST"?"Recorded":"Abstained",basis:reasons[r.abstention_reason]||"Post-close",note:r.verification_passed?"Read back":"Verification failed"})),
      x?.original?.reason==="LOCK_OR_VENDOR_DISAGREEMENT"?ui.soft("Dec 29 · The first study abstained after a source disagreement. The original entry is preserved."):"",
      x?.gaps?.length?ui.fold({key:"ew-gaps",name:"Preserved gaps",value:String(x.gaps.length)},ui.list(x.gaps.map(g=>ui.day(g.as_of_close_date)+" · "+(g.model_id==="sd-1"?"First study":g.model_id==="sd-2"?"Second study":"Escalation")))):"");
    return ui.page({view:"warning-study",title:"Early warning",intro:"Shadow ledger · 0% model weight. No alerts or changes to the target."},
      ui.soft((x?.day?ui.day(x.day)+" close · ":"")+label),ui.columns(reference,speed+hedge),journal,ui.more(ui.link("Independence","research/independence")));
  }
  function page(s){
    const key=s.day+"|"+(s.as_of||"");
    if(request!==key)refresh(key);
    return render(loaded);
  }
  return {page,render};
})();
