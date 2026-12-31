// A separate adapter keeps the Base provider and its twelve-symbol audit unchanged.
// Called by verified EOD jobs only, never by a page load.
async function intelligenceIwm(key, day) {
  if (!key) return null;
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(
      "https://api.tiingo.com/tiingo/daily/IWM/prices?startDate=" + day,
      {
        headers: { Authorization: "Token " + key, Accept: "application/json" },
        signal: controller.signal,
        redirect: "error",
      },
    );
    if (!response.ok) return null;
    const rows = await response.json();
    const exact = rows.filter((x) => x.date?.slice(0, 10) === day);
    return exact.length === 1 && positive(exact[0].adjClose)
      ? exact[0].adjClose
      : null;
  } finally {
    clearTimeout(timer);
  }
}
async function intelligenceYahoo(symbol, day) {
  ensure(["IWM","SPY","IEF"].includes(symbol));
  return observationYahoo(symbol, day);
}
async function intelligenceReal(day,db,apiKey) {
  return publications701.load("DFII10",db,{apiKey,accept:text=>macroFred(text,"DFII10").size>=127});
}
function realYieldObservation(csv, day) {
  const empty = { real_yield: null, real_date: null, real_lag: null };
  const end = indexByDay.get(day);
  let best = empty;
  for (const [date,value] of macroFred(csv,"DFII10")) {
    const lag=end-indexByDay.get(date);
    // Keep dated diagnostics separately from the strict current change.
    if(lag>=1&&lag<=5&&(best.real_lag===null||lag<best.real_lag))
      best={real_yield:value,real_date:date,real_lag:lag};
  }
  return best;
}
async function intelligenceFeeds(
  env,
  day,
  provider = {
    yahoo: intelligenceYahoo,
    check: intelligenceIwm,
    real: intelligenceReal,
    term: macroTerm,
    asset: macroYahoo,
  },
) {
  const optional = (fn) =>
    Promise.resolve()
      .then(fn)
      .catch(() => null);
  const stamps={};
  const source=async (name,fn)=>{
    const data=await fn();
    if(data==null)return null;
    const now=new Date().toISOString();
    const received=data.received??(data.cached?null:now);
    const at=received&&Number.isFinite(Date.parse(received))&&new Date(received).toISOString()===received&&received<=now;
    stamps[name]={received:at?received:null,cached:!!data.cached};
    if(!at)return null;
    return data.csv??data;
  };
  const [iwm,spy,ief,secondary,csv,term,GLD,DBC]=await Promise.all([
    ...["IWM","SPY","IEF"].map(k=>optional(()=>source(k==="SPY"?"SPY_ADJ":k,()=>provider.yahoo(k,day)))),
    optional(async()=>{
      if(env.DB&&env.TIINGO_API_KEY&&typeof dailyFeeds!=="undefined"){
        const cache=await dailyFeeds.adjusted(env.DB,"IWM",day).catch(()=>null);
        if(cache){stamps.IWM_TIINGO={received:cache.received,cached:true};return cache.get(day);}
      }
      return source("IWM_TIINGO",()=>provider.check(env.TIINGO_API_KEY,day));
    }),
    optional(async()=>{
      const text=await source("DFII10",()=>provider.real(day,env.DB,env.FRED_API_KEY));
      if(text&&!stamps.DFII10?.cached&&typeof context81!=="undefined")context81.remember(env,day,text);
      return text;
    }),
    optional(()=>source("THREEFYTP10",()=>provider.term(day,env.DB,env.FRED_API_KEY))),
    optional(()=>source("GLD",()=>provider.asset("GLD",day))),
    optional(()=>source("DBC",()=>provider.asset("DBC",day))),
  ]);
  const t = indexByDay.get(day),
    start = dates[t - 63],
    value = iwm?.get(day);
  // The Yahoo IWM history stays available for independent verification.
  // A missing Yahoo quote may never verify its own Tiingo replacement.
  const primary=async(k,fallback)=>{
    if(!env.DB||!env.TIINGO_API_KEY||typeof dailyFeeds==="undefined")return fallback;
    const saved=await dailyFeeds.adjusted(env.DB,k,day).catch(()=>null);
    if(!saved)return fallback;
    if(positive(fallback?.get(day))&&Math.abs(percentChange(fallback.get(day),saved.get(day)))>.25)return null;
    return saved;
  };
  const [fund,benchmark,bond,gold,commodity]=await Promise.all(
    [["IWM",iwm],["SPY",spy],["IEF",ief],["GLD",GLD],["DBC",DBC]].map(([k,v])=>primary(k,v)));
  for(const [k,rows] of [["SPY_ADJ",benchmark],["IEF",bond],["GLD",gold],["DBC",commodity]]){
    if(rows?.source==="Tiingo EOD")stamps[k]={received:rows.received,cached:true,source:rows.source};
  }
  let iwm_status = "unavailable",
    iwm_spy = null;
  if (
    [value, secondary, fund?.get(day),fund?.get(start),benchmark?.get(day),benchmark?.get(start)].every(
      positive,
    )
  ) {
    if (Math.abs(percentChange(value, secondary)) <= 0.25 && Math.abs(percentChange(fund.get(day),secondary))<=0.25) {
      iwm_status = "verified";
      iwm_spy =
        100 * (fund.get(day) / fund.get(start) / (benchmark.get(day) / benchmark.get(start)) - 1);
    } else iwm_status = "divergent";
  }
  let worst = Infinity,
    ief_worst_date = null, ief_worst_day = null;
  for (let i = t - 62; i <= t; i++) {
    const a = dates[i - 1],
      b = dates[i];
    if (![benchmark?.get(a), benchmark?.get(b), bond?.get(a), bond?.get(b)].every(positive)) {
      ief_worst_date=ief_worst_day = null;
      break;
    }
    const drop = benchmark.get(b) / benchmark.get(a) - 1;
    if (drop < worst) {
      worst = drop;
      ief_worst_date = b;
      ief_worst_day = 100 * (bond.get(b) / bond.get(a) - 1);
    }
  }
  const termSeries = macroFred(term,"THREEFYTP10");
  const closed=typeof contextRules==="undefined"?undefined:contextRules.treasuryClosed;
  const macroInput=macroSample(dates,t,{DFII10:macroFred(csv,"DFII10"),THREEFYTP10:termSeries,GLD:gold,DBC:commodity},{closed});
  const keys=["DFII10","THREEFYTP10","GLD","DBC"];
  const digest=async (key,raw)=>{
    if(!raw)return null;
    const text=typeof raw==="string"?raw:JSON.stringify([...raw].filter(([d])=>d<=day));
    const bytes=new TextEncoder().encode(key+"\n"+text);
    const h=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    return Array.from(h,v=>v.toString(16).padStart(2,"0")).join("");
  };
  const digests=await Promise.all([csv,term,gold,commodity].map((x,i)=>digest(keys[i],x)));
  const providers={IWM:iwm,SPY_ADJ:benchmark,IEF:bond,IWM_TIINGO:secondary};
  if(fund?.source==="Tiingo EOD"){
    providers.IWM_PRIMARY=fund;
    stamps.IWM_PRIMARY={source:fund.source,received:fund.received,cached:true};
  }
  const reports=await Promise.all(Object.entries(providers).map(async([series,prices])=>{
    const secondary=series==="IWM_TIINGO", paired=series==="IWM"||secondary;
    const {received=null,cached=false}=stamps[series]??{};
    const bars=secondary?[[day,prices??null]]:dates.slice(t-63,t+1).map(d=>[d,prices?.get(d)??null]);
    const level=bars.at(-1)?.[1],history=bars.length===(secondary?1:64)&&bars.every(([,v])=>positive(v));
    const sourceName=secondary?"Tiingo EOD":(stamps[series]?.source??"Yahoo Finance");
    const sha=received?await digest(series,bars):null;
    const valid=!!sha&&history&&(!paired||iwm_status==="verified");
    return [series,{series,period:positive(level)?day:null,
      anchor:secondary?null:start,anchor_value:secondary?null:bars[0]?.[1]??null,
      value:level??null,unit:"USD",source:sourceName,adjustment:"adjusted_close",
      zone:"America/New_York",available:received,received,release:day,revision:sha,
      digest:sha,cached,observations:bars.filter(([,v])=>positive(v)).length,
      reason:valid?null:!received?"missing_source":!history?"incomplete_history":iwm_status,usable:valid}];
  }));
  const validated=new Date().toISOString();
  macroInput.providerProvenance=Object.fromEntries(reports.map(([k,m])=>[k,{...m,validated:m.received?validated:null}]));
  macroInput.provenance=Object.fromEntries(keys.map((series,i)=>{
    const ep=macroInput.endpoints[i], {received=null,cached=false}=stamps[series]??{};
    return [series,{series,period:ep.as_of,baseline:ep.baseline,baseline_value:ep.baseline_level,
      value:ep.level,unit:i<2?"percent":"USD",source:i<2?"FRED":(stamps[series]?.source??"Yahoo Finance"),
      adjustment:i<2?"level":"adjusted_close",zone:"America/New_York",
      // Knowledge is bounded by the matched dated response, never by a
      // scheduled hour. A cache hit cannot invent an earlier receipt.
      available:received,received,validated:received?validated:null,digest:digests[i],cached,
      release:ep.as_of,revision:digests[i],expected:ep.expected,expected_base:ep.expected_base,
      reason:ep.reason,usable:!!received&&Number.isFinite(macroInput.values[i])}];
  }));
  return {
    termDelivery: {received:stamps.THREEFYTP10?.received??null,rows:termSeries.size,
      cached:stamps.THREEFYTP10?.cached??false,
      result:term==null?"No response":termSeries.size?"Received":"No valid observations"},
    iwm_status,iwm_spy,ief_worst_day,ief_worst_date,
    ...realYieldObservation(csv,day),
    goldDistance:goldAverage67(gold,day),
    macroInput,
  };
}
