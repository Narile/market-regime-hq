// Observations only. No portfolio, forecast, attention or journal writes.
const observed610 = (state, fields = {}) => ({ ...fields, state, allocation_authority_pct: 0 });
const absent610 = (reason) => observed610("Unavailable", {reason});
function percentile610(values, count, q) {
  if (values.length !== count || !values.every(Number.isFinite)) return null;
  const sorted = [...values].sort((a,b) => a-b), x = (count-1)*q, lo = Math.floor(x);
  return sorted[lo] + (x-lo)*(sorted[Math.ceil(x)]-sorted[lo]);
}
function joint610(rows, day) {
  const end = rows.at(-1);
  if (end?.[0] !== day || !positive(end[1]) || !positive(end[2]))
    return absent610("Awaiting same-session VIX and MOVE closes");
  // Each market has its own sessions. Do not duplicate MOVE on bond holidays.
  const p80 = i => percentile610(rows.slice(0,-1).map(r=>r[i]).filter(positive).slice(-756),756,0.8);
  const move_p80=p80(1), vix_p80=p80(2), [, move,vix]=end;
  if (!positive(move_p80) || !positive(vix_p80)) return absent610("Requires 756 prior observations per index");
  return observed610(vix>vix_p80 && move>move_p80 ? "Stress":"Clear",{vix,move,vix_p80,move_p80});
}
// Calendar, series permission and vintage checks precede exact decimal comparisons.
function rates610(calendar,rows,cutoff) {
  return contextRules.rates({sessions:calendar,rows,cutoff});
}
function dispersionDay610(pairs) {
  if(pairs.length!==9 || pairs.some(p=>p?.length!==2 || !p.every(positive))) return null;
  const r=pairs.map(([a,b])=>b/a-1), mean=r.reduce((a,b)=>a+b)/9;
  return Math.sqrt(r.reduce((s,x)=>s+(x-mean)**2,0)/8);
}
function dispersion610(daily) {
  if(daily.length!==273 || !daily.every(n=>Number.isFinite(n)&&n>=0))
    return absent610("Requires nine adjusted returns on each of 273 sessions");
  const means=Array.from({length:253},(_,i)=>daily.slice(i,i+21).reduce((a,b)=>a+b)/21);
  const disp21=means.pop(), disp_p90=percentile610(means,252,0.90);
  return observed610(disp21>disp_p90?"High Dispersion":"Clear",{daily:daily.at(-1),disp21,disp_p90});
}
// This adapter consumes accepted raw prices only. The exchange calendar is
// independent of the supplied observations. A hole invalidates the path.
function crossing610(rows,day,prior,curve,calendar) {
  const flag=prior?.state==="High Dispersion"?true:prior?.state==="Clear"?false:null;
  const flat=Number.isFinite(curve?.bps)?curve.bps<=0:null;
  const path=rows.map(([date,,px,ok=true])=>({
    day:date,symbol:"SPY",basis:"raw",accepted:ok===true,close:contextRules.acceptedPrice(px),
    jHigh:flag,kFlatOrInverted:flat
  }));
  const result=contextRules.spyEpisode({sessions:calendar,rows:path,asOf:day});
  if(["unavailable","unanchored"].includes(result.result))
    return observed610("Unavailable",{...result,reason:"Incomplete verified SPY path",crossing:false});
  const crossing=result.spentOn===day,skipped=result.result==="skipped_20";
  return observed610(result.result==="flagged"?"Active":result.result==="abstained"?"Unavailable":"Idle",{
    ...result,spy:Number(path.at(-1).close),high:Number(result.anchorClose),
    armed:!result.spentOn,crossing,skipped,curve_bps:curve?.bps??null,
    prior_dispersion:prior,curve_dates:curve?.days??[],curve_as_of:curve?.asOf??null,
    ...(result.result==="abstained"?{reason:"Missing prior sector dispersion or matched rates"}:{})
  });
}
