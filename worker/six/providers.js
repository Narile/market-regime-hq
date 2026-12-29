// Independent research feed. Never used by the operational provider registry.
export function sixFeeds() {
  const vendors=["yahoo","tiingo"], symbols=["SPY","RSP"];
  const good=x=>Number.isFinite(x)&&x>0;
  function ratio(v) {
    const s=String(v);
    if(!/^\d+(\.\d+)?(e-?\d{1,3})?$/.test(s))throw Error("Invalid quote");
    const [a,e]=s.split("e"), k=(a.split(".")[1]||"").length-Number(e||0);
    return [BigInt(a.replace(".",""))*10n**BigInt(Math.max(0,-k)),10n**BigInt(Math.max(k,0))];
  }
  function product(...args) {
    return args.reduce(([n,d],v)=>{const [l,r]=ratio(v);return [n*l,d*r]},[1n,1n]);
  }
  // Compare products directly. No rounding of prices or normalized factors.
  function within(y,t) {
    const [a,b]=product(...y), [c,d]=product(...t);
    const delta=a*d-c*b;
    return a>0n&&c>0n&&(delta<0n?-delta:delta)*10000n<=10n*b*c;
  }
  function sameCash(y,t) {
    if(!good(y)||!good(t))return y===0&&t===0;
    // Yahoo publishes USD ETF distributions to the nearest mill.
    const [a,b]=ratio(y), [c,d]=ratio(t);
    return a*d===b*c || (1000n*a%b===0n && 1000n*a/b===(2000n*c+d)/(2n*d));
  }
  const date=t=>new Date(t*1000).toISOString().slice(0,10);
  function parse(vendor,symbol,doc,day,asOf){
    if(!vendors.includes(vendor)||!symbols.includes(symbol))throw Error("Unexpected instrument");
    const rows={};
    if(vendor==="tiingo"){
      // The US daily endpoint for these two allowlisted US listings is in USD.
      for(const x of doc){
        if(!/^\d{4}-\d\d-\d\dT00:00:00(?:\.000)?Z$/.test(x.date)||x.currency&&x.currency!=="USD"||x.ticker&&x.ticker!==symbol)throw Error("Wrong instrument");
        const key=x.date.slice(0,10);
        if(key>day||rows[key])throw Error("Unexpected date");
        rows[key]={bar:x.date,raw:x.close,adj:x.adjClose,div:x.divCash,split:x.splitFactor};
      }
    }else{
      const q=doc.chart.result[0];
      if(q.meta.symbol!==symbol||q.meta.currency!=="USD"||q.meta.instrumentType!=="ETF")throw Error("Wrong instrument");
      const closing=q.indicators.quote[0].close,adjusted=q.indicators.adjclose[0].adjclose;
      q.timestamp.forEach((t,i)=>{
        if(!Number.isSafeInteger(t))throw Error("Invalid bar");
        const key=date(t);
        if(key>day||rows[key])throw Error("Unexpected date");
        rows[key]={bar:new Date(t*1000).toISOString(),raw:closing[i],adj:adjusted[i],div:0,split:1};
      });
      for(const [name,column] of [["dividends","div"],["splits","split"]]){
        for(const ev of Object.values(q.events?.[name]||{})){
          const r=rows[date(ev.date)];
          if(!r)throw Error("Unmatched ex-date");
          const value=column==="div"?ev.amount:ev.numerator/ev.denominator;
          if(!good(value)||r[column]!== (column==="div"?0:1))throw Error("Invalid corporate action");
          r[column]=value;
        }
      }
      if(Object.keys(q.events?.capitalGains||{}).length)throw Error("Unsupported distribution");
    }
    return {vendor,symbol,currency:"USD",received:asOf,rows};
  }
  async function get(env,symbol,vendor,start,day,clock,request=fetch) {
    if(!symbols.includes(symbol)||!vendors.includes(vendor))throw Error("Instrument outside research scope");
    const tiingo=vendor==="tiingo", name=(tiingo?"Tiingo":"Yahoo")+" "+symbol;
    const failed=reason=>({vendor,symbol,received:new Date(clock()*1000).toISOString(),error:name+" "+reason});
    if(tiingo&&!env.TIINGO_API_KEY)return failed("not configured");
    const url=tiingo?"https://api.tiingo.com/tiingo/daily/"+symbol+"/prices?startDate="+start+"&endDate="+day:
      "https://query1.finance.yahoo.com/v8/finance/chart/"+symbol+"?range=1y&interval=1d&includeAdjustedClose=true&events=div%2Csplits";
    const headers=tiingo?{Authorization:"Token "+env.TIINGO_API_KEY,Accept:"application/json"}:{"User-Agent":"Market-Regime-HQ/6.9.1 research"};
    try{
      const res=await request(url,{headers,redirect:"error",signal:AbortSignal.timeout(5400)});
      if(res.status!==200)return failed("HTTP "+res.status);
      const body=await res.text();
      if(body.length>600000)return failed("response too large");
      try{return parse(vendor,symbol,JSON.parse(body),day,new Date(clock()*1000).toISOString());}
      catch{return {...failed("invalid prices, dates or actions"),review:true};}
    }catch{return failed("unavailable or timed out");}
  }
  async function load(env,window,clock,request){
    const quotes={};
    await Promise.all(symbols.flatMap(s=>vendors.map(async v=>{
      const data=await get(env,s,v,window[0],window.at(-1),clock,request);
      quotes[v+s]=data;
    })));
    return quotes;
  }
  function compare(quotes,symbol,window,close,cutoff) {
    const a=quotes["yahoo"+symbol], b=quotes["tiingo"+symbol],day=window.at(-1);
    const status=(state,why)=>({state,why});
    for(const [vendor,q] of [["yahoo",a],["tiingo",b]]){
      const time=Date.parse(q?.received)/1000;
      if(!q||q.error)return status(q?.review?"REVIEW":"UNAVAILABLE",q?.error||vendor+" "+symbol+" missing");
      if(q.vendor!==vendor||q.symbol!==symbol||q.currency!=="USD"||!Number.isFinite(time)||time<close||time>cutoff)
        return status("REVIEW",vendor+" "+symbol+" source or time mismatch");
      const last=Object.keys(q.rows).sort().at(-1);
      if(!last||last<day)return status(last&&last<window.at(-2)?"STALE":"UNAVAILABLE",vendor+" "+symbol+" last close "+(last||"missing")+" · expected "+day);
      if(last!==day||Object.keys(q.rows).some(d=>d>=window[0]&&!window.includes(d)))return status("REVIEW",vendor+" "+symbol+" calendar mismatch");
    }
    const result={state:"MATCH",yahoo:[],tiingo:[],max_bps:0};
    const y0=a.rows[day],t0=b.rows[day];
    let splits=1;
    for(let i=window.length-1;i>=0;i--){
      const d=window[i], y=a.rows[d], t=b.rows[d];
      for(const r of [y,t]){
        if(!r||!Number.isFinite(Date.parse(r.bar))||!r.bar.startsWith(d)||Date.parse(r.bar)>cutoff*1000||
           ![r.raw,r.adj,r.split].every(good)||!Number.isFinite(r.div)||r.div<0)
          return status("UNAVAILABLE",symbol+" missing price, time or action on "+d);
      }
      if(t.split!==y.split||!sameCash(y.div,t.div/splits))
        return status("REVIEW",symbol+" corporate actions differ on "+d);
      // Yahoo close is already split adjusted. Tiingo raw closes are as traded.
      const yt=y.adj*y0.raw/y0.adj,tt=t.adj*t0.raw/t0.adj;
      if(!within([y.raw,splits],[t.raw])||!within([y.adj,y0.raw,t0.adj],[t.adj,t0.raw,y0.adj]))
        return status("REVIEW",symbol+" raw or rebased adjusted close differs by more than 10 bps on "+d);
      result.max_bps=Math.max(result.max_bps,10000*Math.abs(yt/tt-1),10000*Math.abs(y.raw*splits/t.raw-1));
      result.yahoo[i]={raw:y.raw,adj:yt};
      result.tiingo[i]={raw:t.raw/splits,adj:tt};
      splits*=t.split;
    }
    for(const v of vendors)for(let i=1;i<window.length;i++){
      const prior=result[v][i-1],r=result[v][i],div=a.rows[window[i]].div;
      const shift=(r.adj/r.raw)/(prior.adj/prior.raw);
      if(div>0&&!(shift>1)||!within([shift],[1+div/r.raw])&&!within([shift], [prior.raw/Math.max(1e-12,prior.raw-div)]))
        return status("REVIEW",symbol+" adjusted factor inconsistent with actions on "+window[i]);
    }
    return result;
  }
  return {parse,load,get,compare,within,sameCash};
}
