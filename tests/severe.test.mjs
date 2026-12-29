import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {api,ts,sessions,initial,setup} from './helpers.mjs';
import {severeAsset} from '../scripts/severe-seed.mjs';
import {deliver} from '../scripts/severe-dispatch.mjs';
import release from '../dist/server/index.js';
const read=p=>readFileSync(p,'utf8');
const {code,asset}=severeAsset(),seed=JSON.parse(read('evidence/severe/seed.json'));
const dates=sessions.map(r=>r[0]),idx=new Map(dates.map((x,i)=>[x,i])),start=idx.get(asset.protocol.first);
const stamp=t=>new Date(t*1000).toISOString(),enc=new TextEncoder();
const domain=['advance','point','label','vector','score','refit','track'];
const lib=Function('sessions','dates','indexByDay','stamp','enc','isME',code+';return {'+domain.join(',')+'}')(
  sessions,dates,idx,stamp,enc,d=>dates[idx.get(d)+1].slice(0,7)!==d.slice(0,7));
const hold={pct:100,day:'2026-11-30'};
const raw={bits:[1,1,0,0,0,0,0],sectors:2,ratio:1,trend:-2,credit:-1,attention:2,move:1};
const near=(v,e)=>assert(Math.abs(v-e)<2e-6,[v,e].join(' vs '));
function path(prices){
 let tape=Array.from({length:251},()=>({spy:80,adjusted:80})),prior=null;
 return prices.map((spy,i)=>{
   const p=lib.point(dates[start+i],spy,1,prior,tape);prior=p;tape.push(p);tape.shift();return p;
 });
}
test('252 closes, equal highs, aging, recovery and fresh-window losses stay distinct',()=>{
 const ps=path([100,92,84,...Array(62).fill(87)]),a=ps[1].anchors.raw;
 near(a.depth,8);near(a.remaining_loss_pct[15],100*(1-85/92));
 assert.equal(lib.label(ps.slice(1),63).y,1);
 assert(lib.label(ps.slice(1),63).rolling_depth_pct<10);
 assert.equal(lib.label(ps.slice(2).concat(path([99])),63).status,'PATH_GAP');
 const lag=path([100,...Array(252).fill(80).map((x,i)=>x-i*.01),90]);
 assert.equal(lag[252].anchors.raw.high,100);assert.equal(lag[253].anchors.raw.replaced.regained,false);
 const tied=path([100,99,100,80,...Array(123).fill(82)]);
 assert.equal(lib.label(tied,126).answers.raw.state,'COMPETING_RESET');
 assert.equal(tied[3].anchors.raw.first[20],tied[3].day);
 const bounce=path([100,85,95,...Array(63).fill(80)]);
 assert.equal(lib.label(bounce.slice(2),63).answers.raw.state,'ALREADY_BREACHED');
 const missing=path([100,null,...Array(62).fill(125)]);
 assert.equal(lib.label(missing,63).status,'PATH_GAP');assert.equal(missing[2].anchors.raw,null);
});
test('Independent fits for two cutoffs and two horizons, maturity and 63-row fallback',()=>{
 for(const [q,cut] of [['2026Q4','2026-10-01'],['2027Q1','2027-01-01']]){
   const n=seed.rows.filter(r=>r[0]<cut).length;
   const rows=seed.rows.map(([day,x,a,b],i)=>[day,x,i+126<n?a:null,i+63<n?b:null]);
   const f=lib.refit(rows,asset.models,asset.cells);
   for(const p of lib.score(asset,f,rows.at(-1)[1],asset.firstTape.at(-1).anchors.raw,null)){
     assert(!p.reason);near(p.probability,seed.fixtures[q][p.h][p.name]);
     assert.equal(f[p.h][p.name].n,asset.fits[q][p.h][p.name].n);
     if(p.name==='conditional'&&p.h===63)assert(p.pooled);
   }
 }
});
test('Path and repair families, threshold ties, order, velocity, partial feature failures',()=>{
 const a=path([100,90])[1].anchors.raw;
 const f=lib.vector(raw,a,{runs:[3,1]},{trend:3,credit:.5},hold);
 assert.equal(f.x[19],2);assert.equal(f.rapid,1);assert.equal(f.order,1);assert.equal(f.gradual,1);
 assert.deepEqual(f.x.slice(15,17),[-5,-1.5]);
 const g=lib.vector({...raw,ratio:null,bits:[0,0,0,null,0,0,0]},a,null,null,hold);
 assert.equal(g.rapid,null);assert.equal(g.recovery,1);assert.equal(g.confirmed,null);
 const list=lib.score(asset,asset.fits['2026Q4'],g.x,a,null);
 assert.equal(list.find(x=>x.name==='rapid').reason,'MISSING_rapid');
 assert(list.find(x=>x.name==='conditional').probability!=null);
 const clean=lib.vector({...raw,sectors:3,ratio:.9,bits:[0,0]},a,null,null,hold);
 assert.equal(clean.confirmed,1);
});
const origFetch=global.fetch,oldNow=Date.now;
function prepare(t,h=setup()){
 h.db.exec(read('drizzle/0027_severe.sql'));
 h.env.HQ_SD_JOB='test-only';
 t.after(()=>{global.fetch=origFetch;Date.now=oldNow;h.db.close()});
 return h;
}
function stored(h,event,day=asset.protocol.first){
 return JSON.parse(h.db.prepare('SELECT body FROM severe_journal WHERE event=? AND day=?').get(event,day)?.body??'null');
}
function fingerprint(db){
 const hash=createHash('sha256');
 for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name!='severe_journal' ORDER BY name").all())
   hash.update(JSON.stringify([name,db.prepare('SELECT * FROM "'+name+'"').all()]));
 return hash.digest('hex');
}
function tick(h,utc){
 const at=new Date(utc);Date.now=()=>+at;
 return deliver(h.env.HQ_SD_JOB,at,(url,o)=>release.fetch(new Request(url,o),h.env,h.ctx));
}
test('Signed route only, registered before origin, idempotent, disabled, immutable, missed days and no backfill',async t=>{
 const h=prepare(t),hash=fingerprint(h.db);
 assert.equal((await release.fetch(h.req('/api/research/severe',{}),h.env,h.ctx)).status,403);
 assert.equal((await tick(h,'2026-12-29T19:00Z')).state,'ARMED');
 assert.equal(stored(h,'ISSUE'),null);
 const r=await tick(h,'2026-12-30T02:55Z');
 assert.equal(r.latest.n,0);assert.equal(r.latest.abstentions,22);
 assert.equal(r.latest.reason,'FINAL_VERIFICATION_MISSING_OR_DISPUTED');
 assert(!JSON.stringify(r).includes('probability'));
 assert.deepEqual((await tick(h,'2026-12-30T13:55Z')).latest,r.latest);
 await tick(h,'2027-01-05T02:55Z');
 assert.equal(stored(h,'ISSUE','2026-12-31').reason,'MISSED_OPEN');
 assert.equal(stored(h,'ISSUE','2027-01-01'),null);
 for(const sql of ['DELETE FROM severe_journal','UPDATE severe_journal SET body=body','INSERT OR REPLACE INTO severe_journal SELECT * FROM severe_journal'])
   assert.throws(()=>h.db.exec(sql));
 h.env.HQ_SD_DISABLED='1';await assert.rejects(tick(h,'2027-01-05T13:55Z'),/503/);
 assert.equal(hash,fingerprint(h.db));
});
// Invoke the release's own unmodified settlement fixtures in isolated SQLite.
async function bookFixture(t,final){
 const src=read('tests/k3.test.mjs');
 const build=src.slice(src.indexOf('async function settled('),src.indexOf('function production('));
 const h=await Function('api','ts','sessions','initial','setup','assert','read','prepare','cleanup',
   build+';return settled;')(api,ts,sessions,initial,setup,assert,read,x=>x,()=>{})(t,final);
 return prepare(t,h);
}
test('Final settlement requires the actual month-end revision, including both linked seals',async t=>{
 const h=await bookFixture(t,true),before=fingerprint(h.db);
 await tick(h,'2027-01-01T02:55Z');
 const x=stored(h,'ISSUE',h.day);
 assert.equal(x.pending?.pct,50,JSON.stringify([x.reason,x.decision_in_force]));
 assert.equal(x.decision_in_force.pct,0);assert.equal(x.daily.projected_share_pct,50);
 assert.equal(x.pending.effective_at,'2027-01-04T21:00:00.000Z');
 assert(x.pending.source.base_revision>0);
 assert.equal(x.pending.source.base_revision+1,x.pending.source.revision);
 assert.equal(x.n,0);assert.equal(x.coverage.depth_63,'NO_CONTIGUOUS_ANCHOR');
 await tick(h,'2027-01-05T02:55Z');
 const active=stored(h,'ISSUE','2027-01-04').decision_in_force;
 assert.equal(active?.pct,50,JSON.stringify(active));
 assert.equal(active.source.base_seal,x.pending.source.base_seal);
 assert.equal(fingerprint(h.db),before);
});
// Run the release 72 recovery reproducer on all six first-read paths. The
// legacy discrepancy is reported separately. SD-1 must never inherit it.
const exposed=Function(read('dist/server/index.js').replace('return {handle};\n}\n\nreturn severeService','return {handle,official,proofAt,run,training};\n}\n\nreturn severeService')
  .split('export default {')[0]+';return severeStudy')();
test('A missed month-end cannot leak into SD-1 after a subsequent month-end, with or without an intervening read',async t=>{
 const cases=['2027-01-04T21:00Z','2027-01-29T20:59Z','2027-01-29T21:00Z','2027-01-29T21:50Z','2027-02-01T20:35Z','2027-02-01T20:35Z check'];
 for(const value of cases){
   const h=await bookFixture(t,false),when=ts(value.split(' ')[0]);
   if(value.includes('check'))await h.send('/api/operations',null,{},ts('2027-01-01T02:31Z'));
   const widget=await (await h.send('/api/widget',null,{},when)).json();
   const snap=await (await h.send('/api/regime-snapshot',null,{},when)).json();
   await Promise.allSettled(h.pending);
   const close=sessions.findLast(r=>r[2]<=when);
   const before=fingerprint(h.db);
   const result=await exposed.official(h.env.DB,close[0],when);
   assert.equal(result.pct,null);assert.match(result.reason,/HOLDING_/);
   assert.equal(result.day,h.day);
   assert.equal(fingerprint(h.db),before);
   console.log('Separate operational case',value,'widget',widget.share_in_force_pct,'screen',snap.decisions.base_me.share_in_force_pct,'research',result.reason);
 }
});
test('Disputed, missing, altered or wrong-vintage official evidence cannot supply a holding',async t=>{
 const h=await bookFixture(t,true),at=ts('2027-01-05T03:00Z');
 const active=()=>exposed.official(h.env.DB,'2027-01-04',at);
 const a=await active();assert.equal(a.pct,50);
 const q=JSON.parse(h.db.prepare('SELECT payload FROM eod_checks WHERE day=? AND slot=2').get(h.day).payload);
 const store=q=>h.db.prepare('UPDATE eod_checks SET payload=? WHERE day=? AND slot=2').run(JSON.stringify(q),h.day);
 for(const change of [q=>q.tiingoPrints.SPY.close=150,q=>q.yahooPrints.HYG.day='2026-12-30',q=>q.slot=1,q=>q.checks.pop()]){
   const x=structuredClone(q);change(x);store(x);assert.equal((await active()).pct,null);
 }
 store(q);assert.equal((await active()).pct,50);
 h.db.prepare('INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)').run(h.day,at,'{}');
 assert.equal((await active()).pct,null);
});
function synthetic(t,stall=false){
 const h=prepare(t);
 const clockFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
 let blocked=false;
 const fake=Function('sessions','dates','indexByDay','stamp','enc','isME','fillTime','eodClock','et','start','stall','block','raw',
 code.replace('return {handle};','return {handle,run,training};')+`
 bridge=async()=>({day:'2026-12-28',spy:800});
 adjustedPair=async()=>({ratio:1});
 proofAt=async(db,day)=>({proof:true,day});
 official=async()=>({day:'2026-11-30',pct:100,source:{base_seal:'fixture'}});
 observe=async(db,day)=>{if(stall)block();const j=indexByDay.get(day)-start;return {...raw,bits:[0,0,1,0,0,0,0],spy:j===70?633:j>70?720:j===0?800:750,source:{base_seal:'fixture'}}};
 return severeService`)(sessions,dates,idx,stamp,enc,d=>dates[idx.get(d)+1].slice(0,7)!==d.slice(0,7),
  api.fillTime,clockFmt,api.et,start,stall,()=>blocked=true,raw)(asset);
 const run=j=>fake.run(h.env.DB,()=>blocked?sessions[start+j+1][1]:sessions[start+j][2]+21500);
 return {h,run,fake};
}
test('Crossing the pre-open cutoff during evidence acquisition cannot issue a late forecast',async t=>{
 const {h,run}=synthetic(t,true);const r=await run(0);
 assert.equal(r.latest.n,0);assert.equal(r.latest.reason,'MISSED_OPEN');
 assert.equal(stored(h,'ISSUE').point.spy,null);
});
test('Full 126-session path, separate horizons, freeze and maturity clocks, fit embargo and persistence',async t=>{
 const {h,run,fake}=synthetic(t);const prior=fingerprint(h.db);
 const first=await run(0);assert(first.latest.n>0);assert(!JSON.stringify(first).includes('probability'));
 const x=stored(h,'ISSUE');assert.equal(x.next_open,stamp(sessions[start+1][1]));
 assert.equal(x.hypothetical_close,stamp(sessions[start+1][2]));
 for(let j=1;j<=126;j++){
   const r=await run(j);
   if(j===5)assert.equal(r.latest.n,22,JSON.stringify(r.latest));
   if(j<63)assert.equal(stored(h,'DUE63'),null);
   if(j<126)assert.equal(stored(h,'DUE126'),null);
 }
 assert.equal(stored(h,'DUE63').result.y,0);
 assert.equal(stored(h,'DUE126').result.y,1);
 assert.equal(stored(h,'DUE126').parent,first.latest.digest);
 assert.deepEqual(stored(h,'ISSUE'),x);
 assert.equal(fingerprint(h.db),prior);
 const at=sessions[start+126][2]+21500;
 for(const second of [at,at+1]){
  const rows=await fake.training(h.env.DB,dates[start+127],second);
  assert.equal(rows[seed.rows.length][2],second===at?null:1);
 }
});
test('A research write failure affects neither settlement nor a later clean retry',async t=>{
 const h=prepare(t),before=fingerprint(h.db),db=h.env.DB;
 h.env.DB={prepare(sql){if(sql.startsWith('INSERT INTO severe_'))throw Error('offline');return db.prepare(sql)}};
 await assert.rejects(tick(h,'2026-12-30T02:55Z'),/503/);
 h.env.DB=db;
 assert.equal((await tick(h,'2026-12-30T02:55Z')).state,'ABSTAINED');
 assert.equal(before,fingerprint(h.db));
});
test('Unknown durations can still establish two observed failures. Sensitivities never chain across an unpriced date',()=>{
 const a=path([100])[0].anchors.raw;
 const f=lib.vector(raw,a,null,null,hold);
 assert.equal(f.gradual,null);
 const g=lib.vector(raw,a,f,null,hold);assert.equal(g.gradual,1);assert.equal(g.order,null);
 let p={spy:100,adjusted:100,anchors:{raw:a,adjusted:a,full:a}};
 const tape=Array(251).fill(p);
 for(let j=0;j<=251;j++){
   p=lib.point(dates[start+j],100,j?1:null,p,tape);
   assert(p.anchors.raw);assert.equal(!!p.anchors.adjusted,j===251);
   tape.push(p);tape.shift();
 }
});
test('63-day suppression preserves unresolved stress, distinguishes a new shock, and never grants a second recovery step',()=>{
 const p=path([100,96])[1],holding={pct:50,day:'2026-12-31'},i=idx.get('2027-01-04');
 let prev;
 const at=(n,rapid)=>{
   const tracks=lib.track(dates[i+n],p,{rapid,gradual:0,recovery:1,confirmed:0},raw,holding,prev,true);
   prev={tracks};return tracks;
 };
 const t0=at(0,0),t1=at(1,1);
 assert.equal(t0.step.recovery,dates[i]);assert.equal(t1.warning.rapid.first,dates[i+1]);
 for(let n=2;n<=65;n++)assert.equal(at(n,1).warning.rapid.last63,dates[i+1]);
 at(66,0);const again=at(67,1);
 assert.equal(again.warning.rapid.last63,dates[i+67]);
 assert.equal(again.warning.rapid.last126,dates[i+1]);
 assert.equal(again.step.recovery,dates[i]);assert.equal(again.step.confirmed,null);
});
