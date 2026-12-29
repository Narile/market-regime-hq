import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash,createHmac} from 'node:crypto';
import {api,initial,ts,sessions,setup} from './helpers.mjs';
import {k3Asset} from '../scripts/k3-seed.mjs';
import {deliver} from '../scripts/k3-dispatch.mjs';
import release from '../dist/server/index.js';
const read=p=>readFileSync(p,'utf8'), {code,asset}=k3Asset();
const seed=JSON.parse(gunzipSync(Buffer.from(asset.tape,'base64')));
const dates=sessions.map(s=>s[0]),idx=new Map(dates.map((d,i)=>[d,i]));
const stamp=t=>new Date(t*1000).toISOString();
const m=Function('sessions','dates','indexByDay','stamp','enc',code+
  ';return {rv,outcome,score,fitQuarter,checkedPrint,cutFor,models,k3Service}')(
   sessions,dates,idx,stamp,new TextEncoder());
const close=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,a+' should match '+b);
test('Against independent audit vintage, raw running peak and first return, gaps and six decimals',()=>{
 assert.equal(seed.find(r=>r[0]==='2026-02-06')[2],17.76);
 assert.equal(seed.find(r=>r[0]==='2026-02-06')[3]>>3&1,0);
 assert.equal(seed.filter(r=>r[2]==null).length,16);
 assert.match(read('evidence/six/prices.csv'),/2026-02-06,[^\n]*20.37/);
 const pair={value:17.76,day:'2026-02-06'};
 assert.equal(m.checkedPrint(20.37,pair.day,pair,pair.day),'CONFLICT');
 assert.equal(m.checkedPrint(17.76000022,pair.day,pair,pair.day),'OK');
 assert.equal(m.checkedPrint(17.76,pair.day,{...pair,day:'2026-02-05'},pair.day),'SECOND_SOURCE_MISSING');
 const p=Array.from({length:64},(_,i)=>[i,100]);p[0][1]=90;p[4][1]=95.0000004;
 const z=m.outcome(p,0,21);
 assert.equal(z.event,1);assert.equal(z.drawdown_pct,-5);
 assert.equal(m.outcome(p,0,63).event,0);
 const log=p.slice(1,22).map((x,i)=>Math.log(x[1]/p[i][1])),mean=log.reduce((s,l)=>s+l,0)/21;
 close(z.rv21,100*Math.sqrt(252*log.reduce((s,x)=>s+(x-mean)**2,0)/20),1e-10);
 p[4][1]=95.0000006;assert.equal(m.outcome(p,0,21).event,0);
 p[3][1]=null;assert.equal(m.outcome(p,0,21),null);assert.equal(m.rv(p,21),null);
});
const csv=file=>read('evidence/k3/'+file+'.csv').trim().split('\n').slice(1).map(s=>s.split(','));
test('Quarterly forecasts match Python fits for all four annual refits and both horizons',()=>{
 let comparisons=0,max=0;
 const compare=(a,b)=>{comparisons++;max=Math.max(max,Math.abs(a-b));close(a,b,2e-6)};
 for(const q of ['2026Q1','2026Q2','2026Q3','2026Q4']){
   const cut=csv('fits_21').find(r=>r[0]===q)[12];
   const fit=m.fitQuarter(seed,cut).models;
   for(const h of [21,63])for(const [quarter,k,n,rate,,last,,,,p90,b,coef] of csv('fits_'+h)){
     if(quarter!==q)continue;
     const f=fit[h+k];assert.equal(f.n,+n);assert.equal(f.last_maturity,last);assert(last<cut);
     compare(f.rate,+rate);compare(f.p90,+p90);
     const weights=[+b,...coef.split('|').map(Number)];
     for(let mask=0;mask<(k==='base7'?128:k==='core4'?16:1);mask++){
       for(const spot of [12,20,50]){
         const state={vix:spot,term:'OK',spot:'OK',rv21:15,bits:Array.from({length:7},(_,j)=>mask>>j&1)};
         const x=weights.length===2?[k.includes('raw')?spot:Math.log(spot)]:state.bits;
         const z=weights.slice(1).reduce((s,w,j)=>s+w*x[j],weights[0]);
         compare(m.score(state,{models:fit}).find(a=>a.name===k&&a.h===h).value,1/(1+Math.exp(-z)));
       }
     }
   }
   for(const [,k,quarter,,,,last,n,high,b,c,d] of csv('vol_fits')){
     if(quarter!==q)continue;
     const f=fit[21+k];assert.equal(f.n,+n);assert.equal(f.last_maturity,last);
     compare(f.train_high_p90,+high);compare(f.coef[0],+b);compare(f.coef[1],+c);if(d)compare(f.coef[2],+d);
   }
 }
 console.log('Independent fit comparisons',comparisons,'max difference',max);assert(comparisons>3400);
});
test('Quarterly cutoff is exclusive, unrelated inputs isolate, no imputation',()=>{
 const prefix=seed.slice(0,seed.findIndex(r=>r[0]==='2026-10-01'));
 assert.deepEqual(m.fitQuarter(prefix,'2026-10-01'),asset.initial);
 const state={bits:[0,0,0,1,0,0,0],rv21:14,vix:20,spot:'OK',term:'OK'};
 const issued=patch=>m.score({...state,...patch},asset.initial).filter(x=>x.status==='ISSUED');
 assert.equal(issued({}).length,19);
 assert.equal(issued({rv21:null}).length,16);
 assert.equal(issued({bits:[0,0,0,0,0,0,null]}).length,17);
 assert.equal(issued({term:'CONFLICT'}).length,15);
 assert.equal(issued({vix:null,spot:'CONFLICT'}).length,6);
 assert.equal(issued({term:'CONFLICT'}).find(x=>x.name==='long_vix').value,issued({}).find(x=>x.name==='long_vix').value);
});
const migration=read('drizzle/0026_k3_research.sql');
function prepare(h){
 h.db.exec(migration);h.env.HQ_K3_JOB='fixture-k3';return h;
}
const tick=async(h,time,instance=release)=>{
 const now=new Date(time);
 Date.now=()=>+now;
 return deliver(h.env.HQ_K3_JOB,now,(path,o)=>instance.fetch(new Request(path,o),h.env,h.ctx));
};
function journal(h,event,day='2026-12-29'){
 return JSON.parse(h.db.prepare('SELECT body FROM k3_journal WHERE event=? AND day=?').get(event,day)?.body||'null');
}
const prevNow=Date.now,prevFetch=global.fetch;
const cleanup=(t,h)=>t.after(()=>{Date.now=prevNow;global.fetch=prevFetch;h.db.close()});
test('Production handler authorizes only its own job and arms without inventing a forecast',async t=>{
 const h=prepare(setup());cleanup(t,h);
 const req=()=>release.fetch(h.req('/api/research/k3',{}),h.env,h.ctx);
 assert.equal((await req()).status,403);
 h.env.HQ_K3_DISABLED='1';assert.equal((await req()).status,503);delete h.env.HQ_K3_DISABLED;
 const r=await tick(h,'2026-12-29T20:00Z');
 assert.equal(r.state,'ARMED');assert.equal(r.latest,null);assert.equal(r.allocation_authority_pct,0);
 assert.equal(journal(h,'PROTOCOL').protocol.review_utc,'2040-01-31T00:00:00Z');
 assert.equal(journal(h,'ISSUE'),null);
 for(const sql of ['UPDATE k3_journal SET body=body','DELETE FROM k3_journal','INSERT OR REPLACE INTO k3_journal SELECT * FROM k3_journal'])assert.throws(()=>h.db.exec(sql));
});
test('Outage, retry and missed exchange dates never backfill live values',async t=>{
 const h=prepare(setup());cleanup(t,h);
 await tick(h,'2026-12-30T02:45Z');
 const a=journal(h,'ISSUE');assert.equal(a.verified,false);
 assert(a.forecasts.every(f=>f.reason==='FINAL_VERIFICATION_MISSING_OR_DISPUTED'&&f.value===null));
 await tick(h,'2026-12-30T13:45Z');assert.deepEqual(a,journal(h,'ISSUE'));
 await tick(h,'2027-01-05T02:45Z');
 for(const day of ['2026-12-30','2026-12-31']){
   const x=journal(h,'ISSUE',day);
   assert.equal(x.reason,'MISSED_ISSUE_WINDOW');assert.equal(x.issued_at,null);
 }
 assert.equal(journal(h,'ISSUE','2027-01-01'),null);
 assert.equal(journal(h,'ISSUE','2027-01-04').first_action,null);
});
// Use the unchanged HQ signed-settlement fixture, then exercise the packaged
// Worker on a disposable, fully migrated database. No operational credentials.
async function settled(t,final=true){
 const source=read('tests/six-isolation.mjs');
 const setupCode=source.slice(source.indexOf('const at ='),source.indexOf('import release'));
 const {staged,first,second,day}=Function('api','ts','sessions','initial','setup','assert',
   setupCode+';return {staged,first,second,day}')(api,ts,sessions,initial,setup,assert);
 global.fetch=async()=>{throw Error('offline')};
 const h=prepare(await staged());cleanup(t,h);
 for(const [slot,at,name] of [[1,first,'eod_verification'],[2,second,'correction_verification']]){
   if(slot===2&&!final)break;
   const q=h.cache(slot);
   if(slot===2)h.db.prepare("UPDATE eod_checks SET payload=? WHERE slot=2 AND day=?").run(JSON.stringify({...q,yahoo_lineage:{provider:'Yahoo Finance',observed_at:q.checked_at,compared_at:q.checked_at,symbols:[]}}),day);
   if(slot===1)await h.load(at);
   const r=await api.runScheduled(h.env,at,h.ctx,()=>at,name);
   await Promise.allSettled(h.pending);
   assert.equal(r.receipt.status,'verified',JSON.stringify(r.receipt));
 }
 const {db}=h;
 const last=db.prepare('SELECT max(audit_id) id FROM audit465').get();
 const rec=JSON.parse(read('seed/intelligence-65.json')).rows.at(-1);
 const spot=Number(initial.inputs.vix.toFixed(2)),term=20.37;
 Object.assign(rec,{day,asOf:{spy:day,vix:day,vix3m:day},prints:{spy:100,vix:spot,vix3m:term},
   context67:{usd:true,gold:1},delays:[]});
 rec.inputs.vix_ratio=spot/term;rec.inputs.c06_cnt=5;rec.inputs.t10y3m=.5;
 db.prepare('INSERT OR REPLACE INTO intelligence_daily VALUES(?,?,?,?,?)').run(day,last.id,100,12,JSON.stringify(rec));
 db.prepare("INSERT OR REPLACE INTO curve633 VALUES(?,?,?)").run(day,second,JSON.stringify({
    vix_curve_radar:{status:'ok',stale:false,as_of_live:day,metrics:{vix_close:spot,vix3m_close:term}},
    sources:{vix3m_close:'Yahoo Finance'}}));
 const vendors=(a=spot,b=term)=>global.fetch=async url=>{
   assert.match(url,/cboe.com/);
   return new Response('DATE,CLOSE\n12/31/2026,'+(url.includes('VIX3M')?b:a)+'\n');
 };
 vendors();
 return {...h,vendors,day};
}
function production(db){
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('sqlite_sequence','k3_journal') ORDER BY name").all();
 const hash=createHash('sha256');
 for(const {name} of tables)hash.update(JSON.stringify([name,db.prepare('SELECT * FROM "'+name+'"').all()]));
 return hash.digest('hex');
}
const atIssue='2027-01-01T02:45Z';
test('No final receipt blocks all 19 estimates even if the initial ledger verifies',async t=>{
 const h=await settled(t,false),prior=production(h.db);
 assert((await api.verifyLedger(h.env.DB)).verified);
 const data=await tick(h,atIssue);
 assert.equal(data.latest.n,0);
 assert.equal(journal(h,'ISSUE',h.day).reason,'FINAL_VERIFICATION_MISSING_OR_DISPUTED');
 assert.equal(prior,production(h.db));
});
test('Valid final receipt, duplicate and restart, immutable recheck, no operating DB changes',async t=>{
 const h=await settled(t),prior=production(h.db);
 const receipt=await tick(h,atIssue),a=journal(h,'ISSUE',h.day);
 assert(receipt.latest.n===16,JSON.stringify([a.reason,a.input_state,a.forecasts.filter(x=>x.reason)]));
 assert.equal(a.first_action,'2027-01-04T14:30:00.000Z');
 assert.equal(a.forecasts.length,19);
 assert.equal(a.forecasts.find(x=>x.name==='rv_ols').reason,'SPY_WINDOW_GAP');
 assert.equal(JSON.stringify(receipt).includes('probability'),false);
 const restart=await import('../dist/server/index.js?isolated=1');
 assert.equal((await tick(h,atIssue,restart.default)).latest.digest,receipt.latest.digest);
 h.vendors(40);
 await tick(h,'2027-01-04T13:45Z',restart.default);
 assert.equal(journal(h,'CORRECTION',h.day).parent,receipt.latest.digest);
 assert.deepEqual(journal(h,'ISSUE',h.day),a);
 assert.equal(prior,production(h.db));
});
test('Timeout in independent prints leaves frequency controls and settlement intact',async t=>{
 const h=await settled(t),prior=production(h.db);
 let calls=0;
 global.fetch=async()=>{calls++;throw new DOMException('timeout','TimeoutError')};
 const r=await tick(h,atIssue);assert.equal(calls,2);
 assert.equal(r.latest.n,4);
 assert.equal(prior,production(h.db));
});
test('Database failure is local, retry safe and identity independent of settlement',async t=>{
 const h=await settled(t),prior=production(h.db);
 const db=h.env.DB;
 h.env.DB={prepare(sql){if(sql.startsWith('INSERT INTO k3_'))throw Error('offline');return db.prepare(sql)}};
 await assert.rejects(tick(h,atIssue),/503/);
 h.env.DB=db;
 assert.equal((await tick(h,atIssue)).state,'CAPTURED');
 assert.equal(prior,production(h.db));
});
test('Continuous verified tape, 19 independent issues, the next open and appended maturities through 63 sessions',async t=>{
 const h=prepare(setup());cleanup(t,h);
 const db=h.env.DB;
 // Inject only the read boundary for a 64-session uninterrupted market path.
 // The signed handler, calendar, models and SQLite journal are the release code.
 const path=idx.get('2026-12-29');
 const env={...h.env};
 const body=code.replace('  return {handle};','  return {handle,run,read};');
 const lib=Function('sessions','dates','indexByDay','stamp','enc','et','eodClock','path',body+
   `\nbridge=async()=>({day:'2026-12-28',spy:740});
   finalProof=async()=>({source:{}});inputs=async(db,day)=>({spy:indexByDay.get(day)-path===10?660:740,
      vix:18,spot:'OK',term:'OK',bits:[0,0,1,0,0,1,0],source:{day}});
   return k3Service;`)(sessions,dates,idx,stamp,new TextEncoder(),api.et,
     new Intl.DateTimeFormat("en-GB",{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}),path)(asset);
 let first;
 for(let j=0;j<=63;j++){
   const [day,,close]=sessions[path+j],now=close+21600;
   const state=await lib.run(db,()=>now);
   assert.equal(state,'CAPTURED');
   const x=await lib.read(db,day,'ISSUE');
   assert.equal(x.n_issued,19);
   assert.equal(x.first_action,stamp(sessions[path+j+1][1]));
   assert(x.issued_at<x.first_action);
   if(!j)first=x;
   if(j<21)assert.equal(journal(h,'OUTCOME_21'),null);
   if(j<63)assert.equal(journal(h,'OUTCOME_63'),null);
 }
 for(const h of [21,63]){
   const x=await lib.read(db,dates[path],'OUTCOME_'+h);
   assert.equal(x.parent,first.digest);assert.equal(x.status,'MATURE');assert.equal(x.result.event,1);
   assert.equal(x.due,dates[path+h]);
   if(h===21)assert(x.result.rv21>0);
 }
 assert.deepEqual(first,await lib.read(db,dates[path],'ISSUE'));
 assert.deepEqual(h.db.prepare("SELECT day FROM k3_journal WHERE event='FIT' ORDER BY day").all().map(x=>x.day),
   ['2026-10-01','2027-01-04','2027-04-01']);
});
test('No substitution for unverified or later session prints',async t=>{
 const h=await settled(t);
 const data=h.db.prepare("SELECT payload FROM eod_checks WHERE slot=2 AND day=?").get(h.day);
 const q=JSON.parse(data.payload);
 q.tiingoPrints.SPY.close+=2;
 h.db.prepare("UPDATE eod_checks SET payload=? WHERE slot=2 AND day=?").run(JSON.stringify(q),h.day);
 const prior=production(h.db);
 assert.equal((await tick(h,atIssue)).latest.n,0);
 assert.equal(prior,production(h.db));
});
