// Read-side only. Signed studies, decisions and notification policy never consume these results.
const advisory88=(()=>{
  const authority={allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
  const observer="HQ/advisory/1",calendar="NYSE sessions v4.6.5",zone="America/New_York";
  const time=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d\d\dZ$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
  const date=x=>typeof x==="string"&&time(x+"T00:00:00.000Z");
  const finite=Number.isFinite;
  const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),b=>b.toString(16).padStart(2,'0')).join('');
  const key=x=>[x.series,x.source,x.period,x.adjustment,x.release,String(x.revision)];
  const fields={trend:['trend_diff','core_trend'],count:[],credit:['credit_spread','core_credit'],
    rv:['rv20'],percentile:['rv20_pct'],small:['iwm_spy'],cyclicals:['xli_xlu'],equityVol:['vix_gap','t11_active'],
    bondVol:['move','move_gap'],volatilityCurve:['vix_ratio'],sectors:['c06_cnt'],yieldRange:['t65'],
    slope:['t10y3m'],spy_ief:['spy_ief'],spy_gld:['spy_gld'],ief_gld:['ief_gld'],weak:['ief_worst'],real:['real_yield'],dollar:['usd'],gold:['gold'],btc:['btc']};
  const contextKeys=new Set(['tightening','decline','dispersion','joint','TOTCI','DRTSCILM','flat']);
  const routes=Object.fromEntries(advisoryRoutes88.map(r=>[r.key,r]));
  function result(k,day,cutoff,id,fail,when,misses=0,why=null){
    const state=why??(misses>=2?'STALE_HALTED':fail.length?'UNAVAILABLE':'ELIGIBLE');
    const d=indexByDay.get(day), next=sessions[d+1]?.[2];
    return {eligible:state==='ELIGIBLE',state,reason:fail.length?fail.join(' · '):null,
      source_date:when||null,last_eligible_date:state==='ELIGIBLE'?when:null,
      next_due:next?stamp(next):null,blocked_dependencies:fail,consumer:k,cutoff,calendar,rule:observer,snapshot_id:id};
  }
  // All three instants are required. An observed HTTP response proves availability at receipt at the earliest.
  const contracts={
    SPY:['USD','unadjusted_close'],VIX:['index','level'],VIX3M:['index','level'],MOVE:['index','level'],
    TNX:['percent','level'],T10Y3M:['percent','level'],DFII10:['percent','level'],THREEFYTP10:['percent','level'],
    'BTC-USD':['USD','utc_close'],TOTCI:['USD billions','level'],DRTSCILM:['percent','level'],
    ...Object.fromEntries(['HYG','LQD','IWM','IWM_TIINGO','IWM_PRIMARY','SPY_ADJ','GLD','DBC','IEF'].map(k=>[k,['USD','adjusted_close']]))
  };
  function validate(x,day,cutoff){
    if(!x||!time(cutoff)||!date(day)||!date(x.period)||x.period>day||!x.source||!x.unit||!x.adjustment||!x.revision||!x.release||
      ![x.available,x.received,x.validated].every(time)||x.available>x.received||x.validated<x.received||
      x.period>x.available.slice(0,10)||!finite(x.value))return 'QUARANTINED';
    const contract=contracts[x.series];
    if(typeof x.series!=='string'||!x.series.trim()||typeof x.source!=='string'||!x.source.trim()||
       (contract&&(x.unit!==contract[0]||x.adjustment!==contract[1]))||
       (x.unit==='index'&&x.value<=0)||x.partial===true||x.split_conflict===true||
       (x.anchor_value!=null&&x.unit==='USD'&&!(x.anchor_value>0)))return 'QUARANTINED';
    if(x.disputed)return 'DISPUTED';
    if(x.validated>=cutoff)return 'LATE';
    if(x.series==='NCBEILQ027S'||x.quality!=='verified')return 'UNAVAILABLE';
    if(x.series==='BTC-USD'&&Date.parse(x.available)<Date.parse(x.period)+86400000)return 'QUARANTINED';
    if(x.unit==='USD'&&x.value<=0)return 'QUARANTINED';
    if(x.series==='DRTSCILM'&&(!/^\d{4}-(01|04|07|10)-01$/.test(x.period)||Math.abs(x.value)>100))return 'QUARANTINED';
    if(x.series==='TOTCI'&&(x.value<=0||new Date(x.period).getUTCDay()!==3))return 'QUARANTINED';
    const age=(Date.parse(day)-Date.parse(x.period))/86400000;
    if((x.series==='DRTSCILM'&&age>105)||(x.series==='TOTCI'&&age>21))return 'STALE_HALTED';
    if(['DFII10','T10Y3M','THREEFYTP10'].includes(x.series)&&x.period>=day)return 'UNAVAILABLE';
    if(x.series==='THREEFYTP10'){
      const offset=indexByDay.get(day)-1-indexByDay.get(x.period),base=indexByDay.get(day)-127-indexByDay.get(x.baseline);
      if(!(base>=0&&offset>=0&&finite(x.baseline_value)))return 'UNAVAILABLE';
      if(base>7||offset>7||age>10)return 'STALE_HALTED';
    }
    return 'ELIGIBLE';
  }
  // Identity and value are independent. A second payload for one version never wins by arrival time.
  async function retain(db,kind,meta,payload,content){
    const identity=await sha([kind,...key(meta)]),digest=await sha(content);
    const previous=await db.prepare("SELECT digest,revision FROM hq_observations88 WHERE kind=? AND series=? AND period=? AND revision<>? ORDER BY stored_at DESC,digest LIMIT 2")
      .bind(kind,meta.series,meta.period,String(meta.revision)).all();
    const parent=previous.results[0]?.digest??null;
    const parents=previous.results.filter(x=>x.revision===previous.results[0]?.revision).map(x=>x.digest).sort();
    const body={...authority,observer,calendar,zone,identity,digest,parent,parents,...payload};
    await db.prepare("INSERT INTO hq_observations88(kind,series,period,revision,identity,digest,parent,body,receipt) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(kind,meta.series,meta.period,String(meta.revision),identity,digest,parent,JSON.stringify(body),await sha(body)).run();
    const found=(await db.prepare("SELECT * FROM hq_observations88 WHERE identity=? LIMIT 2").bind(identity).all()).results;
    if(found.length!==1)return {disputed:true,identity,digest};
    if(found[0].digest!==digest||await sha(JSON.parse(found[0].body))!==found[0].receipt)throw Error("Observation integrity");
    return {disputed:false,identity,digest};
  }
  async function archiveCapital(db,x){
    const meta={...x,adjustment:'level',quality:'verified',timezone:zone};
    return retain(db,'capital',meta,{observation:meta},[meta.value,meta.digest]);
  }
  async function disputedCapital(db,series,period,release,revision){
    const identity=await sha(['capital',series,'FRED',period,'level',release,String(revision)]);
    const rows=(await db.prepare("SELECT receipt,body FROM hq_observations88 WHERE identity=? LIMIT 2").bind(identity).all()).results;
    return rows.length!==1||await sha(JSON.parse(rows[0].body))!==rows[0].receipt;
  }
  function knownMisses(period,day,cutoff){
    const a=indexByDay.get(period),b=indexByDay.get(day);
    if(!Number.isInteger(b)||!Number.isInteger(a)||a>b||!time(cutoff))return null;
    let total=0;
    for(let j=b;j>a;j--)if(sessions[j][2]*1000<Date.parse(cutoff))total++;
    return total;
  }
  async function capture(db,record,snap,revision,observed,macro,provider){
    const day=record.day, p=record.prints, i=record.inputs, d=record.asOf;
    const at=new Date().toISOString();
    const signed=await db.prepare("SELECT * FROM journal465 WHERE audit_id=?").bind(revision).first();
    const row=signed&&recordOf(signed);
    const sealed=row&&row.reading_date_et===day&&row.crossCheckStatus==='verified'&&await auditHash(row)===row.row_sha256;
    const proof=sealed?row.row_sha256:null;
    const source={};
    for(const [series,k] of Object.entries({SPY:'spy',HYG:'hyg',LQD:'lqd',VIX:'vix',MOVE:'move',TNX:'y10',VIX3M:'vix3m',T10Y3M:'t10y3m'})){
      const period=d[k],credit=['HYG','LQD'].includes(series);
      const end=credit?snap.diagnostics?.credit?.[series]:null;
      const data=series==='T10Y3M'?observed[3]?.yield_curve?.T10Y3M:null;
      const value=data?.value??p[k];
      const timeSeen=snap.diagnostics?.observedAt?.[['TNX','VIX','MOVE'].includes(series)?'^'+series:series];
      // Quote timestamps describe the bar. Acquisition is bounded by the actual snapshot receipt.
      const received=series==='T10Y3M'||series==='VIX3M'?at:snap.as_of;
      const evidence=sealed&&(!timeSeen||Date.parse(timeSeen)<=Date.parse(received))&&finite(value)&&(series==='TNX'||series==='T10Y3M'||value>0)&&
          (!credit||end?.start_adj>0&&end.end_adj===value&&indexByDay.get(day)>=63&&
            Math.abs((value/end.start_adj-1)*100-p[k+'_tr63'])<1e-8);
      source[series]={series,period,unit:series==='TNX'||data?'percent':['VIX','VIX3M','MOVE'].includes(series)?'index':'USD',
        source:data?'FRED':series==='VIX3M'?(observed[2]?.sources?.vix3m_close??'Yahoo Finance'):'Yahoo Finance',adjustment:credit?'adjusted_close':series==='SPY'?'unadjusted_close':'level',
        value,revision,quote_time:timeSeen??null,release:period,available:received,received,validated:at,quality:evidence?'verified':'rejected',anchor:credit?dates[indexByDay.get(day)-63]:null,
        anchor_value:end?.start_adj??null,calendar:data?'Treasury':'NYSE',timezone:zone};
    }
    for(const [k,m] of Object.entries({...provider,...macro})){
      source[k]={...m,series:k,quality:m.usable&&m.digest?'verified':'rejected',timezone:zone};
    }
    // The source record for a derived panel identifies the approved, aligned panel.
    // Do not borrow gold's moving-average proof to validate an unrelated correlation.
    const panel=(id,series,datum,derived,ok)=>{
      const period=datum?.as_of_live??datum?.as_of;
      source[id]={series,period,release:period,revision,value:derived,source:id,adjustment:'adjusted_close',
        unit:'derived',available:at,received:at,validated:at,timezone:zone,
        quality:ok&&period===day&&datum?.status==='ok'&&!datum.stale&&finite(derived)?'verified':'rejected'};
    };
    if(source.GLD){
      const g=source.GLD;
      source.GLD_MA={...g,quality:g.period===day&&g.digest&&g.value>0&&finite(record.context67?.gold)?'verified':'rejected',
        reason:g.period===day?null:g.reason};
    }
    const cross=observed[0]?.growth_dollar_quad;
    panel('XLI_XLU','XLI/XLU',cross,i.xli_xlu,true);
    panel('UUP','UUP',cross,record.context67?.usdDistance,true);
    const tri=observed[1]?.corr_triangle;
    for(const n of ['spy_ief','spy_gld','ief_gld','ief_worst'])
      panel('pair_'+n,n,tri,i[n],n==='ief_worst'||Math.abs(i[n])<=1);
    const sectorCheck=snap.diagnostics?.cross_check;
    source.SPDR={series:'SPDR',source:'Verified nine-sector panel',period:day,release:day,revision,
        received:at,available:at,validated:at,unit:'count',value:i.c06_cnt,adjustment:'adjusted_close',
        quality:sealed&&Number.isInteger(i.c06_cnt)&&!sectorCheck?.quarantine?'verified':'rejected'};
    const coin=record.context67?.coin;
    if(coin)source['BTC-USD']={series:'BTC-USD',unit:'USD',value:coin.metrics?.btc_close,source:coin.source??'Yahoo Finance',adjustment:'utc_close',
      period:coin.bar_date_utc,release:coin.available_at_utc,revision,available:coin.available_at_utc?.replace(/(\d\d)Z$/,'$1.000Z'),received:at,validated:at,timezone:'UTC',
      quality:coin.as_of_live<=day&&coin.bar_date_utc===dateShift67(coin.as_of_live,1)&&coin.bar_date_utc<day&&!coin.halted&&coin.metrics?.btc_ma200>0?'verified':'rejected'};
    // Preserve native calculations, dates and source requirements. Each route uses the same close envelope.
    const values={...i,trend:i.trend_diff,credit:i.credit_spread,count:p.epPassCount,rv:i.rv20,percentile:i.rv20_pct,
      volatilityCurve:i.vix_ratio,sectors:i.c06_cnt,small:i.iwm_status==='verified'?i.iwm_spy:null,cyclicals:i.xli_xlu,
      score:i.core_lights,equityVol:i.vix_gap,bondVol:i.move_gap,yieldRange:i.t65,slope:i.t10y3m,
      premium:record.macro?.[0]?.[1],real:record.macro?.[0]?.[0],
      physical:record.macro?.[0]?.[2],commodities:record.macro?.[0]?.[3],
      btc:coin?.metrics?.btc_dist_ma200_pct,dollar:record.context67?.usdDistance,gold:record.context67?.gold,weak:i.ief_worst};
    const readings={};
    for(const r of advisoryRoutes88){
      if(contextKeys.has(r.key))continue;
      const k=r.key,failed=[],bad=[],v=values[k]??null;
      const legs=({small:['SPY_ADJ','IWM','IWM_TIINGO',...(source.IWM_PRIMARY?['IWM_PRIMARY']:[])],gold:['GLD_MA'],cyclicals:['XLI_XLU'],sectors:['SPDR'],weak:['pair_ief_worst'],
        spy_ief:['pair_spy_ief'],spy_gld:['pair_spy_gld'],ief_gld:['pair_ief_gld']})[k]??r.inputs.filter(t=>t!=='Calendar');
      if(k==='cycle')continue;
      if(r.clock==='BLOCKED')failed.push('Private credit source unavailable');
      if(k!=='cycle'&&!finite(v))failed.push('Missing '+r.inputs.join(' / ')+' history');
      if(k==='count'&&!(Number.isInteger(v)&&v>=0&&v<=126))failed.push('Invalid count');
      if(k==='sectors'&&!(Number.isInteger(v)&&v>=0&&v<=9))failed.push('Invalid breadth');
      for(const t of legs){
        if(!source[t]){bad.push(t);continue;}
        const l=source[t];
        if(['CORE','MARKET','COMPOSITE'].includes(r.clock)&&l.period!==day)bad.push(t);
        if(l.quality!=='verified'||l.period>day)bad.push(t);
      }
      if(k==='small'&&!(source.IWM?.anchor_value>0&&source.SPY_ADJ?.anchor_value>0&&source.IWM_TIINGO?.value>0&&
         Math.abs(percentChange(source.IWM.value,source.IWM_TIINGO.value))<=0.25))bad.push('Adjusted cross-check');
      if(k==='trend'&&!(p.sma>0))bad.push('Moving average');
      if(k==='slope'){
        let j=indexByDay.get(day)-1;
        while(j>0&&contextRules.treasuryClosed(dates[j]))j--;
        if(d.t10y3m!==dates[j])bad.push('T10Y3M');
      }
      if(k==='volatilityCurve'&&!(p.vix3m>0))bad.push('VIX3M');
      if(k==='credit'&&(!p.hyg||!p.lqd))bad.push('Adjusted return');
      if(!sealed&&k!=='cycle')failed.push('Missing verified close');
      const derived={series:k,source:'HQ verified close',unit:'native',period:day,adjustment:'derived',release:day,revision,
         value:v,received:at,available:at,validated:at,quality:failed.length||bad.length?'rejected':'verified'};
      readings[k]={...derived,inputs:legs,fail:[...new Set([...failed,...bad])]};
    }
    const origins=Object.fromEntries(Object.entries(source).map(([s,x])=>[s,[...key(x),x.value,x.anchor_value,x.quality]]));
    const meta={series:'intelligence',source:'HQ',period:day,adjustment:'native',release:day,revision};
    // Store one atomic batch with the as-observed state and an unambiguous first decision.
    // The dashboard separately evaluates this same immutable batch at the actual read time.

    for(const x of Object.values(source)){
      x.calendar??=x.timezone==='UTC'?'UTC':'NYSE';
      x.timezone??=zone;
      x.publication_evidence=x.quote_time?'matched close and collector receipt':'collector receipt';
      x.observation_id=await sha(key(x));
      x.digest??=await sha([key(x),x.value,x.anchor,x.anchor_value]);
    }
    const contents=[proof,origins,Object.entries(readings).map(([k,z])=>[k,z.value,z.fail])];
    const snapshot_id=await sha(contents);
    const acceptedAt=new Date().toISOString();
    const freeze=decide({day,source,readings,revision,snapshot_id},acceptedAt);
    const {digest}=await retain(db,'close',meta,{day,revision,proof,source,readings,at,freeze},
      contents);
    return digest;
  }
  function decide(doc,cutoff){
    const {day,source,readings,snapshot_id}=doc;
    const rows={},blocked=[],rejected=new Set();
    for(const [k,r] of Object.entries(readings)){
      if(!routes[k])throw Error('unknown route');
      const bad=[...r.fail], reasons=[],days=[];
      for(const s of r.inputs){
        const leg=source[s];
        if(!leg){bad.push(s);continue;}
        days.push(leg.period);
        if(['CORE','MARKET','COMPOSITE'].includes(routes[k].clock)&&leg.period!==day)bad.push(s);
        const status=validate(leg,day,cutoff);
        if(status!=='ELIGIBLE'){bad.push(s);reasons.push(status)}
      }
      const own=validate(r,day,cutoff);
      if(own!=='ELIGIBLE'){bad.push(k);reasons.push(own)}
      const first=days.filter(date).sort()[0]??day;
      const missed=['MARKET','CORE'].includes(routes[k].clock)?knownMisses(first,day,cutoff):0;
      const halted=missed>=2||reasons.includes('STALE_HALTED')||r.inputs.some(s=>source[s]?.reason==='stale');
      const why=halted?'STALE_HALTED':['DISPUTED','LATE','QUARANTINED'].find(v=>reasons.includes(v));
      const row=result(k,day,cutoff,snapshot_id,[...new Set(bad)],first,missed,why);
      if(!row.eligible&&!days.some(date))row.source_date=null;
      rows[k]={...row,value:row.eligible?r.value:null};
      if(!row.eligible){blocked.push(k);for(const n of fields[k]??[])rejected.add(n)}
    }
    return {day,revision:doc.revision,snapshot_id,blocked,rejected:[...rejected],rows,cutoff,disputed:false,reason:null};
  }
  function missing(day,revision,reason){
    const ks=Object.keys(routes).filter(k=>!contextKeys.has(k)&&k!=='cycle');
    return {day,revision,reason,disputed:true,snapshot_id:null,blocked:ks,rejected:[...new Set(Object.values(fields).flat())],
      rows:Object.fromEntries(ks.map(k=>[k,result(k,day,null,null,[reason],null,0,'DISPUTED')]))};
  }
  async function batch(db,from,through,now){
    const cutoff=stamp(now), m=new Map();
    // Page by period. Include all competing versions for a day in the same assessment.
    for(let left=from;left<through;){
    const hi=dates[Math.min(indexByDay.get(through),indexByDay.get(left)+24)];
    if(!hi||hi<=left)throw Error('Invalid close range');
    const {results}=await db.prepare("SELECT a.*,d.revision current_revision FROM hq_observations88 a JOIN intelligence_daily d ON a.period=d.day AND a.revision=CAST(d.revision AS TEXT) WHERE kind='close' AND period>? AND period<=? AND stored_at<? ORDER BY period,digest").bind(left,hi,cutoff).all();
    const grouped=new Map();
    for(const r of results){
      if(!grouped.has(r.period))grouped.set(r.period,[]);
      grouped.get(r.period).push(r);
    }
    for(const [day,entries] of grouped){
      const revision=entries[0].current_revision;
      try{
        const docs=await Promise.all(entries.map(async r=>{
          const b=JSON.parse(r.body);
          if(b.digest!==r.digest||b.day!==day||b.identity!==r.identity||b.revision!==revision||await sha(b)!==r.receipt)
            throw Error('Invalid revision');
          return b;
        }));
        const base=docs[0],variants=docs.map(b=>b.digest);
        // Intersect evidence from all versions. No variant wins by order.
        // Unrelated consumers survive a conflict only when all their inputs agree.
        if(docs.length>1){
          if(!base.proof||docs.some(b=>b.proof!==base.proof||b.identity!==base.identity))throw Error('Conflicting close');
          const names=Object.keys(base.readings);
          if(!names.length||docs.some(b=>Object.keys(b.readings).length!==names.length))throw Error('Conflicting routes');
          for(const [id,x] of Object.entries(base.source)){
            for(const b of docs.slice(1)){
              const other=b.source[id];
              if(!other||other.observation_id!==x.observation_id||other.digest!==x.digest||
                other.value!==x.value||other.quality!==x.quality||validate(other,day,cutoff)!==validate(x,day,cutoff))
                x.disputed=true;
            }
          }
          for(const name of names){
            const x=base.readings[name];
            if(docs.some(b=>b.readings[name]?.value!==x.value||b.readings[name]?.quality!==x.quality||
              JSON.stringify(b.readings[name]?.inputs)!==JSON.stringify(x.inputs)))x.disputed=true;
          }
        }
        const merged=decide({...base,snapshot_id:variants.length===1?variants[0]:await sha(variants)},cutoff);
        if(variants.length>1)merged.versions=variants;
        m.set(day,merged);
      }catch{m.set(day,missing(day,revision,'Conflicting or invalid evidence'))}
    }
    left=hi;
    }
    return m;
  }
  const matches=(proof,id)=>proof?.snapshot_id===id||proof?.versions?.includes(id);
  async function forRow(db,record,revision,now){
    if(!record?.proof88)return null;
    try{
      const v=await audit(db,record.day,revision,now);
      if(v&&matches(v,record.proof88)&&v.revision===revision&&!v.disputed){
        // Look up the previous dated proof, never the previous quote as a substitute.
        if(v.blocked.length){
          const prev=dates[indexByDay.get(record.day)-1],from=dates[Math.max(0,indexByDay.get(record.day)-12)];
          const recent=await batch(db,from,prev,now);
          for(const k of v.blocked){
            const last=Array.from(recent.values()).findLast(p=>p.rows[k]?.eligible);
            if(last){
              const prior=last.rows[k].source_date;
              v.rows[k].last_eligible_date=prior;
              if(['MARKET','CORE'].includes(routes[k].clock)&&!v.rows[k].source_date&&
                knownMisses(prior,record.day,stamp(now))>=2&&v.rows[k].state!=='DISPUTED')v.rows[k].state='STALE_HALTED';
            }
          }
        }
        return v;
      }
    }catch{}
    return missing(record.day,revision,'Unverified observation revision');
  }
  async function audit(db,day,revision,now){
    return (await batch(db,dates[indexByDay.get(day)-1],day,now)).get(day)??null;
  }
  return {matches,capture,forRow,validate,batch,audit,missing,decide,archiveCapital,disputedCapital,knownMisses,retain,sha};
})();
const sourceBatch88=advisory88.batch,sourceAudit88=advisory88.audit,archiveCapital88=advisory88.archiveCapital,disputedCapital88=advisory88.disputedCapital;
