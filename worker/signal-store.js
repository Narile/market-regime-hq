// Separate from the closing book. Only the existing final verification can append.
const signalStore730=(()=>{
  const path="/api/research/signal-radar";
  const empty=()=>({status:"unavailable",weight:0,changes_the_share:false});
  async function primaryClose(db,day,now){
    if(!day||day!==sectorDay(now))return null;
    const q=await cachedCheck(db,day,2);
    if(q?.day!==day||!["delayed","matched"].includes(q.secondary_status)||q.checks?.length!==12)return null;
    const proof=await primary717.confirmation(db,q,now);
    if(!proof?.ledger_head)return null;
    const row=await db.prepare("SELECT * FROM journal465 WHERE json_extract(payload,'$.mode')='base_me' ORDER BY audit_id DESC LIMIT 1").first();
    if(!row)return null;
    const r=recordOf(row);
    if(r.reading_date_et!==day||r.crossCheckStatus!=="verified"||r.checkedAt!==q.checked_at||
       !positive(r.spy_close)||!positive(r.sma200)||!Number.isFinite(r.credit_spread)||await auditHash(r)!==row.row_sha256||
       await db.prepare("SELECT 1 FROM discrepancies46 WHERE day>=? AND reviewed IS NULL LIMIT 1").bind(day).first())return null;
    return {seal:proof.ledger_head,q,close:r.spy_close,green:r.spy_close>=r.sma200&&r.credit_spread>0};
  }
  async function verified(db,day,now){
    const proof=await primaryClose(db,day,now);
    return proof?.q.secondary_status==="matched"?proof:null;
  }
  async function configFor(db,day){
    const version=await db.prepare("SELECT effective_day,body FROM hq_signal_configs WHERE effective_day<=? ORDER BY effective_day DESC LIMIT 1").bind(day).first();
    const config=version?JSON.parse(version.body):signalSeed730;
    const ids=new Set(signalSeed730.signal_families.map(f=>f.id));
    if(version&&!indexByDay.has(version.effective_day)||signalRules730.parse(config).some(({config:f})=>!ids.has(f.id)))
      throw Error("Invalid Signal Radar version");
    return config;
  }
  const stored=(db,day)=>db.prepare("SELECT seal,body FROM hq_signal_radar WHERE day=?").bind(day).first();
  async function capture(env,day,now){
    const db=env.DB;
    if(await stored(db,day))return false;
    const proof=await verified(db,day,now);
    if(!proof)return false;
    const config=await configFor(db,day);
    const past=await db.prepare("SELECT day,body FROM hq_signal_radar WHERE day<? ORDER BY day DESC LIMIT 126").bind(day).all();
    const history=past.results.map(r=>{
      const h=JSON.parse(r.body);
      if(r.day!==h.day||h.weight!==0||h.changes_the_share!==false)throw Error("Invalid Signal Radar history");
      return h;
    });
    const {input,rvPrior}=await signalInputs730.load(env,day,proof.q,now);
    const {frames,through}=signalInputs730.factors(day,proof,input,rvPrior);
    const report=signalRules730.evaluate(config,frames,day,dates,history);
    if((await verified(db,day,now))?.seal!==proof.seal)return false;
    const result=await db.prepare("INSERT INTO hq_signal_radar(day,seal,body) VALUES(?,?,?) ON CONFLICT(day) DO NOTHING")
      .bind(day,proof.seal,JSON.stringify({...report,through})).run();
    return result.meta?.changes===1;
  }
  async function read(env,now){
    const day=sectorDay(now);
    if(!day)return empty();
    const row=await stored(env.DB,day);
    if(!row||!row.seal||(await verified(env.DB,day,now))?.seal!==row.seal)return empty();
    const report=JSON.parse(row.body);
    if(report.day!==day||report.weight!==0||report.changes_the_share!==false||report.families?.length!==14)return empty();
    return {status:"available",day,weight:0,changes_the_share:false,families:report.families};
  }
  async function handle(request,env,now){
    if(request.method!=="GET"||new URL(request.url).search)return send({error:"Read only."},400);
    try{return send(await read(env,now));}catch{return send(empty());}
  }
  return {path,handle,read,capture,configFor,primaryClose};
})();
