// A close reading is separate from the alert archive. It has no access to
// capture(), cooldown writes, scheduling or settlement. Only derived states
// are cached. Each response still requires the current sealed final receipt.
const signalClose731=(()=>{
  const path="/api/research/signal-close";
  const empty=()=>({status:"unavailable",weight:0,changes_the_share:false});
  const labels={
    core_2of2_green:"Core lights",baa10y_gt_sma252:"BAA10Y average",
    baa10y:"BAA10Y",baa10y_sma252:"BAA10Y average",vix:"VIX",rv20_pctile:"SPY volatility",
    dfii10_63d_chg_bp:"Real yield",dxy_63d_ret:"Dollar index",spx_21d_ret:"S&P 500 history",
    dgs2_21d_chg_bp:"2-year yield",gold_spx_63d_rel_ret:"Gold futures / S&P 500",
    spx:"S&P 500",spx_sma200:"S&P 500 average",spx_sma50:"S&P 500 average",
    move_pctile:"MOVE history",spy:"SPY",spy_sma200:"SPY average",t10y2y:"Yield curve",
    baa10y_21d_chg_bp:"BAA10Y change",spy_63d_ret:"SPY history",spdrs_gt_sma50:"Sector history",
    xly_xlp_63d:"XLY / XLP history",iwm_spy_63d:"IWM / SPY history"
  };
  const indices={"^GSPC":"SP500","^VIX":"VIXCLS"};
  const macro=["BAA10Y","DGS2","DFII10","T10Y2Y"];
  const standard=["SPY","HYG","LQD",...sectorSymbols];
  const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))),
    n=>n.toString(16).padStart(2,"0")).join("");
  const memory=new Map(),pending=new Map();
  function windowFor(w,day,proof,now){
    const k=w.symbol,c=proof.q.checks.find(x=>x.symbol===k);
    if(!standard.includes(k)&&k!=="IWM")return null;
    if(!JSON.parse(w.bars).every(b=>Number.isFinite(b[3])&&b[3]>=0&&b[4]===1))return null;
    const item=signalInputs730.pair(day,w,null,now);
    if(!item)return null;
    if(k==="IWM")return item;
    if(!c||c.tiingoDate!==day||c.tiingoSource!=="Tiingo EOD"||c.status!==200||
      c.divergent||c.pending?.length||c.primary?.[0]!==item.raw.get(day)||
      c.primary?.[1]!==item.rows.get(day)||k==="SPY"&&proof.close!==item.raw.get(day))return null;
    if(c.yahooDate===day)return signalInputs730.pair(day,w,c,now);
    if(proof.q.secondary_status!=="delayed"||!proof.q.yahoo_missing?.includes(k)||
       c.secondary!=null||c.yahooDate!=null||c.bps!=null)return null;
    return item;
  }
  async function cachedFred(db,series,day,now){
    const c=await publications701.stored(db,series);
    if(!c||!Number.isFinite(instant(c.received))||instant(c.received)>now)return null;
    const observations=c.csv.trim().split(/\r?\n/).slice(1).map(line=>{
      const [date,value]=line.split(",");return {date,value:value||"."};
    });
    return signalInputs730.macroRows({offset:0,count:observations.length,observations},day);
  }
  async function context(env,day,proof,now,get){
    const t=indexByDay.get(day),db=env.DB,src={},origins={};
    const windows=await db.prepare("SELECT symbol,through_day,source,bars,received FROM hq_feed_windows WHERE through_day=?").bind(day).all();
    for(const w of windows.results){
      try{
        const item=windowFor(w,day,proof,now);
        if(item){src[w.symbol]=item;origins[w.symbol]="Tiingo";}
      }catch{/* A malformed history can never supply a price. */}
    }
    // The common seal was verified first. A damaged history blocks only rules using it.
    const saved=await db.prepare("SELECT rv FROM intelligence_daily WHERE day<? AND rv IS NOT NULL ORDER BY day").bind(day).all();
    const rvPrior=[...intelSeed.vols,...saved.results.map(x=>x.rv)];
    const stop=Date.now()+8200;
    async function json(url){
      const budget=Math.min(stop-Date.now(),3400);
      if(budget<1)return null;
      const res=await get(url,{redirect:"error",signal:AbortSignal.timeout(budget),
        headers:{Accept:"application/json","User-Agent":"Market-Regime-HQ/7.3.1"}});
      return res.ok?res.json():null;
    }
    async function fred(key){
      const spot=Object.hasOwn(indices,key),series=spot?indices[key]:key;
      const until=spot?dates[t+1]:day,cutoff=spot?day:dates[t-1];
      let data=await cachedFred(db,series,until,now).catch(()=>null);
      const enough=d=>d?.rows.has(cutoff)&&d.rows.size>=({SP500:200,BAA10Y:261,DGS2:22,DFII10:64}[series]||1);
      if(!enough(data)&&env.FRED_API_KEY?.trim()){
        try{
          const body=await json("https://api.stlouisfed.org/fred/series/observations?"+new URLSearchParams({
            series_id:series,api_key:env.FRED_API_KEY.trim(),file_type:"json",observation_start:dates[t-280],
            observation_end:cutoff,sort_order:"asc"
          }));
          const fresh=signalInputs730.macroRows(body,until);
          if(fresh?.rows.size&&(!data?.rows.size||[...fresh.rows.keys()].at(-1)>=[...data.rows.keys()].at(-1)))data=fresh;
        }catch{/* Keep any usable cached vintage with its own observation date. */}
      }
      if(data?.rows.size&&(!spot||[...data.rows.values()].every(positive))){
        src[key]=data;origins[key]="FRED "+series;
      }
      return enough(src[key]);
    }
    async function hydrate(k){
      if(macro.includes(k)){await fred(k);return;}
      if(Object.hasOwn(indices,k)&&await fred(k))return;
      const extended=k==="XLY"||k==="XLP";
      if(extended&&(!src[k]||src[k].rows.size>=64))return;
      const body=await json("https://query1.finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(k)+
        "?interval=1d&includeAdjustedClose=true&range="+(k==="^MOVE"?"5y":"2y"));
      const other=regimeInputs720.yahoo(k,day,body);
      if(!other?.rows.size)return;
      if(extended){
        // Only use a complete series after every common raw and adjusted bar agrees.
        const checked=signalInputs730.checkedHistory(src[k],other);
        if(!checked)return;
        src[k]=checked;origins[k]="Yahoo · Tiingo checked";
      }else if(other.rows.has(day)||!src[k]){
        src[k]=other;origins[k]="Yahoo";
      }
    }
    const todo=[...macro,"^GSPC","^VIX","^MOVE","GC=F","DX-Y.NYB","XLY","XLP"];
    async function run(){
      while(todo.length)try{await hydrate(todo.shift());}catch{/* Keep each independent failure local. */}
    }
    await Promise.all([run(),run(),run(),run()]);
    const {frames,through}=signalInputs730.factors(day,proof,src,rvPrior);
    return {frames,through,origins};
  }
  function summarize(config,day,proof,source){
    const {frames,through,origins}=source;
    const families=signalRules730.parse(config).map(({config:f,read})=>{
      const definition=/\bz756_composite\b|\byc_uninvert_active\b/.test(f.trigger_expression);
      const item=definition?{status:"definition",active:null}:read(frames);
      const gaps=new Set();
      if(item.status==="missing"||item.status==="stale"){
        for(const key of f.trigger_expression.match(/[a-z][a-z0-9_]*/g)||[]){
          if(labels[key]&&frames.some(r=>r.errors[key]))gaps.add(labels[key]);
        }
      }
      return {id:f.id,name:f.name,horizon:f.horizon_days,status:item.status,active:item.active,
        missing:[...gaps]};
    });
    return {status:"close",day,weight:0,changes_the_share:false,alerts:false,
      secondary:proof.q.secondary_status,families,
      sources:Object.keys(origins).map(symbol=>({symbol,source:origins[symbol],day:through[symbol]}))};
  }
  async function read(env,now,get=fetch){
    const db=env.DB,day=sectorDay(now);
    const proof=await signalStore730.primaryClose(db,day,now);
    if(!proof||!proof.seal)return empty();
    // Never mask a corrupt or mismatched official record with a different result.
    const exists=()=>db.prepare("SELECT 1 FROM hq_signal_radar WHERE day=?").bind(day).first();
    if(await exists())return empty();
    const config=await signalStore730.configFor(db,day);
    const key=day+"/"+proof.seal+"/"+await sha(JSON.stringify(config));
    const edge=globalThis.caches?.default;
    const uri="https://market-regime-hq-beta.fearlessverbena256.chatgpt.site"+path+"/v731/"+key;
    const cached=memory.get(key);
    if(cached&&now>=cached.start&&now<cached.end)return cached.value;
    if(!pending.has(key))pending.set(key,(async()=>{
      try{
        const hit=await edge?.match(uri);
        if(hit){
          const v=await hit.json();
          if(v?.day===day&&v.status==="close"&&v.alerts===false&&v.weight===0&&v.changes_the_share===false)return v;
        }
      }catch{/* The cache is optional. */}
      const source=await context(env,day,proof,now,get);
      const value=source?summarize(config,day,proof,source):empty();
      const ttl=!source?60:value.families.some(f=>["missing","stale"].includes(f.status))?900:21600;
      if((await signalStore730.primaryClose(db,day,now))?.seal!==proof.seal||await exists())return empty();
      memory.clear();memory.set(key,{start:now,end:now+ttl,value});
      if(source)try{await edge?.put(uri,Response.json(value,{headers:{"Cache-Control":"public,max-age="+ttl}}));}catch{}
      return value;
    })().finally(()=>pending.delete(key)));
    const result=await pending.get(key);
    return (await signalStore730.primaryClose(db,day,now))?.seal===proof.seal&&!(await exists())?result:empty();
  }
  async function handle(request,env,now){
    if(request.method!=="GET"||new URL(request.url).search)return send({error:"Read only."},400);
    try{return send(await read(env,now));}catch{return send(empty());}
  }
  return {path,handle,read,windowFor,summarize,context};
})();
