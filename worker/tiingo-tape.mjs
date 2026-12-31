// Read-only market data. No settlement imports, no user-selected instruments or URLs.
// An IEX observation is not a consolidated trade or an official close.
export function makeMarketTape({sessions, tickers, get, clock}) {
  const byDay = new Map(sessions.map(s => [s[0],s]));
  const positive = n => typeof n === "number" && Number.isFinite(n) && n > 0;
  const windowAt = t => sessions.findLast(([,start]) => start <= t);
  const openAt = t => {
    const s = windowAt(t);
    return s && t < s[2] ? s : null;
  };
  const authority = {allocation_authority_pct:0, alert_authority_pct:0,
    changes_the_share:false, official_close:false};
  function timeOf(value) {
    if (typeof value!=="string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
    const day=value.slice(0,10), midnight=Date.parse(day+"T00:00:00Z");
    if (!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==day) return NaN;
    return Date.parse(value)/1000;
  }
  // Never pair the last trade price with a newer bid/offer change.
  function quote(symbol, price, at, source, kind, t) {
    const session=openAt(t);
    if(!session || !positive(price) || !Number.isFinite(at) || at < session[1] ||
       at >= session[2] || at > t || (t-at >= 300 && !symbol.startsWith("^"))) return null;
    return {symbol,price,source,kind,delayed:t-at>=300,intraday_as_of:new Date(at*1000).toISOString()};
  }
  function primary(rows, symbol, t) {
    if (!Array.isArray(rows)) return null;
    const matches = rows.filter(r => r?.ticker===symbol);
    if (matches.length!==1) return null;
    const row=matches[0];
    return quote(symbol,row.last,timeOf(row.lastSaleTimestamp),"Tiingo IEX","trade",t)
      ?? quote(symbol,row.tngoLast,timeOf(row.timestamp),"Tiingo IEX","indicative",t);
  }
  async function yahoo(symbol) {
    try {
      const r=await get("https://query1.finance.yahoo.com/v8/finance/chart/"+
        encodeURIComponent(symbol)+"?interval=1m&range=1d",
        {redirect:"error",signal:AbortSignal.timeout(3200)});
      if (!r.ok) return null;
      const data=(await r.json())?.chart?.result;
      if (data?.length!==1) return null;
      const m=data[0].meta;
      if(m?.symbol!==symbol || (!symbol.startsWith("^")&&m.currency!=="USD"))return null;
      return quote(symbol,m.regularMarketPrice,m.regularMarketTime,"Yahoo Finance","quote",clock());
    } catch {return null;}
  }
  async function readFunds(token,{primaryOnly=false}={}) {
    let rows;
    if (!openAt(clock())) return [];
    if (token?.trim()) try {
      const r=await get("https://api.tiingo.com/iex/?tickers="+tickers.join(","),
        {headers:{Authorization:"Token "+token.trim(),Accept:"application/json"},
          redirect:"error",signal:AbortSignal.timeout(4200)});
      if (r.ok) rows=await r.json();
    } catch { /* Do not persist provider messages or request metadata. */ }
    const now=clock();
    if(!openAt(now))return [];
    const results=tickers.map(k=>primary(rows,k,now));
    if(primaryOnly)return results.filter(Boolean);
    // Only missing, invalid or stale symbols go to the backup. Bound concurrency.
    const pending=results.flatMap((r,i)=>r?[]:[i]);
    await Promise.all(Array.from({length:Math.min(5,pending.length)},async()=>{
      while(pending.length && openAt(clock())){
        const i=pending.shift();
        results[i]=await yahoo(tickers[i]);
      }
    }));
    return results.filter(Boolean);
  }
  const indices=["^TNX","^VIX","^MOVE"];
  const indexQuotes=async()=>openAt(clock())?(await Promise.all(indices.map(yahoo))).filter(Boolean):[];
  function view(rows,group="funds") {
    const now=clock(), session=openAt(now);
    const symbols=group==="funds"?tickers:indices;
    const fresh=[];
    if (session && Array.isArray(rows)) for (const k of symbols) {
      const matches=rows.filter(r=>r?.symbol===k);
      if (matches.length!==1) continue;
      const x=matches[0];
      if(!(x.source==="Yahoo Finance"&&x.kind==="quote" ||
          group==="funds"&&x.source==="Tiingo IEX"&&["indicative","trade"].includes(x.kind)))continue;
      const valid=quote(k,x.price,timeOf(x.intraday_as_of),x.source,x.kind,now);
      if(valid)fresh.push(valid);
    }
    return {...authority,day:session?.[0]??null,session_close_utc:session?new Date(session[2]*1000).toISOString():null,
      feed_mode:!session?"closed":fresh.some(x=>!x.delayed)?"intraday_live":fresh.length?"intraday_delayed":"unavailable",
      intraday_as_of:fresh.map(x=>x.intraday_as_of).sort()[0]??null,
      quotes:fresh,missing:session?symbols.filter(k=>!fresh.some(r=>r.symbol===k)):[]};
  }
  // Named, dated fallbacks for context only. No alias from a FRED daily
  // Treasury constant-maturity yield to a same-session TNX quote.
  function dailyIndex(symbol,day,observed,backup){
    const s=byDay.get(day),now=clock();
    if(!s || !indices.includes(symbol) || now<s[2])return null;
    if(observed?.symbol===symbol&&observed.day===day&&observed.source==="Yahoo Finance"&&
       positive(observed.value)&&observed.at>=s[1]&&observed.at<=s[2]&&observed.at<=now)
      return {...authority,symbol,day,source:observed.source,value:observed.value,observed_at:observed.at};
    const series={"^TNX":"DGS10","^VIX":"VIXCLS"}[symbol];
    if(!series||backup?.series!==series||backup.day!==day||!positive(backup.value)||
       !(timeOf(backup.received)>=s[2]&&timeOf(backup.received)<=now))return null;
    return {...authority,symbol:series,day,source:"FRED",value:backup.value,received:backup.received};
  }
  return {readFunds,indexQuotes,view,openAt,dailyIndex};
}
