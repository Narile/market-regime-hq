// Starts only AFTER an existing verified receipt and intelligence capture.
// No public request is allowed to write records or contact price vendors.
function sixStore(asset) {
  const {policy,hashes}=asset, spec=policy.specification, end=policy.replay_through;
  const math=sixMath(),feed=sixFeeds(),calc=sixEvidence(math,feed);
  const kindFor=day=>day<"2027-01-01"?"REPLAY":"PROSPECTIVE";
  const disabled=env=>["1","true"].includes(String(env.HQ_SIX_DISABLED).toLowerCase());
  const envelope={allocation_authority_pct:0,confidence_change:0,spec};
  const unpack=encoded=>new Response(new Response(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))).body
    .pipeThrough(new DecompressionStream("gzip"))).json();
  function historical(row){
    const [day,trend_gap,rv_adj,spread,spy63_adj,relative63]=row;
    const fit=(i,x)=>{const [n,alpha,beta,gap,pct,ranks]=row.slice(i,i+6);
      return {n,alpha,beta,gap,pct,ranks,fitted:alpha==null?null:alpha+beta*x}};
    const v=fit(6,trend_gap),b=fit(12,spy63_adj);
    return {day,trend_gap,rv_adj,spread,spy63_adj,relative63,v,b,...math.flags(spread,v.pct,b.pct)};
  }
  function output(day,kind,point,gates,meta={}){
    function reading(key) {
      const gate=gates[key],vol=key==="v";
      if(!["MATCH","REPLAY"].includes(gate.state))return {...gate,flag:null};
      const summary=vol?{actual:point.spread,rv_adj:point.rv_adj,trend_gap:point.trend_gap,
        low:point.low,inverted:point.inverted,flag:point.union}:
        {actual:point.relative63,spy63_adj:point.spy63_adj,flag:point.narrow};
      const {n,gap,pct,alpha,beta,ranks,fitted}=point[key],finite=Number.isFinite;
      if(![n,gap,pct,alpha,beta,ranks,fitted,summary.actual].every(finite)||n<126||n>252||ranks<252||
          !(pct>0&&pct<=100)||summary.flag!==(vol?+(pct<20||point.spread<0):+(pct<20))||
          (vol&&(point.low!==+(pct<20)||point.inverted!==+(point.spread<0))))return {state:"UNAVAILABLE",flag:null,why:"Incomplete fit or rank"};
      return {...gate,...summary,n,gap,pct,ranks,alpha,beta,fitted};
    }
    return {...envelope,day,kind,...meta,v:reading("v"),b:reading("b")};
  }
  async function read(env,day,now){
    const gap=(state,why)=>output(day,null,null,{v:{state,why},b:{state,why}});
    if(disabled(env))return gap("DISABLED","Research paused");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<policy.anchor||day>sectorDay(now))return gap("UNAVAILABLE","Select a completed exchange session");
    if(day<=end) {
      const row=(await unpack(asset.tape)).find(r=>r[0]===day);
      if(!row)return gap("UNAVAILABLE","No exchange close for this date");
      const state={state:"REPLAY",why:null};
      return output(day,"REPLAY",historical(row),{v:state,b:state},{vintage:end,seed_sha256:hashes.seed});
    }
    const db=env.DB;
    const item=await db.prepare("SELECT payload FROM six_capture WHERE day=? AND spec=? AND kind=?").bind(day,spec,kindFor(day)).first();
    if(!item){
      const prev=await db.prepare("SELECT max(day) last FROM six_capture WHERE day<? AND spec=? AND json_extract(payload,'$.gates.v.state')='MATCH' AND json_extract(payload,'$.gates.b.state')='MATCH'").bind(day,spec).first();
      return {...gap("UNAVAILABLE","No verified research record for this close"),previous_verified:prev?.last||null};
    }
    const d=JSON.parse(item.payload);
    if(d.day!==day||d.spec!==spec||d.kind!==kindFor(day)||d.hashes.seed!==hashes.seed||d.allocation_authority_pct!==0)
      return gap("REVIEW","Research record mismatch");
    const later=await db.prepare("SELECT recorded,json_extract(evidence,'$.observation.gates') gates,json_extract(evidence,'$.observation.vendors') vendors FROM six_event WHERE spec=? AND day=? AND event='CORRECTION' ORDER BY recorded DESC LIMIT 1").bind(spec,day).first();
    const reviewed={v:false,b:false};
    if(later) {
      const next={gates:JSON.parse(later.gates),vendors:JSON.parse(later.vendors)};
      for(const k of ["v","b"]) {
        const fields=k==="v"?["trend_gap","rv_adj","spread","v","low","inverted","union"]:
          ["spy63_adj","relative63","b","narrow"];
        const signature=p=>JSON.stringify([p.gates?.[k],...["tiingo","yahoo"].map(
          source=>fields.map(f=>p.vendors?.[source]?.[f]))]);
        reviewed[k]=signature(d)!==signature(next);
      }
    }
    return output(day,d.kind,d.vendors.tiingo,d.gates,{captured:d.captured,
      subsequent_review:later?.recorded||null,reviewed,seed_sha256:hashes.seed});
  }
  async function event(db,day,name,revision,recorded,body){
    return db.prepare("INSERT INTO six_event(day,spec,kind,event,revision,recorded,evidence) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM six_event WHERE day=? AND spec=? AND kind=? AND event=? AND revision=?)")
      .bind(day,spec,kindFor(day),name,revision,recorded,JSON.stringify({...body,...envelope,parent:day}),day,spec,kindFor(day),name,revision).run();
  }
  async function mature(db,rows,day,captured) {
    const indexed=new Map(rows.map(r=>[r.day,r]));
    const idx=indexByDay.get(day);
    for(const h of [21,63]){
      const pending=rows.filter(r=>r.day>="2027-01-01"&&r["due"+h]<=day&&!r["known"+h]).slice(0,10);
      for(const origin of pending){
        const start=indexByDay.get(origin.day);
        if(start+h>idx||dates[start+h]!==origin["due"+h])continue;
        const days=dates.slice(start,start+h+1);
        const path=days.map(date=>indexed.get(date)?.spy);
        const result=math.target(path,h);
        await event(db,origin.day,"OUTCOME_"+h,"first",captured,{target:policy.target,due:days.at(-1),result,
          missing:days.filter((d,i)=>!Number.isFinite(path[i])),path});
      }
    }
  }
  async function rowsBefore(db,day){
    // Pull only fixed research features, never the full vendor tapes.
    const {results}=await db.prepare("SELECT day,json_extract(payload,'$.row') row_json FROM six_capture WHERE day<? AND spec=? ORDER BY day").bind(day,spec).all();
    const rows=results.map(x=>JSON.parse(x.row_json));
    const index=new Map(rows.map(r=>[r.day,r]));
    const labels=await db.prepare("SELECT day,event,recorded,json_extract(evidence,'$.result.event') y FROM six_event WHERE spec=? AND event IN ('OUTCOME_21','OUTCOME_63') AND day<?").bind(spec,day).all();
    for(const x of labels.results){
      const r=index.get(x.day),h=x.event.slice(-2);
      if(r){r["known"+h]=et(Date.parse(x.recorded)/1000).day;r["y"+h]=x.y;}
    }
    return rows;
  }
  function histories(seed,rows,day){
    const byDay=new Map(rows.map(x=>[x.day,x]));
    const result={};
    for(const v of ["yahoo","tiingo"]){
      const h={v:seed.map(r=>[r[1],r[3],r[9]]),b:seed.map(r=>[r[4],r[5],r[15]])};
      for(let i=indexByDay.get(end)+1;dates[i]<day;i++){
        const pairs=byDay.get(dates[i])?.pairs?.[v];
        h.v.push(pairs?.v??null);h.b.push(pairs?.b??null);
      }
      result[v]=h;
    }
    return result;
  }
  async function capture(env,session,receipt,clock,request){
    if(disabled(env)||!session||receipt.status!=="verified"||receipt.symbols_verified!==12||
       !["eod_verification","correction_verification"].includes(receipt.job_name))return;
    const {day,record,proof,revision}=session,db=env.DB,now=clock();
    const t=indexByDay.get(day),close=sessions[t]?.[2];
    if(!record||day!==record.day||day!==receipt.market_date||day<=end||!close||now<close||et(now).day!==day||
      !proof?.checked||!proof?.settled||day>=dates.at(-63))return;
    const kind=kindFor(day);
    const lease=await db.prepare("INSERT OR IGNORE INTO six_attempt VALUES(?,?,?)").bind(day,receipt.job_name,Math.floor(now)).run();
    if(!lease.meta.changes)return;
    const window=dates.slice(t-199,t+1);
    const [quotes,base,rows]=await Promise.all([feed.load(env,window,clock,request),unpack(asset.tape),rowsBefore(db,day)]);
    const history=histories(base,rows,day);
    const at=clock(),captured=stamp(at);
    if(et(at).day!==day||at<close)throw Error("Late research capture");
    const derived=calc.derive(quotes,window,record,history,close,at);
    const warningInputs=intelligenceSnapshot(record,intelEvidence);
    const warnings=calc.warnings(record,warningInputs);
    const features=calc.features(warnings,derived,record);
    const row={day,features,spy:record.asOf?.spy===day?record.prints.spy:null,
      pairs:derived.pairs,due21:dates[t+21],due63:dates[t+63]};
    const sources={receipt,revision,proof,asOf:record.asOf,prices:record.prints,inputs:record.inputs,
      context67:record.context67,missing:warningInputs.missing_inputs,delays:warningInputs.stale_sources,
      feed_times:Object.fromEntries(Object.entries(quotes).map(([k,v])=>[k,v.received]))};
    const prior=await db.prepare("SELECT captured,payload FROM six_capture WHERE day=? AND spec=? AND kind=?").bind(day,spec,kind).first();
    let forecast=null;
    if(kind==="PROSPECTIVE"&&!prior){
      try{
        const predict=makeSixForecast(await unpack(asset.training),dates);
        forecast=predict(day,features,rows);
      }catch{forecast={status:"UNAVAILABLE",reason:"Forecast fit failed",origin:day,model_id:policy.model};}
    }
    const payload={...envelope,kind,day,captured,hashes,close:stamp(close),sources,warnings,
      ...derived,row,forecast,target:policy.target,model:policy.model};
    if(prior){
      // The routine second check is not itself a revision. Only new evidence
      // can qualify as a correction, and it never replaces the first print.
      const comparable=p=>JSON.stringify([p.gates,p.vendors,p.warnings,p.row.spy]);
      if(comparable(JSON.parse(prior.payload))!==comparable(payload))
        await event(db,day,"CORRECTION",String(revision),captured,{first:prior.captured,observation:payload,quotes});
    }else{
      await db.prepare("INSERT INTO six_capture(day,spec,kind,captured,payload,tape) VALUES(?,?,?,?,?,?)")
        .bind(day,spec,kind,captured,JSON.stringify(payload),JSON.stringify(quotes)).run();
    }
    const full=await rowsBefore(db,dates[t+1]);
    await mature(db,full,day,captured);
  }
  return {capture,read,disabled};
}
