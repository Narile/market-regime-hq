// Verified receipt -> independently leased capture -> immutable reads.
// No market function calls this module for a decision or a confidence vote.
const realFeeds=new WeakMap();
const contextOn=env=>allowed('HQ_CONTEXT_DISABLED',env);
const studyOn=env=>allowed('HQ_SPLIT_DISABLED',env);
const start=dates[indexByDay.get(registration.through.through)+1];
function remember(env,day,text){
  if(contextOn(env)&&typeof text==='string')realFeeds.set(env,{day,text,at:stamp(Date.now()/1000)});
}
async function readRates(env,day,clock) {
  const real=realFeeds.get(env);
  realFeeds.delete(env);
  const first=dates[indexByDay.get(day)-65],last=dates[indexByDay.get(day)-1];
  const result=await Promise.all(['DFII10','T10YIE','DGS10','DFF'].map(async name=>{
    try{
      let text,at;
      if(name==='DFII10'){
        if(real?.day!==day||instant(real.at)<sessions[indexByDay.get(day)][2])throw Error('missing_shared_input');
        ({text,at}=real);
      }else{
        const source=await publications701.load(name,env.DB,{apiKey:env.FRED_API_KEY});
        // Archived releases never become a synthetic first observation.
        if(source.cached)throw Error("missing_rate_series");
        text=source.csv;
        at=isoNow(clock);
      }
      const vintage=await sealed([name,text]);
      const prints=contextRules.prints81(name,text,at,vintage,first,last);
      const validatedAt=isoNow(clock);
      return [name,prints.map(x=>({...x,availableAt:at,validatedAt}))];
    }catch{return [name,[]];}
  }));
  return contextRules.rateTable(dates.slice(0,indexByDay.get(day)+1),Object.fromEntries(result));
}
function evidenceDays(calendar) {
  const mask=new Set([1,2,64,65].map(i=>calendar.at(-1-i)));
  const last=calendar.at(-3);
  for(let i=0;i<19;i++)mask.add(new Date(Date.parse(last)-86400000*i).toISOString().slice(0,10));
  return mask;
}
const sample=(day,value)=>({day,value,accepted:Number.isFinite(value)&&value>=0});
function assemble(day,archive,rows,rates,utc,joint,gold) {
  const t=indexByDay.get(day),cal=dates.slice(0,t+1),seed=registration.through;
  const effective=new Map(contextTape.daily);
  effective.set(seed.through,seed.daily);
  for(const [d,entry] of archive)effective.set(d,entry.daily);
  const samples=cal.slice(-274).map(d=>sample(d,effective.get(d)));
  const dispersion=sectorWindow610(cal,samples,0),prior=sectorWindow610(cal,samples,1);
  const pair=rates610(cal,rates,utc);
  const escalation=crossing610(rows,day,prior,pair.curve,cal.slice(registration.checkpoint.start));
  // The approach preview uses today's dispersion and rates through t-1.
  // It is only a preview for the NEXT close. The signed first crossing
  // keeps its original t-1 dispersion and t-2 five-pair verification.
  if(escalation.armed && t+1<dates.length){
    const next=contextRules.rates({sessions:cal,rows:rates,cutoff:utc,preview:true}).curve;
    escalation.preview_bps=next.bps??null;
    escalation.preview_dates=next.days??[];
  }
  if(Number.isFinite(dispersion.disp21)){
    const window=samples.slice(-273);
    const means=Array.from({length:252},(_,j)=>window.slice(j,j+21).reduce((sum,x)=>sum+x.value,0)/21);
    dispersion.rank=priorRank82(dispersion.disp21,means);
  }
  const cadence={source:'FRED',curve_limit:cal.at(-3),prior_session:cal.at(-2)};
  return {day,...boundary,joint,tightening:pair.tightening,dispersion,escalation,
    gold_pct:Number.isFinite(gold)?gold:null,gold_source:'Yahoo Finance adjusted GLD close',
    rate_dates:cadence,dispersion_seed:{through:seed.through,vintage:seed.captured,type:'reconstruction'}};
}
function priceTape(byDay,day) {
  const {start,closes}=registration.checkpoint;
  return dates.slice(start,indexByDay.get(day)+1).map((d,i)=>[d,0,i<closes.length?closes[i]:byDay.get(d)?.spy??null]);
}
function reviewedSeed(){
  const seed=registration.through,day=seed.through,calendar=dates.slice(0,indexByDay.get(day)+1);
  const table=contextRules.rateTable(calendar,Object.fromEntries(Object.entries(contextTape.fred)
    .map(([series,data])=>[series,data.map(([date,value])=>({series,day:date,value,accepted:true,
      receivedAt:seed.captured,vintage:contextTape.hashes[series]}))])));
  const data=assemble(day,[],priceTape(new Map(),day),table,seed.captured,seed.joint,seed.gold);
  if(data.escalation.crossing||data.escalation.spentOn!==registration.checkpoint.result.spentOn)throw Error('invalid_transition');
  return {...data,as_of:seed.captured,vintage:'Reviewed reconstruction · not a first print'};
}
async function priorHistory(db,day) {
  // Read only private daily inputs. No gaps bridged. A late repair may
  // complete the path, but can never be the event shown on its original day.
  const values=new Map();
  const end=dates[indexByDay.get(day)-1];
  if(end<start)return values;
  const {results}=await db.prepare(`SELECT day,event,parent,record_id,
    json_extract(body,'$.spy') spy,json_extract(body,'$.daily') daily
    FROM hq_context_log WHERE study=? AND day BETWEEN ? AND ?
    AND event IN ('FREEZE','REVISION','RECONSTRUCTION','CONFLICT','GAP','ATTEMPT') ORDER BY day,stored_at,event`).bind(CONTEXT,start,end).all();
  const bad=new Set();
  for(const x of results){
    if(x.event==='CONFLICT')bad.add(x.day);
    else if(x.event==='FREEZE'||x.parent===values.get(x.day)?.record_id||!values.has(x.day))values.set(x.day,x);
  }
  for(const d of bad)values.delete(d);
  return values;
}
// A correction may explicitly reuse a complete, validated first-slot pair.
// Only the original split evidence can vouch for a reused observation.
async function confirmedSpy(db,record,q){
  const day=record.day;
  if(!q.yahoo_reuse?.symbols?.includes('SPY'))return contextRules.rawClose(day,record,q);
  const old=await cachedCheck(db,day,1);
  if(!old||old.slot!==1||old.checked_at!==q.yahoo_reuse.observed_at||
     old.tiingoPrints?.SPY?.close!==q.tiingoPrints?.SPY?.close||
     !validateComparison(old,day,instant(q.checked_at)))return null;
  return contextRules.rawClose(day,record,old);
}
async function observeDay(env,session,q,clock,ready){
  const {day,record,proof}=session,db=env.DB,i=indexByDay.get(day);
  const [history,vol,pair,rateRows]=await Promise.all([
    priorHistory(db,day),
    chartHistory(db,'T11',day,true).catch(()=>[]),
    q.yahoo_reuse ? db.prepare('SELECT observed_at,bars FROM yahoo_eod_bars WHERE day=?').bind(day).first():null,
    readRates(env,day,clock)
  ]);
  const saved=pair&&{at:pair.observed_at,bars:JSON.parse(pair.bars)};
  const daily=verifiedDaily610(q,dates[i-1],saved);
  const spy=await confirmedSpy(db,record,q);
  history.set(day,{spy,daily});
  const cutoff=isoNow(clock);
  if(cutoff>=deadline(day)||cutoff<ready)throw Error('cutoff');
  const allowedDays=evidenceDays(dates.slice(0,i+1));
  const rates=rateRows.filter(r=>allowedDays.has(r.day));
  const joint=record.asOf.vix===day&&record.asOf.move===day&&
    record.prints.vix===vol.at(-1)?.[2]&&record.prints.move===vol.at(-1)?.[1] ?
    joint610(vol,day):absent610('No verified same-day index pair');
  const data=assemble(day,history,priceTape(history,day),rates,cutoff,joint,record.context67?.gold);
  if(Number.isFinite(joint.move))Object.assign(data.joint,jointRanks(vol,joint));
  if(data.escalation.result==='unavailable')report(day,'price_path');
  const availableAt=[ready,...rates.flatMap(r=>Object.values(r).map(v=>v?.receivedAt).filter(x=>exact(x)&&x<=cutoff))].sort().at(-1);
  const sources={comparison:q.checked_at,observation:proof.asOf,publication:ready,calendar:registration.provenance.calendar,
    advisory_clock:1,rate_prints:rates,sector_vintage:q.yahoo_reuse?.observed_at||q.checked_at,seed:registration.provenance.contextSeed,
    checkpoint:registration.provenance.checkpoint,signal_dates:record.asOf};
  const hashes={sources:await sealed(sources),comparison:await sealed(q),snapshot:await sealed(record),
    dispersion:await sealed([...history].slice(-274).map(([d,x])=>[d,x.daily])),indices:await sealed(vol)};
  return {spy,daily,cutoff,availableAt,sources,hashes,data:{...data,as_of:cutoff}};
}
const report=(day,kind)=>console.warn('Independent daily evidence unavailable',day,kind);
async function savePrice(db,day,spy,session,clock,prior) {
  const fields={spy,basis:'raw',status:spy?'accepted':'unavailable',receipt:session.proof.checked,
    source_revision:session.revision,captured:isoNow(clock)};
  if(!prior)return append(db,STUDY,day,'CLOSE',fields,{limit:deadline(day)});
  if(prior.body.spy!==spy)return append(db,STUDY,day,!prior.body.spy&&spy?'RECONSTRUCTION':'REVISION',
    fields,{revision:String(session.revision),parent:prior.record_id});
}
async function capture(env,session,receipt,clock){
  const day=receipt.market_date,db=env.DB,now=clock(),ready=stamp(now);
  if(!contextOn(env)||day<start||!session||!contextRules.eligibleClock(day,now,sessions,receipt.job_name))return;
  const q=await publishedCheck(env,now);
  if(!await linked(db,session,receipt,q,now))throw Error('receipt_or_revision');
  const source=await sealed({revision:session.revision,proof:session.proof,receipt,check:q,record:session.record});
  const limit=deadline(day), attempt=await find(db,CONTEXT,day,'ATTEMPT');
  const fields={source,receipt,source_revision:session.revision,checked:q.checked_at};
  let correction=false;
  if(attempt){
    if(attempt.body.source_revision===session.revision){
      if(attempt.body.source!==source)await append(db,CONTEXT,day,'CONFLICT',{reason:'source_conflict',source});
      return;
    }
    if(q.slot!==2||session.revision<=attempt.body.source_revision)return;
    correction=true;
  }else{
    const first=await db.prepare("SELECT job_name FROM receipts465 WHERE market_date=? AND status='verified' AND symbols_verified=12 AND job_name IN ('eod_verification','correction_verification') ORDER BY id LIMIT 1").bind(day).first();
    if(first?.job_name!==receipt.job_name){
      // Earlier eligible receipt, missing journal. Never issue after a failed
      // first write, even if the new inputs would now be complete.
      if(studyOn(env))await gap(db,day,'missed_first_write');
      return report(day,'missing_first_capture');
    }
    if(!(await append(db,CONTEXT,day,'ATTEMPT',fields,{limit})).inserted)return;
  }
  const prior=correction?await find(db,CONTEXT,day,'FREEZE'):null;
  if(correction){
    const existing=await find(db,CONTEXT,day,prior?'REVISION':'RECONSTRUCTION',String(session.revision));
    if(existing){
      if(existing.body.source!==source)await append(db,CONTEXT,day,'CONFLICT',{reason:'correction_conflict',source});
      return;
    }
    if(prior?.body.checked>=q.checked_at)return;
  }
  const spy=await confirmedSpy(db,session.record,q);
  let research=studyOn(env);
  if(research)try{
    await savePrice(db,day,spy,session,clock,await find(db,STUDY,day,'CLOSE'));
  }catch{research=false;report(day,'price_persistence');}
  const observation=await observeDay(env,session,q,clock,ready);
  if(!contextRules.eligibleClock(day,clock(),sessions,receipt.job_name))throw Error('window_closed');
  if(isoNow(clock)>=limit)throw Error('late');
  const body={...observation,...fields,proof:session.proof};
  if(correction){
    const parent=prior||attempt;
    const revised={parent:parent.record_id,revision:String(session.revision)};
    await append(db,CONTEXT,day,prior?'REVISION':'RECONSTRUCTION',body,revised);
    if(studyOn(env))await gap(db,day,'first_attempt_incomplete');
    return;
  }
  const original=await append(db,CONTEXT,day,'FREEZE',body,{limit});
  const e=observation.data.escalation;
  if(e.crossing)await append(db,CONTEXT,day,'CROSSING',{...e,freeze:original.record_id,cutoff:observation.cutoff},{limit});
  if(research)await issue(db,session,observation,original.record_id,clock);
  else if(studyOn(env))await gap(db,day,'price_persistence');
  return original.inserted;
}
// Independent of provider collection. Only existing authenticated closing
// jobs reconcile missed dates. No GET can cause a write or a backdated issue.
// Only reconstruct missing path inputs from an already sealed historical
// comparison and its own authenticated receipt. No new quotes or live event.
async function repair(env,day,clock){
  const db=env.DB;
  const original=await find(db,CONTEXT,day,'FREEZE')||await find(db,CONTEXT,day,'ATTEMPT')||await find(db,CONTEXT,day,'GAP');
  if(!original||await find(db,CONTEXT,day,'CONFLICT'))return;
  const raw=await db.prepare(`SELECT i.record,i.revision,j.payload,j.row_sha256
    FROM intelligence_daily i JOIN journal465 j ON j.audit_id=i.revision WHERE i.day=?`).bind(day).first();
  if(!raw)return;
  const record=JSON.parse(raw.record),ledger=recordOf(raw);
  if(record.day!==day||ledger.reading_date_et!==day||ledger.crossCheckStatus!=='verified'||
     ledger.spy_close!==record.prints.spy||raw.row_sha256!==await auditHash(ledger))return;
  const q=await cachedCheck(db,day,2),job=q?.slot===2?'correction_verification':'eod_verification';
  if(!q||q.checked_at!==ledger.checkedAt||q.quarantine||q.yahoo_provenance_unknown||
    !contextRules.eligibleClock(day,instant(q.checked_at),sessions,job)||!validateComparison(q,day,clock())||
    !await db.prepare("SELECT 1 FROM receipts465 WHERE market_date=? AND job_name=? AND status='verified' AND symbols_verified=12").bind(day,job).first())return;
  const spy=await confirmedSpy(db,record,q),daily=verifiedDaily610(q,dates[indexByDay.get(day)-1]);
  const revision='recovered-'+raw.revision;
  if(!spy&&!Number.isFinite(daily))return;
  const part={spy,daily,source_revision:raw.revision,comparison:await sealed(q),captured:isoNow(clock)};
  if(!await find(db,CONTEXT,day,'RECONSTRUCTION',revision))
    await append(db,CONTEXT,day,'RECONSTRUCTION',part,{parent:original.record_id,revision});
  if(!studyOn(env))return;
  const base=await find(db,STUDY,day,'CLOSE')||await find(db,STUDY,day,'GAP');
  if(spy&&base&&!base.body.spy&&!await db.prepare("SELECT 1 FROM hq_context_log WHERE study=? AND day=? AND event='RECONSTRUCTION'").bind(STUDY,day).first())
    await append(db,STUDY,day,'RECONSTRUCTION',part,{parent:base.record_id,revision});
}
async function monitor(env,day,clock){
  if(!indexByDay.has(day)||day<=start)return;
  const db=env.DB;
  const seen=async(study,events)=>new Set((await db.prepare('SELECT day FROM hq_context_log WHERE study=? AND day<? AND event IN ('+events.map(()=>'?').join(',')+')')
    .bind(study,day,...events).all()).results.map(r=>r.day));
  const contexts=await seen(CONTEXT,['FREEZE','GAP']);
  const missed=dates.filter(d=>d>=start&&d<day&&!contexts.has(d)).slice(0,4);
  for(const d of missed){
    await append(db,CONTEXT,d,'GAP',{reason:'verified_freeze_absent',detected:day});
    report(d,'absent_context');
  }
  if(studyOn(env)&&day>=registration.first){
  const scored=await seen(STUDY,['ISSUE','GAP']);
  for(const d of dates.filter(d=>d>=registration.first&&d<day&&!scored.has(d)).slice(0,5))
    await gap(db,d,'missing_verified_capture',{detected:day});
  }
  const pending=await db.prepare(`SELECT a.day FROM hq_context_log a WHERE a.study=? AND a.day<?
    AND (a.event='GAP' OR (a.event='FREEZE' AND (json_extract(a.body,'$.spy') IS NULL OR json_extract(a.body,'$.daily') IS NULL)))
    AND NOT EXISTS(SELECT 1 FROM hq_context_log b WHERE b.day=a.day AND b.study=a.study AND b.event IN ('RECONSTRUCTION','REVISION','CONFLICT'))
    ORDER BY a.day DESC LIMIT 2`).bind(CONTEXT,day).all();
  for(const r of pending.results)await repair(env,r.day,clock).catch(()=>report(r.day,'repair'));
  if(studyOn(env))await mature(db,day,clock);
}
function schedule(env,ctx,clock,receipt,publish){
  if(!contextOn(env)||!ctx?.waitUntil||!indexByDay.has(receipt?.market_date)||
     ['outside_window','skipped'].includes(receipt.status))return;
  const day=receipt.market_date;
  const timeout=clock()+25,realClock=clock;
  clock=()=>{const now=realClock();if(now>timeout)throw Error('capture_timeout');return now;};
  const work=async()=>{
    if(publish){
      try{
        const value=await publish;
        if(!value)throw Error('publish_failed');
        else {
          const firstCapture=await capture(env,value,receipt,clock);
          if(receipt.status==='verified' && receipt.symbols_verified===12 && typeof official704!=='undefined'){
            try{ctx.waitUntil(official704.publish(env,value,realClock).then(ok=>{if(!ok)report(day,'display_pending');}).catch(()=>report(day,'display_failed')));}
            catch{report(day,'display_dispatch_failed');}
          }
          // A failure of a slow series never creates a price or study gap.
          try {
            if(firstCapture && receipt.status==='verified' && receipt.symbols_verified===12 &&
               contextRules.eligibleClock(day,clock(),sessions,receipt.job_name)&&
               allowed('HQ_CAPITAL_DISABLED',env))
              ctx.waitUntil(capital82.collect(env.DB,day,realClock,env.FRED_API_KEY).catch(()=>report(day,'capital')));
          } catch { report(day,'capital'); }
        }
      }catch{
        report(day,'capture_failure');
        if(studyOn(env)&&day>=registration.first)
          await gap(env.DB,day,'incomplete_capture').catch(()=>report(day,'gap_write'));
      }
    }
    await monitor(env,day,clock);
  };
  // Every vendor request has its own abort deadline. No failure propagates
  // to the existing shared promise, receipt, six-1 capture or scheduler.
  try{
    let timer;
    const expiry=new Promise(resolve=>{timer=setTimeout(()=>{report(day,'timeout');resolve();},25000);});
    ctx.waitUntil(Promise.race([work(),expiry]).catch(()=>report(day,'reconcile_failure')).finally(()=>clearTimeout(timer)));
  }catch{report(day,'unavailable_context');}
}
async function eligibleToday(env,day,now,archive,verified) {
  const absent=why=>unavailable610(day,why);
  if(!contextOn(env)||!allowed('HQ_CONTEXT_DISPLAY_DISABLED',env))return absent('Context paused');
  const db=env.DB;
  if(archive&&(!indexByDay.has(day)||day<registration.through.through||day>sectorDay(now)))return absent('Outside dated journal');
  const q=archive?await cachedCheck(db,day,2):await publishedCheck(env,now);
  if(archive&&q){
    validateComparison(q,day,now);
    if(q.slot===2&&!q.yahoo_lineage&&!q.yahoo_reuse)return absent('No dated comparison lineage');
  }
  if(q?.state!=='verified'||q.day!==day||q.yahoo_provenance_unknown||q.quarantine)return absent('Awaiting dual-feed verification');
  const tip=archive?await db.prepare("SELECT * FROM journal465 WHERE json_extract(payload,'$.reading_date_et')=? ORDER BY audit_id DESC LIMIT 1").bind(day).first():await auditTip(db);
  if(!tip)return absent('Missing close evidence');
  const row=recordOf(tip);
  if(row.reading_date_et!==day||row.checkedAt!==q.checked_at||row.crossCheckStatus!=='verified'||
     tip.row_sha256!==await auditHash(row))return absent('Close revision mismatch');
  verified.row=row;
  const event=await find(db,CONTEXT,day,'FREEZE');
  if(!event&&day===registration.through.through&&registration.through.head===tip.row_sha256&&registration.through.captured<=stamp(now))
    return reviewedSeed();
  if(!event||await find(db,CONTEXT,day,'CONFLICT'))return absent('No eligible capture for this close');
  const original=event.body;
  const selected=original.source_revision===tip.audit_id ? original :
    (await find(db,CONTEXT,day,'REVISION',String(tip.audit_id)))?.body;
  if(!selected||selected.source_revision!==tip.audit_id||selected.checked!==q.checked_at||selected.hashes?.comparison!==await sealed(q)||
     selected.data?.day!==day||!validEnvelope(selected)||selected.cutoff>stamp(now)||
     !exact(selected.cutoff)||selected.cutoff>=deadline(day)||selected.availableAt>selected.cutoff||
     (selected!==original&&selected.parent!==event.record_id))return absent('Unverified or missing context revision');
  const data=structuredClone(selected.data);
  // Preserve the registered crossing, including its historical inclusive convention.
  // New advisory views alone require knowledge strictly before the capture cutoff.
  if(selected.sources?.advisory_clock===1){
    if(await sealed(selected.sources)!==selected.hashes.sources)return absent('Input receipt mismatch');
    const cal=dates.slice(0,indexByDay.get(day)+1);
    const args={sessions:cal,cutoff:selected.cutoff,rows:selected.sources.rate_prints,strict:true};
    const paired=contextRules.rates(args),preview=contextRules.rates({...args,preview:true});
    data.tightening=paired.tightening;
    if(data.escalation.armed){
      data.escalation.preview_bps=preview.curve.bps??null;
      data.escalation.preview_dates=preview.curve.days??[];
    }
  }
  if(data.allocation_authority_pct!==0||data.changes_the_share!==false||
     ![data.joint,data.tightening,data.dispersion,data.escalation].every(x=>x?.allocation_authority_pct===0))
    return absent('Invalid context record');
  if(data.escalation.crossing||original.data.escalation.crossing){
    const frozen=await find(db,CONTEXT,day,'CROSSING');
    if(!frozen||frozen.body.freeze!==event.record_id||
        frozen.body.result!==data.escalation.result||frozen.body.anchorDay!==data.escalation.anchorDay)
      return {...data,escalation:observed610('Unavailable',{asOf:day,crossing:!!original.data.escalation.crossing,result:'abstained',reason:'Comparison under review'})};
    // The first crossing is never repriced by a later correction.
    return {...data,escalation:original.data.escalation};
  }
  return data;
}

function jointRanks(rows,joint){
  const series=k=>rows.slice(0,-1).map(row=>row[k]).filter(positive).slice(-756);
  if(rows.at(-1)?.[1]!==joint.move||rows.at(-1)?.[2]!==joint.vix||
     series(1).length!==756||series(2).length!==756)return {};
  return {move_rank:priorRank82(joint.move,series(1)),vix_rank:priorRank82(joint.vix,series(2))};
}
// Serve a previous alert only from its original, intact first print.
// Do not promote a reconstruction, correction, or an expired episode.
async function attachWatch(db,data){
  const e=data.escalation,origin=e?.spentOn;
  const age=indexByDay.get(data.day)-indexByDay.get(origin);
  if(e?.result!=='already_seen'||!(age>=1&&age<21))return;
  const [event,original,conflict]=await Promise.all(['CROSSING','FREEZE','CONFLICT'].map(key=>find(db,CONTEXT,origin,key)));
  const lock=original?.body.data?.escalation;
  if(!conflict&&event&&lock?.result==='flagged'&&event.body.freeze===original.record_id&&
    event.body.result===lock.result&&lock.asOf===origin&&lock.spentOn===origin&&
    lock.anchorDay===e.anchorDay&&lock.anchorClose===e.anchorClose)data.locked_watch=lock;
}
async function read(env,day,now,archive=false){
  const verified={};
  const data=await eligibleToday(env,day,now,archive,verified);
  if(!data.as_of)return data;
  priorDispersion701(data,now);
  const db=env.DB;
  try{
    if(typeof sourceAudit88==="function"&&verified.row&&data.as_of){
      const current=await db.prepare("SELECT revision,json_extract(record,'$.proof88') AS id FROM intelligence_daily WHERE day=?").bind(day).first();
      if(current?.id){
        const evidence=await sourceAudit88(db,day,current.revision,now);
        const disputed=!evidence||evidence.disputed||!advisory88.matches(evidence,current.id)||current.revision!==verified.row.row_id;
        if(disputed||evidence.blocked.includes("gold"))data.gold_pct=null;
        if(disputed||evidence.blocked.includes("equityVol")||evidence.blocked.includes("bondVol"))
          data.joint=absent610("Paired volatility proof unavailable");
        if(disputed||evidence.blocked.includes("percentile"))data.rv_withheld=true;
      }
    }
  }catch{data.gold_pct=null;data.joint=absent610("Observation receipt unavailable");data.rv_withheld=true;}
  try{data.flat=await flatRadarSpread(db,day,verified.row);}
  catch{data.flat=null;report(day,'flat_history');}
  try{await attachWatch(db,data);}catch{report(day,'watch_history');}
  if(allowed('HQ_CAPITAL_DISABLED',env))data.capital=await capital82.read(db,day,archive?Math.min(now*1000,Date.parse(data.as_of)):now*1000,archive);
  try{
    if(data.vintage&&Number.isFinite(data.joint.vix))
      data.joint={...data.joint,...jointRanks(await chartHistory(db,'T11',day,true),data.joint)};
  }catch{report(day,'joint_history');}
  try{
    const rv=await db.prepare('SELECT rv FROM intelligence_daily WHERE day=?').bind(day).first();
    if(!data.rv_withheld&&Number.isFinite(rv?.rv)){
      const prior=await db.prepare('SELECT count(rv) n, count(CASE WHEN rv<=? THEN 1 END) lo FROM intelligence_daily WHERE day<?').bind(rv.rv,day).first();
      const sample=intelSeed.vols;
      data.rv_rank=100*(sample.filter(x=>x<=rv.rv).length+prior.lo)/(sample.length+prior.n);
    }
  }catch{report(day,'rank_history');}
  return data;
}

// Separate retrospective adapter. Never passes through the issuance or study paths.
async function reconstruct711(env,seed,record,cached){
  if(!contextOn(env)||!allowed('HQ_CONTEXT_DISPLAY_DISABLED',env))throw Error('Context paused');
  const {day,at,sector}=seed,t=indexByDay.get(day),cal=dates.slice(0,t+1);
  const items=await Promise.all(['DFII10','T10YIE','DGS10','DFF'].map(async name=>{
    const v=await cached(name);
    if(!v)return [name,[]];
    return [name,contextRules.prints81(name,v.csv,v.received,await sealed([name,v.csv]),dates[t-65],dates[t-1])
      .map(x=>({...x,availableAt:v.received,validatedAt:v.received}))];
  }));
  const rates=contextRules.rateTable(cal,Object.fromEntries(items));
  const daily=dispersionDay610(sectorSymbols.map(k=>sector.adjusted[k].slice(-2)));
  const history=new Map([[day,{spy:record.prints.spy,daily}]]);
  const vol=await chartHistory(env.DB,'T11',day,true).catch(()=>[]);
  const joint=record.prints.vix===vol.at(-1)?.[2]&&record.prints.move===vol.at(-1)?.[1]?
    joint610(vol,day):absent610('No same-session pair');
  if(Number.isFinite(joint.move))Object.assign(joint,jointRanks(vol,joint));
  const data=assemble(day,history,priceTape(history,day),rates,at,joint,record.context67.gold);
  if(allowed('HQ_CAPITAL_DISABLED',env))data.capital=await capital82.read(env.DB,day,Date.parse(at),true);
  return {...data,as_of:at,rv_rank:record.inputs.rv20_pct,gold_source:'Tiingo EOD adjusted GLD close',
    vintage:'Historical basis · reviewed after settlement'};
}
