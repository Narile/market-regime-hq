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
    result.privateMoney={...absent,reason:'Private credit series and growth definition pending verification'};
    return result;
  }
  async function collect(db,day,clock){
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
        const csv=await get('graph/fredgraph.csv?id='+name);
        const candidate=parseFed82(name,csv,meta,clock()*1000);
        if(candidate.period<saved.period||candidate.released>day||candidate.published_at<=saved.published_at)return;
        await db.prepare('INSERT INTO hq_capital_vintages(series,published_at,observed_day,body) VALUES(?,?,?,?)')
          .bind(name,candidate.published_at,day,JSON.stringify(candidate)).run();
      }catch{console.warn('Capital publication check unavailable',day,name);}
    }));
  }
  return {read,collect};
})();
