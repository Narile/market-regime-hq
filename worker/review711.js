// Dec 30 supplementary review. A later, independent comparison is not a
// scheduled settlement. Never insert, re-sign, confirm, alert or train here.
const review711=(()=>{
 const ro={allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false,
   historical_basis:true,basis:"Historical basis"};
 function validate(seed,now){
   const {day,at,prices,sources}=seed,end=sessions[indexByDay.get(day)][2];
   check(instant(at)<=now&&instant(at)>=end,"Review clock");
   return [...twelve,'IWM','UUP'].map(symbol=>{
     const [yahoo,tiingo]=prices[symbol],s=sources[symbol];
     check(positive(yahoo)&&positive(tiingo)&&[s.yAt,s.tAt].every(x=>instant(x)>=end&&x<=at)&&
       [s.yHash,s.tHash].every(x=>/^[a-f0-9]{64}$/.test(x))&&s.yHash!==s.tHash,"Independent evidence");
     const bps=Math.abs(percentChange(yahoo,tiingo))*100;
     check(bps<=(coreSymbols.includes(symbol)?5:25),"Reviewed close disagreement");
     return {symbol,bps,yahooDate:day,tiingoDate:day,yahoo_at:s.yAt,tiingo_at:s.tAt};
   });
 }
 async function evidence(db,now){
   const seed=reviewSeed711,{day,seal,revision}=seed;
   if(sectorDay(now)!==day||instant(seed.at)>now)return null;
   const [snap,tip]=await Promise.all([latest(db),db.prepare('SELECT * FROM journal465 WHERE audit_id=?').bind(revision).first()]);
   if(snap?.day!==day||tip?.row_sha256!==seal)return null;
   const r=recordOf(tip);
   if(r.mode!=='base_me'||r.reading_date_et!==day||await auditHash(r)!==seal)return null;
   const proof=await close710.current(db,snap,now);
   if(proof?.digest!==seed.digest)return null;
   const q=await cachedCheck(db,day,2);
   if(q?.day!==day||q.checked_at!==r.checkedAt||q.divergent?.length||q.pending?.length||q.quarantine)return null;
   return {snap,checks:validate(seed,now)};
 }
 async function exceptions(db,report,now){
   const {day,at,seal}=reviewSeed711;
   if(!report.verified||report.latestGoverning?.row_sha256!==seal)return {};
   const result=await evidence(db,now);
   if(!result)return {};
   const checks=result.checks.filter(x=>twelve.includes(x.symbol));
   return {etfExceptions:{missing:[],divergent:[],pending:[]},
     supplementary_review:{...ro,day,checked_at:at,original_seal:seal,checks,
      note:"Adjusted closes reconciled after settlement. Original signed exceptions remain in the ledger."}};
 }
 function growth(seed,prior){
   const {day,filters,dates:period}=seed;
   const values=[0,1].map(i=>Object.fromEntries(growthSymbols.map(k=>{
     const arr=filters[k][i];
     check(arr.length===127&&arr.at(-1)===seed.prices[k][i],"Adjusted tape");
     return [k,new Map(period.map((d,j)=>[d,arr[j]]))];
   })));
   const series={...values[0],UUP:values[1].UUP};
   const g=growthQuad(series,day,prior),y=growthAt(values[0],indexByDay.get(day));
   check(g?.as_of_live===day&&y,"Growth window");
   const verification={checked:true,dollar:'Tiingo',yahoo_distance_pct:y.metrics.uup_dist_ma126_pct,
     yahoo_field:"indicators.adjclose[0].adjclose",tiingo_field:"adjClose",checked_at:seed.at};
   return {...ro,...growthEnvelope({growth_dollar_quad:g,verification},day),as_of_live:day};
 }
 async function report(env,key,now){
   const db=env.DB,seed=reviewSeed711,{day,at,revision}=seed;
   if(day!==sectorDay(now)||instant(at)>now||
     await db.prepare('SELECT 1 FROM intelligence_daily WHERE day=?').bind(day).first())return null;
   const valid=await evidence(db,now);
   if(!valid)return null;
   const sector=reviewedSector710(day,seed.sector);
   if(key==='sector-breadth')return {...sector,...ro};
   const g=growth(seed,archive704.panels['growth-dollar'].growth_dollar_quad);
   if(key==='growth-dollar')return g;
   const panels=await Promise.all(['corr-triangle','vix-curve-radar','yield-curve'].map(k=>close710.independent(db,k,day,now)));
   const cached=async name=>{
     const v=await publications701.stored(db,name);
     return v&&v.received<=at?{...v,cached:true}:null;
   };
   const get=async(env,d)=>intelligenceFeeds(env,d,{
     yahoo:async k=>k==='IWM'?Object.assign(new Map([[day,seed.prices.IWM[0]]]),{received:seed.sources.IWM.yAt}):null,
     check:async()=>seed.prices.IWM[1],asset:async()=>null,
     real:()=>cached("DFII10"),term:()=>cached("THREEFYTP10")
   });
   const record=await captureIntelligence(env,valid.snap,revision,sector.count,[g,...panels],instant(at),get,true);
   if(key==='intelligence-snapshot'){
     const item=await(await intelligenceRead(env,day,now,true,{record,revision})).json();
     return {...item,...ro,reconstructed_at:at};
   }
   if(key==='market-context')return {...await context81.reconstruct711(env,seed,record,cached),...ro};
   const m=await independence7(env,day,now,intelligenceSnapshot(record,intelEvidence),
      {context:{},edition:revision,reviewedRow:record});
   return m&&{...m,reconstructed_at:at};
 }
 return {report,exceptions,validate,growth};
})();
