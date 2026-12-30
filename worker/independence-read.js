// Dated, read-only extension of the latest research response. No feed calls.
async function independence7(env,day,now,summary,observed){
  const db=env.DB, p=structuredClone(independenceSeed.panel);
  if(day<p.last)return null;
  let prior=null,current=intelSeed.latest.inputs;
  const names=[...dimensions7,"vix_ratio","c06_cnt","iwm_spy"];
  while(p.last<day){
    const {results}=await db.prepare("SELECT day,spy,"+
      names.map(k=>"json_extract(record,'$.inputs."+k+"') AS "+k).join(",")+
      " FROM intelligence_daily WHERE day>? AND day<=? ORDER BY day LIMIT 400").bind(p.last,day).all();
    if(!results.length)return null;
    for(const r of results){
      const previous=dates[indexByDay.get(r.day)-1];
      prior=p.last===previous?current:null;
      current=r;
      observe7(p,r.day,r.spy,r,previous);
    }
  }
  const metrics=metrics7(p),rules=independenceSeed.rules,missing=[...summary.missing_inputs,...summary.stale_sources.map(x=>x.id)];
  const matchedWindow={from:p.tailDates[0]??null,through:p.tailDates.at(-1)??null};
  const context=await context81.read(env,day,now,true).catch(()=>null);
  const verified=context?.day===day&&context.changes_the_share===false&&context.allocation_authority_pct===0&&!!context.as_of;
  const j=verified&&context.joint?.allocation_authority_pct===0?context.joint.state:null;
  const l=verified&&context.capital?.TOTCI;
  const loans=l?.allocation_authority_pct===0&&l.released<=day&&l.period<=l.released&&
    Date.parse(day)-Date.parse(l.period)<=21*86400000?l.value:null;
  if(!verified)missing.push("Close verification");
  const matrix=conflicts7(observed??current,prior,{loans,joint:j==="Stress"?true:j==="Clear"?false:null},
    metrics.window.effective,rules.limit,missing);
  const {results}=await db.prepare("SELECT market_date day,logged_at_utc AS at,json_extract(raw_features,'$.spy') spy,json_extract(frozen_forecasts,'$.as_of_et') origin,app_version AS versions,allocation_authority_pct weight FROM intelligence_shadow_log WHERE market_date<=? ORDER BY market_date").bind(day).all();
  const journal=prospective7(sessions,results.map(x=>({...x,engine:x.versions?.split('/')[1]})),now,rules.gate);
  return {matchedWindow,metrics,matrix,journal,verified,allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
}
