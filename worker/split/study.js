// No public handler. Models use a common complete panel. Issuance, price
// coverage and outcome maturity are deliberately separate.
const math=sixMath(), seven=sixEvidence(math,null), columns=registration.provenance.fields;
const zeroFeatures=()=>Object.fromEntries(columns.map(k=>[k,null]));
const inQuarter=day=>dates.find(d=>model.quarter(d)===model.quarter(day));
const bit=v=>v===0||v===1;
function trainSeed(){
  return registration.packed.map(([i,v])=>({
    date:dates[i],valid:1,due:dates[i+63],known:dates[i+63],y63:v&1,
    ...Object.fromEntries(columns.map((k,j)=>[k,(v>>(9-j))&1]))
  }));
}
async function inputsBefore(db,first){
  const records=await history(db,STUDY,registration.first,first,['ISSUE','OUTCOME63','CONFLICT']);
  const disputed=new Set(records.filter(r=>r.event==='CONFLICT').map(r=>r.day));
  const outcomes=new Map(records.filter(r=>r.event==='OUTCOME63').map(r=>[r.day,r.body]));
  const complete=trainSeed();
  for(const {day,event,body} of records){
    if(event!=='ISSUE'||day>=first||disputed.has(day))continue;
    const o=outcomes.get(day);
    if(!o||o.known>=first||o.known<o.due||o.due!==dates[indexByDay.get(day)+63]||!bit(o.result?.event))continue;
    if(!columns.every(k=>bit(body.row?.[k])))throw Error('bad_training_row');
    complete.push({...body.row,date:day,valid:1,known:o.known,due:o.due,y63:o.result.event});
  }
  return complete;
}
async function register(db,day,clock){
  if(!/^[0-9a-f]{40}$/.test(registration.revision))throw Error('unregistered_source');
  const origin=registration.first;
  const current=await find(db,STUDY,origin,'FREEZE');
  if(current){
    if(JSON.stringify(current.body.protocol)!==JSON.stringify(registration.provenance))throw Error('protocol_conflict');
    return current;
  }
  return append(db,STUDY,origin,'FREEZE',{protocol:registration.provenance,rollout_session:day,
    first_eligible:day>origin?day:origin,source_commit:registration.revision,
    knowledge:'Historical seed is revised, known on due date. Prospective outcomes use actual knowledge dates.',
    registered:isoNow(clock)}, {limit:deadline(day)});
}
async function quarterly(db,day,clock){
  const protocol=await register(db,day,clock);
  const first=day<registration.first ? registration.first : inQuarter(day);
  let entry=await find(db,STUDY,first,'FIT');
  if(!entry){
    const rows=await inputsBefore(db,first);
    const fit=first===registration.first?registration.fit:model.fitQuarter(rows,first);
    const signature=await sealed(fit);
    if(first===registration.first&&signature!==registration.provenance.coefficients)throw Error('initial_fit_mismatch');
    entry=await append(db,STUDY,first,'FIT',{fit,signature,protocol_id:protocol.record_id,source:registration.revision,
      fields:columns,training:await sealed(rows),created:isoNow(clock)}, {limit:deadline(day)});
  }
  const {fit,signature,fields,protocol_id}=entry.body;
  if(protocol_id!==protocol.record_id||fit.firstSession!==first||fit.quarter!==model.quarter(first)||
     fit.n<756||!(fit.positives>0&&fit.positives<fit.n)||fit.frequency!==fit.positives/fit.n||
     JSON.stringify(fields)!==JSON.stringify(columns)||signature!==await sealed(fit)||
     first===registration.first&&signature!==registration.provenance.coefficients||
     await find(db,STUDY,first,'CONFLICT'))throw Error('fit_proof');
  return entry;
}
function warningRow(record,context){
  const row=zeroFeatures();
  if(record){
    const snap=intelligenceSnapshot(record,intelEvidence);
    Object.assign(row,seven.warnings(record,snap));
    for(const key of columns.slice(0,7))if(!bit(row[key]))row[key]=null;
    // Missing price dates must never promote an otherwise valid bit.
    const day=record.day,a=record.asOf||{};
    if(a.spy!==day||!Number.isFinite(record.prints?.spy))row.trend=null;
    if(a.hyg!==day||a.lqd!==day)row.credit=null;
    if(a.vix!==day||a.vix3m!==day)row.vol=null;
    if(a.move!==day||a.y10!==day||!indexByDay.has(a.t10y3m)||a.t10y3m>day)row.rates=null;
  }
  const t=context?.tightening,d=context?.dispersion;
  if(t?.state==='Tightening'||t?.state==='Clear')row.tight=+(t.state==='Tightening');
  if(d?.day===record?.day && (d?.state==='High Dispersion'||d?.state==='Clear'))row.disp=+(d.state==='High Dispersion');
  return row;
}
function forecasts(fit,row,day,availableAt,cutoff){
  const s=model.scoreShadow(fit,{...row,date:day,verified:true,receiptDay:day,asOfDay:day,availableAt,cutoff});
  if(s.status==='unavailable')return s;
  if(![s.base,s.rate,s.sector,s.pair].every(v=>v===null||(Number.isFinite(v)&&v>=0&&v<=1)))throw Error('invalid_probability');
  return {...s,frequency:fit.frequency,sectorSwitch:s.split?s.sector:s.base,rateSwitch:s.split?s.rate:s.base};
}
async function gap(db,day,reason,fields={}){
  if(day<registration.first||!indexByDay.has(day))return;
  const due=dates[indexByDay.get(day)+63]??null;
  if(await db.prepare("SELECT 1 FROM hq_context_log WHERE study=? AND day=? AND event IN ('ISSUE','GAP')").bind(STUDY,day).first())return;
  await append(db,STUDY,day,'GAP',{reason,due,row:zeroFeatures(),missing:columns,...fields});
}
async function issue(db,session,observation,contextID,clock){
  const {day,record}=session;
  let fit;
  try{fit=await quarterly(db,day,clock);}catch{await gap(db,day,'fit_or_registration_unavailable');throw Error('fit_or_registration_unavailable');}
  if(day<registration.first)return;
  const due=dates[indexByDay.get(day)+63];
  if(!due||isoNow(clock)>deadline(day))return gap(db,day,'due_or_clock_unavailable');
  if(await find(db,STUDY,day,'GAP'))return;
  const row=warningRow(record,observation.data);
  const missing=columns.filter(k=>!bit(row[k]));
  const forecast=forecasts(fit.body.fit,row,day,observation.availableAt,observation.cutoff);
  const audit={due,forecast,missing,row,source_commit:registration.revision,cutoff:observation.cutoff,
    availableAt:observation.availableAt,snapshot_id:contextID,fit_id:fit.record_id,
    fit_hash:fit.body.signature,source_hashes:observation.hashes,issued:isoNow(clock)};
  if(missing.length||forecast.status!=='eligible')return gap(db,day,forecast.reason||'missing_inputs',audit);
  await append(db,STUDY,day,'ISSUE',audit,{limit:deadline(day)});
}
async function mature(db,day,clock){
  if(indexByDay.get(day)<indexByDay.get(registration.first)+63)return;
  // Bound work during restarts. Select only unscored origins, including
  // partial records for which individual control forecasts were available.
  const last=dates[indexByDay.get(day)-63];
  // Count complete dated paths before limiting the batch. An ancient hole
  // cannot block more recent labels, nor leave a repaired origin stranded.
  const pending=await db.prepare(`SELECT a.day FROM hq_context_log a
    WHERE a.study=? AND a.day<=? AND a.event IN ('ISSUE','GAP') AND
    NOT EXISTS (SELECT 1 FROM hq_context_log b WHERE b.study=a.study AND b.day=a.day AND b.event='OUTCOME63')
    AND NOT EXISTS (SELECT 1 FROM hq_context_log c WHERE c.study=a.study AND c.day=a.day AND c.event='CONFLICT')
    AND (SELECT COUNT(DISTINCT p.day) FROM hq_context_log p WHERE p.study=a.study
      AND p.day BETWEEN a.day AND json_extract(a.body,'$.due') AND p.event IN ('CLOSE','RECONSTRUCTION')
      AND json_extract(p.body,'$.spy') IS NOT NULL)=64
    AND NOT EXISTS (SELECT 1 FROM hq_context_log b WHERE b.study=a.study AND b.day BETWEEN a.day AND json_extract(a.body,'$.due') AND b.event='CONFLICT')
    ORDER BY a.day LIMIT 5`).bind(STUDY,last).all();
  if(!pending.results.length)return;
  const rows=await history(db,STUDY,pending.results[0].day,dates[indexByDay.get(pending.results.at(-1).day)+63],['CLOSE','RECONSTRUCTION','CONFLICT']);
  const prints=new Map(),omit=new Set();
  for(const r of rows){
    if(r.event==='CONFLICT')omit.add(r.day);
    if(r.event==='CLOSE'||(r.event==='RECONSTRUCTION'&&!prints.get(r.day)?.body.spy&&r.body.spy))
      prints.set(r.day,r);
  }
  let n=0;
  for(const origin of pending.results){
    const i=indexByDay.get(origin.day),path=dates.slice(i,i+64);
    if(path.length!==64||path.some(d=>omit.has(d)))continue;
    if(path.some(d=>!prints.get(d)?.body.spy))continue;
    const result=math.target(path.map(d=>Number(prints.get(d).body.spy)),63);
    if(!result)continue;
    const captured=isoNow(clock),known=et(instant(captured)).day;
    await append(db,STUDY,origin.day,'OUTCOME63',{due:path[63],captured,known,result,
      pathDigest:await sealed(path.map(d=>prints.get(d).record_id))});
    if(++n===5)break;
  }
}
