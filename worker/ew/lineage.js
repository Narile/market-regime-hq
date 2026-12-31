const valid=Number.isFinite, pos=n=>valid(n)&&n>0, dayMs=86400000;
const calendarAge=(d,a)=>(Date.parse(d)-Date.parse(a))/dayMs;
const dateOnly=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&valid(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
function bond(day,series){
  let d=day;
  if(!series.has(d)&&contextRules.treasuryClosed(d)){
    for(let gap=1;gap<=3;gap++){
      d=new Date(Date.parse(day)-gap*dayMs).toISOString().slice(0,10);
      if(series.has(d))break;
      if(![0,6].includes(new Date(d).getUTCDay())&&!contextRules.treasuryClosed(d))return null;
    }
  }
  if(!valid(series.get(d)))return null;
  return {session:day,obs_date:d,source_obs_date:d,value:series.get(d),holiday_carry:d!==day,
    stale_days:calendarAge(day,d),first_published_ts:null};
}
function premium(records,day,cutoff){
  const t=indexByDay.get(day);
  let last=null;
  for(const r of records){
    const {obs_date:d,value,first_published_ts:ts}=r;
    if(!dateOnly(d)||d>day||!valid(value)||r.vintage_date&&r.vintage_date>stamp(cutoff).slice(0,10))continue;
    const lag=t-dates.findLastIndex(a=>a<=d);
    if(ts!=null){
      if(!/Z$/.test(ts)||!(Date.parse(ts)>=Date.parse(d)&&Date.parse(ts)<=cutoff*1000))continue;
    }else if(lag<5||calendarAge(day,d)<7)continue;
    if(!last||d>last.obs_date)last={obs_date:d,value,first_published_ts:ts??null,vintage_date:r.vintage_date??null,
      lag_business_days:lag,lag_calendar_days:calendarAge(day,d),basis:ts?'vintage':'lag_floor'};
  }
  return last;
}
// ALFRED initial releases. FRED usually supplies only a date for realtime_start.
// A date never grants intraday eligibility. Use the lag floor without a timestamp.
async function releases(env,day,clock){
  if(!env.FRED_API_KEY?.trim())return null;
  const params=new URLSearchParams({series_id:'THREEFYTP10',file_type:'json',api_key:env.FRED_API_KEY.trim(),
    observation_start:dates[indexByDay.get(day)-42],observation_end:day,output_type:'4',
    realtime_start:'1776-07-04',realtime_end:stamp(clock()).slice(0,10)});
  const response=await fetch('https://api.stlouisfed.org/fred/series/observations?'+params,
    {redirect:'error',signal:AbortSignal.timeout(3900)});
  if(!response.ok)return null;
  const raw=await response.json();
  if(!raw?.observations?.length||raw.observations.length!==raw.count)return null;
  return raw.observations.filter(x=>dateOnly(x.date)&&x.value!=='.'&&x.value!==''&&valid(Number(x.value))).map(x=>({
    obs_date:x.date,value:Number(x.value),first_published_ts:x.first_published_ts??(valid(instant(x.realtime_start))?x.realtime_start:null),
    vintage_date:dateOnly(x.realtime_start)?x.realtime_start:null}));
}
async function macroInputs(db,day,clock,env){
  const i=indexByDay.get(day),asof=dates[i-1],cut=clock();
  async function load(key){
    const r=await publications701.stored(db,key);
    if(!r||!(instant(r.received)<=cut))return {series:new Map(),received:null};
    return {series:macroFred(r.csv,key),received:r.received};
  }
  const [gs,tp,m3,y2]=await Promise.all(['DGS10','THREEFYTP10','T10Y3M','T10Y2Y'].map(load));
  const dgs=dates.slice(i-64,i).map(d=>bond(d,gs.series));
  const initial=await releases(env,day,clock).catch(()=>null);
  const records=initial?.length?initial:Array.from(tp.series).slice(-42).map(([obs_date,value])=>({obs_date,value,first_published_ts:null}));
  const term=premium(records,day,clock());
  const inversion=({series,received})=>{
    const tape=dates.slice(i-252,i).map(d=>bond(d,series));
    return {first_published_ts:null,received_at:received,obs_date:tape.at(-1)?.obs_date??null,
      inverted:tape.some(x=>x?.value<0)?true:tape.every(Boolean)?false:null};
  };
  return {dgs10:dgs.at(-1),dgs10_window:dgs,dgs10_received:gs.received,threefytp10:term,
    premium_received:initial?.length?stamp(clock()):tp.received,premium_source:initial?.length?'ALFRED initial release':'FRED dated snapshot',curve:{through:asof,T10Y3M:inversion(m3),T10Y2Y:inversion(y2)},
    stale:!dgs.every(Boolean)||!term||term.lag_business_days>8||term.lag_calendar_days>14};
}
// A separate long-Treasury series. Never substitute IEF for TLT.
async function hedgePrices(day,clock) {
  const r=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/TLT?range=6mo&interval=1d&includeAdjustedClose=true',
    {redirect:'error',signal:AbortSignal.timeout(4100)});
  if(!r.ok)return null;
  const data=(await r.json())?.chart?.result?.[0];
  if(data?.meta?.symbol!=='TLT'||data.meta.currency!=='USD')return null;
  const tape=new Map();
  for(const [j,t] of data.timestamp.entries()){
    const d=stamp(t).slice(0,10);
    if(tape.has(d)||t>clock())return null;
    tape.set(d,data.indicators.adjclose?.[0]?.adjclose?.[j]);
  }
  const i=indexByDay.get(day),values=dates.slice(i-63,i+1).map(d=>tape.get(d));
  return values.every(pos)?{symbol:'TLT',source:'Yahoo Finance',received_at:stamp(clock()),values}:null;
}
function hedge(a,b){
  if(a?.length!==64||b?.length!==64||!a.every(pos)||!b.every(pos))return null;
  function center(arr){
    const ret=arr.slice(1).map((p,j)=>p/arr[j]-1),mean=ret.reduce((x,y)=>x+y)/63;
    return ret.map(d=>d-mean);
  }
  const x=center(a),y=center(b),dot=(v,w)=>v.reduce((s,n,i)=>s+n*w[i],0);
  const r=dot(x,y)/Math.sqrt(dot(x,x)*dot(y,y));
  return valid(r)?Math.min(1,Math.max(-1,r)):null;
}
async function windows(db,day,clock){
  const i=indexByDay.get(day);
  async function series(symbol,n){
    const r=await db.prepare('SELECT source,bars,received FROM hq_feed_windows WHERE symbol=? AND through_day=?').bind(symbol,day).first();
    if(!r||!(instant(r.received)<=clock()&&instant(r.received)>=sessions[i][2])||
      !['Tiingo EOD','Yahoo Finance','EODHD'].includes(r.source))return null;
    const bars=JSON.parse(r.bars).slice(-n).map(x=>x.slice(0,3));
    return bars.length===n&&bars.every(([d,p,a],j)=>pos(p)&&pos(a)&&d===dates[i-n+j+1])?
      {bars,source:r.source,received:r.received}:null;
  }
  const [spy,iwm,tlt]=await Promise.all([series('SPY',325),series('IWM',22),hedgePrices(day,clock).catch(()=>null)]);
  const gain=x=>x.bars.at(-1)[2]/x.bars.at(-22)[2]-1;
  return {spy,iwm,tlt,corr:hedge(spy?.bars.slice(-64).map(r=>r[2]),tlt?.values),
    iwm_minus_spy_21d:spy&&iwm?gain(iwm)-gain(spy):null};
}
async function diagnostic(db,day,clock,env){
  const i=indexByDay.get(day);
  const [row,independent,yahoo,macro,prices]=await Promise.all([
    db.prepare("SELECT snapshot FROM book45 WHERE reading_date_et=? AND mode='base_me' ORDER BY row_id DESC LIMIT 1").bind(day).first(),
    curveGet('^VIX',day,true).catch(()=>null),curveGet('^VIX',day,false).catch(()=>null),
    macroInputs(db,day,clock,env),windows(db,day,clock)]);
  const snap=JSON.parse(row?.snapshot||'null'),p=snap?.diagnostics?.price_dates?.['^VIX']===day?snap.inputs.vix:null;
  const cent=n=>pos(n)?Number(n.toFixed(2)):null;
  const front=cent(p)??cent(yahoo?.get(day)),second=cent(independent?.get(day));
  const val=front&&front===second?front:null;
  const vix={obs_date:val?day:null,value:val,source:'^VIX',yahoo:front,cboe:second,
    received_at:stamp(clock()),repaired_flag:!!val&&!pos(p)};
  const hist=await db.prepare("SELECT record FROM intelligence_daily WHERE day=? ORDER BY revision DESC LIMIT 1").bind(day).first();
  const intel=JSON.parse(hist?.record||'null');
  const ok=intel?.day===day&&intel.asOf?.spy===day&&intel.asOf.vix===day&&
    val&&cent(intel.prints?.vix)===val&&intel.prints?.spy===snap?.inputs?.spy;
  const rv=ok?intel.inputs?.rv20:null;
  const ratio=ok&&intel.asOf.vix3m===day?intel.inputs?.vix_ratio:null;
  const raw=prices.spy?.bars,match=raw&&snap?.diagnostics?.price_dates?.SPY===day&&
    Math.abs(raw.at(-1)[1]-snap.inputs.spy)<.005;
  let anchor=null;
  if(match){
    const prev=await find(db,benchmark,dates[i-1]);
    const a=prev?(await decode(prev)).input.data.anchor:null;
    // A previously sealed impossible start is never edited or carried.
    // Use the ordinary cold start, which needs a provable 252-session high.
    const carry=a?.peak&&a.high&&a.high<day&&
      (a.start==null||(a.high<a.start&&a.start<day))?a:null;
    anchor=anchorEW(carry?raw.slice(-252):raw,carry);
    if(anchor.peak===null)anchor=null;
    if(anchor?.high===day&&prices.spy.source==='Tiingo EOD'){
      try{
        const response=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SPY?range=2y&interval=1d',
          {redirect:'error',signal:AbortSignal.timeout(3500)});
        const tape=decodePrices(await response.json(),'SPY');
        const values=raw.slice(-252).map(([d])=>tape.get(d)?.close);
        if(values.every(pos)&&values.every(v=>v<=values.at(-1))&&values.at(-1)===snap.inputs.spy){
          prices.confirmed_high={source:'Yahoo Finance',received_at:stamp(clock()),values};
        }
      }catch{ /* No anchor rehabilitation from a single print. */ }
    }
  }
  return {day,spot_vix:val,vix,macro,prices,anchor,spy:match?snap.inputs.spy:null,
    fast:clusterEW(val,rv,ratio),checked_at:stamp(clock()),close:stamp(sessions[i][2])};
}
function clusterEW(vix,rv,ratio){
  const values=[vix,rv,ratio];
  const rank=(v,k)=>Math.min(100,seed.percentiles[k].filter(t=>t<v).length);
  return {percentile:values.every(pos)?Math.round(values.map(rank).reduce((a,b)=>a+b)/3):null,
    drivers:['vix_spot','rv20','vix_vix3m'],vix_spot:vix??null,rv20:rv??null,vix_vix3m:ratio??null,
    reference:'2007–2026 fixed empirical percentiles'};
}
