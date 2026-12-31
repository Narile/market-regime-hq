// Supplementary research journal. No alternate proof reader, new feed,
// scheduled task or write to the original study, signal or settlement tables.
const comparisonEW=(()=>{
  const study=makeEWStudy({train,scoreEW,hitEW,horizonsEW,targetEW,horizonBlocks});
  const {protocol}=study,{version}=protocol;
  const names=Object.keys(protocol.models);
  const object=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]));
  const shares=[100,50],horizons=[63,126,252];
  const controls=env=>({order:env.HQ_EW_ORDER_DISABLED!=='1',forward:env.HQ_EW_FORECAST_DISABLED!=='1'});
  const installed=async db=>!!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='hq_ew_trials'").first();
  const envelope=(event,day,horizon)=>({version,event,day,horizon,...veto});
  let manifest;
  function plan(){
    manifest??={...envelope('REGISTER','',0),protocol,training_through:seed.through,training_sha256:seed.digest,
      implementation_sha256:seed.trial_code,estimates_schema:schema,
      strata:object(shares,s=>horizonsEW.map((_,k)=>study.fit(seed.training,s,k)))};
    return manifest;
  }
  const lookup=(db,event,day='',horizon=0)=>db.prepare(
    'SELECT * FROM hq_ew_trials WHERE protocol=? AND event=? AND day=? AND horizon=?').bind(version,event,day,horizon).first();
  async function read(row){
    assertEW(row?.protocol===version&&row.digest===await hash(row.body),'TRIAL_HASH');
    const a=JSON.parse(row.body);
    assertEW(Object.entries(envelope(row.event,row.day,row.horizon)).every(([k,v])=>a[k]===v),'TRIAL_SCHEMA');
    if(row.event==='OBSERVE'){
      const i=indexByDay.get(a.day);
      assertEW(a.close===stamp(sessions[i][2])&&a.next_open===stamp(sessions[i+1][1])&&
        instant(a.decision_time)>=sessions[i][2]&&instant(a.decision_time)<sessions[i+1][1]&&
        instant(row.written)>=sessions[i][2]&&instant(row.written)<sessions[i+1][1],'TRIAL_CLOCK');
    }
    if(row.event==='OUTCOME'){
      const i=indexByDay.get(a.day)+a.horizon;
      assertEW(a.maturity_close===stamp(sessions[i][2])&&instant(row.written)>=sessions[i][2],'TRIAL_CLOCK');
    }
    return {a,digest:row.digest,written:row.written};
  }
  async function append(db,a){
    const get=()=>lookup(db,a.event,a.day,a.horizon);
    const body=JSON.stringify(a),digest=await hash(body);
    // A concurrent delivery must observe exactly the same first-write bytes.
    try{
      await db.prepare('INSERT INTO hq_ew_trials(protocol,event,day,horizon,body,digest) VALUES(?,?,?,?,?,?)')
        .bind(version,a.event,a.day,a.horizon,body,digest).run();
    }catch(e){if(!await get())throw e;}
    const saved=await read(await get());
    assertEW(saved.digest===digest&&same(saved.a,a),'TRIAL_RACE');
    return saved;
  }
  async function registration(db,write=false){
    const r=await lookup(db,'REGISTER');
    if(!r)return write?append(db,plan()):null;
    const saved=await read(r);
    assertEW(same(saved.a,plan()),'TRIAL_REVISION');
    return saved;
  }
  async function begin(db,env){
    if(!controls(env).forward||!await installed(db))return null;
    return registration(db,true);
  }
  async function eligibleSource(db,day){
    const row=await find(db,benchmark,day);
    if(!row)return null;
    const saved=await decode(row);
    const checks=(await db.prepare('SELECT * FROM hq_ew_check WHERE model_id=? AND version=? AND day=?')
      .bind(benchmark,schema,day).all()).results;
    const c=checks[0];
    if(checks.length!==1||c.digest!==row.digest||c.status!==(saved.data.record_meta.verification_passed?'VERIFIED':'FAILED')||
      instant(c.checked_at)<instant(row.persisted_at)||!(instant(c.checked_at)<instant(row.next_session_open_utc)))return null;
    return saved;
  }
  function pair(input){
    return {benchmark:input.estimates.map(e=>e.benchmark_prob_lights_sma200_vix),candidate:input.estimates.map(e=>e.candidate_prob)};
  }
  function meta(saved){
    const {input:{data:d,core},data:{record_meta:m}}=saved;
    return {day:d.day,peak:d.anchor?.peak,high:d.anchor?.high,exposure:core.share,cutoff:m.recorded_at_utc};
  }
  function vectors(saved){
    const a=meta(saved);
    if(saved.data.record_meta.status!=='FORECAST'||!shares.includes(a.exposure)||!pos(a.peak)||!a.high)return {};
    return study.inspect(a,pair(saved.input));
  }
  function observation(reg,saved,i,order){
    const {input,data:{record_meta:m}}=saved,{data:d,core,verified}=input;
    const day=dates[i],decision_time=m.recorded_at_utc,cutoff=instant(decision_time);
    const tape=d.prices?.spy,rows=tape?.bars?.slice(-252),a=d.anchor;
    const availability={spot_vix:d.vix?.received_at??null,prices:tape?.received??null,
      yield:d.macro?.dgs10_received??null,premium:d.macro?.premium_received??null,
      checked:d.checked_at??null,core_and_holding:verified?decision_time:null};
    const timely=Object.values(availability).every(t=>instant(t)<=cutoff);
    const priceOK=verified&&m.verification_passed&&instant(tape?.received)<=cutoff&&
      instant(tape?.received)>=sessions[i][2]&&rows?.length===252&&
      rows.every(([date,p,u],j)=>date===dates[i-251+j]&&pos(p)&&pos(u))&&
      pos(d.spy)&&Math.abs(d.spy-rows.at(-1)[1])<.005;
    const point=priceOK?{price:rows.at(-1)[1],gross:rows.at(-1)[2]/rows.at(-2)[2],
      reset:rows.every(r=>r[1]<=rows.at(-1)[1])}:null;
    const anchor=priceOK&&pos(a?.peak)&&a.high&&a.high<=day;
    const direct=!!(anchor&&a.start===day&&hitEW(point.price,a.peak,10));
    const trigger=!!(anchor&&a.start===day&&a.trigger&&hitEW(point.price,a.peak,5)&&!direct);
    const share=core.share;
    const reason=instant(reg.written)>cutoff?'BEFORE_REGISTRATION':
      !verified||!m.verification_passed?'VERIFICATION_FAILED':
      !tape||!a?.peak?'NO_PRICE_ANCHOR':
      !timely||!d.macro||d.macro.stale?'STALE_OR_DELAYED_INPUT':
      !anchor?'NO_PRICE_ANCHOR':direct?'DIRECT_JUMP_10':!trigger?'NO_TRIGGER':
      !shares.includes(share)?'OUTSIDE_STRATUM':m.status!=='FORECAST'?m.abstention_reason:null;
    assertEW(input.training_sha256===seed.digest&&day===d.day,'TRIAL_SOURCE');
    const x=[+(core.trend==='GREEN'),+(core.credit==='GREEN'),core.dist,d.spot_vix,a?.depth??null,core.spread];
    const source=pair(input);
    const forecasts=object(names,()=>[]);
    const abstentions=protocol.targets.map((_,k)=>{
      const fit=reg.a.strata[share]?.[k];
      const issue=reason||fit?.reason||(source.candidate[k]==null?'NO_ORIGINAL_PAIR':null);
      const p=issue?null:study.predict(fit,x);
      if(p)assertEW(p.candidate===source.candidate[k]&&p.benchmark===source.benchmark[k],'FROZEN_FIT_MISMATCH');
      for(const name of names)forecasts[name].push(p?(source[name]?.[k]??p[name]):null);
      return issue;
    });
    const issued=abstentions.some(r=>r===null);
    return {...envelope('OBSERVE',day,0),registration:reg.digest,original:saved.digest,
      input_snapshot_sha256:m.input_snapshot_sha256,availability,decision_time,
      close:stamp(sessions[i][2]),next_open:stamp(sessions[i+1][1]),share,point,
      trigger,direct,high:a?.high??null,peak:a?.peak??null,source:tape?.source??null,
      inputs:issued?x:null,issued,abstentions,forecasts,
      order:order&&issued?study.inspect(meta(saved),forecasts):null};
  }
  // Every re-read requires the original receipt as well as our own digest.
  // A subsequent conflicting receipt disqualifies its day, including labels
  // depending on it. The observation itself remains unchanged.
  const trusted=`EXISTS(SELECT 1 FROM hq_ew e JOIN hq_ew_check c ON
      c.model_id=e.model_id AND c.day=e.as_of_close_date AND c.version=e.schema_version
      WHERE e.model_id=? AND e.schema_version=? AND e.as_of_close_date=t.day
        AND e.digest=json_extract(t.body,'$.original') AND c.digest=e.digest AND c.status='VERIFIED'
        AND c.checked_at>=e.persisted_at AND c.checked_at<e.next_session_open_utc
        AND NOT EXISTS(SELECT 1 FROM hq_ew_check b WHERE b.model_id=c.model_id AND b.version=c.version
          AND b.day=c.day AND b.status!='VERIFIED'))`;
  async function path(db,reg,start,end){
    const rows=(await db.prepare("SELECT t.*,"+trusted+" AS ok FROM hq_ew_trials t WHERE protocol=? AND event='OBSERVE' AND day BETWEEN ? AND ? ORDER BY day")
      .bind(benchmark,schema,version,dates[start],dates[end]).all()).results;
    if(rows.length!==end-start+1||rows.some((r,j)=>!r.ok||r.day!==dates[start+j]))return null;
    const checked=await Promise.all(rows.map(read));
    if(checked.some(({a})=>a.registration!==reg.digest||!a.point))return null;
    return {points:checked.map(({a},j)=>({...a.point,i:start+j,day:a.day})),
      digest:await hash(JSON.stringify(checked.map(r=>r.digest)))};
  }
  async function origins(db,i){
    return (await db.prepare("SELECT t.*,"+trusted+" AS ok FROM hq_ew_trials t WHERE protocol=? AND event='OBSERVE' AND day<=? AND (json_extract(body,'$.trigger')=1 OR json_extract(body,'$.direct')=1) ORDER BY day")
      .bind(benchmark,schema,version,dates[i]).all()).results;
  }
  function scored(a,y,k,ordered){
    const p=object(names,m=>ordered?a.order[m].constrained[k]:a.forecasts[m][k]);
    return study.losses(y,p);
  }
  async function mature(db,reg,i,order){
    // One bounded query regardless of how many previous origins exist.
    // A stopped post-close worker can resume labels from the same sealed
    // path. This never creates an omitted origin or missing price.
    const rows=(await db.prepare(`SELECT t.*,due.h AS h FROM hq_ew_trials t
      JOIN (SELECT 63 AS h,? AS last UNION ALL SELECT 126,? UNION ALL SELECT 252,?) due ON t.day<=due.last
      WHERE t.protocol=? AND t.event='OBSERVE' AND json_extract(t.body,'$.issued')=1 AND `+trusted+`
        AND NOT EXISTS(SELECT 1 FROM hq_ew_trials o WHERE o.protocol=t.protocol AND o.event='OUTCOME'
          AND o.day=t.day AND o.horizon=due.h)
      ORDER BY t.day,due.h LIMIT 6`)
      .bind(...horizons.map(h=>dates[i-h]),version,benchmark,schema).all()).results;
    let added=0;
    for(const r of rows){
      const origin=await read(r),a=origin.a,j=indexByDay.get(r.day);
      assertEW(a.registration===reg.digest,'TRIAL_REVISION');
      const h=r.h;
      assertEW(a.issued&&i>=j+h,'MATURITY_CLOCK');
      const p=await path(db,reg,j+1,j+h);
      const outcomes=horizonsEW.map(([,n],k)=>{
        if(n!==h||!p)return null;
        const result=study.outcome({share:a.share,peak:a.peak,i:j},p.points,k);
        assertEW(result,'TRIAL_PATH');
        return {...result,raw_loss:scored(a,result.y,k,false),
          constrained_loss:order&&a.order?scored(a,result.y,k,true):null};
      });
      await append(db,{...envelope('OUTCOME',r.day,h),registration:reg.digest,origin:r.digest,
        maturity_close:stamp(sessions[j+h][2]),path_hash:p?.digest??null,
        status:p?'MATURE':'PENDING_MISSING_PATH',outcomes});
      added++;
    }
    return added;
  }
  async function collect(db,reg,i,env){
    const flags=controls(env);
    if(!flags.forward)return {status:'DISABLED',...veto};
    if(!reg)return {status:'NOT_REGISTERED',...veto};
    if(reg.error)return {status:'REGISTRATION_FAILED',...veto};
    const day=dates[i],saved=await eligibleSource(db,day);
    if(!saved)return {status:'SOURCE_WITHHELD',...veto};
    if(instant(reg.written)>instant(saved.data.record_meta.recorded_at_utc))
      return {status:'BEFORE_REGISTRATION',...veto};
    const prior=await lookup(db,'OBSERVE',day);
    const entry=prior?await read(prior):await append(db,observation(reg,saved,i,flags.order));
    assertEW(entry.a.registration===reg.digest&&entry.a.original===saved.digest,'TRIAL_SOURCE');
    const outcomes_added=await mature(db,reg,i,flags.order);
    return {version,status:entry.a.issued?'ISSUED':'ABSTAINED',day,digest:entry.digest,
      reasons:entry.a.abstentions,outcomes_added,...veto};
  }
  function score(sample,share,k,ordered){
    const cohort=sample.filter(x=>x.a.share===share);
    const triggers=cohort.filter(x=>x.a.trigger);
    const issued=triggers.filter(x=>x.ok&&x.a.abstentions[k]===null&&(!ordered||x.a.order));
    const rows=issued.filter(x=>x.y[k]!=null&&(!ordered||x.y[k].constrained_loss)).map(x=>({
      i:indexByDay.get(x.a.day),day:x.a.day,share,...x.y[k],
      p:object(names,m=>ordered?x.a.order[m].constrained[k]:x.a.forecasts[m][k])
    }));
    return {target:protocol.targets[k],share,triggers:triggers.length,direct_jumps:cohort.length-triggers.length,
      issued:issued.length,withheld:triggers.filter(x=>!x.ok).length,abstained:triggers.filter(x=>x.ok&&x.a.abstentions[k]).length,
      pending:issued.length-rows.length,
      missing_path:issued.filter(x=>x.missing[k]).length,...study.evaluate(rows,k)};
  }
  async function summary(db,reg,i,order){
    const sample=[];
    const rows=await origins(db,i);
    const outcomes=(await db.prepare("SELECT * FROM hq_ew_trials WHERE protocol=? AND event='OUTCOME' AND day<=?")
      .bind(version,dates[i-63]).all()).results;
    // Retrieve only digests + current receipt validity on GET. Maturity
    // verified every contributing body and sealed this ordered digest list.
    const pathSeals=new Map();
    if(outcomes.length){
      const seals=(await db.prepare("SELECT t.day,t.digest,"+trusted+" AS ok FROM hq_ew_trials t WHERE protocol=? AND event='OBSERVE' AND day<=?")
        .bind(benchmark,schema,version,dates[i]).all()).results;
      for(const s of seals)if(s.ok)pathSeals.set(s.day,s.digest);
    }
    for(const row of rows){
      const {a}=await read(row);
      assertEW(a.registration===reg.digest,'TRIAL_REVISION');
      const item={a,ok:!!row.ok,y:horizonsEW.map(()=>null),missing:horizonsEW.map(()=>false)};
      sample.push(item);
      if(!a.issued||!row.ok)continue;
      const start=indexByDay.get(a.day);
      for(const h of horizons){
        if(start+h>i)continue;
        const raw=outcomes.find(r=>r.day===a.day&&r.horizon===h);
        if(!raw)continue;
        const {a:out}=await read(raw);
        assertEW(out.origin===row.digest&&out.registration===reg.digest,'TRIAL_SOURCE');
        const seals=dates.slice(start+1,start+h+1).map(d=>pathSeals.get(d));
        const complete=seals.every(Boolean)&&out.path_hash;
        if(complete)assertEW(out.path_hash===await hash(JSON.stringify(seals)),'TRIAL_PATH');
        horizonsEW.forEach(([,n],k)=>{
          if(n!==h)return;
          if(!complete){item.missing[k]=true;return;}
          const result=out.outcomes[k];
          assertEW([0,1].includes(result.y)&&same(result.raw_loss,scored(a,result.y,k,false))&&
            (!result.constrained_loss||same(result.constrained_loss,scored(a,result.y,k,true))),'TRIAL_SCORE');
          item.y[k]=result;
        });
      }
    }
    if(!sample.length)return {raw:[],constrained:[]};
    const results=projected=>shares.flatMap(share=>horizonsEW.map((_,k)=>score(sample,share,k,projected)));
    return {raw:results(false),constrained:order?results(true):[]};
  }
  async function report(db,i,env){
    const flags=controls(env);
    const state={...veto,version,...flags,status:'DISABLED'};
    if(!flags.order&&!flags.forward)return state;
    const current=await eligibleSource(db,dates[i]);
    if(flags.order&&current)state.order_review=vectors(current);
    if(!flags.forward)return state;
    if(!await installed(db))return {...state,status:'NOT_INSTALLED'};
    const reg=await registration(db);
    if(!reg)return {...state,status:'AWAITING_REGISTRATION'};
    const entry=await lookup(db,'OBSERVE',dates[i]);
    if(entry&&current){
      const {a}=await read(entry);
      assertEW(a.registration===reg.digest&&a.original===current.digest,'TRIAL_SOURCE');
      if(flags.order&&a.order)state.order_review=a.order;
      state.observation={day:a.day,decision_time:a.decision_time,share:a.share,issued:a.issued,abstentions:a.abstentions,
        raw:a.forecasts,digest:entry.digest};
    }
    const evaluation=await summary(db,reg,i,flags.order);
    return {...state,status:!entry?'AWAITING_OBSERVATION':!current?'SOURCE_WITHHELD':
      state.observation.issued?'ISSUED':'ABSTAINED',registered_at:reg.written,registration:reg.digest,
      training_through:seed.through,protocol,evaluation};
  }
  // Only the companion receives this capability. Never hold the core
  // writer or a verified summary open on a slow optional journal. A SQL
  // call already accepted by storage may finish. Do not initiate another.
  function bounded(run,ms){
    return async(db,...args)=>{
      let expired=false,timer;
      const isolated={prepare(sql){
        if(expired)throw Error("TRIAL_TIMEOUT");
        return db.prepare(sql);
      }};
      try{
        return await Promise.race([run(isolated,...args),new Promise((_,fail)=>{
          timer=setTimeout(()=>{expired=true;fail(Error("TRIAL_TIMEOUT"));},ms);
        })]);
      }finally{clearTimeout(timer);}
    };
  }
  return {begin:bounded(begin,1500),collect:bounded(collect,5000),report:bounded(report,2500)};
})();
