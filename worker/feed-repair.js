// The dated review is a *display reconstruction*, never a changed journal,
// training row, alert, vintage or first-print record. Fail closed on any
// revision or mismatched source. Do not carry the values into a later close.
function reviewed701(row,revision,now){
  const f=typeof repairSeed701==="undefined"?null:repairSeed701;
  if(!f||row?.day!==f.day||revision!==f.revision||row.prints?.spy!==f.spy||
    !(instant(f.received)<=now)||f.allocation_authority_pct!==0)return row;
  const r=structuredClone(row),s=r.inputs;
  if(s.iwm_status==="unavailable"&&s.iwm_spy==null&&positive(f.iwm_close)&&positive(f.iwm_crosscheck)&&
       Math.abs(percentChange(f.iwm_close,f.iwm_crosscheck))<=.25 && Number.isFinite(f.iwm_spy)){
    s.iwm_spy=f.iwm_spy;
    s.iwm_status="verified";
  }
  if(s.ief_worst_day==null&&Number.isFinite(s.ief_worst)&&Math.abs(s.ief_worst-f.ief_mean)<1e-7){
    s.ief_worst_day=f.ief_single_worst_day;
    s.ief_worst_date=f.ief_worst_date;
  }
  r.context67??={};
  r.context67.gold??=f.gold;
  if(r.macro&&!r.macro[3][1]){
    const input=macroSample(dates,indexByDay.get(r.day),{THREEFYTP10:new Map(f.term)});
    if(macroStep(r.day,input).sources.THREEFYTP10.usable){
      [input.values,input.ages,input.anchors,input.observed].forEach((a,i)=>r.macro[i][1]=a[1]);
      r.macro[7]=input.premium;
      r.endpoints??=[];
      r.endpoints[1]=input.endpoints[1];
      r.termDelivery={received:f.received,rows:f.term.length,result:"Dated reconstruction",original:r.termDelivery};
    }
  }
  r.reviewed_at=f.received;
  return r;
}
function priorDispersion701(data,now){
  if(typeof repairSeed701==="undefined"||typeof contextTape==="undefined"||
    data.day!==repairSeed701.day||!data.as_of||data.escalation?.crossing!==false||
    data.escalation?.prior_dispersion?.state!=="Unavailable"||
    !(instant(repairSeed701.received)<=now))return;
  const p=repairSeed701.prior,cal=dates.slice(0,indexByDay.get(data.day)+1);
  if(cal.at(-274)!==p.day||cal.at(-275)!==p.previous)return;
  const daily=dispersionDay610(sectorSymbols.map(k=>p.sectorPairs[k]));
  const rows=[[p.day,daily],...contextTape.daily].map(([day,value])=>({day,value,accepted:Number.isFinite(value)&&value>=0}));
  const result=sectorWindow610(cal,rows,1);
  if(Number.isFinite(result.disp21))data.escalation.prior_dispersion={...result,
    reconstructed_at:repairSeed701.received,source:"Dated reconstruction · Yahoo Finance adjusted closes"};
}
// Project an already sealed close onto the display only. The existing bundle
// still supplies both decisions, deadlines, holds, pending changes and warnings.
async function official701(db,b,now,official=null){
  if(b.locked&&!official)return b;
  const snap=official??await latest(db);
  check(snap?.locked&&(!!official||snap.day===b.lastLocked),"Close changed during read");
  checkObservation(snap);
  const daily=dailyState(snap.inputs,et(now).day,snap.daily?.radar);
  const projections={},allocations={};
  for(const mode of modes){
    projections[mode]=daily.results[mode].projected_share_pct;
    allocations[mode]={...b.allocations[mode],targetEquityPct:b.decisions[mode].pending?.share??projections[mode]};
  }
  return {...b,day:snap.day,inputs:snap.inputs,diagnostics:snap.diagnostics,as_of:snap.as_of,
    locked:true,issues:[...new Set([...b.issues,...(snap.issues||[]).filter(x=>!/^\^?MOVE MISSING/.test(x))])],
    staleSeries:lagging(snap.diagnostics.price_dates,snap.day),vintage:await closeVintage(db,snap,now),
    daily,projections,allocations};
}
