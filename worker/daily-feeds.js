// The as-received daily tape is independent of the early Yahoo lock and
// the mandatory two-vendor check. No values or provider errors go to visitors.
const dailyFeeds = (() => {
  const tickers=[...twelve,"IWM","GLD","IEF","UUP","DBC","RSP"];
  const macro=["DFII10","T10YIE","T10Y2Y","T10Y3M","THREEFYTP10","TOTCI","DRTSCILM","NCBEILQ027S","DGS10","VIXCLS","DFF"];
  const width=k=>k==="SPY"?325:["GLD","IEF"].includes(k)?128:["UUP","DBC","XLI","XLU"].includes(k)?127:
    sectorSymbols.includes(k)?50:64;
  function calendar(symbol,day) {
    ensure(tickers.includes(symbol)&&indexByDay.has(day));
    const end=indexByDay.get(day)+1;
    ensure(end>=width(symbol));
    return dates.slice(end-width(symbol),end);
  }
  function windowRows(symbol,day,raw,tiingo) {
    const period=calendar(symbol,day), bars=new Map();
    if(tiingo){
      ensure(Array.isArray(raw));
      for(const q of raw){
        ensure(typeof q.date==="string" && Number.isFinite(instant(q.date)));
        const d=q.date.slice(0,10);
        ensure(!bars.has(d)&&indexByDay.has(d)&&d>=period[0]&&d<=day&&
          (!q.ticker||q.ticker.toUpperCase()===symbol)&&positive(q.close)&&positive(q.adjClose)&&
          Number.isFinite(q.divCash)&&q.divCash>=0&&positive(q.splitFactor));
        bars.set(d,[q.close,q.adjClose,q.divCash,q.splitFactor]);
      }
    }else{
      ensure(raw?.chart?.result?.[0]?.meta?.currency==="USD");
      for(const [d,q] of decodePrices(raw,symbol))
        if(d>=period[0]&&d<=day)bars.set(d,[q.close,q.adj,null,null]);
    }
    // Neither a raw close nor a value from another provider can fill an
    // adjusted-price gap. Audit SPY and credit on their original bases.
    return period.map(d=>{
      const bar=bars.get(d);
      ensure(positive(bar?.[0])&&positive(bar?.[1]));
      return [d,...bar];
    });
  }
  async function equities(env,symbol,day,get=fetch,independentOnly=false) {
    const start=calendar(symbol,day)[0],key=env.TIINGO_API_KEY?.trim();
    // Strict window attempts only. Retain a category, never the response,
    // request URL, token, error text, or any market prices. No extra request.
    let reason=key?"transport":"unconfigured",http=null,raw;
    if(key)try{
      const r=await get("https://api.tiingo.com/tiingo/daily/"+symbol+"/prices?startDate="+start+"&endDate="+day,
        {headers:{Authorization:"Token "+key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(4800)});
      http=Number.isInteger(r.status)?r.status:null;
      reason="http";
      if(r.ok){
        reason="invalid_json";
        raw=await r.json();
        reason="invalid_window";
        return {source:"Tiingo EOD",bars:windowRows(symbol,day,raw,true)};
      }
    }catch(e){
      if(e?.name==="TimeoutError")reason="timeout";
      else if(["ENOTFOUND","EAI_AGAIN"].includes(e?.cause?.code))reason="dns";
    }
    if(independentOnly){
      try{
        let through=null;
        if(reason==="invalid_window"&&Array.isArray(raw)&&raw.length){
          const days=raw.map(x=>typeof x?.date==="string"&&Number.isFinite(instant(x.date))?x.date.slice(0,10):null);
          if(days.every(d=>indexByDay.has(d))){
            through=days.reduce((a,b)=>a>b?a:b);
            if(through<day)reason="ends_before_session";
            else if(through>day)reason="future_session";
            else if(new Set(days).size!==days.length)reason="duplicate_session";
            else if(calendar(symbol,day).some(d=>!days.includes(d)))reason="history_gap";
          }
        }
        if(env.DB)try{
          const defects=[];
          if(Array.isArray(raw)){
            const period=calendar(symbol,day),present=new Set();
            for(const x of raw){
              const d=x?.date?.slice?.(0,10);
              if(!period.includes(d)||!Number.isFinite(instant(x?.date))){defects.push(["date"]);continue;}
              if(present.has(d))defects.push([d,"duplicate"]);
              present.add(d);
              if(x.ticker&&String(x.ticker).toUpperCase()!==symbol)defects.push([d,"ticker"]);
              for(const k of ["close","adjClose","splitFactor"])if(!positive(x[k]))defects.push([d,k]);
              if(!Number.isFinite(x.divCash)||x.divCash<0)defects.push([d,"divCash"]);
            }
            for(const d of period)if(!present.has(d))defects.push([d,"missing"]);
          }
          await env.DB.prepare("INSERT INTO hq_window_diagnostics(day,symbol,reason,http,through_day,defects) VALUES(?,?,?,?,?,?)")
            .bind(day,symbol,reason,http,through,JSON.stringify(defects)).run();
        }catch{} // Logging is independent of window eligibility.
        console.warn(JSON.stringify({event:"tiingo_window_rejected",symbol,day,reason,http,through}));
      }catch{} // Diagnostics never affect the rejection or alternate path.
      throw Error("Independent print unavailable");
    }
    // Optional licensed source. A split-only price cannot replace a
    // provider's total-return series, nor supply independent policy proof.
    const second=env.EODHD_API_KEY?.trim();
    if(second)try{
      const url="https://eodhd.com/api/eod/"+symbol+".US?"+new URLSearchParams({from:start,to:day,api_token:second,fmt:"json",period:"d"});
      const reply=await get(url,{signal:AbortSignal.timeout(4500),redirect:"error"});
      if(reply.ok){
        const rows=await reply.json(),period=calendar(symbol,day);
        ensure(Array.isArray(rows)&&rows.length===period.length);
        const bars=rows.map((q,i)=>{
          ensure(q.date===period[i]&&positive(q.close)&&positive(q.adjusted_close));
          return [q.date,q.close,q.adjusted_close,null,null];
        });
        return {source:"EODHD",bars};
      }
    }catch{ /* Last fallback must supply every session. */ }
    const r=await get("https://query1.finance.yahoo.com/v8/finance/chart/"+symbol+
      "?range=2y&interval=1d&includeAdjustedClose=true&events=div%2Csplits",
      {headers:{"User-Agent":"Market-Regime-HQ/7.0.4"},redirect:"error",signal:AbortSignal.timeout(4500)});
    ensure(r.ok);
    return {source:"Yahoo Finance",bars:windowRows(symbol,day,await r.json(),false)};
  }
  async function storeWindow(db,symbol,day,{source,bars}){
    // Copy before rolling the one-row cache. Never consult this table when
    // validating a decision. Auxiliary storage failure cannot stall publication.
    try{
      await db.prepare("INSERT INTO hq_preview_prior(symbol,through_day,received,source,bars) "+
        "SELECT symbol,through_day,received,source,bars FROM hq_feed_windows WHERE symbol=? AND through_day<? AND source='Tiingo EOD' "+
        "ON CONFLICT(symbol) DO UPDATE SET through_day=excluded.through_day,received=excluded.received,bars=excluded.bars "+
        "WHERE excluded.through_day>through_day OR (excluded.through_day=through_day AND excluded.received>received)")
        .bind(symbol,day).run();
    }catch{console.warn("Prior preview storage unavailable");}
    const received=new Date().toISOString();
    await db.prepare("INSERT INTO hq_feed_windows(symbol,through_day,received,source,bars) VALUES(?,?,?,?,?) "+
      "ON CONFLICT(symbol) DO UPDATE SET through_day=excluded.through_day,received=excluded.received,source=excluded.source,bars=excluded.bars "+
      "WHERE excluded.through_day>through_day OR (excluded.through_day=through_day AND excluded.received>received AND (source='Yahoo Finance' OR excluded.source='Tiingo EOD' OR source=excluded.source))")
      .bind(symbol,day,received,source,JSON.stringify(bars)).run();
    return {source,through:day,received};
  }
  // The signed settlement and the research reader may overlap. Share the
  // active request for an instrument, with no cross-session reuse.
  const pending=new WeakMap();
  async function adjusted(db,symbol,day){
    const inProgress=pending.get(db)?.get(symbol);
    if(inProgress?.day===day)await inProgress.promise.catch(()=>null);
    const row=await db.prepare("SELECT source,bars,received FROM hq_feed_windows WHERE symbol=? AND through_day=?")
      .bind(symbol,day).first();
    if(row?.source!=="Tiingo EOD")return null;
    const bars=JSON.parse(row.bars),full=calendar(symbol,day);
    const period=full.length===128&&bars.length===127?full.slice(1):full;
    ensure(bars.length===period.length && bars.every(([d,close,adj],i)=>d===period[i]&&positive(close)&&positive(adj)));
    return Object.assign(new Map(bars.map(([d,,adj])=>[d,adj])),{source:row.source,received:row.received});
  }
  async function capture(env,now,{probe=false}={}){
    const db=env.DB,day=sectorDay(now),slot=checkSlot(day,now);
    if(!slot||!env.TIINGO_API_KEY?.trim())return false;
    // The optional research cache cannot consume a closing reservation or
    // circumvent the comparison's provider cooldown, even on another isolate.
    const denied=await db.prepare("SELECT detail FROM hq_leg_attempts WHERE day=? AND provider='Tiingo' AND slot<=? AND (json_extract(detail,'$.http') IN (401,403,429) OR json_extract(detail,'$.quota_remaining')=0)").bind(day,slot).all();
    if(denied.results.some(r=>{
      const x=JSON.parse(r.detail);
      if(x.http===401||x.http===403)return true;
      const retry=x.retry_after_seconds;
      return (x.slot===slot&&!Number.isFinite(retry))||Date.parse(x.received_at)+1000*retry>now*1000;
    }))return false;
    const claim=await db.prepare("INSERT OR IGNORE INTO hq_feed_checks(day,slot,started) VALUES(?,?,?)")
      .bind(day,slot,now).run();
    if(!claim.meta.changes)return false;
    const existing=(await db.prepare("SELECT symbol,source,through_day,bars FROM hq_feed_windows WHERE through_day=?").bind(day).all()).results;
    const done=new Set(existing.filter(q=>{
      if(q.source!=="Tiingo EOD"||!tickers.includes(q.symbol))return false;
      try{
        const period=calendar(q.symbol,day),bars=JSON.parse(q.bars);
        return bars.length===period.length&&bars.every(([d,c,a,cash,split],i)=>d===period[i]&&positive(c)&&positive(a)&&Number.isFinite(cash)&&cash>=0&&positive(split));
      }catch{return false;}
    }).map(q=>q.symbol));
    const summary={};
    const preferred=["IWM","SPY","IEF","GLD","DBC"];
    const queue=[...new Set([...preferred,...tickers])].filter(s=>!done.has(s));
    const tasks=new Map();
    pending.set(db,tasks);
    let limited=false;
    const bounded=async(url,opts)=>{
      if(new URL(url).hostname!=="api.tiingo.com")return fetch(url,opts);
      if(limited)throw Error("Daily history budget unavailable");
      const response=await fetch(url,opts);
      if([401,403,429].includes(response.status)||response.headers?.get("x-ratelimit-remaining")==="0")limited=true;
      return response;
    };
    const work=async()=>{
      while(queue.length){
        const k=queue.shift();
        const promise=equities(env,k,day,bounded).then(data=>storeWindow(db,k,day,data));
        tasks.set(k,{day,promise});
        try{await promise;}catch{summary[k]="unavailable";}
        finally{tasks.delete(k);}
      }
    };
    await Promise.all(Array.from({length:5},work));
    if(pending.get(db)===tasks)pending.delete(db);
    // A manual installation check is independent of scheduled research.
    // Do not mint dated releases, settlement evidence or ledger entries.
    if(probe||env.FRED_API_KEY?.trim()){
      const names=[...macro];
      const run=async()=>{
        while(names.length){
          const series=names.shift();
          try{
            ensure(env.FRED_API_KEY?.trim());
            const e=await publications701.load(series,db,{apiKey:env.FRED_API_KEY});
            summary[series]=e.cached?"cache":"FRED API";
          }catch{summary[series]="unavailable";}
        }
      };
      await Promise.all([run(),run(),run()]);
    }
    const watch=async(k,load)=>{
      try{summary[k]=await load();}catch{summary[k]={source:"Unavailable",through:null};}
    };
    await Promise.all([
      ...["^VIX","^VIX3M"].map(k=>watch(k,async()=>{
        const v=await curveSeries(k,day,curveGet,env);
        ensure(positive(v.rows.get(day)));
        return {source:v.source,through:day};
      })),
      watch("^MOVE",async()=>{
        const v=await moveHistory(day);
        ensure(positive(v.get(day)?.close)&&radarHistory(v,day).observations===756);
        return {source:"Yahoo Finance",through:day};
      }),
      watch("BTC-USD",async()=>{
        if(limited)throw Error("Budget unavailable");
        const v=await liquidityReading(db,now,coinLoader(env,now));
        ensure(v?.as_of_btc_utc);
        return {source:v.source,through:v.as_of_btc_utc};
      })
    ]);
    await db.prepare("UPDATE hq_feed_checks SET summary=? WHERE day=? AND slot=? AND started=?")
      .bind(JSON.stringify(summary),day,slot,now).run();
    return true;
  }
  async function health(db,now){
    const day=sectorDay(now);
    const [windows,economic,last,coin]=await Promise.all([
      db.prepare("SELECT symbol,source,through_day FROM hq_feed_windows").all(),
      db.prepare("SELECT series,through_day,received FROM hq_observation_cache").all(),
      db.prepare("SELECT day,started,summary FROM hq_feed_checks WHERE summary IS NOT NULL ORDER BY day DESC,slot DESC LIMIT 1").first(),
      db.prepare("SELECT latest,json_extract(bars,'$[#-1][2]') source FROM liquidity670 WHERE id=1").first()
    ]);
    const report=JSON.parse(last?.summary??"{}");
    const etfs=tickers.map(symbol=>{
      const r=windows.results.find(q=>q.symbol===symbol);
      return {symbol,source:r?.source??"Unavailable",through:r?.through_day??null,current:r?.through_day===day};
    });
    const economy=macro.map(symbol=>{
      const r=economic.results.find(q=>q.series===symbol);
      return {symbol,source:"FRED",through:r?.through_day??null,received:r?.received??null,check:report[symbol]??null};
    });
    const indices=["^VIX","^VIX3M","^MOVE"].map(symbol=>{
      const v=report[symbol];
      return {symbol,source:v?.source??"Unavailable",through:v?.through??null,current:v?.through===day};
    });
    const btc={symbol:"BTC-USD",source:coin?(coin.source??"Yahoo Finance"):"Unavailable",through:coin?.latest??null,
       current:coin?.latest===dateShift67(stamp(now).slice(0,10),-1)};
    return {day,checked:last?stamp(last.started):null,etfs,btc,indices,economy,allocation_authority_pct:0};
  }
  return {capture,health,adjusted,windowRows,equities,storeWindow,tickers,calendar};
})();
