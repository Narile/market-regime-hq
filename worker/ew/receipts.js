// Dated readback, isolated from the signal model. An observation is one
// (study, session, schema) packet, regardless of the number of attempts.
const studyCoverage=(()=>{
  function reasonCounts(items){
    const counts={};
    for(const key of items)if(key)counts[key]=(counts[key]||0)+1;
    return counts;
  }
  function detail(entry){
    const {data,input:x}=entry,m=data.record_meta,id=m.model_id,day=m.as_of_close_date;
    const d=x.data,issue=x.issue,shadow=x.mode==='SHADOW_VERIFY',bench=id===benchmark;
    const raw=issue?.point?.anchors?.raw;
    const anchor=bench?!!d.anchor?.peak:issue?!!raw:null;
    const basis=bench?d.anchor?.high:raw?.anchor;
    const close=x.proof?.day===day?true:x.detail&&x.detail!=='CAPTURE_FAILED'?false:null;
    const holding=x.holding?shareValid(x.holding.pct)&&!x.holding.reason:null;
    const upstream=m.verification_passed&&!!d.macro&&!d.macro.stale;
    const price=bench?pos(d.spy):issue?pos(issue.point?.spy):null;
    const cells=bench?x.estimates:issue?.forecasts;
    const possible=bench?5:22;
    const usable=cells?cells.filter(v=>Number.isFinite(bench?v.candidate_prob:v.probability)).length:null;
    const issued=m.status==='FORECAST'&&!shadow?usable:0;
    const failures=bench?cells.map(v=>Number.isFinite(v.candidate_prob)?null:m.abstention_reason||'INSUFFICIENT_SAMPLE'):
      cells?.map(v=>v.reason)??[];
    const eligible=!x.verified||!upstream||!anchor?null:bench?
      d.anchor.trigger===true&&[50,100].includes(x.core.share):
      issue.reason?null:cells.every(v=>v.reason==='ALREADY_BREACHED')?false:usable>0?true:null;
    const reason=!x.verified?x.detail||x.holding?.reason||'VERIFICATION_FAILED':
      !m.verification_passed?'NO_MATCHED_VIX':!upstream?'STALE_INPUT':
      anchor===false?'NO_CONTIGUOUS_ANCHOR':eligible===false?'NO_ELIGIBLE_TARGET':
      x.detail||m.abstention_reason||null;
    return {model_id:id,as_of_close_date:day,schema_version:schema,mode:m.mode,
      matched_vix:m.verification_passed,macro_coverage:!!d.macro&&!d.macro.stale,
      receipt_status:m.verification_passed?'VERIFIED':'FAILED',durable_receipt:true,readback:true,
      governing_close_proof:close,holding_proof:holding,price_available:price,usable_anchor:anchor,
      anchor_date:basis??null,shadow_price_carried_from:issue?.shadow_price_carried_from??null,
      eligible,possible,usable,issued,shadow_calculated:shadow?usable:0,
      verification_cycle:x.clean_cycle,abstention_reason:m.abstention_reason,
      reason,reason_counts:reasonCounts(failures)};
  }
  function summarize(model_id,rows){
    const list=rows.filter(x=>x.model_id===model_id);
    const count=(k,v)=>list.filter(x=>x[k]===v).length;
    const sum=k=>list.some(x=>x[k]!=null)?list.reduce((n,x)=>n+(x[k]??0),0):null;
    const measures=['matched_vix','macro_coverage','durable_receipt','readback','governing_close_proof',
      'holding_proof','price_available','usable_anchor','eligible'];
    const checks=Object.fromEntries(measures.map(k=>[k,{pass:count(k,true),fail:count(k,false),
      unknown:list.filter(x=>x[k]==null).length}]));
    return {model_id,observations:list.length,checks,issued:sum('issued'),usable:sum('usable'),
      shadow_calculated:sum('shadow_calculated'),reasons:reasonCounts(list.map(x=>x.reason))};
  }
  async function verify(row,checks){
    const r=await decode(row);
    const ok=r.data.record_meta.verification_passed;
    const close=sessions[indexByDay.get(row.as_of_close_date)][2];
    const expected=checks.find(q=>q.status===(ok?'VERIFIED':'FAILED'));
    assertEW(checks.length&&expected,'MISSING_VERIFICATION');
    assertEW(expected.digest===row.digest,'RECEIPT_MISMATCH');
    assertEW(checks.every(q=>instant(q.checked_at)>=close&&instant(q.checked_at)<instant(row.next_session_open_utc))
      &&instant(expected.checked_at)>=instant(r.persisted),'CLOCK');
    if(checks.length!==1){
      const failure=checks.find(q=>q.status==='FAILED');
      assertEW(ok&&checks.length===2&&failure&&(!failure.digest||failure.digest===r.digest),'RECEIPT_MISMATCH');
      // A correct retry cannot certify the attempt it followed. Redact both
      // inputs and outputs, even though the recovered packet decodes cleanly.
      throw Error('RETRY_CONFLICT');
    }
    return r;
  }
  const publicFault=e=>['MISSING_VERIFICATION','RECEIPT_MISMATCH','RETRY_CONFLICT'].includes(e?.message)?
    e.message:e?.message==='CLOCK'?'LATE_WRITE':'CORRUPT_RECORD';
  async function verifiedEntry(db,row){
    const checks=(await db.prepare('SELECT status,digest,checked_at FROM hq_ew_check WHERE model_id=? AND day=? AND version=?')
      .bind(row.model_id,row.as_of_close_date,schema).all()).results;
    return verify(row,checks);
  }
  async function report(db,i,enabled,partial){
    const day=dates[i],from=dates[Math.max(indexByDay.get(first),enabled?i-9:i)],history=[],current=[],issues=[];
    const receipts=(await db.prepare('SELECT model_id,day,status,digest,checked_at FROM hq_ew_check WHERE version=? AND day BETWEEN ? AND ?')
      .bind(schema,from,day).all()).results;
    function withhold(id,date,status){
      issues.push({model_id:id,as_of_close_date:date,schema_version:schema,status,public_probabilities:0});
    }
    for(const id of models){
      const rows=(await db.prepare('SELECT * FROM hq_ew WHERE schema_version=? AND model_id=? AND as_of_close_date BETWEEN ? AND ? ORDER BY as_of_close_date')
        .bind(schema,id,from,day).all()).results;
      const byDate=new Map();
      for(const r of receipts.filter(r=>r.model_id===id)){
        if(!byDate.has(r.day))byDate.set(r.day,[]);
        byDate.get(r.day).push(r);
      }
      for(const row of rows){
        const date=row.as_of_close_date;
        try{
          const entry=await verify(row,byDate.get(date)??[]);
          if(enabled)history.push(detail(entry));
          if(date===day)current.push(entry.data);
        }catch(e){withhold(id,date,publicFault(e));}
        byDate.delete(date);
      }
      // A failed initial insert may leave a receipt without any packet.
      for(const [date,checks] of byDate)if(checks.some(r=>r.status!=='GAP_PRESERVED'))
        withhold(id,date,checks.some(r=>r.status==='VERIFIED')?'MISSING_RECORD':'WRITE_FAILED');
    }
    const invalid=issues.find(x=>x.as_of_close_date===day&&x.status!=='RETRY_CONFLICT');
    if((!partial&&issues.length)||(!current.length&&invalid)){
      throw Object.assign(Error('UNVERIFIED'),{ewFault:(invalid??issues[0]).status});
    }
    return {current,issues,coverage:enabled?{from,through:day,latest:history.filter(x=>x.as_of_close_date===day),
      totals:models.map(id=>summarize(id,history)),history}:null};
  }
  // No mirror is written in verification mode. A continuous raw SD-2 anchor
  // can cross that boundary only from yesterday's clean signed price. Never
  // import a shadow feature, forecast, simulated position or older session.
  async function shadowPrice(db,i){
    if(i<=indexByDay.get(first))return null;
    const day=dates[i-1],row=await find(db,'sd-2',day);
    if(!row)return null;
    const {input:x}=await verifiedEntry(db,row),issue=x.issue,p=issue?.point,a=p?.anchors?.raw;
    if(x.mode!=='SHADOW_VERIFY'||!x.verified||!x.clean_cycle||!x.proof||!x.holding||x.holding.reason||
       !shareValid(x.holding.pct)||x.proof.day!==day||issue?.price_status!=='VERIFIED'||issue.reason||
       !pos(p?.spy)||p.day!==day||p.spy!==x.data.spy||x.data.macro?.stale||!x.data.macro||
       !pos(a?.high)||!indexByDay.has(a.anchor)||a.anchor>day||!a.first)return null;
    return {day,spy:p.spy,anchors:{raw:a},digest:row.digest};
  }
  return {report,shadowPrice,verifiedEntry};
})();
