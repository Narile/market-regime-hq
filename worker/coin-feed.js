// Native daily candles are stamped at UTC midnight. The most recent UTC
// day is still open. Require a self-contained history from a single source.
function tiingoCoin(payload,utc){
  const item=payload?.[0];
  ensure(payload?.length===1&&item.ticker?.toLowerCase()==="btcusd"&&Array.isArray(item.priceData));
  const rows=new Map();
  for(const q of item.priceData){
    const t=Date.parse(q.date);
    ensure(Number.isFinite(t)&&t%86400000===0);
    const d=new Date(t).toISOString().slice(0,10);
    if(d>=utc)continue;
    ensure(!rows.has(d)&&positive(q.close));
    rows.set(d,q.close);
  }
  return Array.from({length:410},(_,i)=>{
    const d=dateShift67(utc,i-410);
    ensure(rows.has(d));
    return [d,rows.get(d),"Tiingo Crypto"];
  });
}
function coinLoader(env,now){
  const load=async()=>{
    const key=env.TIINGO_API_KEY?.trim(),utc=stamp(now).slice(0,10);
    if(key)try{
      const url="https://api.tiingo.com/tiingo/crypto/prices?tickers=btcusd&resampleFreq=1day&startDate="+
        dateShift67(utc,-412)+"&endDate="+utc;
      const res=await fetch(url,{headers:{Authorization:"Token "+key,Accept:"application/json"},
        redirect:"error",signal:AbortSignal.timeout(6000)});
      if(res.ok)return {complete:tiingoCoin(await res.json(),utc)};
    }catch{ /* require a whole Yahoo history on failover */ }
    return cryptoYahoo67();
  };
  load.preferTiingo=!!env.TIINGO_API_KEY?.trim();
  return load;
}
