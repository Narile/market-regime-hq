// Read-only supplement, isolated from settlement. Refresh the verification
// receipt on every request. Only the independent vendor windows are cached.
let sourceCache610;
async function sources610(day,now) {
  const tape=contextTape, seed=day===tape.day;
  if(sourceCache610?.day===day && sourceCache610.expires>now) return sourceCache610.task;
  const task=Promise.all([
    Promise.all(Object.keys(tape.fred).map(async symbol=>{
      if(seed) return [symbol,new Map(tape.fred[symbol])];
      try {
        const res=await fetchVendor("https://fred.stlouisfed.org/graph/fredgraph.csv?id="+symbol);
        return [symbol, macroFred(await res.text(),symbol)];
      } catch { return [symbol,new Map()]; }
    })),
    seed ? new Map(tape.gld) : observationYahoo("GLD",day).catch(()=>null)
  ]).then(([series,gold])=>({fred:Object.fromEntries(series),gold_pct:goldAverage67(gold,day)}));
  sourceCache610={day,expires:now+300,task};
  return task;
}
function verifiedDaily610(check,prior,saved) {
  if(check?.state!=="verified" || check.yahoo_provenance_unknown || check.quarantine ||
    check.divergent?.length || check.pending?.length || check.missing?.length) return null;
  const day=check.day;
  return dispersionDay610(sectorSymbols.map(symbol=>{
    if (!check.checks?.some(c=>c.symbol===symbol && c.yahooDate===day &&
      c.tiingoDate===day && c.status===200 && !c.divergent && !c.pending?.length)) return null;
    const reuse=check.yahoo_reuse;
    if (reuse?.symbols.includes(symbol)) {
      const pair=saved?.bars?.[symbol];
      return saved?.at===reuse.observed_at && pair?.[0]?.bar_at?.startsWith(prior+"T") &&
        pair?.[1]?.bar_at?.startsWith(day+"T") ? pair.map(b=>b.adj) : null;
    }
    const prints=check.yahoo_observations?.[symbol] || [];
    const last=prints.findLast(x=>x.day===day && x.status==="complete");
    const before=prints.find(x=>x.day===prior && x.status==="complete" && x.request===last?.request);
    return [before?.adj,last?.adj];
  }));
}
async function sectorWindow610(db,day,check) {
  if(check?.day!==day || check.state!=="verified")return absent610("Awaiting dual-feed verification");
  const t=indexByDay.get(day), days=dates.slice(t-272,t+1), samples=new Map(contextTape.daily);
  // Use the latest comparison per day, with the original verified pair only
  // when a slot-two receipt explicitly cites its slot-one source timestamp.
  const first=days.find(d=>d>=contextTape.day);
  if(!first)return absent610("Incomplete sector window");
  const sql="SELECT c.day,c.payload,b.observed_at,b.bars FROM eod_checks c LEFT JOIN yahoo_eod_bars b ON c.day=b.day WHERE c.day BETWEEN ? AND ? AND c.slot=(SELECT max(x.slot) FROM eod_checks x WHERE x.day=c.day)";
  const {results}=await db.prepare(sql).bind(first,day).all();
  for(const row of results){
    const q=row.day===day?check:JSON.parse(row.payload);
    if(q.day!==row.day)continue;
    samples.set(row.day,verifiedDaily610(q,dates[indexByDay.get(row.day)-1],{
      at:row.observed_at,bars:row.bars && JSON.parse(row.bars)
    }));
  }
  return dispersion610(days.map(d=>samples.get(d)));
}
async function marketContext610(env,now) {
  const day=sectorDay(now), db=env.DB, t=indexByDay.get(day);
  const [check,vol,spy,source]=await Promise.all([
    publishedCheck(env,now).catch(()=>null),
    chartHistory(db,"T11",day,true).catch(()=>[]),
    chartHistory(db,"CORE_TREND",day,true).catch(()=>[]),
    sources610(day,now)
  ]);
  const dispersion=await sectorWindow610(db,day,check).catch(()=>absent610("Sector verification unavailable"));
  const {tightening,curve_bps}=rates610(dates.slice(0,t+1),source.fred);
  return {day,allocation_authority_pct:0,changes_the_share:false,
    joint:joint610(vol,day),tightening,dispersion,gold_pct:source.gold_pct,
    escalation:check?.state==="verified" && check.day===day && !check.yahoo_provenance_unknown
      ? crossing610(spy,day,dispersion,curve_bps) : absent610("Awaiting verified SPY close")
  };
}
