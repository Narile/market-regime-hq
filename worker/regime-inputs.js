// Only the regime page requests this public, derived observation. No trigger
// path into scheduled work. Never request Tiingo or expose quotes or secrets.
const regimeInputs720=(()=>{
  const {funds,indices,evaluate}=regimeRadar720;
  const path="/api/research/regime-radar";
  const memory=new Map();
  const empty=()=>({status:"On hold",transition:false,weight:0,changes_the_share:false});
  const stored=(symbol,day,record)=>{
    if(!record || record.symbol!==symbol || record.through_day!==day ||
      !["Tiingo EOD","Yahoo Finance","EODHD"].includes(record.source))return null;
    const bars=JSON.parse(record.bars), raw=new Map(), rows=new Map();
    const start=indexByDay.get(day)+1-bars.length;
    for(const [i,[d,c,a]] of bars.entries()){
      if(d!==dates[start+i]||!positive(c)||!positive(a))return null;
      raw.set(d,c);rows.set(d,a);
    }
    return {source:record.source,raw,rows};
  };
  const yahoo=(symbol,day,body)=>{
    const data=body?.chart?.result;
    if(data?.length!==1||data[0].meta?.symbol!==symbol||
      (funds.includes(symbol)&&data[0].meta.currency!=="USD"))return null;
    const raw=new Map(),rows=new Map();
    for(const [d,q] of decodePrices(body,symbol)){
      if(d>day||!indexByDay.has(d))continue;
      const value=funds.includes(symbol)?q.adj:q.close;
      if(positive(q.close))raw.set(d,q.close);
      if(positive(value))rows.set(d,value);
    }
    return {source:"Yahoo Finance",rows,raw};
  };
  function fred(symbol,day,payload){
    if(!["DFII10","BAA10Y"].includes(symbol)||payload?.offset!==0||
       !Array.isArray(payload.observations)||payload.count!==payload.observations.length)return null;
    const rows=new Map();
    let prior="";
    for(const {date,value} of payload.observations){
      if(!/^\d{4}-\d\d-\d\d$/.test(date)||date<=prior)return null;
      prior=date;
      if(date>day||!indexByDay.has(date)||value===".")continue;
      if(typeof value!=="string"||!/^[-+]?\d+(\.\d+)?$/.test(value)||!Number.isFinite(+value))return null;
      rows.set(date,+value);
    }
    return {source:"FRED",rows};
  }
  async function inputs(env,day,get=fetch){
    const src={},t=indexByDay.get(day);
    const window=await env.DB.prepare("SELECT symbol,source,through_day,bars FROM hq_feed_windows WHERE through_day=?").bind(day).all();
    for(const r of window.results){
      if(!funds.includes(r.symbol))continue;
      try{src[r.symbol]=stored(r.symbol,day,r);}catch{ /* corrupt window */ }
    }
    const cache=await publications701.stored(env.DB,"DFII10");
    if(cache){
      const rows=new Map();
      for(const line of cache.csv.trim().split(/\r?\n/).slice(1)){
        const [d,v]=line.split(",");
        if(d<=day&&indexByDay.has(d)&&v&&v!==".")rows.set(d,+v);
      }
      src.DFII10={source:"FRED",rows};
    }
    const missing=["BAA10Y",...indices];
    if(!src.DFII10?.rows.size||![0,1,2].some(i=>src.DFII10.rows.has(dates[t-i])))missing.push("DFII10");
    // Some existing windows are intentionally shorter than this study.
    // Request a complete instrument history, never splice two feeds.
    for(const k of funds){
      const n=({SPY:221,XLI:115,XLU:115,GLD:200,XLP:64,XLY:64,TLT:64,IWM:64,RSP:64})[k]||50;
      if(!(src[k]?.rows.size>=n))missing.push(k);
    }
    const load=async()=>{
      while(missing.length){
        const k=missing.shift();
        try{
          const economic=k==="DFII10"||k==="BAA10Y";
          if(economic&&!env.FRED_API_KEY?.trim())continue;
          const url=economic?"https://api.stlouisfed.org/fred/series/observations?"+new URLSearchParams({
            series_id:k,api_key:env.FRED_API_KEY.trim(),file_type:"json",sort_order:"asc",
            observation_start:dates[t-270],observation_end:day
          }):"https://query1.finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(k)+
             "?interval=1d&includeAdjustedClose=true&range="+(k==="^MOVE"?"5y":"2y");
          const r=await get(url,{redirect:"error",signal:AbortSignal.timeout(4200),
            headers:{Accept:"application/json","User-Agent":"Market-Regime-HQ/7.2.0"}});
          if(!r.ok)continue;
          const data=await r.json();
          const series=economic?fred(k,day,data):yahoo(k,day,data);
          if(series?.rows.size&&(!economic||!src[k]||[...series.rows.keys()].at(-1)>=[...src[k].rows.keys()].at(-1)))src[k]=series;
        }catch{ /* Leave absent. No provider messages, URLs or tokens reach the response. */ }
      }
    };
    await Promise.all([load(),load(),load(),load()]);
    return src;
  }
  async function read(env,now,get=fetch){
    const db=env.DB;
    const row=await db.prepare("SELECT * FROM journal465 WHERE json_extract(payload,'$.mode')='base_me' ORDER BY audit_id DESC LIMIT 1").first();
    if(!row)return empty();
    const r=recordOf(row), day=r.reading_date_et, expected=sectorDay(now);
    if(r.crossCheckStatus!=="verified"||!expected||day>expected||!indexByDay.has(day)||
       !positive(r.spy_close)||!positive(r.sma200)||!Number.isFinite(r.credit_spread)||
       await auditHash(r)!==row.row_sha256||
       await db.prepare("SELECT 1 FROM discrepancies46 WHERE day>=? AND reviewed IS NULL LIMIT 1").bind(day).first())return empty();
    const core={trend:r.spy_close>=r.sma200,credit:r.credit_spread>0};
    // Always re-check the seal and holds before reusing derived context.
    const key=expected+"/"+row.row_sha256;
    const cached=memory.get(key);
    if(cached&&cached.start<=now&&now<cached.end)return cached.value;
    const edge=globalThis.caches?.default;
    const uri="https://market-regime-hq-beta.fearlessverbena256.chatgpt.site"+path+"/cache/v720/"+key;
    try{
      const hit=await edge?.match(uri);
      if(hit)return await hit.json();
    }catch{ /* cache miss */ }
    const src=indexByDay.get(expected)-indexByDay.get(day)>2?{}:await inputs(env,day,get);
    const value=evaluate(day,core,src,expected);
    const ttl=value.status==="Ready"?3600:300;
    memory.clear();memory.set(key,{start:now,end:now+ttl,value});
    try{await edge?.put(uri,Response.json(value,{headers:{"Cache-Control":"public,max-age="+ttl}}));}catch{}
    return value;
  }
  async function handle(request,env,now){
    if(request.method!=="GET"||new URL(request.url).search)return send({error:"Read only."},400);
    try{return send(await read(env,now));}catch{return send(empty());}
  }
  return {path,handle,read,inputs,stored,yahoo,fred};
})();
