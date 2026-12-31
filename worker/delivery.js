// Only the authenticated scheduled routes call deliverOnce. Never settle from a read.
const delivery90=(()=>{
  function jobs(day){
    const r=sessions[indexByDay.get(day)];
    return r?[r[2]-r[1]===12600?'early_close':'eod_close','eod_verification','correction_verification']:[];
  }
  const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
  const delta=(now,name)=>mins(eodClock.format(new Date(now*1000)))-mins(scheduledJobs[name]);
  const trace=(db,day,name,now,phase,detail=null)=>db.prepare(
    'INSERT INTO hq_delivery_trace(day,job,at,phase,detail) VALUES(?,?,?,?,?)'
  ).bind(day,name,now,phase,detail);
  const existing=(db,day,name)=>db.prepare("SELECT job_name,market_date,run_at_et,status,symbols_verified FROM receipts465 WHERE market_date=? AND job_name=? AND status NOT IN ('outside_window','skipped') ORDER BY id LIMIT 1").bind(day,name).first();
  async function plan(db,day){
    const start=indexByDay.get(day);
    if(start==null)return;
    const batch=dates.slice(start,start+6).flatMap(d=>jobs(d).map(job=>db.prepare(
      'INSERT OR IGNORE INTO hq_due_jobs(day,job,due) VALUES(?,?,?)').bind(d,job,scheduledJobs[job])));
    await db.batch(batch);
  }
  async function deliverOnce(env,now,ctx,clock,name,work=performScheduled){
    const db=env.DB,day=et(now).day;
    if(!jobs(day).includes(name))return runScheduled(env,now,ctx,clock,name);
    await plan(db,day);
    now=Math.floor(clock());
    if(et(now).day!==day)return {duplicate:true,status:'date_changed'};
    const offset=delta(now,name);
    if(offset<0||offset>=75){
      await trace(db,day,name,now,'rejected',offset<0?'early':'expired').run();
      const result=await runScheduled(env,now,ctx,clock,name);
      return name==='correction_verification'?result:{...result,retry_at_et:offset<0?day+' '+scheduledJobs[name]:null};
    }
    if(name==='correction_verification'){
      // Its own unique delivery and recovery journal are authoritative.
      await enforceClosingEvidence(db,now);
      return runScheduled(env,now,ctx,clock,name);
    }
    const claim=await db.prepare("UPDATE hq_due_jobs SET claimed=? WHERE day=? AND job=? AND claimed IS NULL AND NOT EXISTS (SELECT 1 FROM receipts465 WHERE market_date=? AND job_name=? AND status NOT IN ('outside_window','skipped'))")
      .bind(now,day,name,day,name).run();
    if(!claim.meta.changes){
      const receipt=await existing(db,day,name);
      return {duplicate:true,receipt:receipt??null,status:receipt?'recorded':'reconcile_only'};
    }
    await trace(db,day,name,now,'claimed').run();
    // Never reclaim a possibly spent reservation. An uncertain writer is escalated.
    await enforceClosingEvidence(db,now);
    const started=Math.floor(clock());
    if(et(started).day!==day||delta(started,name)<0||delta(started,name)>=75){
      await trace(db,day,name,started,'expired').run();
      return {status:'window_closed',duplicate:true};
    }
    return work(env,started,ctx,clock,name,async receipt=>{
      const result=await db.batch([
        db.prepare('INSERT INTO receipts465(job_name,run_at_et,market_date,status,symbols_verified) VALUES(?,?,?,?,?)')
          .bind(name,receipt.run_at_et,day,receipt.status,receipt.symbols_verified),
        trace(db,day,name,clock(),'completed',receipt.status)
      ]);
      return {inserted:result[0].meta.changes===1};
    });
  }
  async function audit(db,now){
    const local=et(now).day,ref=dates.filter(d=>d<=local).slice(-61);
    const rows=(await db.prepare("SELECT market_date,job_name,run_at_et,status,symbols_verified FROM receipts465 WHERE market_date>=? ORDER BY id").bind(ref[0]).all()).results;
    const lock=(await db.prepare("SELECT DISTINCT reading_date_et day FROM book45 WHERE reading_date_et>=?").bind(ref[0]).all()).results;
    const due=(await db.prepare('SELECT day,job,claimed FROM hq_due_jobs WHERE day>=? AND day<=?').bind(ref[0],local).all()).results;
    const probes=(await db.prepare('SELECT day,slot,started,result FROM hq_close_stages WHERE day=? ORDER BY started').bind(local).all()).results;
    const events=ref.flatMap(day=>jobs(day).map(job=>{
      const elapsed=day===local?delta(now,job):1440;
      const tries=rows.filter(r=>r.market_date===day&&r.job_name===job);
      const receipt=tries.find(r=>!['outside_window','skipped'].includes(r.status));
      const claim=due.find(d=>d.day===day&&d.job===job)?.claimed;
      const actual=receipt?mins(receipt.run_at_et.slice(11,16))-mins(scheduledJobs[job]):null;
      const timely=actual!==null&&actual>=0&&actual<75;
      const count=receipt?.symbols_verified??null;
      const verified=timely&&receipt.status==='verified'&&count===(job.endsWith('verification')?12:6);
      return {day,job,due:scheduledJobs[job],expected:elapsed>=0,claimed:claim?stamp(claim):null,
        core_saved:lock.some(x=>x.day===day),rejected:tries.filter(x=>x.status==='outside_window').length,
        receipt_at:receipt?.run_at_et??null,status:receipt?.status??(elapsed<0?'scheduled':claim?'claimed':'missing'),
        verified,timely,count,escalate:receipt?!verified:elapsed>=5||tries.length>0};
    }));
    const windows=[20,60].map(n=>{
      const days=ref.filter(d=>events.some(x=>x.day===d&&x.expected)).slice(-n);
      const all=events.filter(x=>days.includes(x.day)&&x.expected);
      return {sessions:days.length,from:days[0],through:days.at(-1),due:all.length,timely:all.filter(x=>x.timely).length,
        comparisons_due:all.filter(x=>x.job.endsWith('verification')).length,
        full:all.filter(x=>x.verified&&x.count===12).length,coverage_from:rows[0]?.market_date??null};
    });
    return {day:local,allocation_authority_pct:0,windows,events:events.slice(-9),
      probes:probes.map(r=>({slot:r.slot,started:stamp(r.started),status:JSON.parse(r.result||'null')?.status??'unfinished',reason:JSON.parse(r.result||'null')?.reason??null}))};
  }
  return {deliverOnce,audit,jobs,delta};
})();
