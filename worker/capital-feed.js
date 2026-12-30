// Only signed after-close jobs collect public releases. Page loads read the
// dated store. Failures here cannot change settlement, freshness or forecasts.
const capital82=(()=>{
  const names=['TOTCI','DRTSCILM'];
  const absent={state:'Unavailable',allocation_authority_pct:0};
  async function best(db,name,day,cutoff){
    const row=await db.prepare('SELECT * FROM hq_capital_vintages WHERE series=? AND observed_day<=? AND published_at<=? ORDER BY published_at DESC LIMIT 1')
      .bind(name,day,new Date(cutoff).toISOString()).first();
    const base=capitalSeed[name];
    if(!row||row.published_at<base.published_at)return base;
    const saved=JSON.parse(row.body);
    if(saved.series!==name||row.published_at!==saved.published_at)throw Error('invalid release');
    return saved;
  }
  async function read(db,day,cutoff){
    const result={allocation_authority_pct:0,changes_the_share:false};
    await Promise.all(names.map(async name=>{
      try{result[name]=fedStatus82(await best(db,name,day,cutoff),day,cutoff);}
      catch{result[name]=absent;}
    }));
    const series="NCBEILQ027S";
    const cached=await publications701.stored(db,series);
    const time=new Date(cutoff).toISOString();
    const seed=typeof repairSeed701==="undefined"?null:repairSeed701;
    const rows=cached&&cached.received<=time&&cached.received.slice(0,10)<=et(cutoff/1000).day&&day>=sectorDay(cutoff/1000)
      ? macroFred(cached.csv,series) : new Map(seed&&seed.day<=day&&seed.received<=time?seed.equity:[]);
    result.privateMoney=equityGrowth701(rows,day,cutoff);
    return result;
  }
  async function collect(db,day,clock){
    const collectEquity=publications701.load("NCBEILQ027S",db,{accept:csv=>
      !!equityGrowth701(macroFred(csv,"NCBEILQ027S"),day,clock()*1000).period
    }).catch(()=>console.warn("Quarterly equity data unavailable",day));
    const get=async path=>{
      const res=await fetch('https://fred.stlouisfed.org/'+path,{signal:AbortSignal.timeout(4200),redirect:'error'});
      if(!res.ok)throw Error('release unavailable');
      return res.text();
    };
    await Promise.all(names.map(async name=>{
      try{
        const saved=await best(db,name,day,clock()*1000);
        const meta=await get('series/'+name);
        if(meta.includes('"dateModified"')&&Date.parse(meta.match(/"dateModified"\s*:\s*"([^"]+)"/)?.[1])<=Date.parse(saved.published_at))return;
        const {csv}=await publications701.load(name,db,{accept:text=>!!parseFed82(name,text,meta,clock()*1000)});
        const candidate=parseFed82(name,csv,meta,clock()*1000);
        if(candidate.period<saved.period||candidate.released>day||candidate.published_at<=saved.published_at)return;
        await db.prepare('INSERT INTO hq_capital_vintages(series,published_at,observed_day,body) VALUES(?,?,?,?)')
          .bind(name,candidate.published_at,day,JSON.stringify(candidate)).run();
      }catch{console.warn('Capital publication check unavailable',day,name);}
    }));
    await collectEquity;
  }
  return {read,collect};
})();
