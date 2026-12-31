import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stage} from './settled-fixture.mjs';
import {sessions} from './helpers.mjs';
import worker from '../dist/server/index.js';
import {deliver} from '../scripts/severe-dispatch.mjs';
import {w,ports,first,bench,day,stamp,harness,render,packet,facts} from './ew-report-fixture.mjs';

test('R101 dated receipt and anchor controls show 1/10 verified alongside 0/22 usable in the signed path',async t=>{
  const h=harness(t),{db,env,ctx,clock}=h;
  for(const p of Object.values(ports))await p.register(env.DB,clock);
  const a=await stage(h,day(first),{},{vix:20.37});
  await a.settle();
  for(const series of ['DGS10','THREEFYTP10']){
    const csv='observation_date,'+series+'\n'+sessions.slice(first-90,first).map(([d])=>d+',3').join('\n');
    db.prepare('INSERT INTO hq_observation_cache VALUES(?,?,?,?)').run(series,day(first-1),stamp(clock()-20),csv);
  }
  const prices=sessions.slice(first-324,first+1).map(([d])=>[d,100,100]);
  db.prepare('INSERT INTO hq_feed_windows VALUES(?,?,?,?,?)').run('SPY',day(first),stamp(clock()-20),'Tiingo EOD',JSON.stringify(prices));
  t.mock.method(globalThis,'fetch',async url=>{
    if(String(url).includes('cboe.com'))return new Response('DATE,CLOSE\n12/31/2026,20.37\n');
    throw Error('Offline');
  });
  const post=()=>deliver(env.HQ_SD_JOB,new Date(clock()*1000),(url,opts)=>worker.fetch(new Request(url,opts),env,ctx));
  const receipt=await post(),again=await post();
  assert.equal(receipt.latest.digest,again.latest.digest);
  const r=await h.read();
  assert.equal(r.consecutive,1);
  assert.equal(r.coverage.latest.length,3);
  const s=r.coverage.latest.find(x=>x.model_id==='sd-2');
  for(const key of ['matched_vix','macro_coverage','durable_receipt','readback','governing_close_proof','holding_proof','price_available'])assert.equal(s[key],true,key);
  assert.equal(s.usable_anchor,false);assert.equal(s.eligible,null);
  assert.equal(s.reason,'NO_CONTIGUOUS_ANCHOR');assert.equal(s.abstention_reason,'SD2_DISABLED');
  assert.deepEqual(s.reason_counts,{NO_CONTIGUOUS_ANCHOR:22});
  assert.deepEqual([s.usable,s.possible,s.issued],[0,22,0]);
  assert.equal(r.coverage.totals[1].observations,1);
  const page=render(r);
  assert.match(page.textContent,/Verification progress1 \/ 10/);
  assert.match(page.querySelector('[data-fold="ew-proof-1"] summary').textContent,/Second study0 of 22 usableMissing price anchorShadow only/);
  assert.match(page.textContent,/EligibleUnknown/);
  env.HQ_EW_COUNTS_DISABLED='1';
  const disabled=await h.read();
  assert.equal(disabled.coverage,null);assert.deepEqual(disabled.records,r.records);
  delete env.HQ_EW_COUNTS_DISABLED;
  h.i++;
  const pending=await h.read();
  assert.equal(pending.coverage.latest.length,0);
  assert.match(render(pending).textContent,/UnknownNo record for this close/);
});

test('Real first crossing rule distinguishes no target from an issued estimate and preserves dated totals',async t=>{
  const h=harness(t),db=h.env.DB;
  for(const trigger of [false,true]){
    const i=h.i;
    const x=await packet(bench,i,{trigger});
    assert.equal(x.data.anchor.trigger,trigger);
    await w.seal(db,bench,day(i),h.clock,x);
    await w.seal(db,bench,day(i),h.clock,x);
    const r=await h.read(),s=r.coverage.latest[0];
    assert.equal(s.eligible,trigger);
    assert.equal(s.issued>0,trigger);
    assert.equal(r.coverage.totals[2].observations,trigger?2:1);
    assert.equal(r.coverage.totals[2].checks.eligible.fail,1);
    assert.equal(r.coverage.totals[2].checks.eligible.pass,+trigger);
    assert.equal(s.reason,trigger?null:'NO_ELIGIBLE_TARGET');
    assert.match(render(r).textContent,trigger?/Eligible close\d+ issued/:/No eligible target/);
    h.i++;
  }
});

test('Shadow price continuity survives 10→11, never splices a broken path or issues a shadow estimate',async t=>{
  const h=harness(t),db=h.env.DB,p=ports['sd-2'];
  await p.register(db,h.clock);
  t.mock.method(p,'priceAt',async()=>({spy:99,status:'VERIFIED',source:{}}));
  t.mock.method(p,'observe',async()=>({spy:99,trend:4,credit:.6,bits:[0,0,0,0,0,0,0],
    sectors:4,move:0,attention:0,ratio:1,source:{spot_status:'OK'}}));
  for(let j=0;j<11;j++){
    const i=h.i=first+j,date=day(i);
    const before=await w.streak(db,i-1),shadow=before<10;
    assert.equal(shadow,j<10);
    if(j===0)await w.seal(db,'sd-2',date,h.clock,await packet('sd-2',i));
    else{
      const {info,d}=facts(i);d.spy=99;
      const get=carry=>w.registered(db,'sd-2',i,h.clock,info,d,shadow,carry);
      const issue=await get(true);
      assert.equal(issue.shadow_price_carried_from,day(i-1));
      assert.equal(issue.point.anchors.raw.anchor,day(first));
      assert.equal(issue.point.anchors.raw.underwater,j);
      assert.equal(issue.previous_status,'GAP_PRESERVED');
      if(j===1)assert.equal((await get(false)).point.anchors.raw,null);
      const x=w.packet('sd-2',d,info,issue,shadow,w.escalationEW(w.seed.training,100,null,false),false);
      await w.seal(db,'sd-2',date,h.clock,x);
    }
    const r=await h.read(),s=r.coverage.latest[0];
    assert.equal(r.consecutive,Math.min(j+1,10));
    assert(s.usable>0);assert.equal(s.issued>0,!shadow);
    assert.equal(s.shadow_calculated>0,shadow);
    assert.equal(r.coverage.totals[1].observations,Math.min(j+1,10));
    assert.match(render(r).textContent,shadow?/Shadow only/:/Eligible close\d+ issued/);
  }
  h.i+=2;
  assert.equal(await w.studyCoverage.shadowPrice(db,h.i),null);
  assert.equal((await h.read()).consecutive,0);
  assert.equal(h.db.prepare('SELECT COUNT(*) n FROM sd2_journal WHERE event=\'ISSUE\'').get().n,0);
});
