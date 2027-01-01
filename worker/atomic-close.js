// The only commit point for display editions is an insert. Neither the
// staging jobs nor a dashboard request can write a decision or run settlement.
const official704=(()=>{
  const names=['growth-dollar','corr-triangle','vix-curve-radar','yield-curve'];
  const panels=new Set([...names,'market-context','intelligence-snapshot','independence','sector-breadth']);
  const stampOf=e=>e.day+'.'+e.revision;
  const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),
    n=>n.toString(16).padStart(2,'0')).join('');
  const revisionSQL="SELECT * FROM journal465 WHERE json_extract(payload,'$.reading_date_et')=? ORDER BY audit_id DESC LIMIT 1";
  async function cert(db,edition,now,unapproved=false){
    const {day,revision,seal}=edition;
    const tip=await db.prepare(revisionSQL).bind(day).first();
    if(!tip||tip.audit_id!==revision||tip.row_sha256!==seal)return null;
    const record=recordOf(tip);
    if(record.crossCheckStatus!=='verified'||await auditHash(record)!==seal)return null;
    const q=await cachedCheck(db,day,record.checkSlot);
    if(!q||q.state!=='verified'||q.quarantine||q.yahoo_provenance_unknown||
      q.checked_at!==record.checkedAt||q.slot!==record.checkSlot||
      (q.slot===2&&!q.yahoo_lineage&&!q.yahoo_reuse))return null;
    validateComparison(q,day,now);
    const open=await db.prepare("SELECT details FROM discrepancies46 WHERE day=? AND reviewed IS NULL").bind(day).first();
    if(open&&!(unapproved&&JSON.parse(open.details).reason==='final_confirmation_missing'))return null;
    return q;
  }
  function checkPanels(day,p,legacy=false){
    const g=p['growth-dollar'],tri=p['corr-triangle'],curve=p['vix-curve-radar'],slope=p['yield-curve'];
    const items=[g?.growth_dollar_quad,tri?.corr_triangle,curve?.vix_curve_radar,slope?.yield_curve];
    if(items.some((x,i)=>!x||x.allocation_authority_pct!==0||(i===3?x.as_of:x.as_of_live)!==day||x.stale))return false;
    if(p['sector-breadth']?.day!==day||!tri.verification?.checked)return false;
    const proof=uupEvidence(g.verification,items[0].metrics.uup_dist_ma126_pct);
    if(!proof?.checked||!Number.isFinite(proof.uup_divergence_bps))return false;
    // UUP history is observational. Its distribution disagreement stays in
    // the response and never vetoes an otherwise verified daily edition.
    // Preserve same-session spot checks and require native adjusted fields.
    return legacy||(proof.yahoo_field==='indicators.adjclose[0].adjclose'&&proof.tiingo_field==='adjClose');
  }
  function complete(day,c,i,m){
    return c?.day===day&&!!c.as_of&&c.changes_the_share===false&&c.allocation_authority_pct===0&&
      [c.joint,c.tightening,c.dispersion,c.escalation,c.capital?.privateMoney].every(r=>r?.allocation_authority_pct===0&&r.state&&
        !/unavailable|halted/i.test(r.state))&&Number.isFinite(c.escalation.prior_dispersion?.disp21)&&
      i?.as_of_et===day&&i.evidence_status==='COMPLETE'&&!i.missing_inputs.length&&
      i.macro?.tile10?.halted===false&&Number.isFinite(i.macro.tile10.d_tp126)&&
      ['gold','iwm_spy','ief_single_worst_day'].every(k=>Number.isFinite(i.display_inputs?.[k]))&&
      i.clusters.B_credit_breadth.iwm_status==='ok'&&m?.metrics.through===day&&m.verified&&
      m.matrix?.missing?.length===0&&m.matrix.families.every(x=>typeof x==='boolean')&&typeof m.matrix.narrow==='boolean';
  }
  async function select(db,now,pin){
    if(pin&&!/^\d{4}-\d\d-\d\d\.\d{1,12}$/.test(pin))throw Error('Invalid edition');
    const found=await (pin?db.prepare('SELECT * FROM hq_official_closes WHERE day=? AND revision=?').bind(...pin.split('.')):
      db.prepare('SELECT * FROM hq_official_closes ORDER BY day DESC,revision DESC LIMIT 1')).first();
    let entry;
    if(found){
      if(await sha(found.body)!==found.digest||instant(found.published)>now)throw Error('Invalid publication digest');
      entry=JSON.parse(found.body);
      if(entry.day!==found.day||entry.revision!==found.revision||entry.seal!==found.seal||
        entry.published!==found.published||!checkPanels(entry.day,entry.panels))throw Error('Invalid edition');
    }else if(typeof archive704!=='undefined'&&sectorDay(now)>=archive704.day&&(!pin||pin===stampOf(archive704))){
      const present=await db.prepare('SELECT audit_id FROM journal465 WHERE audit_id=? AND row_sha256=?')
        .bind(archive704.revision,archive704.seal).first();
      if(present){
        entry={...archive704,panels:structuredClone(archive704.panels),legacy:true};
        if(!checkPanels(entry.day,entry.panels,true))throw Error('Archived panel date');
      }
    }
    if(!entry){if(pin)throw Error('Unknown edition');return null;}
    const q=await cert(db,entry,now);
    if(!q){
      // Never expose a newly disputed close. Prior releases remain available,
      // including while a same-day correction is being captured. A pinned
      // reader must refresh rather than silently receiving a different date.
      if(pin)throw Error('Superseded or disputed edition');
      const prior=await db.prepare("SELECT day,revision FROM hq_official_closes WHERE day<? ORDER BY day DESC,revision DESC LIMIT 1")
        .bind(entry.day).first();
      if(prior)return select(db,now,stampOf(prior));
      if(typeof archive704!=='undefined'&&entry.day>archive704.day)return select(db,now,stampOf(archive704));
      throw Error('No trusted prior edition');
    }
    const local=et(now).day,expected=indexByDay.has(local)&&now>=sessions[indexByDay.get(local)][1]?local:sectorDay(now);
    return {...entry,q,id:stampOf(entry),pending:expected>entry.day?expected:null};
  }
  async function report(env,e,key,now){
    const {day,revision,panels:p}=e;
    if(key==='eod-cross-check'){
      const notice=await correctionNotice(env.DB,now);
      return notice?{...e.q,correction_notice:notice}:e.q;
    }
    if(names.includes(key)){
      const r=p[key];
      if(key==='growth-dollar')return {...contextOnly,...growthEnvelope(r,day),as_of_live:day};
      return key==='yield-curve'?{...r,as_of:day}:{...r,as_of_live:day};
    }
    if(key==='sector-breadth')return reviewedSector710(day)??p[key];
    // Reapply the dispute and observation gates at read time. A late
    // revocation can suppress a field but cannot advance an individual clock.
    const db=env.DB;
    const row=await db.prepare('SELECT record,revision FROM intelligence_daily WHERE day=?').bind(day).first();
    if(row?.revision!==revision)throw Error('Mismatched revision');
    const record=JSON.parse(row.record);
    if(record.disputed||record.day!==day)throw Error('Disputed record');
    if(key==='intelligence-snapshot'){
      const r=await(await intelligenceRead(env,day,now,true)).json();
      if(r.as_of_et!==day)throw Error('Wrong close');
      return r;
    }
    const c=await context81.read(env,day,now,true);
    if(c.day!==day||!c.as_of)return key==='market-context'?c:null;
    if(e.legacy&&c.capital){
      const current=await capital82.read(db,day,now*1000);
      c.capital.privateMoney=current.privateMoney;
    }
    if(key==='market-context')return c;
    const item=record.proof88?record:reviewed701(record,revision,now);
    const m=await independence7(env,day,now,intelligenceSnapshot(item,intelEvidence),{context:c,edition:revision});
    if(m&&e.legacy&&item.reviewed_at&&!record.proof88){
      // A reconstructed diagnostic does not qualify a new prospective window.
      const prior=await db.prepare('SELECT record FROM intelligence_daily WHERE day=?').bind(dates[indexByDay.get(day)-1]).first();
      const before=prior&&JSON.parse(prior.record);
      const summary=intelligenceSnapshot(item,intelEvidence);
      const loan=c.capital?.TOTCI;
      m.matrix=conflicts7(item.inputs,before&&!before.disputed?before.inputs:null,
        {loans:loan?.state!=='Unavailable'?loan?.value:null,joint:c.joint.state==='Clear'?false:c.joint.state==='Stress'?true:null},
        e.panels.rank,independenceSeed.rules.limit,[...summary.missing_inputs,...summary.stale_sources.map(x=>x.id)]);
      m.reconstructed_at=item.reviewed_at;
    }
    return m;
  }
  // The screen never moves to an older close because a newer one is waiting.
  // Walk back from the newest saved close and keep the first day that still
  // carries its own valid evidence. Judge the saved record, not the live
  // bundle, whose issues belong to the session now being checked. A dispute
  // on a day withdraws that day only.
  // Display only. Decisions, deadlines, holds and missed closes stay as read.
  async function lastShown(db,b,e,now){
    const rows=(await db.prepare("SELECT reading_date_et AS day,snapshot,write_timestamp_utc AS written FROM book45 WHERE mode='base_me' AND reading_date_et>? AND reading_date_et<=? "+
      "AND row_id IN (SELECT MAX(row_id) FROM book45 WHERE mode='base_me' GROUP BY reading_date_et) ORDER BY reading_date_et DESC LIMIT 10")
      .bind(e.day,b.lastLocked).all()).results;
    for(const {day,snapshot,written} of rows){
      // A month-end close whose last check never arrived has matched prices but
      // no approval. Keep it on screen under its hold. A price dispute does not.
      const unapproved=b.hold?.day===day&&b.hold.details?.reason==='final_confirmation_missing';
      if(b.hold?.day===day&&!unapproved)continue;
      const snap=currentPayload(JSON.parse(snapshot));
      if(!snap.locked||snap.day!==day)continue;
      const official={id:e.id,day:e.day,pending_session:e.pending,checked_at:e.q.checked_at};
      let vintage=null;
      if(primary717.tagged(snap)){
        // present() attaches the confirmed evidence to the response.
        if(await primary717.confirmation(db,await cachedCheck(db,day,2),now).catch(()=>null))vintage={};
      }else{
        const core=await close710.current(db,snap,now,true).catch(()=>null);
        if(core)vintage={price_day:day,core,official};
      }
      if(!vintage){
        const tip=await db.prepare(revisionSQL).bind(day).first();
        if(tip&&await cert(db,{day,revision:tip.audit_id,seal:tip.row_sha256},now,unapproved).catch(()=>null))
          vintage={price_day:day,verified:unapproved?e.day:day,official};
      }
      if(!vintage)continue;
      const result=await official701(db,b,now,snap);
      result.lastLocked=day;
      result.lockedAt=written;
      result.vintage={...result.vintage,...vintage};
      return result;
    }
    return null;
  }
  async function project(db,b,e,now){
    const {day}=e;
    check(day<=b.lastLocked,'Official edition newer than the policy clock');
    // gatePresentation has already reconciled pending evidence. Never project an
    // old input row across a newer decision, or delay an authorized T+1 transition.
    const policyAhead=modes.some(k=>b.decisions[k].decision_date_et>day||b.decisions[k].pending?.day>day);
    if(b.lastLocked>day){
      const result=b.locked?b:await official701(db,b,now);
      if(primary717.tagged(result)&&result.day===b.lastLocked&&!result.hold){
        const q=await cachedCheck(db,result.day,2);
        if(await primary717.confirmation(db,q,now))return result;
      }
      const proof=await close710.current(db,result,now).catch(()=>null);
      if(proof&&result.day===b.lastLocked&&!result.hold){
        result.vintage={...result.vintage,price_day:result.day,core:proof,
          official:{id:e.id,day,pending_session:e.pending,checked_at:e.q.checked_at}};
        return result;
      }
    }
    if(policyAhead||b.lastLocked>day&&b.locked){
      const tip=await db.prepare(revisionSQL).bind(b.lastLocked).first();
      const current=tip&&await cert(db,{day:b.lastLocked,revision:tip.audit_id,seal:tip.row_sha256},now);
      if(policyAhead||current){
        const result=b.locked?b:await official701(db,b,now);
        check(result.day===b.lastLocked,'Governing session mismatch');
        result.vintage={...result.vintage,official:{id:e.id,day,pending_session:e.pending,checked_at:e.q.checked_at},
          price_day:result.day,verified:current?result.day:day};
        if(!current)result.issues=[...new Set([...result.issues,'Current price verification incomplete'])];
        return result;
      }
    }
    const kept=await lastShown(db,b,e,now);
    if(kept)return kept;
    const row=await db.prepare("SELECT snapshot,write_timestamp_utc AS written FROM book45 WHERE mode='base_me' AND reading_date_et=? ORDER BY row_id DESC LIMIT 1").bind(day).first();
    check(!!row,'Missing official record');
    const snap=currentPayload(JSON.parse(row.snapshot));
    check(snap.locked&&snap.day===day,'Wrong official session');
    checkObservation(snap);
    const result=await official701(db,b,now,snap);
    result.lastLocked=day;
    result.lockedAt=row.written;
    result.vintage={...result.vintage,verified:day,official:{id:e.id,day,pending_session:e.pending,checked_at:e.q.checked_at}};
    return result;
  }
  async function commit(db,entry){
    const body=JSON.stringify(entry);
    const {day,revision,published,seal}=entry;
    // Recheck the ledger revision within this single write. Delayed or
    // duplicate workers cannot roll back an already selected session.
    return (await db.prepare("INSERT INTO hq_official_closes(day,revision,published,seal,body,digest) SELECT ?,?,?,?,?,? WHERE "+
      "NOT EXISTS(SELECT 1 FROM hq_official_closes WHERE day>? OR (day=? AND revision>=?)) AND "+
      "NOT EXISTS(SELECT 1 FROM discrepancies46 WHERE day=? AND reviewed IS NULL) AND "+
      "EXISTS(SELECT 1 FROM journal465 WHERE audit_id=? AND row_sha256=? AND audit_id=(SELECT MAX(audit_id) FROM journal465 WHERE json_extract(payload,'$.reading_date_et')=?)) "+
      "ON CONFLICT(day,revision) DO NOTHING").bind(day,revision,published,seal,body,await sha(body),day,day,revision,day,revision,seal,day).run()).meta.changes;
  }
  async function publish(env,value,clock){
    const {day,revision,observations,sector}=value;
    const db=env.DB,now=clock();
    if(day!==sectorDay(now)||!indexByDay.has(day)||!value.record?.proof88)return false;
    const tip=await db.prepare(revisionSQL).bind(day).first();
    if(!tip||tip.audit_id!==revision)return false;
    const entry={day,revision,seal:tip.row_sha256};
    const q=await cert(db,entry,now);
    if(!q)return false;
    const snap=await latest(db);
    if(snap?.day!==day||!snap.locked||snap.issues?.length||!settled(snap,q))return false;
    const stage=await db.prepare("SELECT started,result FROM hq_close_stages WHERE day=? AND slot NOT LIKE 'core-%' AND result IS NOT NULL ORDER BY started DESC LIMIT 1")
      .bind(day).first();
    if(stage){
      const prior=JSON.parse(stage.result);
      if(prior.pending_session!==day||stage.started>instant(q.checked_at))return false;
      // A probe is provisional. A later verified quote supersedes it, never vice versa.
      entry.staging={slot:prior.slot,at:stamp(stage.started),changed:coreSymbols.filter(k=>{
        const final=snap.diagnostics.yahoo_prints[k],early=prior.samples[k];
        return early&&(early.close!==final.close||early.adj!==final.adjClose);
      })};
    }
    const p=Object.fromEntries(names.map((k,i)=>[k,observations[i]]));
    p['sector-breadth']=sector;
    if(!checkPanels(day,p))return false;
    const i=await report(env,entry,'intelligence-snapshot',now);
    if(!i.eligibility||i.eligibility.disputed||i.display_inputs.c06_cnt!==recount(sector,day).count)return false;
    const c=await report(env,entry,'market-context',now),m=await report(env,entry,'independence',now);
    if(!complete(day,c,i,m))return false;
    p['vix-curve-radar']=await curveEnvelope(env,now);
    if(!checkPanels(day,p))return false;
    return !!await commit(db,{...entry,panels:p,published:stamp(clock())});
  }
  function settled(snap,q){
    return coreSymbols.every(k=>{
      const print=snap.diagnostics.yahoo_prints?.[k];
      const obs=q.yahoo_observations?.[k]?.findLast(x=>x.day===snap.day&&x.status==='complete');
      return print&&obs&&obs.provider==='Yahoo Finance'&&obs.symbol===k&&
        instant(obs.observed_at)>=sessions[indexByDay.get(snap.day)][2]+2700&&
        instant(obs.observed_at)<=instant(q.checked_at)&&positive(obs.adj)&&positive(obs.close)&&
        obs.close===print.close&&obs.adj===print.adjClose;
    });
  }
  // The three isolated observation probes sample Yahoo only. Read cached Tiingo
  // evidence where it exists. No early use of the settlement capability or quota.
  function slotAt(now){
    const day=et(now).day;
    if(!indexByDay.has(day))return null;
    const t=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now*1000));
    const slot=['16:45','17:00','17:30'].findLast(x=>x<=t);
    return slot&&t<'17:45'?{day,slot}:null;
  }
  async function probe(env,now,get=closingYahooEvidence){
    const at=slotAt(now);
    if(!at)return {status:'outside_window'};
    const {day,slot}=at,db=env.DB;
    const token=await db.prepare('INSERT INTO hq_close_stages(day,slot,started) VALUES(?,?,?) ON CONFLICT(day,slot) DO NOTHING')
      .bind(day,slot,now).run();
    if(!token.meta.changes)return {day,slot,status:'duplicate'};
    const prior=dates[indexByDay.get(day)-1],samples={};
    await Promise.all(coreSymbols.map(async k=>{
      try{
        const {today}=await get(k,day,prior,now,[],false);
        if(today?.day===day&&today.symbol===k&&today.status==='complete'&&positive(today.close)&&positive(today.adj))
          samples[k]={close:today.close,adj:today.adj,observed:today.observed_at};
      }catch{ /* the next slot retries */ }
    }));
    const q=await cachedCheck(db,day,2);
    const missing=coreSymbols.filter(k=>!samples[k]);
    const result={pending_session:day,slot,missing,samples,checked_at:q?.checked_at??null,
      status:missing.length?'waiting_yahoo':q?.state!=='verified'?'waiting_dual_feed':'waiting_receipts'};
    await db.prepare('UPDATE hq_close_stages SET result=? WHERE day=? AND slot=? AND started=? AND result IS NULL')
      .bind(JSON.stringify(result),day,slot,now).run();
    return {day,slot,status:result.status,missing};
  }
  async function stage(request,env,now){
    const sig=request.headers.get('X-HQ-Run')||'',secret=env.HQ_DISPLAY_PROBE_SECRET;
    if(!secret||!/^([0-9a-f]{2}){32}$/.test(sig))return send({error:'Authentication required'},403);
    const slot=slotAt(now);
    if(!slot)return send({status:'outside_window'},409);
    const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    if(!await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),h=>parseInt(h,16)),
      enc.encode('display|'+slot.day+'|'+slot.slot)))return send({error:'Authentication required'},403);
    return send(await probe(env,now));
  }
  return {panels,stage,slotAt,probe,select,report,project,commit,publish,settled,checkPanels,complete};
})();
