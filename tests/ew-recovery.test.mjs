import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sessions} from './helpers.mjs';
import {w,first,bench,day,stamp,harness,render,packet} from './ew-report-fixture.mjs';
const persisted=h=>JSON.stringify(['hq_ew','hq_ew_check'].map(k=>h.db.prepare('SELECT * FROM '+k).all()));
async function retry(h,id){
  const date=day(h.i),x=await packet(id,h.i,{trigger:true});
  // Real failed schema validation writes FAILED. The valid retry independently
  // stores the packet and its VERIFIED receipt at the same session key.
  const bad=structuredClone(x);
  if(id===bench)bad.estimates[0].candidate_prob=2;
  else bad.issue.forecasts[0].probability=2;
  await assert.rejects(w.seal(h.env.DB,id,date,h.clock,bad),/SCHEMA/);
  const a=await w.seal(h.env.DB,id,date,h.clock,x);
  const again=await w.seal(h.env.DB,id,date,h.clock,x);
  assert.equal(a.digest,again.digest);
}
for(const id of ['sd-2',bench])test('Retry conflict on '+id+' is redacted without hiding another verified study',async t=>{
  const h=harness(t),db=h.env.DB;
  const clean=id==='sd-2'?bench:'sd-1';
  await w.seal(db,clean,day(first),h.clock,await packet(clean,first,{trigger:true}));
  await retry(h,id);
  const stored=persisted(h);
  const response=await h.get();
  assert.equal(response.status,200);
  const x=await response.json();
  assert.equal(x.status,'PARTIAL');
  assert.equal(x.consecutive,0);
  assert.equal(x.records.length,1);
  assert.equal(x.records[0].model_id,clean);
  assert.equal(x.records[0].status,'FORECAST');
  assert.equal(x.coverage.latest.length,1);
  assert.equal(x.coverage.latest[0].model_id,clean);
  assert(x.coverage.latest[0].issued>0);
  assert.equal(x.coverage.history.some(r=>r.model_id===id),false);
  assert.deepEqual(x.issues,[{model_id:id,as_of_close_date:day(first),schema_version:x.schema_version,
    status:'RETRY_CONFLICT',public_probabilities:0}]);
  const text=render(x).textContent;
  assert.match(text,/Dec 31 · Conflicting receipts after retry\. Estimates withheld\./);
  assert.match(text,/Eligible close\d+ issued/);
  if(id===bench){
    assert.equal(x.telemetry,null);
    assert.equal(x.comparison,null);
    assert.match(text,/Escalation estimate withheld/);
    assert.doesNotMatch(JSON.stringify(x),/"candidate_prob"|"spot_vix"|"benchmark_prob_lights_sma200_vix"/);
  }else assert(x.telemetry.channel_1_escalation_prob.candidate_prob>0);
  assert.deepEqual(await h.read(),x);
  assert.equal(persisted(h),stored);
  assert.deepEqual(h.db.prepare('SELECT status FROM hq_ew_check WHERE model_id=? ORDER BY status').all(id)
    .map(r=>r.status),['FAILED','VERIFIED']);
  if(id==='sd-2'){
    await assert.rejects(w.studyCoverage.shadowPrice(db,first+1),/RETRY_CONFLICT/);
    assert.equal(await w.streak(db,first),0);
  }
  h.env.HQ_EW_CONFLICT_RECOVERY_DISABLED='1';
  assert.equal((await h.get()).status,503);
  delete h.env.HQ_EW_CONFLICT_RECOVERY_DISABLED;
  assert.deepEqual(await h.read(),x);
  assert.equal(persisted(h),stored);
});

test('Healthy seal, duplicate, late write, unverified receipt, corruption and database outage are distinct',async t=>{
  const h=harness(t),real=h.env.DB;
  const x=await packet('sd-2',first),date=day(first);
  const row=await w.seal(real,'sd-2',date,h.clock,x);
  assert.equal((await w.seal(real,'sd-2',date,h.clock,x)).digest,row.digest);
  const before=persisted(h),healthy=await h.read();
  assert.equal(healthy.consecutive,1);
  assert.equal(healthy.issues.length,0);
  // Intercept in-memory query results to leave all original records intact.
  for(const [kind,edit] of Object.entries({
    LATE_WRITE:r=>{if(r.persisted_at)r.persisted_at=stamp(sessions[first+1][1]);return r;},
    CORRUPT_RECORD:r=>{if(r.snapshot)r.snapshot+=' ';return r;},
    RECEIPT_MISMATCH:r=>{if(r.checked_at)r.digest='0'.repeat(64);return r;},
    MISSING_VERIFICATION:r=>r.checked_at?null:r,
    MISSING_RECORD:r=>r.snapshot?null:r,
    STORE_UNAVAILABLE:()=>{throw Error('private diagnostic');}
  })){
    h.env.DB={prepare(sql){
      if(kind==='STORE_UNAVAILABLE')throw Error('private diagnostic');
      const q=real.prepare(sql);
      return {bind(...v){q.bind(...v);return this;},first:()=>q.first(),all:()=>{
        const {results}=q.all();
        return {results:/SELECT \* FROM hq_ew WHERE|SELECT model_id,day,status,digest,checked_at/.test(sql)?
          results.map(edit).filter(Boolean):results};
      }};
    }};
    const response=await h.get(),body=await response.json();
    assert.equal(response.status,503,kind);assert.equal(body.status,'UNVERIFIED');
    assert.equal(body.fault,kind);
    assert.equal(body.telemetry,undefined);
    assert.doesNotMatch(JSON.stringify(body),/private diagnostic/);
  }
  h.env.DB=real;
  assert.deepEqual(await h.read(),healthy);
  assert.equal(persisted(h),before);
});

test('Failed insert alone is not a recovered retry. A good subsequent close retains the dated interruption',async t=>{
  const h=harness(t),db=h.env.DB,invalid=await packet('sd-2',first);
  invalid.issue.forecasts[0].probability=-1;
  await assert.rejects(w.seal(db,'sd-2',day(first),h.clock,invalid));
  assert.equal((await h.read()).fault,'WRITE_FAILED');
  h.i++;
  await w.seal(db,'sd-2',day(h.i),h.clock,await packet('sd-2',h.i));
  const x=await h.read();
  assert.equal(x.consecutive,1);
  assert.equal(x.issues[0].status,'WRITE_FAILED');
  assert.equal(x.issues[0].as_of_close_date,day(first));
  assert.equal(x.coverage.latest[0].as_of_close_date,day(h.i));
  assert.match(render(x).textContent,/Dec 31 · Write failed/);
});
