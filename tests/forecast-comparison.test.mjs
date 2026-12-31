import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sessions,setup} from './helpers.mjs';
import {stage} from './settled-fixture.mjs';
import {deliver} from '../scripts/severe-dispatch.mjs';
import worker from '../dist/server/index.js';
import {study,reproduce} from '../scripts/ew-compare.mjs';
const read=f=>readFileSync(f,'utf8'),src=read('dist/server/index.js');
const compile=()=>Function(src.split('export default {')[0].replace('return {trained,dispatch,report',
  'return {comparisonEW,seed,trained,dispatch,report')+';return {w:earlyWarning,ports:ewPorts,stamp}')();
const {w,ports,stamp}=compile();
const render=Function('const esc=String,ovIcon=()=>"";'+read('app/parts.js')+'\n'+read('app/early-warning.js')+';return earlyWarningView.render;')();
const calc=w.comparisonEW,origin='2026-12-31',start=sessions.findIndex(r=>r[0]===origin);
const day=n=>sessions[start+n][0],at=n=>sessions[start+n][2]+21400;
const model='ew_bench_lights_sma200_vix';
const metadata={day:origin,model:'candidate',revision:'R98',series:'raw',peak:100,high:day(-1),reset:'252',exposure:100,cutoff:stamp(at(0))};
const points=v=>v.map((p,j)=>({...metadata,target:study.key[j],p}));
const sha=s=>createHash('sha256').update(s).digest('hex');
const registered=Object.keys(study.protocol.models);

test('Horizon inequalities test the same origin at full precision and leave unrelated targets untouched',()=>{
  const x=points([null,.1,.3,.02,.4]),original=structuredClone(x);
  const a=study.review(Object.freeze(x));
  assert.deepEqual(a.violations,['17/126 < 20/126']);
  assert.equal(a.checked.length,2);
  assert.deepEqual(a.constrained,[null,.2,.2,.02,.4]);
  assert.deepEqual(x,original);
  assert.equal(study.review(points([.5,.5,.5,.01,.5])).count,0);
  assert.equal(study.review(points([.5,.5-Number.EPSILON,null,.99,null])).count,1);
  assert.equal(study.review(points(study.key.map(()=>null))).checked.length,0);
  assert.deepEqual(study.review(points([.3,.4,.24,.01,.1])).constrained,[.3,.4,.16999999999999998,.01,.16999999999999998]);
  for(const bad of [-1,NaN,1.01,Infinity,undefined,'0.4'])assert.throws(()=>study.review(points([.3,.3,bad,null,.4])),/PROBABILITY/);
  for(const k of Object.keys(metadata)){
    const mixed=structuredClone(x);mixed[2][k]='other';
    assert.throws(()=>study.review(mixed),/INCOMPARABLE/);
  }
});

test('Independent historical walk-forward fits on every matched cell, rank and spot VIX ablation',()=>{
  const result=reproduce(),grid=result['reference-results'].cells;
  const c=result.comparison.cells;
  assert.deepEqual(result['order-review'].violations,{candidate:7,benchmark:6});
  assert.equal(result['order-review'].constrainedViolations,0);
  assert.equal(result['order-review'].sample,22);
  assert.deepEqual([grid[0].tested,grid[0].positives,grid[0].groups],[16,3,15]);
  assert.deepEqual([grid[2].tested,grid[2].positives],[10,1]);
  assert.equal(grid.slice(5).reduce((n,r)=>n+r.tested,0),0);
  const digest=sha(JSON.stringify(grid));
  assert.equal(digest,'f1451d3589d9e696fd6b0cb4575e05d5de12cc624ea30ae17430aadc34477019');
  assert.equal(c[0].raw.groups,12);
  assert.equal(c[0].raw.support,'INSUFFICIENT_SUPPORT');
  assert.equal(c[0].raw.scores.without_spot.brier.toFixed(6),'0.245455');
  assert.equal(c[2].raw.scores.without_spot.brier.toFixed(6),'0.087333');
  assert.equal(c[2].raw.scores.benchmark.brier.toFixed(6),'0.086420');
  const change=c[0].raw.paired[0];
  assert.equal(change.control,'trend_distance');
  assert(change.numerator<0&&change.denominator>0);
  assert.equal(change.omit_one_group.length,12);
  assert.equal(change.grouped_draws,2000);
  assert.equal(c[0].ordered.tested,c[0].raw.tested);
  assert(c[0].raw.scores.candidate.rank_probability>0);
  assert.equal(c[0].raw.scores.candidate.signed_gap_pp.toFixed(2),'12.95');
});

function fixture(t){
  const h=setup();
  h.n=0;h.at=at(0);
  h.db.function('strftime',(format,now)=>stamp(h.at));
  for(const name of ['0027_severe','0028_sd2','0037_early_warning','0041_ew_trials'])h.db.exec(read('drizzle/'+name+'.sql'));
  h.env.HQ_SD_JOB='fixture-only';h.env.HQ_SD2_JOB='fixture-other';
  h.DB=h.env.DB;
  t.after(()=>h.db.close());
  return h;
}
const row=(h,n=0)=>h.db.prepare("SELECT * FROM hq_ew_trials WHERE event='OBSERVE' AND day=?").get(day(n));
const get=(h,n=h.n)=>calc.report(h.DB,start+n,h.env);
async function step(h,n,{share=100,distance=4,runner=w,delayed=false,stale=false,miss=false,price,skip=false}={}){
  h.at=at(n);h.n=n;
  if(skip)return;
  const w=runner,calc=w.comparisonEW;
  const reg=await calc.begin(h.DB,h.env),dd=day(n);
  const p=price??(n===0?95:n<6?94:n<20?89:n<32?81:101);
  h.path??=new Map();h.path.set(n,p);
  const series=Array.from({length:252},(_,j)=>{
    const r=n-251+j,q=h.path.get(r)??100;
    return [day(r),q,q];
  });
  const ready=stamp(h.at-30);
  const anchor=w.anchorEW(series,h.previous||{peak:100,high:day(-1),start:null});
  h.previous=anchor;
  const d={day:dd,spy:p,spot_vix:20,vix:{value:20,obs_date:dd,yahoo:20,cboe:20,received_at:ready},checked_at:ready,
    macro:{stale,dgs10:{obs_date:day(n-1)},threefytp10:{obs_date:day(n-6)},dgs10_received:ready,premium_received:ready},
    prices:miss?null:{spy:{source:'Tiingo EOD',received:delayed?stamp(h.at+60):ready,bars:series}},
    anchor:miss?null:anchor,fast:w.clusterEW(20,17,1)};
  const info={verified:true,core:{share,trend:'GREEN',credit:'GREEN',dist:distance,spread:.6}};
  const readyToIssue=!miss&&!stale&&anchor.trigger;
  const est=w.escalationEW(w.seed.training,share,[1,1,distance,20,anchor.depth,.6],readyToIssue,500,readyToIssue?await w.trained(share):null);
  const input=w.packet(model,d,info,null,false,est,false);
  const stored=await w.seal(h.DB,model,dd,()=>h.at,input);
  const result=await calc.collect(h.DB,reg,start+n,h.env);
  return {result,stored};
}

test('Bound signed capture registers before observation, read-only endpoint and named controls',async t=>{
  const h=fixture(t);
  const orig=global.fetch,time=Date.now;
  t.after(()=>{global.fetch=orig;Date.now=time;});
  for(const port of Object.values(ports))await port.register(h.DB,()=>h.at);
  const a=await stage(h,origin,{},{vix:20.37});
  await a.settle();
  const ledger=()=>h.db.prepare('SELECT row_sha256 FROM journal465 ORDER BY audit_id').all();
  const before=ledger();
  Date.now=()=>h.at*1000;
  for(const key of ['DGS10','THREEFYTP10']){
    const csv='observation_date,'+key+'\n'+sessions.slice(start-90,start).map(([d])=>d+',3').join('\n');
    h.db.prepare('INSERT INTO hq_observation_cache VALUES(?,?,?,?)').run(key,day(-1),stamp(h.at-20),csv);
  }
  const prices=sessions.slice(start-324,start+1).map(([d])=>[d,100,100]);
  h.db.prepare('INSERT INTO hq_feed_windows VALUES(?,?,?,?,?)').run('SPY',origin,stamp(h.at-20),'Tiingo EOD',JSON.stringify(prices));
  global.fetch=async url=>{
    if(String(url).includes('cboe.com'))return new Response('DATE,CLOSE\n12/31/2026,20.37\n');
    throw Error('No external requests');
  };
  const post=()=>deliver(h.env.HQ_SD_JOB,new Date(h.at*1000),(url,opts)=>worker.fetch(new Request(url,opts),h.env,h.ctx));
  const api=async()=>await (await worker.fetch(h.req('/api/research/early-warning'),h.env,h.ctx)).json();
  await post();
  const r=await api();
  assert.equal(r.comparison.status,'ABSTAINED');
  assert.equal(r.comparison.allocation_authority_pct,0);
  assert.equal(r.comparison.changes_the_share,false);
  assert.equal(r.comparison.alert_authority_pct,0);
  assert.equal(r.comparison.confidence_change,0);
  assert(r.comparison.registered_at<=r.comparison.observation.decision_time);
  const digest=r.comparison.observation.digest;
  await post();assert.equal((await api()).comparison.observation.digest,digest);
  assert.equal(h.db.prepare('SELECT count(*) n FROM hq_ew_trials').get().n,2);
  h.env.HQ_EW_FORECAST_DISABLED='1';
  assert.equal((await api()).comparison.status,'DISABLED');
  assert.deepEqual(ledger(),before);
  for(const stmt of ['UPDATE hq_ew_trials SET body=body','DELETE FROM hq_ew_trials','INSERT OR REPLACE INTO hq_ew_trials SELECT * FROM hq_ew_trials'])assert.throws(()=>h.db.exec(stmt));
});

test('All five controls mature together on a sealed, complete path. Future changes cannot change issue values',async t=>{
  const h=fixture(t);
  const {stored}=await step(h,0),initial=row(h),obs=JSON.parse(initial.body);
  assert.equal(initial.digest,sha(initial.body));
  assert.deepEqual(obs.forecasts.candidate,stored.input.estimates.map(x=>x.candidate_prob));
  assert.deepEqual(obs.forecasts.benchmark,stored.input.estimates.map(x=>x.benchmark_prob_lights_sma200_vix));
  assert.equal(obs.issued,true);
  assert.equal(obs.forecasts.smoothed_rate[0],(w.seed.training.filter(r=>r.share===100&&r.y[0]===1).length+.5)/23);
  const first=await get(h);
  assert.equal(first.evaluation.raw[0].pending,1);
  assert.equal(first.evaluation.raw[0].tested,0);
  const html=render({day:origin,comparison:first,telemetry:stored.data});
  assert(html.includes('Forecast comparison'));
  assert(html.includes('Trend distance'));
  for(let i=1;i<=252;i++){
    await step(h,i);
    if(i===125)assert.equal((await get(h)).evaluation.raw[0].pending,1);
    if(i===126)assert.equal((await get(h)).evaluation.raw[0].tested,1);
  }
  const report=await get(h);
  assert.deepEqual(initial,row(h));
  assert.equal(report.status,'ABSTAINED');
  assert.equal(report.observation.abstentions[0],'NO_TRIGGER');
  for(const group of [report.evaluation.raw,report.evaluation.constrained]){
    const primary=group[0];
    assert.deepEqual(group.map(r=>r.tested),[1,1,1,1,1,0,0,0,0,0]);
    assert.equal(primary.unique_events,1);
    assert.equal(primary.positives,1);
    assert.equal(primary.pending,0);
    for(const m of registered){
      const s=primary.scores[m];
      assert.equal(s.brier,(1-s.predicted)**2);
      assert.equal(s.logLoss,-Math.log(s.predicted));
      assert.equal(s.rank_probability,null);
    }
    assert.equal(primary.scores.candidate.mean_lead,5);
    assert.equal(primary.scores.candidate.round_trips,1);
    assert(primary.scores.candidate.missed_rebound>0&&primary.scores.candidate.cost>0);
    assert.equal(group[2].scores.candidate.hits,0);
  }
  const mature=JSON.parse(h.db.prepare("SELECT body FROM hq_ew_trials WHERE event='OUTCOME' AND horizon=126").get().body);
  assert.equal(mature.outcomes[0].raw_loss.candidate.brier,report.evaluation.raw[0].scores.candidate.brier);
  assert.equal(mature.outcomes[0].constrained_loss.candidate.brier,report.evaluation.constrained[0].scores.candidate.brier);
  const conflict=JSON.parse(initial.body);
  h.db.prepare("INSERT INTO hq_ew_check(model_id,day,version,status) VALUES(?,?,?,'FAILED')").run(model,origin,'hq-ew-v1.0.0');
  assert.equal((await get(h)).evaluation.raw[0].tested,0);
  assert(!(await get(h,0)).observation);
  assert.equal(conflict.share,100);
});

test('Coverage exclusions, unavailable paths and verification timing cannot manufacture outcomes',async t=>{
  for(const [options,reason] of [[{price:90},'DIRECT_JUMP_10'],[{price:98},'NO_TRIGGER'],[{miss:true},'NO_PRICE_ANCHOR'],
    [{delayed:true},'STALE_OR_DELAYED_INPUT'],[{stale:true},'STALE_OR_DELAYED_INPUT']]){
    const h=fixture(t);const x=await step(h,0,options);
    assert.equal(x.result.reasons[0],reason);
    assert.equal((await get(h)).observation.raw.continuous[0],null);
    if(options.price===90){
      assert.equal((await get(h)).evaluation.raw[0].direct_jumps,1);
      assert.equal((await step(h,1,{price:95})).result.reasons[0],'NO_TRIGGER');
    }
  }
  const h=fixture(t);
  for(let i=0;i<=63;i++)await step(h,i,{skip:i===42,share:50});
  const s=(await get(h)).evaluation.raw[8];
  assert.deepEqual([s.issued,s.tested,s.pending,s.missing_path],[1,0,1,1]);
  assert(!row(h,42));
  assert.equal(study.fit(w.seed.training.slice(0,4),100,0).reason,'TOO_FEW_MATURE');
  assert.equal(study.fit(w.seed.training.filter(r=>r.y[0]===0),100,0).reason,'ONE_CLASS');
});

test('Execution already at 10%, tied reset, separate controls and untrusted outcomes',async t=>{
  const h=fixture(t);
  h.env.HQ_EW_ORDER_DISABLED='1';
  for(let i=0;i<=63;i++)await step(h,i,{price:i===0?95:i===1?90:i===2?100:75});
  const report=await get(h);
  assert.equal(report.order_review,undefined);
  assert.equal(report.evaluation.constrained.length,0);
  const a=report.evaluation.raw[3];
  assert.equal(a.already_through_10,1);
  assert.equal(a.positives,0);
  assert.equal(a.scores.candidate.round_trips,0);
  h.db.exec('DROP TRIGGER ew_trials_update');
  h.db.exec("UPDATE hq_ew_trials SET body=body||' ' WHERE event='OUTCOME'");
  await assert.rejects(get(h),/TRIAL_HASH/);
});

test('An inconsistent original pair is flagged where shown and never silently replaced',async t=>{
  const h=fixture(t);
  const {stored}=await step(h,0,{distance:8});
  const report=await get(h),a=report.order_review.candidate;
  assert(a.violations.includes('20/252 < 20/126'));
  assert(a.raw[4]<a.raw[2]);
  assert.equal(a.constrained[4],a.constrained[2]);
  assert.deepEqual(a.raw,stored.input.estimates.map(r=>r.candidate_prob));
  const html=render({day:origin,comparison:report,telemetry:stored.data});
  assert.match(html,/ordering conflict/);
  assert(html.includes('original ·')&&html.includes('constrained'));
  const other=fixture(t);
  await step(other,0,{distance:8});
  await step(other,1,{price:69});
  await step(h,1,{price:104});
  assert.deepEqual(row(h),row(other));
  assert.equal((await get(h)).evaluation.raw[0].pending,1);
});

test('A fresh worker abstains on a thin same-exposure sample and honors a restart without registering old dates',async t=>{
  const h=fixture(t);
  // A second isolated compiled worker with a deliberately thin in-memory fixture.
  const thin=compile().w;
  thin.seed.training=thin.seed.training.filter(r=>r.share===100&&r.y[0]!=null).slice(-4);
  thin.seed.digest=sha(JSON.stringify(thin.seed.training));
  const {result}=await step(h,0,{runner:thin});
  assert.equal(result.status,'ABSTAINED');
  const report=await thin.comparisonEW.report(h.DB,start,h.env);
  assert.equal(report.observation.abstentions[0],'TOO_FEW_MATURE');
  for(const x of Object.values(report.observation.raw))assert(x.every(v=>v===null));
  await assert.rejects(calc.begin(h.DB,h.env),/TRIAL_REVISION/);
  const back=fixture(t);
  back.env.HQ_EW_FORECAST_DISABLED='1';
  assert.equal((await step(back,0)).result.status,'DISABLED');
  assert(!row(back));
  back.at+=12;
  delete back.env.HQ_EW_FORECAST_DISABLED;
  const reg=await calc.begin(back.DB,back.env);
  assert.equal((await calc.collect(back.DB,reg,start,back.env)).status,'BEFORE_REGISTRATION');
  assert(!row(back));
});

test("Unavailable companion storage is bounded and cannot continue a late registration",async()=>{
  let calls=0;
  const wait=Promise.withResolvers();
  const delayed={prepare(){calls++;return {first:()=>wait.promise}}};
  await assert.rejects(calc.begin(delayed,{}),/TRIAL_TIMEOUT/);
  wait.resolve({name:"hq_ew_trials"});
  await new Promise(done=>setImmediate(done));
  assert.equal(calls,1);
  assert.equal(await calc.begin(delayed,{HQ_EW_FORECAST_DISABLED:"1"}),null);
  assert.equal(calls,1);
});
