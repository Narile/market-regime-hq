// Current prices can move ahead of the research archive. Only the existing
// settlement path can approve a decision, update the book, or issue an alert.
const close710=(()=>{
  const slots=['16:45','17:15','18:00','19:30'];
  const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text))),
    n=>n.toString(16).padStart(2,'0')).join('');
  const tag=snap=>JSON.stringify([snap.day,snap.as_of,snap.inputs,snap.diagnostics.yahoo_prints,snap.diagnostics.observedAt]);
  const clockAt=now=>eodClock.format(new Date(now*1000));
  function slot(now,manual=false){
    const day=sectorDay(now),local=et(now).day,clock=clockAt(now);
    if(!day||now<sessions[indexByDay.get(day)][2]+900)return null;
    if(manual)return {day,slot:'manual-'+Math.floor(now/900)};
    if(day!==local||!indexByDay.has(local))return null;
    const mins=x=>60*Number(x.slice(0,2))+Number(x.slice(3));
    const pass=slots.find(x=>clock>=x&&mins(clock)-mins(x)<14);
    return pass?{day,slot:pass}:null;
  }
  // The two independent adjusted prints and their dates must come from the
  // actual session. Never synthesize a second source from the daily cache.
  function verify(snap,windows,now){
    const {day,inputs,diagnostics:d}=snap;
    const end=sessions[indexByDay.get(day)]?.[2];
    check(snap.locked&&instant(snap.as_of)>=end+900&&instant(snap.as_of)<=now&&
      !snap.issues?.length&&symbols.every(k=>d.price_dates[k]===day&&d.sources[k]==='Yahoo Finance'&&
        instant(d.observedAt[k])<=now&&d.observedAt[k].slice(0,10)===day),'Incomplete locked close');
    checkObservation(snap);
    validateInputs(inputs,d,day);
    const checks=[],alt={...inputs};
    for(const k of coreSymbols){
      const tape=windows[k],raw=d.yahoo_prints?.[k],period=dailyFeeds.calendar(k,day);
      check(tape?.source==='Tiingo EOD'&&instant(tape.received)>=end&&instant(tape.received)<=now&&
        tape.bars?.length===period.length&&tape.bars.every(([t,c,a,cash,split],j)=>t===period[j]&&positive(c)&&positive(a)&&
          Number.isFinite(cash)&&cash>=0&&positive(split)),k+' Tiingo window');
      const [,close,adj,div,split]=tape.bars.at(-1);
      check(raw?.symbol===k&&raw.source==='Yahoo Finance'&&raw.day===day&&raw.bar_at?.slice(0,10)===day&&
        instant(raw.observed_at)>=end&&instant(raw.observed_at)<=now&&positive(raw.close)&&positive(raw.adjClose)&&
        split===1,k+' Yahoo close or corporate action');
      const bps=Math.abs(percentChange(raw.adjClose,adj))*100;
      check(bps<=5&&Math.abs(percentChange(raw.close,close))*100<=5,k+' price mismatch');
      if(div>0){
        // Require same-date independent distribution evidence on ex dates.
        check(k!=='SPY'&&d.credit[k].distributions?.[day]?.amount===div,k+' distribution pending');
      }
      if(k==='SPY'){
        check(inputs.spy===raw.close,'SPY close');
        const frames=new Map(tape.bars.map(([date,price])=>[date,{close:price}]));
        Object.assign(alt,trend(frames,indexByDay.get(day)));
      }else{
        check(d.credit[k].end_adj===raw.adjClose,k+' adjusted anchor');
        alt[k.toLowerCase()]=roc(adj,tape.bars[0][2]);
      }
      checks.push({symbol:k,bps,yahoo:raw.adjClose,tiingo:adj,received:tape.received});
    }
    const result=compareLights(inputs,alt,'Tiingo EOD');
    check(!thresholdDispute(dailyState(inputs).results.base_me,result),'Threshold dispute');
    return checks;
  }
  // A finished proof does not expire when the next session closes. Only the
  // display may ask for an earlier day. New approvals still need today's.
  async function current(db,snap,now,shown=false){
    if(!snap?.locked||!(shown?snap.day<=sectorDay(now):snap.day===sectorDay(now)))return null;
    const row=await db.prepare("SELECT result FROM hq_close_stages WHERE day=? AND slot LIKE 'core-%' AND json_extract(result,'$.status')='matched' ORDER BY started DESC LIMIT 1").bind(snap.day).first();
    // During recovery the independently captured tapes can predate this
    // software. Revalidate them on read, without fetching or mutating a close.
    let proof;
    if(!row){
      const rows=(await db.prepare("SELECT symbol,source,bars,received FROM hq_feed_windows WHERE through_day=? AND symbol IN ('SPY','HYG','LQD')").bind(snap.day).all()).results;
      if(rows.length!==3)return null;
      const tapes=Object.fromEntries(rows.map(r=>[r.symbol,{...r,bars:JSON.parse(r.bars)}]));
      const checks=verify(snap,tapes,now);
      proof={day:snap.day,slot:'saved',status:'matched',checks,checked_at:stamp(Math.max(...rows.map(r=>instant(r.received)),instant(snap.as_of))),digest:await digest(tag(snap)),allocation_authority_pct:0,changes_the_share:false};
    }else proof=JSON.parse(row.result);
    if(proof.digest!==await digest(tag(snap))||instant(proof.checked_at)>now||proof.checks.length!==3||
      !coreSymbols.every(k=>proof.checks.some(x=>x.symbol===k&&x.yahoo===snap.diagnostics.yahoo_prints[k].adjClose&&
        positive(x.tiingo)&&x.bps===Math.abs(percentChange(x.yahoo,x.tiingo))*100&&x.bps<=5)))return null;
    const later=await cachedCheck(db,snap.day,2);
    if(later?.day===snap.day&&(later.quarantine||coreSymbols.some(k=>later.divergent?.includes(k)||later.pending?.includes(k)||
      later.checks?.some(x=>x.symbol===k&&(x.bps>5||x.pending?.length)))))return null;
    if(await db.prepare("SELECT 1 FROM discrepancies46 WHERE day=? AND reviewed IS NULL").bind(snap.day).first())return null;
    return proof;
  }
  async function tape(env,k,day,now){
    const db=env.DB;
    const row=await db.prepare("SELECT source,bars,received FROM hq_feed_windows WHERE symbol=? AND through_day=?").bind(k,day).first();
    if(row?.source==='Tiingo EOD'&&instant(row.received)>=sessions[indexByDay.get(day)][2])
      return {...row,bars:JSON.parse(row.bars)};
    const item=await dailyFeeds.equities(env,k,day,fetch,true);
    check(item.source==='Tiingo EOD','Missing independent source');
    const saved=await dailyFeeds.storeWindow(db,k,day,item);
    return {...item,received:saved.received};
  }
  async function pass(env,now,at,clock=()=>now,load=tape){
    const {day,slot}=at,db=env.DB;
    const prior=await latest(db);
    if(prior?.day===day&&(await current(db,prior,now).catch(()=>null)))return {day,slot,status:'already_current'};
    const key='core-'+slot;
    const claim=await db.prepare('INSERT OR IGNORE INTO hq_close_stages(day,slot,started) VALUES(?,?,?)').bind(day,key,now).run();
    if(!claim.meta.changes)return {day,slot,status:'duplicate'};
    const result={day,slot,pending_session:day,samples:{},allocation_authority_pct:0,changes_the_share:false,status:'waiting'};
    try{
      check(day===sectorDay(now)&&prior?.day===day,'Awaiting locked market inputs');
      const cooldown=await db.prepare("SELECT detail FROM hq_leg_attempts WHERE day=? AND provider='Tiingo'").bind(day).all();
      for(const {detail} of cooldown.results){
        const x=JSON.parse(detail);
        check(![401,403].includes(x.http)&&(!(x.http===429||x.quota_remaining===0)||
          Date.parse(x.received_at)+1000*(x.retry_after_seconds??3600)<=now*1000),'Provider cooldown');
      }
      const windows={};
      for(const k of coreSymbols){
        try{windows[k]=await load(env,k,day,now);}catch{check(false,k+' daily window pending');}
      }
      const end=clock();
      check(day===sectorDay(end),'Session changed');
      result.checks=verify(prior,windows,end);
      result.digest=await digest(tag(prior));
      result.checked_at=stamp(end);
      check(!await db.prepare("SELECT 1 FROM discrepancies46 WHERE day=? AND reviewed IS NULL").bind(day).first(),'Unresolved comparison');
      check(result.digest===await digest(tag(await latest(db))),'Close revision changed');
      result.status='matched';
    }catch(e){
      result.reason=e.invalidPayload?e.message:'Verification unavailable';
    }
    const done=await db.prepare('UPDATE hq_close_stages SET result=? WHERE day=? AND slot=? AND started=? AND result IS NULL')
      .bind(JSON.stringify(result),day,key,now).run();
    check(done.meta.changes===1,'Price check receipt');
    return {day,slot,status:result.status,reason:result.reason,allocation_authority_pct:0};
  }
  // Display capability only. A dated HMAC expires with its slot. An operator
  // bearer is optional, separately scoped and never accepted as a job key.
  async function handle(req,env,now,clock){
    if(req.method!=='POST')return send({error:'POST required'},405);
    const u=new URL(req.url),token=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    const deny=()=>send({error:'Refresh authentication required'},403);
    if(!token||u.search||req.headers.get('Origin')!==u.origin||await req.text())return deny();
    const manual=!!env.HQ_REFRESH_TOKEN_SHA256&&await digest(token)===env.HQ_REFRESH_TOKEN_SHA256;
    const at=slot(now,manual);
    if(!at)return deny();
    if(!manual){
      if(!env.HQ_DISPLAY_PROBE_SECRET)return deny();
      const key=await crypto.subtle.importKey('raw',enc.encode(env.HQ_DISPLAY_PROBE_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
      if(!await crypto.subtle.verify('HMAC',key,Uint8Array.from(token.match(/../g),h=>parseInt(h,16)),enc.encode('prices|'+at.day+'|'+at.slot)))return deny();
    }
    return send(await pass(env,now,at,clock));
  }
  async function independent(db,key,day,now){
    const [table,prop]={
      'growth-dollar':['growth631','growth_dollar_quad'],'corr-triangle':['triangle632','corr_triangle'],
      'vix-curve-radar':['curve633','vix_curve_radar'],'yield-curve':['slope640','reading'],
      'sector-breadth':['breadth_cache',null]
    }[key];
    const row=await db.prepare('SELECT started,payload FROM '+table+' WHERE day=?').bind(day).first();
    if(!row?.payload||row.started>now)return null;
    const value=JSON.parse(row.payload);
    if(!prop)return value.basis==='adjusted_close'?{...recount(value,day),basis:value.basis,period:50}:null;
    const item=value[prop];
    if(!item||(item.as_of_live??item.as_of)!==day||item.status!=='ok'||item.stale||
      item.allocation_authority_pct!==0||value.verification?.divergent)return null;
    if(key==='growth-dollar'){
      if(!value.verification?.checked)return null;
      return {...contextOnly,...growthEnvelope(value,day),as_of_live:day};
    }
    if(key==='corr-triangle'&&!value.verification?.checked)return null;
    if(key==='yield-curve')return {...value,yield_curve:item,as_of:day};
    return {...value,as_of_live:day};
  }
  return {slot,handle,pass,current,verify,independent};
})();
