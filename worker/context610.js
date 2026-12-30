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
// NYSE session offsets, never UTC calendar subtraction. As-of for Treasury
// holidays only within the two-session gate, including the publication lag.
function rates610(calendar, source) {
  const t=calendar.length-1;
  function lag(name, offset) {
    for (let age=1;age<=2;age++) {
      const day=calendar[t-offset-age], value=source[name]?.get(day);
      if (day && Number.isFinite(value)) return {day,value};
    }
  }
  const bp=x=>Number((100*x).toFixed(8));
  const change=name=>{
    const end=lag(name,0), base=lag(name,63);
    return end && base && {date:end.day,base:base.day,bps:bp(end.value-base.value)};
  };
  const real=change("DFII10"), breakeven=change("T10YIE");
  const tightening=real && breakeven ?
    observed610(real.bps>15 && breakeven.bps< -10?"Tightening":"Clear",{
      real_bps:real.bps,breakeven_bps:breakeven.bps,real_date:real.date,real_base:real.base,
      breakeven_date:breakeven.date,breakeven_base:breakeven.base
    }) : absent610([!real&&"Real yield",!breakeven&&"Breakeven"].filter(Boolean).join(" and ")+" missing or outside publication window");
  const slope=Array.from({length:5},(_,i)=>lag("DGS10",i)?.value-lag("DFF",i)?.value);
  return {tightening,curve_bps:slope.every(Number.isFinite)?bp(slope.reduce((a,b)=>a+b)/5):null};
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
// Reconstruct episode memory from dated closes, not visits. A missing close
// makes the latch unknown until the next observable high. A failed qualifier
// consumes the first crossing too. Never issue a second signal on a rebound.
function crossing610(rows,day,dispersion,curve_bps) {
  if (rows.at(-1)?.[0]!==day) return absent610("SPY close unavailable");
  let armed=null, latest;
  for(let i=252;i<rows.length;i++){
    const spy=rows[i][2], prev=rows.slice(i-252,i).map(r=>r[2]);
    if (!positive(spy)||!prev.every(positive)) {armed=null;latest=null;continue;}
    const high=Math.max(...prev);
    if(spy>high) armed=true;
    if(armed===null) continue;
    const crossing=armed && 10*spy<=9*high;
    if(crossing) armed=false;
    latest={spy,high,armed,crossing,skipped:crossing && 10*spy<=8*high,curve_bps};
  }
  if(!latest || armed===null) return absent610("No verified reset in SPY history");
  if(!latest.crossing || latest.skipped) return observed610("Idle",latest);
  if(!Number.isFinite(curve_bps)||dispersion.state==="Unavailable")
    return observed610("Unavailable",{...latest,reason:"Missing dispersion or lagged rate spread on crossing"});
  return observed610(dispersion.state==="High Dispersion"&&curve_bps<=0?"Active":"Idle",latest);
}
