// Signed collectors only. Read-only presentation never fetches a replacement.
const capital82=(()=>{
  const names=['TOTCI','DRTSCILM'];
  const absent={state:'Unavailable',value:null,eligible:false,allocation_authority_pct:0};
  const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
  async function best(db,name,day,cutoff){
    const row=await db.prepare('SELECT * FROM hq_capital_vintages WHERE series=? AND observed_day<=? AND published_at<? ORDER BY published_at DESC LIMIT 1')
      .bind(name,day,new Date(cutoff).toISOString()).first();
    const base=capitalSeed[name];
    if(!row||row.published_at<base.published_at)return base;
    const saved=JSON.parse(row.body);
    if(saved.series!==name||row.published_at!==saved.published_at||saved.period>row.observed_day)
      throw Error('invalid release');
    return saved;
  }
  async function read(db,day,cutoff,archive=false){
    const result={allocation_authority_pct:0,changes_the_share:false};
    await Promise.all(names.map(async name=>{
      try{
        let row=await best(db,name,day,cutoff);
        if(row.period&&row.received_at&&typeof disputedCapital88==='function' &&
           await disputedCapital88(db,name,row.period,row.published_at,row.published_at))row={...row,disputed:true};
        if(archive && !row.disputed && !row.received_at){
          const old=fedStatus82(row,day,cutoff);
          result[name]={...old,history_only:true,eligible:false,reason:'Archived series. Receipt time unavailable.'};
        }else{
          result[name]=fedStatus82(row,day,cutoff,{});
        }
      }
      catch{result[name]={...absent,reason:'Publication record unavailable'};}
    }));
    const series="NCBEILQ027S";
    const cached=await publications701.stored(db,series);
    const time=new Date(cutoff).toISOString();
    const seed=typeof repairSeed701==="undefined"?null:repairSeed701;
    const rows=cached&&cached.received<=time&&cached.received.slice(0,10)<=et(cutoff/1000).day&&day>=sectorDay(cutoff/1000)
      ? macroFred(cached.csv,series) : new Map(seed&&seed.day<=day&&seed.received<=time?seed.equity:[]);
    // Legacy field name, valuation only. The independent private-credit route stays blocked.
    result.privateMoney={value:null,...equityGrowth701(rows,day,cutoff),eligible:false,
      credit_eligible:false,measure:"corporate_equity_liabilities",allocation_authority_pct:0};
    return result;
  }
  async function collect(db,day,clock,apiKey){
    const collectEquity=publications701.load("NCBEILQ027S",db,{apiKey,accept:csv=>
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
        const vintage=await publications701.load(name,db,{apiKey,accept:text=>!!parseFed82(name,text,meta,clock()*1000)});
        if(vintage.cached)return;
        const csv=vintage.csv;
        const received=clock()*1000;
        const entry=parseFed82(name,csv,meta,received);
        if(entry.period<saved.period||entry.released>day||entry.published_at<saved.published_at)return;
        // The dated provider page, displayed value, units and complete CSV
        // must agree. Modification time alone is not a receipt.
        const unit=name==='TOTCI'?'Billions of U.S. Dollars':'Percent';
        if(!meta.includes(unit)||!meta.includes('https://fred.stlouisfed.org/series/'+name+'"'))
          throw Error('unverified source');
        const raw=csv.trim().split(/\r?\n/).slice(name==='TOTCI'?-105:-1);
        const [hash,metadata]=await Promise.all([digest(name+'\n'+raw.join('\n')),digest(meta)]);
        const value=Number(raw.at(-1).split(',')[1]);
        const candidate={...entry,source:'FRED',evidence:'matched_release',digest:hash,metadata_digest:metadata,
          unit:name==='TOTCI'?'USD billions':'percent',zone:'America/New_York',received_at:new Date(received).toISOString(),
          validated_at:new Date(clock()*1000).toISOString(),next_due_date:nextFed82(meta),
          prior_digest:saved.digest??null};
        if(typeof archiveCapital88==='function'){
          const result=await archiveCapital88(db,{series:name,period:entry.period,
            release:entry.published_at,revision:entry.published_at,available:candidate.received_at,
            received:candidate.received_at,validated:candidate.validated_at,source:candidate.source,
            unit:candidate.unit,value,digest:hash});
          if(result?.disputed){console.warn('Conflicting capital release',day,name);return;}
        }
        if(candidate.published_at===saved.published_at&&saved.digest){
          if(candidate.digest!==saved.digest)throw Error('disputed release');
          return;
        }
        await db.prepare('INSERT INTO hq_capital_vintages(series,published_at,observed_day,body) VALUES(?,?,?,?)')
          .bind(name,candidate.published_at,day,JSON.stringify(candidate)).run();
      }catch{console.warn('Capital publication check unavailable',day,name);}
    }));
    await collectEquity;
  }
  return {read,collect};
})();
