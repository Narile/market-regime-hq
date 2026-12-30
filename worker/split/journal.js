// Private namespace. D1 owns stored_at. SQL makes original events immutable
// even for INSERT OR REPLACE. An observation cutoff and a write deadline
// serve different purposes: both are persisted.
const CONTEXT='hq-context-2', STUDY='hq-split-1';
const boundary={allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
const disabled=(env,key)=>['1','true','off'].includes(String(env[key]).toLowerCase());
const exact=x=>typeof x==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString()===x;
const isoNow=clock=>stamp(clock());
const deadline=day=>stamp(sessions[indexByDay.get(day)][1]+12*3600-.001);
const allowed=(key,env)=>!disabled(env,key);
const sealed=async obj=>{
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(obj)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
};
function validEnvelope(body){
  return body && indexByDay.has(body.day) && [CONTEXT,STUDY].includes(body.study) &&
    Object.entries(boundary).every(([k,v])=>body[k]===v);
}
async function decode(r) {
  if(!r)return null;
  const b=JSON.parse(r.body);
  if(!validEnvelope(b)||b.event!==r.event||b.study!==r.study||b.day!==r.day||
     !exact(r.stored_at)||b.revision!==r.revision||b.parent!==r.parent||
     b.deadline!==r.cutoff||await sealed(b)!==r.record_id)throw Error('invalid_evidence');
  return {...r,body:b};
}
async function find(db,study,day,event,rev='first'){
  return decode(await db.prepare('SELECT * FROM hq_context_log WHERE study=? AND day=? AND event=? AND revision=?')
    .bind(study,day,event,rev).first());
}
async function append(db,study,day,event,fields,options={}){
  const {parent=null,revision='first',limit=null}=options;
  const body={...fields,study,day,event,revision,parent,deadline:limit,...boundary};
  if(!validEnvelope(body)||!revision|| (limit!==null&&!exact(limit)))throw Error('invalid_envelope');
  if(!parent&&['REVISION','RECONSTRUCTION'].includes(event))throw Error('missing_parent');
  if(parent){
    const prior=await decode(await db.prepare('SELECT * FROM hq_context_log WHERE record_id=?').bind(parent).first());
    if(!prior||prior.day!==day||prior.study!==study||!['REVISION','RECONSTRUCTION'].includes(event))throw Error('invalid_parent');
  }
  if(['ATTEMPT','FREEZE','CLOSE','ISSUE','CROSSING','FIT'].includes(event)&&!limit)throw Error('missing_deadline');
  if(event==='OUTCOME63'&&(study!==STUDY||fields.due!==dates[indexByDay.get(day)+63]||
     !indexByDay.has(fields.due)||!exact(fields.captured)||et(instant(fields.captured)).day!==fields.known||
     fields.known<fields.due||!Number.isFinite(fields.result?.drawdown)||![0,1].includes(fields.result.event)))
    throw Error('invalid_outcome');
  if(event==='ISSUE'&&(!fields.forecast||fields.forecast.status!=='eligible'||fields.due!==dates[indexByDay.get(day)+63]||
     !exact(fields.cutoff)||!exact(fields.availableAt)||!exact(fields.issued)||fields.availableAt>fields.cutoff||
     fields.issued<fields.cutoff||fields.issued>limit||!fields.fit_id||!fields.snapshot_id))throw Error('invalid_issue');
  const id=await sealed(body);
  try{
    const write=await db.prepare('INSERT INTO hq_context_log(study,day,event,revision,parent,cutoff,record_id,body) VALUES(?,?,?,?,?,?,?,?)')
      .bind(study,day,event,revision,parent,limit,id,JSON.stringify(body)).run();
    if(write.meta.changes!==1)throw Error('not_written');
    return {record_id:id,body,inserted:true};
  }catch(error){
    const existing=await find(db,study,day,event,revision);
    if(existing?.record_id===id)return existing;
    if(existing && event!=='CONFLICT'){
      if(!await find(db,study,day,'CONFLICT'))
        await append(db,study,day,'CONFLICT',{original:existing.record_id,rejected:id,type:event});
      throw Error('conflicting_duplicate');
    }
    throw error;
  }
}
async function history(db,study,from,to,events){
  const slots=events.map(()=>'?').join(',');
  const data=await db.prepare('SELECT * FROM hq_context_log WHERE study=? AND day BETWEEN ? AND ? AND event IN ('+slots+') ORDER BY day,stored_at,event')
    .bind(study,from,to,...events).all();
  return Promise.all(data.results.map(decode));
}
function inputTimeOK(session,receipt,q,now){
  const {day,record,revision,proof}=session||{},slot=receipt?.job_name==='eod_verification'?1:2;
  const times=[proof?.asOf,proof?.checked,proof?.settled];
  if(!record||record.day!==day||day!==receipt?.market_date||receipt.status!=='verified'||receipt.symbols_verified!==12||
     !Number.isSafeInteger(revision)||revision<0||!times.every(exact)||!Array.isArray(q?.checks)||q.checks.some(x=>x.yahooDate!==day||x.tiingoDate!==day||x.status!==200||x.yahooSource!=='Yahoo Finance'||x.tiingoSource!=='Tiingo EOD')||!indexByDay.has(day)||
     q?.slot!==slot||q.checked_at!==proof.checked||q.state!=='verified'||q.quarantine||q.yahoo_provenance_unknown||
     q.yahoo_unresolved?.length||q.day!==day||q.max_core_bps!==proof.max||!contextRules.eligibleClock(day,now,sessions,receipt.job_name)||
     !contextRules.eligibleClock(day,instant(proof.checked),sessions,receipt.job_name)||
     instant(proof.asOf)<sessions[indexByDay.get(day)][2] || proof.asOf>proof.checked ||
     proof.checked>proof.settled||instant(proof.settled)>now||!proof.versions?.base_me||!proof.versions?.extra_patient_me)return false;
  try{return !!validateComparison(q,day,now);}catch{return false;}
}
async function linked(db,session,receipt,q,now){
  if(!inputTimeOK(session,receipt,q,now))return false;
  const {day,revision,record,proof}=session;
  const [tip,match,obs]=await Promise.all([auditTip(db),
    db.prepare("SELECT run_at_et FROM receipts465 WHERE market_date=? AND job_name=? AND status='verified' AND symbols_verified=12 ORDER BY id LIMIT 1").bind(day,receipt.job_name).first(),
    db.prepare('SELECT revision,record FROM intelligence_daily WHERE day=?').bind(day).first()]);
  if(tip?.audit_id!==revision||!match||match.run_at_et!==receipt.run_at_et||obs?.revision!==revision||
      JSON.stringify(record)!==obs.record)return false;
  const x=recordOf(tip);
  return x.reading_date_et===day&&x.crossCheckStatus==='verified'&&x.checkedAt===proof.checked&&
    x.write_timestamp_utc===proof.settled&&x.spy_close===record.prints.spy&&
    x.maxCrossCheckBps===proof.max&&tip.row_sha256===await auditHash(x);
}
