function severeService(asset){
  const {protocol,revisions,firstTape}=asset,{id,first,last}=protocol;
  const head={study:id,allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0};
  const seedIndex=sessions.findIndex(s=>s[0]===first),end=sessions.findLastIndex(s=>s[0]<=last)+126;
  const seedRows=async()=>new Response(new Response(Uint8Array.from(atob(asset.rows),c=>c.charCodeAt(0))).body
    .pipeThrough(new DecompressionStream('gzip'))).json();
  async function read(db,day,event){
    const x=await db.prepare('SELECT digest,body FROM severe_journal WHERE study=? AND day=? AND event=?').bind(id,day,event).first();
    if(!x)return null;
    if(x.digest!==await k3Hash(x.body))throw Error('DAMAGED_RECORD');
    return {...JSON.parse(x.body),digest:x.digest};
  }
  async function add(db,day,event,clock,data){
    const recorded=stamp(clock()),body=JSON.stringify({...head,day,event,recorded,...data});
    const digest=await k3Hash(body);
    try{
      if(data.n&&!(stamp(clock())<data.next_open))throw Error('CUTOFF');
      await db.prepare('INSERT INTO severe_journal(study,day,event,recorded,body,digest) VALUES(?,?,?,?,?,?)')
        .bind(id,day,event,recorded,body,digest).run();
    }catch(e){
      const prior=await read(db,day,event);
      if(prior)return prior;
      throw e;
    }
    const saved=await read(db,day,event);
    if(saved?.digest!==digest)throw Error('NOT_PERSISTED');
    return saved;
  }
  async function register(db,clock){
    let r=await read(db,first,'PROTOCOL');
    if(!r){
      const b=await bridge(db,clock()),p=firstTape.at(-1);
      const pair=await adjustedPair(db,b.day,b.spy,p.spy,clock());
      const point0=point(b.day,b.spy,pair?.ratio,p,firstTape.slice(-251));
      r=await add(db,first,'PROTOCOL',clock,{protocol,revisions,bridge:b,pair,point:point0});
    }
    if(JSON.stringify(r.revisions)!==JSON.stringify(revisions))throw Error('NEW_STUDY_REQUIRED');
    return r;
  }
  async function training(db,cut,open){
    const rows=await seedRows();
    for(let i=seedIndex;i<indexByDay.get(cut);i+=300){
      const list=(await db.prepare(`SELECT a.day,json_extract(a.body,'$.features.x') x,
         json_extract(b.body,'$.result.y') y126,json_extract(c.body,'$.result.y') y63
         FROM severe_journal a LEFT JOIN severe_journal b ON b.study=a.study AND b.day=a.day AND b.event='DUE126'
           AND b.recorded<?1 AND json_extract(b.body,'$.parent')=a.digest
         LEFT JOIN severe_journal c ON c.study=a.study AND c.day=a.day AND c.event='DUE63'
           AND c.recorded<?1 AND json_extract(c.body,'$.parent')=a.digest
         WHERE a.study=?2 AND a.event='ISSUE' AND a.day>=?3 AND a.day<?4 AND a.recorded<?1
           AND json_extract(a.body,'$.n')>0 ORDER BY a.day`)
          .bind(stamp(open),id,dates[i],dates[Math.min(i+300,indexByDay.get(cut))]).all()).results;
      for(const r of list)rows.push([r.day,JSON.parse(r.x),r.y126,r.y63]);
    }
    return rows;
  }
  async function params(db,day,reg,clock){
    const [cut,open]=cutFor(day);
    let frozen=await read(db,cut,'FIT');
    if(!frozen){
      const initial=cut==='2026-10-01'?'2026Q4':cut==='2027-01-04'?'2027Q1':null;
      const rows=initial?null:await training(db,cut,open);
      const models=initial?asset.fits[initial]:refit(rows,asset.models,asset.cells);
      frozen=await add(db,cut,'FIT',clock,{registration:reg.digest,cutoff_exclusive:stamp(open),
        data_sha256:initial?revisions.seed:await k3Hash(JSON.stringify(rows)),models});
    }
    if(frozen.registration!==reg.digest)throw Error('FIT_MISMATCH');
    return frozen;
  }
  async function mature(db,i,clock){
    for(const h of horizons){
      const start=dates[i-h],event='DUE'+h;
      if(!start||start<first||start>last||await read(db,start,event))continue;
      const rows=(await db.prepare(`SELECT day,digest,json_extract(body,'$.point') p FROM severe_journal
        WHERE study=? AND event='ISSUE' AND day BETWEEN ? AND ? AND recorded<=? ORDER BY day`)
        .bind(id,start,dates[i],stamp(clock())).all()).results;
      if(rows[0]?.day!==start||rows.at(-1)?.day!==dates[i])throw Error('MATURITY_TRUNCATED');
      const points=rows.map(r=>JSON.parse(r.p));
      await add(db,start,event,clock,{due:dates[i],parent:rows[0].digest,
        path:await k3Hash(JSON.stringify(rows.map(r=>r.digest))),result:label(points,h)});
    }
  }
  async function issue(db,i,reg,clock,late){
    const day=dates[i],open=sessions[i+1][1],now=clock();
    const prior=i===seedIndex?reg:await read(db,dates[i-1],'ISSUE');
    if(!prior)throw Error('MISSING_PREVIOUS');
    const tail=(await db.prepare(`SELECT day,json_extract(body,'$.point.spy') spy,json_extract(body,'$.point.adjusted') adjusted,json_extract(body,'$.point.segment') segment,
        json_extract(body,'$.features.trend') trend,json_extract(body,'$.features.credit') credit
        FROM severe_journal WHERE study=? AND event='ISSUE' AND day>=? AND day<? ORDER BY day`)
      .bind(id,dates[i-251],day).all()).results;
    const tape=[...firstTape,reg.point,...tail].slice(-251);
    if(tape.some((p,j)=>p.day!==dates[i-251+j]))throw Error('CALENDAR_MISMATCH');
    const checked=late?null:await proofAt(db,day,now);
    let holding=late?null:await official(db,day,now);
    let reason=late?'MISSED_OPEN':checked.reason||holding.reason||null;
    let s=checked?.proof?await observe(db,day,checked,clock):null;
    let pair=s?await adjustedPair(db,day,s.spy,prior.point.spy,clock()):null;
    const fit=!reason&&day<=last?await params(db,day,reg,clock):null;
    if(clock()>=open){reason='MISSED_OPEN';s=null;pair=null;holding=null;}
    if(day>last)reason='MATURITY_ONLY';
    s??={spy:null,trend:null,credit:null,move:null,sectors:null,ratio:null,attention:null,bits:Array(7).fill(null)};
    const p=point(day,s.spy,pair?.ratio,prior.point,tape);
    const f=vector(s,p.anchors.raw,prior.features,tape.at(-5),holding);
    const tracks=track(day,p,f,s,holding,prior,!reason);
    const forecasts=score(asset,fit?.models,f.x,p.anchors.raw,reason);
    const n=forecasts.filter(x=>!x.reason).length;
    const coverage=Object.fromEntries(forecasts.map(x=>[x.name+'_'+x.h,x.reason||'ISSUED']));
    const pending=isME(day)&&s.daily?{day,pct:s.daily.projected_share_pct,effective_at:stamp(fillTime(day)),source:s.source}:null;
    const entry={registration:reg.digest,previous:prior.digest,fit:fit?.digest??null,next_open:stamp(open),
      hypothetical_close:stamp(sessions[i+1][2]),price_at:stamp(sessions[i][2]),point:p,pair,
      decision_in_force:holding,pending,daily:s.daily??null,source:s.source??null,features:f,tracks,
      inputs:{sectors:s.sectors,ratio:s.ratio,attention:s.attention},forecasts,coverage,n,reason};
    try{return await add(db,day,'ISSUE',clock,entry);}
    catch(e){if(n&&clock()>=open)return issue(db,i,reg,clock,true);throw e;}
  }
  async function run(db,clock){
    const reg=await register(db,clock),at=clock(),today=et(at).day;
    const tonight=eodClock.format(new Date(at*1000))>='21:30';
    const i=sessions.findLastIndex(([day,,close])=>day<today||day===today&&tonight&&close<=at);
    const recent=await db.prepare("SELECT max(day) AS d FROM severe_journal WHERE study=? AND event='ISSUE'").bind(id).first();
    let latest=recent.d?await read(db,recent.d,'ISSUE'):null;
    let state=i<seedIndex?'ARMED':i>end?'CLOSED':'RECORDED';
    if(latest)await mature(db,indexByDay.get(latest.day),clock);
    const start=latest?indexByDay.get(latest.day)+1:seedIndex;
    for(let j=start;j<=Math.min(i,end);j++){
      if(j-start>=3){state='RECOVERY_PENDING';break;}
      latest=await issue(db,j,reg,clock,j<i||at>=sessions[j+1][1]);
      await mature(db,j,clock);
      state=latest.n?'CAPTURED':'ABSTAINED';
    }
    return {...head,state,registration:reg.digest,registered:reg.recorded,revisions,
      first,bridge_price:present(reg.point.spy),bridge_total_return:!!reg.pair,
      latest:latest?{day:latest.day,digest:latest.digest,recorded:latest.recorded,n:latest.n,
        abstentions:22-latest.n,coverage:latest.coverage,reason:latest.reason,
        coverage_by_reference:Object.fromEntries(named.map(k=>[k,!!latest.point.anchors[k]]))}:null};
  }
  async function handle(request,env,clock){
    const error=(state,http)=>send({...head,state},http);
    if(request.method!=='POST')return error('SIGNED_JOB_ONLY',405);
    if(env.HQ_SD_DISABLED==='1')return error('DISABLED',503);
    const sig=request.headers.get('X-HQ-Run')||'';
    if(!/^[a-f0-9]{64}$/.test(sig)||!env.HQ_SD_JOB)return error('DENIED',403);
    const key=await crypto.subtle.importKey('raw',enc.encode(env.HQ_SD_JOB),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    if(!await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),s=>parseInt(s,16)),enc.encode(id+'|'+et(clock()).day)))
      return error('DENIED',403);
    try{return send(await run(env.DB,clock));}
    catch{return error('RESEARCH_FAILED_RETRY',503);}
  }
  return {handle};
}
