// Observational EOD inputs only. No replacements for primary evidence.
const signalInputs730 = (() => {
  const funds=["SPY","HYG","LQD","IWM","RSP",...sectorSymbols];
  const spot=["^GSPC","^VIX","^MOVE","^TNX","GC=F","DX-Y.NYB"];
  const macro=["BAA10Y","DGS2","T10Y2Y","DFII10"];
  const finite=Number.isFinite;
  const exact=(m,d)=>m?.get(d);
  const sma=a=>a.reduce((s,v)=>s+v,0)/a.length;
  function lag(rows,i) {
    for(let k=1;k<=2;k++){
      const day=dates[i-k], v=exact(rows,day);
      if(finite(v))return {value:v,day};
    }
    return null;
  }
  function rank(prior,v){
    return prior.length&&finite(v)?100*prior.filter(x=>x<=v).length/prior.length:null;
  }
  function moveRank(rows,i){
    const a=[],current=exact(rows,dates[i]);
    if(!positive(current))return null;
    for(let j=i-1;j>=0&&a.length<756;j--){
      const v=exact(rows,dates[j]);
      if(positive(v))a.push(v);
      else if(v!==undefined||!contextRules.treasuryClosed(dates[j]))return null;
    }
    if(a.length!==756)return null;
    return rank(a,current);
  }
  function factors(day,core,inputs,rvPrior){
    const t=indexByDay.get(day), through={}, rows=inputs;
    const values=key=>rows[key]?.rows;
    const status={};
    for(const k of [...funds,...spot,...macro]){
      const m=values(k), fred=macro.includes(k);
      let i=t-(fred?1:0);
      if(m?.size)while(i>=0&&!finite(m.get(dates[i])))i--;
      else i=-1;
      through[k]=i<0?(rows[k]?.through??null):dates[i];
      status[k]=rows[k]?.error||(i<0?"missing":t-i>2?"stale":!fred&&i!==t?"missing":"ready");
    }
    const frames=[];
    for(let i=t-9;i<=t;i++){
      const d=dates[i], r={day:d,errors:{}};
      const series=(k,n=1,raw=false)=>{
        const a=[];
        for(let j=i-n+1;j<=i;j++){
          const v=macro.includes(k)?lag(values(k),j)?.value:exact(raw?rows[k]?.raw:values(k),dates[j]);
          if(!finite(v)||(!macro.includes(k)&&v<=0))return null;
          a.push(v);
        }
        return a;
      };
      const end=k=>series(k)?.[0];
      const average=(k,n,raw=false)=>{const a=series(k,n,raw);return a?sma(a):null;};
      const ret=(k,n)=>{const a=series(k,n+1);return a?a.at(-1)/a[0]-1:null;};
      const change=(k,n)=>{const a=series(k,n+1);return a?(a.at(-1)-a[0])*100:null;};
      function put(key,keys,fn){
        const failures=keys.map(k=>status[k]).filter(s=>s!=="ready");
        if(failures.length){r.errors[key]=failures.includes("stale")?"stale":"missing";return;}
        const v=fn();
        if(!finite(v)&&typeof v!=="boolean")r.errors[key]="missing";else r[key]=v;
      }
      put("spy",["SPY"],()=>series("SPY",1,true)?.[0]);
      put("spy_sma200",["SPY"],()=>average("SPY",200,true));
      put("baa10y",["BAA10Y"],()=>end("BAA10Y"));
      put("baa10y_sma252",["BAA10Y"],()=>average("BAA10Y",252));
      put("move_pctile",["^MOVE"],()=>moveRank(values("^MOVE"),i));
      frames.push(r);
      if(i!==t)continue;
      put("core_2of2_green",["SPY","HYG","LQD"],()=>core.green);
      put("baa10y_gt_sma252",["BAA10Y"],()=>finite(r.baa10y_sma252)?r.baa10y>r.baa10y_sma252+1e-12:null);
      put("vix",["^VIX"],()=>end("^VIX"));
      put("spx",["^GSPC"],()=>end("^GSPC"));
      for(const n of [50,200])put("spx_sma"+n,["^GSPC"],()=>average("^GSPC",n));
      put("t10y2y",["T10Y2Y"],()=>end("T10Y2Y"));
      put("dfii10_63d_chg_bp",["DFII10"],()=>change("DFII10",63));
      put("baa10y_21d_chg_bp",["BAA10Y"],()=>change("BAA10Y",21));
      put("dgs2_21d_chg_bp",["DGS2"],()=>change("DGS2",21));
      put("spy_63d_ret",["SPY"],()=>ret("SPY",63));
      put("spx_21d_ret",["^GSPC"],()=>ret("^GSPC",21));
      put("dxy_63d_ret",["DX-Y.NYB"],()=>ret("DX-Y.NYB",63));
      for(const [key,x,y] of [["xly_xlp_63d","XLY","XLP"],["iwm_spy_63d","IWM","SPY"],["gold_spx_63d_rel_ret","GC=F","^GSPC"]]){
        put(key,[x,y],()=>{
          const a=ret(x,63), b=ret(y,63);
          return finite(a)&&finite(b)?(1+a)/(1+b)-1:null;
        });
      }
      put("spdrs_gt_sma50",sectorSymbols,()=>{
        const a=sectorSymbols.map(k=>series(k,50));
        return a.every(Boolean)?a.filter(xs=>xs.at(-1)>sma(xs)+1e-12).length:null;
      });
      put("rv20_pctile",["SPY"],()=>{
        const prices=series("SPY",21,true);
        return prices&&rvPrior.length>=252&&rvPrior.every(finite)?rank(rvPrior,realized20(prices)):null;
      });
      // No inferred inversion event lifetime or unpublished z-score weights.
      for(const [key,keys] of [["yc_uninvert_active",["T10Y2Y"]],["four_pillar_z756",["^GSPC","BAA10Y","^TNX","IWM","SPY"]]]){
        r.errors[key]=keys.some(k=>status[k]==="stale")?"stale":"definition";
      }
    }
    return {frames,through,status};
  }
  function macroRows(body,day){
    if(!Array.isArray(body?.observations)||body.offset!==0||body.count!==body.observations.length)return null;
    const rows=new Map();
    let prior="";
    for(const x of body.observations){
      if(!/^\d{4}-\d\d-\d\d$/.test(x.date)||x.date<=prior)return null;
      prior=x.date;
      if(x.date>=day||!indexByDay.has(x.date)||x.value===".")continue;
      if(typeof x.value!=="string"||!/^[-+]?\d+(\.\d+)?$/.test(x.value)||!finite(+x.value))return null;
      rows.set(x.date,+x.value);
    }
    return {rows};
  }
  function pair(day,window,comparison,now){
    const k=window.symbol, period=dailyFeeds.calendar(k,day), at=instant(window.received);
    if(window.through_day!==day||window.source!=="Tiingo EOD"||!finite(at)||
       at<sessions[indexByDay.get(day)][2]||at>now)return null;
    const stored=regimeInputs720.stored(k,day,window);
    if(!stored||stored.rows.size!==period.length||!period.every(d=>stored.rows.has(d)))return null;
    if(comparison){
      const c=comparison;
      if(c.symbol!==k||c.divergent||c.pending?.length||c.yahooDate!==day||c.tiingoDate!==day||
        c.tiingoSource!=="Tiingo EOD"||c.yahooSource!=="Yahoo Finance"||!finite(c.bps)||c.bps<0||c.bps>15||
        ![c.primary,c.secondary].every(a=>Array.isArray(a)&&a.length===2&&a.every(positive))||
        !c.primary.every((n,i)=>Math.abs(n-c.secondary[i])/n<=.0015+1e-12)||
        c.primary[0]!==stored.raw.get(day)||c.primary[1]!==stored.rows.get(day))return null;
    }
    return stored;
  }
  function checkedHistory(primary,other){
    if(!primary||!other)return null;
    for(const name of ["rows","raw"])for(const [d,n] of primary[name]){
      const value=other[name].get(d);
      if(!positive(value)||Math.abs(n-value)/n>.0015+1e-12)return null;
    }
    // Use one whole history for each ratio. Never synthesize missing prices.
    return primary.rows.size>=64?primary:other;
  }
  async function load(env,day,q,now,get=fetch){
    const input={}, t=indexByDay.get(day);
    const windows=await env.DB.prepare("SELECT symbol,through_day,source,bars,received FROM hq_feed_windows WHERE through_day=?").bind(day).all();
    // Prior metadata can explain a halt. Never reuse its prices at today's close.
    const old=await env.DB.prepare("SELECT symbol,through_day FROM hq_feed_windows WHERE through_day<?").bind(day).all();
    for(const w of old.results){
      if(funds.includes(w.symbol)&&t-indexByDay.get(w.through_day)>2)input[w.symbol]={error:"stale",through:w.through_day};
    }
    const extra=["IWM","RSP","XLY","XLP"], primary={};
    for(const w of windows.results){
      const k=w.symbol;
      if(!funds.includes(k))continue;
      const check=q.checks.find(c=>c.symbol===k);
      if(!check&&!["IWM","RSP"].includes(k))continue;
      try{
        const item=pair(day,w,check,now);
        if(!item)continue;
        if(extra.includes(k))primary[k]=item;else input[k]=item;
      }catch{ /* Missing verified evidence stays missing. */ }
    }
    const todo=[...spot,...extra,...macro];
    const work=async()=>{
      while(todo.length){
        const k=todo.shift(),fred=macro.includes(k);
        if(fred&&!env.FRED_API_KEY?.trim()||extra.includes(k)&&!primary[k])continue;
        try{
          const url=fred?"https://api.stlouisfed.org/fred/series/observations?"+new URLSearchParams({
            series_id:k,api_key:env.FRED_API_KEY.trim(),file_type:"json",observation_start:dates[t-270],
            observation_end:dates[t-1],sort_order:"asc"
          }):"https://query1.finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(k)+
            "?interval=1d&includeAdjustedClose=true&range="+(k==="^MOVE"?"5y":"2y");
          const res=await get(url,{redirect:"error",signal:AbortSignal.timeout(4200),headers:{Accept:"application/json","User-Agent":"Market-Regime-HQ/7.3.0"}});
          if(!res.ok)continue;
          const body=await res.json();
          let data;
          if(fred)data=macroRows(body,day);
          else if(extra.includes(k)){
            const chart=body?.chart?.result?.[0];
            if(body.chart.result.length!==1||chart?.meta?.currency!=="USD")continue;
            const rows=new Map(),raw=new Map();
            for(const [d,p] of decodePrices(body,k)){
              if(d<=day&&indexByDay.has(d)&&positive(p.close)&&positive(p.adj)){raw.set(d,p.close);rows.set(d,p.adj);}
            }
            const last=[...rows.keys()].at(-1);
            data=last&&t-indexByDay.get(last)>2?{error:"stale",through:last}:checkedHistory(primary[k],{rows,raw});
          }else data=regimeInputs720.yahoo(k,day,body);
          if(data)input[k]=data;
        }catch{ /* Never persist requests, provider text or credentials. */ }
      }
    };
    await Promise.all([work(),work(),work()]);
    const past=await env.DB.prepare("SELECT rv FROM intelligence_daily WHERE day<? AND rv IS NOT NULL ORDER BY day").bind(day).all();
    return {input,rvPrior:[...intelSeed.vols,...past.results.map(x=>x.rv)]};
  }
  return {load,factors,macroRows,pair,checkedHistory,lag,moveRank};
})();
