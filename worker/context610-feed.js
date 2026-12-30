// Two adjacent, complete adjusted observations per ETF. Reuse is only
// permitted with the verified matching original and its observation time.
function verifiedDaily610(check,prior,saved) {
  if(check?.state!=="verified" || check.yahoo_provenance_unknown || check.quarantine ||
    check.divergent?.length || check.pending?.length || check.missing?.length) return null;
  const day=check.day;
  return dispersionDay610(sectorSymbols.map(symbol=>{
    const tests=check.checks?.filter(c=>c.symbol===symbol);
    if (tests?.length!==1 || tests[0].yahooDate!==day || tests[0].tiingoDate!==day ||
        tests[0].status!==200 || tests[0].divergent || tests[0].pending?.length)return null;
    const reuse=check.yahoo_reuse;
    if (reuse?.symbols.includes(symbol)) {
      const pair=saved?.bars?.[symbol];
      return saved?.at===reuse.observed_at && pair?.length===2 && pair[0]?.bar_at?.startsWith(prior+"T") &&
        pair[1]?.bar_at?.startsWith(day+"T") ? pair.map(b=>b.adj) : null;
    }
    const prints=check.yahoo_observations?.[symbol] || [];
    const current=prints.filter(x=>x.day===day && x.status==="complete");
    const prev=prints.filter(x=>x.day===prior && x.status==="complete" && x.request===current[0]?.request);
    if(current.length!==1||prev.length!==1)return null;
    if(check.checked_at && [...prev,...current].some(p=>p.symbol!==symbol||p.provider!=="Yahoo Finance"||
       p.observed_at!==check.checked_at||p.bar_at?.slice(0,10)!==p.day||instant(p.bar_at)>instant(check.checked_at)))return null;
    return [prev[0].adj,current[0].adj];
  }));
}
function sectorWindow610(calendar,samples,lag){
  const value=contextRules.sectorReading(calendar,samples,lag);
  if(value.bit==null)return absent610("Requires nine adjacent adjusted return pairs for 273 sessions");
  return observed610(value.bit?"High Dispersion":"Clear",{day:value.day,disp21:value.mean21,disp_p90:value.p90,
    daily:samples.find(x=>x.day===value.day).value,source:"Yahoo Finance adjusted closes · nine sector ETFs"});
}
function unavailable610(day,reason){
  return {day,allocation_authority_pct:0,changes_the_share:false,joint:absent610(reason),tightening:absent610(reason),
    dispersion:absent610(reason),escalation:absent610(reason),gold_pct:null};
}
async function marketContext610(env,now){
  const day=sectorDay(now);
  try{return await context81.read(env,day,now);}
  catch{return unavailable610(day,"Dated context evidence unavailable");}
}
