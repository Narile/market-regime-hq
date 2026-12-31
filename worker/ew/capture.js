// A separate prospective envelope around the two registered models. Gaps
// break the run of evidence. They cannot become issue rows via a retry.
const table=id=>id==='sd-1'?'severe_journal':'sd2_journal';
const emptyCore=()=>({trend:null,credit:null,dist:null,spread:null,share:null});
const unobserved=day=>({day,spot_vix:null,vix:{value:null,obs_date:null,repaired_flag:false},
  fast:clusterEW(null,null,null),anchor:null,macro:null,prices:null});
async function readProof(db,day,clock,id){
  const port=ewPorts[id],now=clock();
  const [checked,holding]=await Promise.all([port.proofAt(db,day,now),port.official(db,day,now)]);
  const daily=checked.daily;
  const core={trend:daily?(daily.trend?'GREEN':'RED'):null,credit:daily?(daily.credit?'GREEN':'RED'):null,
    dist:daily?.trend_diff??null,spread:daily?.credit_spread??null,
    share:shareValid(holding?.pct)?holding.pct:null};
  return {checked,holding,core,verified:!!checked.proof&&core.share!==null&&!holding.reason};
}
async function registered(db,id,i,clock,info,d,shadow,carryPrice){
  const adapter=ewPorts[id],sd2=id==='sd-2',day=dates[i],asset=adapter.asset;
  const reg=await adapter.read(db,asset.protocol.first,'PROTOCOL');
  assertEW(reg&&same(reg.revisions,asset.revisions),'REGISTRATION');
  const {checked,holding,verified}=info;
  // Do not compress missing sessions into an apparently continuous window.
  const rows=(await db.prepare("SELECT day,json_extract(body,'$.point') point,json_extract(body,'$.features.trend') trend,json_extract(body,'$.features.credit') credit FROM "+
    table(id)+" WHERE study=? AND event='ISSUE' AND day BETWEEN ? AND ? ORDER BY day").bind(id,dates[i-251],dates[i-1]).all()).results;
  const tape=new Map([...asset.firstTape,reg.point,...rows.map(x=>({...JSON.parse(x.point),trend:x.trend,credit:x.credit}))].map(x=>[x.day,x]));
  const history=dates.slice(i-251,i).map(day=>tape.get(day)??{day,spy:null,adjusted:null});
  const prior=await adapter.read(db,dates[i-1],'ISSUE');
  const carried=sd2&&carryPrice&&!prior&&!history.at(-1)?.anchors?.raw?
    await studyCoverage.shadowPrice(db,i).catch(()=>null):null;
  if(carried)history[history.length-1]=carried;
  const prev=history.at(-1),price=sd2?await adapter.priceAt(db,day,clock()):null;
  let reason=checked.reason||holding.reason||(!verified?'UNVERIFIED':null);
  const s=verified?await adapter.observe(db,day,checked,clock):null;
  const spy=sd2?price.spy:s?.spy??null;
  if(verified&&(!s||spy!==s.spy||spy!==d.spy||s.source?.spot_status!=='OK'))reason='PRICE_OR_BENCHMARK_CONFLICT';
  const pair=pos(spy)?await adapter.adjustedPair(db,day,spy,prev.spy,clock()):null;
  // A new independently confirmed 252-session high can re-arm the
  // raw anchor. No earlier price or missing issue is added to a journal.
  const point=adapter.point(day,spy,sd2?pair:pair?.ratio,prev,history);
  if(!point.anchors.raw&&verified&&spy===d.spy&&d.anchor?.high===day&&d.prices?.confirmed_high){
    const levels=d.prices.spy.bars.slice(-252,-1).map(([day,spy])=>({day,spy}));
    point.anchors.raw=adapter.point(day,spy,null,null,levels).anchors.raw;
  }
  const raw=s??{trend:null,credit:null,bits:Array(7).fill(null),sectors:null,ratio:null,move:null,attention:null};
  const f=adapter.vector(raw,point.anchors.raw,prior?.features,history.at(-5),holding);
  if(!reason&&(!pos(d.spot_vix)||d.macro?.stale))reason='STALE_INPUT';
  const [cut,open]=adapter.cutFor(day);
  let fit=null;
  if(!reason){
    if(shadow){
      const fixed=asset.fits[cut==='2026-10-01'?'2026Q4':cut==='2027-01-04'?'2027Q1':''];
      fit={models:fixed??adapter.refit(await adapter.training(db,cut,open),asset.models,asset.cells)};
    }else fit=await adapter.params(db,day,reg,clock);
  }
  const forecasts=adapter.score(asset,fit?.models,f.x,point.anchors.raw,reason);
  const n=forecasts.filter(x=>!x.reason).length;
  const pending=isME(day)&&s?.daily&&(!sd2||(await officialBook(db,clock(),day)).accepted.has(day))?
    {day,pct:s.daily.projected_share_pct,effective_at:stamp(fillTime(day)),source:s.source}:null;
  return {registration:reg.digest,previous:prior?.digest??null,previous_status:prior?'RECORDED':'GAP_PRESERVED',
    next_open:stamp(sessions[i+1][1]),hypothetical_close:stamp(sessions[i+1][2]),price_at:stamp(sessions[i][2]),
    ...(carried?{shadow_price_carried_from:carried.day,shadow_price_sha256:carried.digest}:{}),
    point,pair,fit:fit?.digest??null,features:f,forecasts,n,reason,source:s?.source??null,daily:s?.daily??null,
    decision_in_force:holding,pending,tracks:adapter.track(day,point,f,raw,holding,prior,!reason),
    inputs:{sectors:raw.sectors,ratio:raw.ratio,attention:raw.attention,spot_vix:d.spot_vix},
    coverage:Object.fromEntries(forecasts.map(x=>[x.name+'_'+x.h,x.reason||'ISSUED'])),
    ...(sd2?{price_status:price.status,price_source:price.source,challenger:adapter.blend(forecasts,point,holding,reason)}:{})};
}
async function mirrorIssue(db,id,i,clock,sealed){
  const {issue,mode}=sealed.input,day=dates[i],port=ewPorts[id];
  if(!issue||mode==='SHADOW_VERIFY'||!sealed.data.record_meta.verification_passed)return;
  assertEW(clock()<sessions[i+1][1],'CLOCK');
  const entry={...issue,ew_digest:sealed.digest,input_snapshot_sha256:sealed.data.record_meta.input_snapshot_sha256};
  if(id==='sd-2'){
    const row=await port.add(db,day,'PRICE',clock,{point:issue.point,pair:issue.pair,source:issue.price_source,
      status:issue.price_status,registration:issue.registration,observed:sealed.data.record_meta.recorded_at_utc,ew_digest:sealed.digest});
    assertEW(row.ew_digest===sealed.digest,'PRICE_LINEAGE');
    entry.price_digest=row.digest;
  }
  const stored=await port.add(db,day,'ISSUE',clock,entry);
  assertEW(stored.ew_digest===sealed.digest&&same(stored.forecasts,entry.forecasts)&&
    stored.input_snapshot_sha256===entry.input_snapshot_sha256&&instant(stored.recorded)<sessions[i+1][1],'MIRROR');
  // Legacy labels are computed by the registered code only. Missing origins
  // and incomplete paths cannot enter model training.
  try{await port.mature(db,i,clock);}catch(e){
    if(e.message!=='MATURITY_TRUNCATED')throw e;
  }
}
async function gaps(db,i,write=false){
  const result=[];
  for(const id of models){
    const from=id===benchmark?first:'2026-12-29';
    const existing=await db.prepare("SELECT as_of_close_date AS day FROM hq_ew WHERE model_id=? AND schema_version=? ORDER BY as_of_close_date DESC LIMIT 1").bind(id,schema).first();
    const legacy=id===benchmark?[]:(await db.prepare("SELECT day FROM "+table(id)+" WHERE study=? AND event='ISSUE' AND day<?").bind(id,first).all()).results.map(r=>r.day);
    const old=(await db.prepare("SELECT day FROM hq_ew_check WHERE model_id=? AND version=? AND status='GAP_PRESERVED' ORDER BY day DESC LIMIT 30").bind(id,schema).all()).results;
    const missing=new Set(old.map(r=>r.day));
    for(let j=Math.max(indexByDay.get(from),existing?indexByDay.get(existing.day)+1:0);j<i;j++){
      if(legacy.includes(dates[j])||missing.has(dates[j]))continue;
      missing.add(dates[j]);
      if(write)await receipt(db,id,dates[j],null,'GAP_PRESERVED','MISSED_ORIGIN');
    }
    for(const day of missing)result.push({model_id:id,as_of_close_date:day,status:'GAP_PRESERVED'});
  }
  return result;
}
function packet(id,d,info,issue,shadow,estimates,failed){
  const verified=info.verified&&!failed,core=info.core;
  const problem=!verified?'VERIFICATION_FAILED':!pos(d.spot_vix)||!d.macro||d.macro.stale?'STALE_INPUT':
    !d.anchor?.peak?'INSUFFICIENT_HISTORY':null;
  const reason=shadow?'SD2_DISABLED':id===benchmark?problem||
    (estimates[0].candidate_prob==null?'INSUFFICIENT_SAMPLE':null):
    !verified?'VERIFICATION_FAILED':!pos(d.spot_vix)||d.macro?.stale?'STALE_INPUT':issue?.reason?'VERIFICATION_FAILED':
    issue?.n?null:'INSUFFICIENT_HISTORY';
  const clean=verified&&pos(d.spot_vix)&&!!d.macro&&!d.macro.stale&&!!issue&&!issue.reason;
  return {data:d,core,mode:shadow?'SHADOW_VERIFY':'PROSPECTIVE',reason,verified,issue,estimates,
    clean_cycle:clean,proof:info.checked?.source??null,holding:info.holding??null,
    training_sha256:seed.digest,detail:failed?'CAPTURE_FAILED':info.checked?.reason??issue?.reason??null};
}
async function trained(share){
  const compressed=Uint8Array.from(atob(seed.fits[share]),c=>c.charCodeAt(0));
  const buf=await new Response(new Response(compressed).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const view=new DataView(buf);
  let k=0;
  const read=()=>view.getFloat64(k++*8,true),take=n=>Array.from({length:n},read);
  const fits=horizonsEW.map(()=>read()?{benchmark:take(6),candidate:take(6),boot:Array.from({length:500},()=>take(6))}:null);
  assertEW(k*8===buf.byteLength);
  return fits;
}
async function capture(db,i,clock,env){
  const day=dates[i],before=await streak(db,i-1),blocked=before<10||env.HQ_SD2_DISABLED==='1';
  await gaps(db,i,true);
  const trial=await comparisonEW.begin(db,env).catch(()=>({error:true}));
  const results={},errors=[];
  let d,info,estimates;
  for(const id of models){
    try{
      let input;
      if(!await find(db,id,day)){
        d??=await diagnostic(db,day,clock,env).catch(()=>unobserved(day));
        info??=await readProof(db,day,clock,'sd-1').catch(()=>({verified:false,core:emptyCore()}));
        const source=id==='sd-2'?await readProof(db,day,clock,id).catch(()=>({verified:false,core:emptyCore()})):info;
        const shadow=id==='sd-2'&&blocked;
        let issue=null;
        if(id!==benchmark)issue=await registered(db,id,i,clock,source,d,shadow,env.HQ_SD2_ANCHOR_DISABLED!=='1').catch(()=>null);
        const c=info.core;
        const ready=info.verified&&pos(d.spot_vix)&&d.macro&&!d.macro.stale&&d.anchor?.trigger&&[50,100].includes(c.share);
        estimates??=escalationEW(seed.training,c.share,[+(c.trend==='GREEN'),+(c.credit==='GREEN'),c.dist,d.spot_vix,d.anchor?.depth,c.spread],ready,500,ready?await trained(c.share):null);
        const values=id===benchmark?estimates:escalationEW(seed.training,source.core.share,null,false);
        input=packet(id,d,source,issue,shadow,values,id!==benchmark&&!issue);
      }
      const saved=await seal(db,id,day,clock,input);
      if(id!==benchmark)await mirrorIssue(db,id,i,clock,saved);
      const m=saved.data.record_meta;
      results[id]={day,status:m.status,reason:m.abstention_reason,verified:m.verification_passed,digest:saved.digest,
        mode:m.mode,n:m.status==='FORECAST'?saved.input.issue?.n??1:0};
    }catch(e){errors.push(id);await receipt(db,id,day,null,'FAILED','CAPTURE_ERROR').catch(()=>{});}
  }
  const comparison=await comparisonEW.collect(db,trial,i,env).catch(()=>({status:'UNAVAILABLE',...veto}));
  if(errors.length)throw Error('SHADOW_RETRY');
  return {latest:results['sd-1'],receipts:results,comparison,consecutive:await streak(db,i)};
}
async function dispatch(env,clock,id,legacy){
  const db=env.DB;
  // Pre-migration installations keep their registered handler. A query
  // failure cannot dispatch an alternate writer.
  const migrated=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='hq_ew'").first();
  if(!migrated){
    return legacy(db,clock);
  }
  const now=clock(),i=sessions.findLastIndex(([,open,close])=>close<=now),day=dates[i];
  const registration=await ewPorts[id].read(db,ewPorts[id].asset.protocol.first,'PROTOCOL');
  const head={study:id,registration:registration?.digest??null,...veto};
  // The existing signed SD-1 task owns the coordinated pair. The separate
  // SD-2 transport can only inspect receipts; it cannot bypass probation.
  if(id==='sd-1'&&day<first){
    const preserved=await gaps(db,i+1,true);
    return {...head,state:'GAP_PRESERVED',preserved,latest:null};
  }
  if(id==='sd-2'||day<first||now>=sessions[i+1]?.[1]||day>ewPorts[id].asset.protocol.last||
    day===et(now).day&&eodClock.format(new Date(now*1000))<'21:30')return {...head,state:'ARMED'};
  const result=await capture(db,i,clock,env);
  return {...head,state:result.latest.n?'CAPTURED':'ABSTAINED',...result};
}
async function report(db,now,env={}){
  const i=sessions.findLastIndex(([,open,close])=>close<=now),day=dates[i];
  const end=i+Number(day<first||sessions[i+1]?.[1]<=now);
  const head={...veto,schema_version:schema,engine_contract:contract,day,
    gaps:await gaps(db,end),consecutive:await streak(db,i),gate_required:10};
  const legacy=await ewPorts['sd-1'].read(db,'2026-12-29','ISSUE');
  if(legacy)head.original={day:legacy.day,reason:legacy.reason,issued:legacy.n};
  const {current:rows,coverage,issues}=await studyCoverage.report(db,i,
    env.HQ_EW_COUNTS_DISABLED!=='1',env.HQ_EW_CONFLICT_RECOVERY_DISABLED!=='1');
  const macroCoverage=env.HQ_MACRO_COVERAGE_DISABLED==='1'?{disabled:true}:typeof ewMacroCoverage==='function'?await ewMacroCoverage(db,now).catch(()=>null):null;
  const disputed=issues.some(x=>x.model_id===benchmark&&x.as_of_close_date===day);
  const comparison=typeof comparisonEW!=='undefined'&&!disputed?
    await comparisonEW.report(db,i,env).catch(()=>({status:'UNAVAILABLE',...veto})):null;
  return {...head,coverage,macroCoverage,comparison,issues,records:rows.map(x=>x.record_meta),telemetry:rows.find(x=>x.record_meta.model_id===benchmark)??null,
    status:issues.length?'PARTIAL':rows.length===3?'RECORDED':end>i?'GAP_PRESERVED':'AWAITING_RUN'};
}
return {trained,dispatch,report,decode,streak,seal,packet,capture,contractBody,validateBody,premium,bond,hedge,clusterEW,anchorEW,escalationEW};
