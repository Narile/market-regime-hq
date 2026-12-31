// Read-only. Each request rebuilds the live extension from the signed archive,
// using one dated observation set. Never reuse a cached rank across revisions.
async function independence7(env,day,now,summary,official=null){
  const db=env.DB,p=structuredClone(independenceSeed.panel),start=p.last;
  const paired=env.HQ_PAIRED_RESEARCH_DISABLED==="1"?null:independenceSeed.paired, tape=paired?structuredClone(paired.tape):null;
  const expected=official?.edition?day:sectorDay(now);
  if(day<start||!indexByDay.has(day)||!expected||day>expected)return null;
  const names=[...dimensions7,"vix_ratio","c06_cnt","iwm_spy"];
  const version="continuous-8-v2", history=[];
  let prior=null,current=intelSeed.latest.inputs,tracked=false,revision=null,reason=null;
  const matched=p.tail.slice(),observedDates=p.tailDates.slice();
  let previous=null;
  const proofs=day>start&&typeof sourceBatch88==="function"?await sourceBatch88(db,start,day,now):new Map();
  const seen=[];
  // Any post-activation row missing its evidence is rejected. A legacy row
  // before activation may extend only the explicitly retrospective sample.
  const activated=[...proofs.keys()].sort()[0];
  while(p.last<day){
    const {results}=await db.prepare("SELECT day,spy,revision,json_extract(record,'$.day') AS dateKey,"+
      "json_extract(record,'$.proof88') AS proof88,json_extract(record,'$.disputed') AS disputed,"+
      names.map(k=>"json_extract(record,'$.inputs."+k+"') AS "+k).join(",")+
      " FROM intelligence_daily WHERE day>? AND day<=? ORDER BY day LIMIT 400").bind(p.last,day).all();
    const review=official?.reviewedRow;
    if(!results.length&&review?.day===day&&!review.disputed&&review.reviewed_at&&p.last===dates[indexByDay.get(day)-1])
      results.push({...review.inputs,day,dateKey:day,spy:review.prints.spy,revision:official.edition});
    if(!results.length)return null;
    for(const r of results){
      if(!indexByDay.has(r.day)||r.day<=p.last||r.day>day)return null;
      const prev=dates[indexByDay.get(r.day)-1],proof=proofs.get(r.day);
      tracked=tracked||!!(r.proof88||proof)||(!!activated&&r.day>=activated);
      const check=cleanRead7(r,proof,tracked);
      prior=p.last===prev?current:null;
      current=check.inputs;
      revision=r.revision;
      reason=check.reason;
      observe7(p,r.day,Object.keys(current).length?r.spy:null,current,prev);
      if(tape)observePair7(tape,r.day,prev,p.current?current:null,!!check.historical);
      seen.push([r.day,r.revision,r.proof88??null,proof?.disputed??null,proof?.rejected??null,proof?.blocked??null]);
      if(!p.current)history.push(r.day);
      if(p.current){matched.push(p.tail.at(-1));observedDates.push(p.last);}
    }
  }
  const metrics=metrics7(p),rules=independenceSeed.rules;
  const today=proofs.get(day),blocked=new Set(today?.blocked||[]);
  const missing=[...summary.missing_inputs,...summary.stale_sources.map(x=>x.id)];
  const context=official?.context??await context81.read(env,day,now,true).catch(()=>null);
  const sameDay=context?.day===day&&context.changes_the_share===false&&context.allocation_authority_pct===0&&!!context.as_of;
  const verified=!!(sameDay&&day===expected&&tracked&&Object.keys(current).length);
  const rank=overlapWindow7(p.tail,dimensions7),from=p.tailDates[0]??null,through=p.tailDates.at(-1)??null;
  const elapsed=from?indexByDay.get(expected)-indexByDay.get(from)+1:0;
  const archive=day===start&&day===expected;
  const available=verified&&p.current&&Number.isFinite(metrics.window.effective);
  const historical=!tracked&&!reason&&day===expected&&p.current&&rank.n===63&&
    ["full","calm","drawdown","window"].every(k=>Number.isFinite(metrics[k].effective)&&Number.isFinite(metrics[k].entropy));
  if(!available){
    reason=reason||(day!==expected?"Missing expected close":!tracked?"Historical evidence only":!sameDay?"Close verification pending":
      !p.current?"Incomplete dated inputs":rank.n<63?"Fewer than 63 matched closes":"Constant column or invalid matrix");
    // Find a dated prior value only if the current window cannot qualify.
    for(let n=matched.length;n>=63;n--){
      const end=observedDates[n-1];
      if(end>=expected)continue;
      const v=overlapWindow7(matched.slice(n-63,n),dimensions7).effective;
      if(Number.isFinite(v)){previous={through:end,effective:v};break;}
    }
    if(!archive&&!historical){
      metrics.window.effective=metrics.window.entropy=null;
      if(!verified)for(const k of ["full","calm","drawdown"])metrics[k].effective=metrics[k].entropy=null;
    }
  }
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(
    JSON.stringify([version,start,day,expected,seen,verified,p.tailDates,p.tail])));
  const snapshot_id=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
  const matchedWindow={version,snapshot_id,revision,expected,from,through,elapsed,complete:rank.n,required:63,
    dateBasis:"NYSE sessions",priorStatus:previous?"historical":null,
    excluded:Math.max(0,elapsed-rank.n),rejected:history.filter(d=>d>=from).length,
    missed:Math.max(0,elapsed-rank.n-history.filter(d=>d>=from).length),
    columns:dimensions7,largest:available||archive||historical?rank.largest:[],reason,
    status:available?"verified":archive?"archive":historical||day<expected?"historical":"unavailable",
    prior:previous};
  const j=verified&&!blocked.has("joint")&&context.joint?.allocation_authority_pct===0?context.joint.state:null;
  const l=verified&&!blocked.has("TOTCI")&&context.capital?.TOTCI;
  const loans=l?.eligible===true&&l.allocation_authority_pct===0&&l.released<=day&&l.period<=l.released&&
    Date.parse(day)-Date.parse(l.period)<=21*86400000?l.value:null;
  if(!verified)missing.push("Close verification");
  const matrix=conflicts7(verified?current:{},verified?prior:null,{loans,joint:j==="Stress"?true:j==="Clear"?false:null},
    available?metrics.window.effective:null,rules.limit,missing);
  const {results}=await db.prepare("SELECT market_date day,logged_at_utc AS at,json_extract(raw_features,'$.spy') spy,json_extract(frozen_forecasts,'$.as_of_et') origin,app_version AS versions,allocation_authority_pct weight FROM intelligence_shadow_log WHERE market_date<=? ORDER BY market_date").bind(day).all();
  const journal=prospective7(sessions,results.map(x=>({...x,engine:x.versions?.split('/')[1]})),now,rules.gate);
  // Pair quality cannot promote a source or alter the existing matrix.
  let pairEvidence=env.HQ_PAIRED_RESEARCH_DISABLED==="1"?{disabled:true}:null;
  if(paired){
    const source=day===start?"archive":day!==expected?"unavailable":
      verified&&p.current?"verified":historical?"historical":"unavailable";
    try{ pairEvidence={archive:paired.archive,latest:pairedResult7(tape,day,dates,source)}; }
    catch{ pairEvidence={archive:paired.archive,latest:null}; }
  }
  return {matchedWindow,pairEvidence,basis:historical?"Historical basis":null,metrics,matrix,journal,verified,allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
}
