// Research adapter. Cache source vintages, never extend their market date on retry.
const publications701 = (() => {
  const supported = new Set(["THREEFYTP10","DFII10","DGS10","DFF","T10YIE","T10Y2Y","T10Y3M",
    "NCBEILQ027S","TOTCI","DRTSCILM"]);
  function validate(series,text) {
    if (!supported.has(series) || typeof text!=="string") return null;
    const [header,...rows]=text.trim().split(/\r?\n/);
    if (![ "DATE,"+series, "observation_date,"+series ].includes(header)) return null;
    let last="",previous="",count=0;
    for(const line of rows){
      const [day,v,...rest]=line.split(",");
      if(rest.length||!/^\d{4}-\d\d-\d\d$/.test(day)||day<=previous||
        !Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return null;
      previous=day;
      if(v==="."||v==="")continue;
      if(!/^[-+]?\d+(\.\d+)?$/.test(v)||!Number.isFinite(Number(v)))return null;
      last=day;count++;
    }
    return count ? {last,count} : null;
  }
  async function stored(db,series) {
    if(!db)return null;
    try {
      const record=await db.prepare("SELECT * FROM hq_observation_cache WHERE series=?").bind(series).first();
      const info=validate(series,record?.csv);
      if(info&&info.last===record.through_day)return {...info,...record};
    } catch { /* cache unavailable */ }
    return null;
  }
  async function load(series,db,{get=fetch,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),prior,
    accept=()=>true}={}) {
    if(!supported.has(series))throw Error("Unknown FRED series");
    const cached=await stored(db,series)??prior;
    for(let attempt=0;attempt<3;attempt++){
      if(attempt)await delay(250*2**(attempt-1));
      try{
        const r=await get("https://fred.stlouisfed.org/graph/fredgraph.csv?id="+series,{
          headers:{"User-Agent":"Market-Regime-HQ/7.0.4 (economic observations)",Accept:"text/csv"},
          redirect:"error",signal:AbortSignal.timeout(15000)});
        if(!r.ok)continue;
        const csv=await r.text(),info=validate(series,csv);
        if(!info||!accept(csv)||cached&&(info.last<cached.last||info.count<cached.count))continue;
        const received=new Date().toISOString();
        if(db)try{
          await db.prepare("INSERT INTO hq_observation_cache(series,through_day,received,csv) VALUES(?,?,?,?) ON CONFLICT(series) DO UPDATE SET through_day=excluded.through_day,received=excluded.received,csv=excluded.csv WHERE excluded.through_day>=through_day AND excluded.received>received")
            .bind(series,info.last,received,csv).run();
        }catch{console.warn("FRED cache write unavailable",series);}
        return {...info,received,csv,cached:false};
      }catch{ /* deadline, transport or body error */ }
    }
    if(cached&&accept(cached.csv))return {...cached,cached:true};
    throw Error("No usable FRED vintage for "+series);
  }
  return {load,stored,validate};
})();
