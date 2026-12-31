import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sessions,setup} from './helpers.mjs';
import {stage} from './settled-fixture.mjs';
import {deliver} from '../scripts/severe-dispatch.mjs';
import worker from '../dist/server/index.js';
const read=f=>readFileSync(f,'utf8'),src=read('dist/server/index.js');
const {w,ports,seed,dbClock}=Function(src.split('export default {')[0].replace('return {trained,dispatch,report','return {seed,trained,dispatch,report')+
 ';return {w:earlyWarning,ports:ewPorts,seed:earlyWarning.seed,dbClock:stamp}')();
const sha=s=>createHash('sha256').update(s).digest('hex');
const origin='2026-12-31',start=sessions.findIndex(r=>r[0]===origin),at=i=>sessions[i][2]+21400;
const load=(t,day=origin)=>{
 const h=setup(),db=h.db;
 for(const schema of ['0027_severe','0028_sd2','0037_early_warning'])db.exec(read('drizzle/'+schema+'.sql'));
 h.env.HQ_SD_JOB='qa-only';h.env.HQ_SD2_JOB='separate-test';h.at=at(start);
 db.function('strftime',(fmt,now)=>dbClock(h.at));
 t.after(()=>db.close());
 return h;
};
const matrix=(n,p)=>Array.from({length:n},(_,i)=>['d'+i,p]);
test('Historical spot benchmark, cohort segregation, ties, one event, skipped post-10 and all five targets',()=>{
 const x=JSON.parse(read('seed/history_daily_v465.json'));
 assert.equal(+x.vix[x.days.indexOf('2026-02-06')].toFixed(2),20.37);
 const rows=matrix(252,100);
 assert(w.anchorEW([...rows,['a',95]]).trigger);
 assert(!w.anchorEW([...rows,['a',95],['b',96],['c',94]]).trigger);
 assert(w.anchorEW([...rows,['a',95],['b',100],['c',95]]).trigger);
 assert(!w.anchorEW([...rows,['a',90]]).trigger);
 const z=w.escalationEW(seed.training,100,[1,1,4,20,5,.6],true,50);
 assert.deepEqual(z.map(a=>a.target.match(/DD_(\d+)PCT_(\d+)S/).slice(1).join('/')),['18/126','17/126','20/126','15/63','20/252']);
 assert.equal(z[0].n_mature,22);
 const y=w.escalationEW(seed.training,100,[1,1,4,70,5,.6],true,50);
 assert.deepEqual(z.map(r=>r.candidate_prob),y.map(r=>r.candidate_prob));
 assert.notEqual(z[0].benchmark_prob_lights_sma200_vix,y[0].benchmark_prob_lights_sma200_vix);
 for(const r of z)if(r.n_effective_positive_episodes<5||r.ci_95[1]-r.ci_95[0]>.35)assert.equal(r.confidence_tier,'LOW_POWER_EXPLORATORY');
 const half=w.escalationEW(seed.training,50,[1,1,4,20,5,.6],true,50);
 assert.equal(half[0].confidence_tier,'LOW_POWER_EXPLORATORY');assert.equal(half[0].n_effective_positive_episodes,1);
 assert(w.escalationEW(seed.training,0,[1,1,4,20,5,.6],true).every(r=>r.candidate_prob===null));
});
test('Treasury holidays, missing non-holidays, no future publication and seven-day minimum',()=>{
 for(const [day,d] of [['2010-10-11','2010-10-08'],['2016-11-11','2016-11-10']]){
   const p=w.bond(day,new Map([[d,3]]));
   assert(p.holiday_carry);assert.equal(p.source_obs_date,d);assert(p.stale_days<=3);
 }
 assert.equal(w.bond('2010-10-11',new Map([['2010-10-07',2]])),null);
 assert.equal(w.bond('2016-11-15',new Map([['2016-11-10',2]])),null);
 const row=(obs_date,first_published_ts=null)=>({obs_date,first_published_ts,value:1});
 assert.equal(w.premium([row('2026-12-24')],origin,at(start)),null);
 assert.equal(w.premium([row('2026-12-23')],origin,at(start)).lag_business_days,5);
 assert.equal(w.premium([row('2026-12-24',dbClock(at(start)+1))],origin,at(start)),null);
 assert.equal(w.premium([row('2026-12-24',dbClock(at(start)))],origin,at(start)).basis,'vintage');
});
test('63 returns, no compaction, one shock cluster',()=>{
 const a=Array.from({length:64},(_,i)=>100+Math.sin(i));
 assert.equal(w.hedge(a,a),1);assert.equal(w.hedge(a.slice(1),a),null);
 assert.equal(w.clusterEW(20,22,null).percentile,null);
 assert(Number.isFinite(w.clusterEW(20,22,1).percentile));
});
function packet(i,shadow=true){
 const day=sessions[i][0];
 const d={day,spot_vix:20,vix:{value:20,obs_date:day,cboe:20,yahoo:20},macro:{stale:false,dgs10:{value:4,obs_date:day},threefytp10:{value:.5,obs_date:day}},
  fast:w.clusterEW(20,17,1),prices:{corr:.15},anchor:{peak:100,start:null,trigger:false}};
 const issue={reason:null,n:22,forecasts:Array.from({length:22},()=>({probability:.1,reason:null}))};
 return w.packet('sd-2',d,{verified:true,core:{share:50,credit:'GREEN',trend:'RED',dist:-2,spread:.1}},issue,shadow,w.escalationEW(seed.training,50,null,false),false);
}
test('Database receipts, 10 consecutive clean sessions, idempotence, no overwrite, corruption and expired clocks',async t=>{
 const h=load(t),db=h.env.DB;
 for(let j=0;j<11;j++){
   const i=start+j,day=sessions[i][0];h.at=at(i);
   const shadow=(await w.streak(db,i-1))<10;
   assert.equal(shadow,j<10);
   const a=await w.seal(db,'sd-2',day,()=>h.at,packet(i,shadow));
   assert.equal(a.data.record_meta.status,j<10?'ABSTENTION':'FORECAST');
   assert.equal(a.data.context_state.stocks_bonds_corr_63d.cushion_regime,'REDUCED');
   assert.equal((await w.seal(db,'sd-2',day,()=>h.at+1,null)).digest,a.digest);
 }
 assert.equal(h.db.prepare('SELECT count(*) n FROM hq_ew').get().n,11);
 for(const sql of ['UPDATE hq_ew SET body=body','DELETE FROM hq_ew','INSERT OR REPLACE INTO hq_ew SELECT * FROM hq_ew','DELETE FROM hq_ew_check'])assert.throws(()=>h.db.exec(sql));
 const row=h.db.prepare('SELECT * FROM hq_ew LIMIT 1').get();
 await assert.rejects(w.decode({...row,snapshot:row.snapshot+' '}),/INPUT_HASH/);
 await assert.rejects(w.decode({...row,body:row.body+' '}),/RECORD_HASH/);
 const i=start+11,day=sessions[i][0];h.at=at(i);
 const bad=packet(i);bad.issue.forecasts[0].probability=1.3;
 await assert.rejects(w.seal(db,'sd-2',day,()=>h.at,bad),/SCHEMA/);
 await w.seal(db,'sd-2',day,()=>h.at,packet(i));
 assert.equal(await w.streak(db,i),0);
 h.at=sessions[i+2][1];
 await assert.rejects(w.seal(db,'sd-2',sessions[i+1][0],()=>at(i+1),packet(i+1)));
 assert.equal(await w.streak(db,i+1),0);
});
test('Signed post-close path with verified original settlement, matched spot VIX, immutable gaps and separate kill switch',async t=>{
 const h=load(t);
 const orig=global.fetch,time=Date.now;
 t.after(()=>{global.fetch=orig;Date.now=time;});
 const clock=()=>h.at;
 for(const p of Object.values(ports))await p.register(h.env.DB,clock);
 const a=await stage(h,origin,{},{vix:20.37});
 await a.settle();
 const before=h.db.prepare('SELECT row_sha256 FROM journal465 ORDER BY audit_id').all();
 Date.now=()=>h.at*1000;
 for(const series of ['DGS10','THREEFYTP10']){
   const csv='observation_date,'+series+'\n'+sessions.slice(start-90,start).map(([d])=>d+',3').join('\n');
   h.db.prepare('INSERT INTO hq_observation_cache VALUES(?,?,?,?)').run(series,sessions[start-1][0],dbClock(h.at-20),csv);
 }
 const prices=sessions.slice(start-324,start+1).map(([d])=>[d,100,100]);
 h.db.prepare('INSERT INTO hq_feed_windows VALUES(?,?,?,?,?)').run('SPY',origin,dbClock(h.at-20),'Tiingo EOD',JSON.stringify(prices));
 global.fetch=async url=>{
   if(String(url).includes('cboe.com'))return new Response('DATE,CLOSE\n12/31/2026,20.37\n');
   throw Error('No external requests');
 };
 const post=()=>deliver(h.env.HQ_SD_JOB,new Date(h.at*1000),(url,opts)=>worker.fetch(new Request(url,opts),h.env,h.ctx));
 const r=await post();
 assert.equal(r.latest.day,origin);assert.equal(r.latest.verified,true);
 const get=async()=>await (await worker.fetch(h.req('/api/research/early-warning'),h.env,h.ctx)).json();
 const report=await get();
 assert.equal(report.status,'RECORDED');assert.equal(report.records.length,3);
 const row=h.db.prepare("SELECT * FROM hq_ew WHERE model_id='sd-1'").get(),p=JSON.parse(row.snapshot);
 assert.equal(p.verified,true,p.detail);assert.equal(p.issue.reason,null);
 assert.equal(p.issue.forecasts.length,22);assert.equal(p.data.spot_vix,20.37);assert.equal(p.data.macro.stale,false);
 assert.equal(report.records[1].abstention_reason,'SD2_DISABLED');
 assert.equal(report.consecutive,1);
 assert.equal(report.telemetry.record_meta.next_executable_close,'2027-01-04');
 assert.equal(report.telemetry.record_meta.input_snapshot_sha256,sha(h.db.prepare("SELECT snapshot FROM hq_ew WHERE model_id LIKE 'ew_%'").get().snapshot));
 assert.equal(report.telemetry.allocation_authority_pct,0);
 assert.equal(h.db.prepare("SELECT count(*) n FROM sd2_journal WHERE event='ISSUE'").get().n,0);
 assert.equal(h.db.prepare("SELECT count(*) n FROM severe_journal WHERE event='ISSUE' AND day<?").get(origin).n,0);
 assert.equal((await post()).latest.digest,r.latest.digest);
 h.at=at(start+2);global.fetch=async()=>{throw Error('no VIX')};
 await post();
 const bad=await get();
 assert.equal(bad.consecutive,0);
 assert(bad.records.every(m=>m.status==='ABSTENTION'&&!m.verification_passed));
 assert(bad.gaps.some(r=>r.as_of_close_date==='2027-01-04'&&r.status==='GAP_PRESERVED'));
 assert.deepEqual(h.db.prepare('SELECT row_sha256 FROM journal465 ORDER BY audit_id').all(),before);
 h.env.HQ_SD_DISABLED='1';await assert.rejects(post(),/503/);
});
test('Frozen block coefficients match a direct 500-draw refit without online model training',async()=>{
 const x=[1,0,4.3,26,5.7,-.4];
 const frozen=w.escalationEW(seed.training,100,x,true,500,await w.trained(100));
 assert.deepEqual(frozen,w.escalationEW(seed.training,100,x,true,500));
 assert.equal(ports['sd-1'].asset.revisions.code,'569f2df6ab88a8e741223c71eace2fc8f3a7edfab5eb4e8b8312419eca1dab7b');
 assert.equal(ports['sd-2'].asset.revisions.code,'d1078f962cc56d7e51d26f671667a3cdab4d9aacc2ab04660ee1f1d79e2cb8a6');
});

test('Daily carry cannot spend a new crossing on a price before the high',()=>{
  const series=Array.from({length:251},(_,i)=>['d'+String(i).padStart(3,'0'),80]);
  let prev=w.anchorEW([...series,['d251',100]]);
  series.push(['d251',100]);
  for(const [price,trigger] of [[95,true],[96,false],[94,false],[100,false],[90,false],[95,false],[101,false],[95,true]]){
    const day='d'+series.length;
    series.push([day,price]);
    prev=w.anchorEW(series.slice(-252),prev);
    assert.equal(prev.trigger,trigger,day);
    assert.deepEqual(prev,w.anchorEW(series));
    if(prev.start)assert(prev.high<prev.start&&prev.start<=day);
  }
  const bad={...prev,start:'d001'};
  assert.equal(w.anchorEW(series.slice(-252),bad).peak,null);
  assert.equal(w.anchorEW(series.slice(-251),prev).peak,null);
  const invalid=series.slice(-251).concat([['d260',99]]);
  invalid[30]=[invalid[30][0],null];
  assert.equal(w.anchorEW(invalid,prev).peak,null);
});

test('Daily carry and fixed cohort select identical first crossing dates',()=>{
  const bars=read('evidence/six/prices.csv').trim().split(/\r?\n/).slice(1)
    .map(line=>{const [day,spy]=line.split(',');return [day,+spy];});
  const first=JSON.parse(read('seed/intelligence-65.json')).rows[0].day;
  const observed=[];
  let a=null;
  for(let i=324;i<bars.length;i++){
    a=w.anchorEW(bars.slice(i-(a?.peak?251:324),i+1),a);
    const day=bars[i][0];
    if(day<first)continue;
    if(a.start)assert(a.high<a.start&&a.start<=day,day);
    if(a.trigger)observed.push(day);
  }
  assert.equal(observed.length,28);
  assert.deepEqual(observed,seed.training.map(row=>row.day));
});
