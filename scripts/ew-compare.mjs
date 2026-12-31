// Usage: node scripts/ew-compare.mjs <new output directory>
// Offline audit only. No production records, network or forecast refitting.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {makeEWStudy} from '../worker/ew/statistics.mjs';
import {overlapWindow7} from '../worker/independence.mjs';

const pins={
  'worker/ew/models.mjs':'719baa2a1f56c3da6e7ca02f00f80ce0c7d2dec01464ff06589ef28561555c2e',
  'evidence/six/prices.csv':'7b5f8a08d154b90ba32b24cf4a90848e0acfdd3b6c32f55bae38fa194fc857c0',
  'seed/intelligence-65.json':'64c337b62db74319a2f667986dd87358aa7ad4aa607d21f0e9f7c85539cb8dd4',
  'seed/stress_daily_v465.json':'f3ff7b714e99bc3306ee34aea0e755e50137adafeba22b5827187e8738f5b3ec'
};
function read(f){
  const s=readFileSync(f);
  assert.equal(createHash('sha256').update(s).digest('hex'),pins[f],f);
  return s.toString('utf8');
}
const source=read('worker/ew/models.mjs')+'\nexport {train,scoreEW,hitEW,horizonBlocks};';
const ew=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
export const study=makeEWStudy(ew);
const {protocol}=study;
const names=Object.keys(protocol.columns);
const obs=(keys,fn)=>Object.fromEntries(keys.map(name=>[name,fn(name)]));

export function reproduce(){
  const tape=read('evidence/six/prices.csv').trim().split(/\r?\n/).slice(1).map(line=>{
    const [day,price,adjusted,vix]=line.split(',');
    return [day,+price,+vix,+adjusted];
  });
  const book=JSON.parse(read('seed/stress_daily_v465.json'));
  const rows=JSON.parse(read('seed/intelligence-65.json')).rows;
  assert.deepEqual(rows.map(r=>r.day),book.dates);
  assert.deepEqual(tape.slice(-rows.length).map(r=>r[0]),book.dates);
  const cohort=ew.cohortEW(tape,rows,book.base);
  assert.equal(cohort.length,28);
  assert.equal(cohort.flatMap(r=>r.y).filter(y=>y!==null).length,134);
  const route=tape.map(([day,price,,adj],i)=>({i,day,price,gross:i?adj/tape[i-1][3]:1,
    reset:i>=251&&tape.slice(i-251,i).every(r=>r[1]<=price)}));
  const origins=cohort.map(r=>{
    const cut=book.dates.indexOf(r.day)+1;
    const prefix=ew.cohortEW(tape.slice(0,r.i+1),rows.slice(0,cut),book.base.slice(0,cut));
    assert.deepEqual(prefix.at(-1),{...r,y:r.y.map(()=>null)});
    const anchor=route.slice(0,r.i).findLast(x=>x.reset);
    const meta={day:r.day,peak:anchor.price,high:anchor.day,exposure:r.share,cutoff:r.day};
    // Fit before attaching the evaluation outcomes. A label completing
    // on this same close is deliberately excluded.
    const forecasts=ew.horizonsEW.map(([,h],k)=>{
      const pool=prefix.filter(x=>x.i+h<r.i&&x.share===r.share);
      const fit=study.fit(pool,r.share,k,true);
      assert.equal(fit.n,pool.length);
      return {fit,p:fit.reason?null:study.predict(fit,r.inputs),last_mature:pool.length?tape[pool.at(-1).i+h][0]:null};
    });
    const order=study.inspect(meta,obs(names,m=>forecasts.map(f=>f.p?.[m]??null)));
    return {...r,meta,order,forecasts};
  });
  function cell(share,[loss,horizon],k){
    const sample=origins.filter(r=>r.share===share);
    const mature=sample.filter(r=>r.y[k]!==null);
    const examples=[],skipped=[],matched=[];
    for(const r of sample){
      const {fit,p,last_mature}=r.forecasts[k],{n,hits}=fit;
      const outcome=study.outcome({...r,peak:r.meta.peak},route.slice(r.i+1,r.i+1+horizon),k);
      assert.equal(outcome?.y??null,r.y[k]);
      const reason=fit.reason||(!outcome?'OUTCOME_PENDING':null);
      if(reason){skipped.push({day:r.day,reason,n,hits});continue;}
      const day=r.day;
      assert(last_mature<day);
      examples.push({day,n,hits,last_mature,y:outcome.y,p:obs(names,m=>p[m])});
      matched.push({i:r.i,day,share,...outcome,p,constrained:obs(names,m=>r.order[m].constrained[k])});
    }
    const raw=study.evaluate(matched,k,true,2000);
    const ordered=study.evaluate(matched.map(r=>({...r,p:r.constrained})),k,false,2000);
    const scores=obs(names,m=>{
      const s=raw.scores[m];return s?{brier:s.brier,logLoss:s.logLoss}:null;
    });
    const base={share,loss,horizon,target:protocol.targets[k],mature:mature.length,
      groups:ew.horizonBlocks(mature,horizon).length,tested:raw.tested,positives:raw.positives,scores,examples,skipped};
    return {base,detail:{share,loss,horizon,eligible:sample.length,mature:mature.length,raw,ordered,matched}};
  }
  const cells=[100,50].flatMap(s=>ew.horizonsEW.map((pair,k)=>cell(s,pair,k)));
  const pri=cells[0];
  assert.deepEqual(pri.base.examples,cells[1].base.examples);
  assert.deepEqual([pri.base.tested,pri.base.positives,pri.detail.raw.groups],[16,3,12]);
  assert.deepEqual(cells.slice(5).map(c=>c.base.tested),[0,0,0,0,0]);
  const fixed=ew.compileFitsEW(cohort,100);
  const samples=origins.filter(r=>r.share===100&&r.y[0]!==null);
  const inSample=samples.map(r=>{
    const f=ew.escalationEW(cohort,100,r.inputs,true,500,fixed);
    const x={candidate:f.map(t=>t.candidate_prob),benchmark:f.map(t=>t.benchmark_prob_lights_sma200_vix)};
    const preserved=structuredClone(x);
    const review=study.inspect(r.meta,x);
    assert.deepEqual(x,preserved);
    for(const [m,v] of Object.entries(review)){
      assert.deepEqual(v.raw,preserved[m]);
      assert.equal(study.inspect(r.meta,{[m]:v.constrained})[m].count,0);
    }
    return {day:r.day,review};
  });
  const violations=obs(['candidate','benchmark'],m=>inSample.filter(r=>r.review[m].violations.includes('20/252 < 20/126')).length);
  assert.deepEqual(violations,{candidate:7,benchmark:6});
  const overlap=points=>obs(['candidate','continuous'],m=>{
    const c=protocol.columns[m];
    const o=overlapWindow7(points.map(r=>c.map(i=>r.inputs[i])),c.map(i=>protocol.features[i]));
    return {n:o.n,effective:o.effective,largest:o.largest[0]??null};
  });
  const usage='Revised historical evidence. No live scores, permission to trade, model selection or directional inference.';
  return {
    'reference-results':{scope:usage,source_commit:'5b84c70ee4ab10ec08b115fcc65427be0952577c',through:tape.at(-1)[0],
      method:'Expanding walk-forward, same exposure and target, complete horizons strictly before issue, both classes and at least five prior observations.',
      inputs:protocol.features,columns:protocol.columns,smoothed_rate:protocol.prior,cells:cells.map(c=>c.base)},
    'order-review':{scope:'Consistency only. In-sample fixed fit.',sample:inSample.length,violations,constrainedViolations:0,inSample},
    'comparison':{scope:usage,pins,protocol,origins:cohort.length,mature_labels:134,
      evaluation:'Offline refits only. The forward protocol keeps coefficients frozen. Long and short windows describe different events.',
      overlap:'Trend distance and the VIX gap overlap in stressed markets in levels and daily changes. The separate spot VIX ablation holds the other benchmark inputs fixed.',
      shared_information:'Binary trend and credit flags transform the same underlying continuous signals. Compare their incremental forecast error, not their count.',
      inputsAllMature:overlap(samples),inputsScored:overlap(samples.filter(r=>pri.base.examples.some(e=>e.day===r.day))),
      cells:cells.map(c=>c.detail)}
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  assert(process.argv[2],'Specify an empty output directory');
  const out=resolve(process.argv[2]),data=reproduce();
  mkdirSync(out,{recursive:true});
  for(const [name,x] of Object.entries(data))writeFileSync(resolve(out,name+'.json'),JSON.stringify(x,null,2)+'\n',{flag:'wx'});
  const a=data.comparison.cells[0].raw;
  console.log(JSON.stringify({origins:data.comparison.origins,mature_labels:data.comparison.mature_labels,
    horizon_conflicts:data['order-review'].violations,primary_n:a.tested,events:a.positives,
    brier:obs(Object.keys(a.scores),m=>a.scores[m].brier)}));
}
