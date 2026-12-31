import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setup,sessions,ts} from './helpers.mjs';
import {stage} from './settled-fixture.mjs';
import {deliver as severe} from '../scripts/severe-dispatch.mjs';
import {deliver as k3} from '../scripts/k3-dispatch.mjs';
import worker from '../dist/server/index.js';
const read=p=>readFileSync(p,'utf8'),sha=s=>createHash('sha256').update(s).digest('hex');
const src=read('dist/server/index.js').split('export default {')[0];
const port=src.indexOf('return {handle};',src.indexOf('function k3Service('));
assert(port>0);
const app=Function(src.slice(0,port)+src.slice(port).replace('return {handle};','return {handle,finalProof};')+
  ';return {route,delivery90,seedClose,decisionsAt,verifyLedger,officialBook,ewPorts,k3}')();
// Use the existing local scheduled close fixture, including both verification
// jobs and the final production receipt. Do not construct an approved packet.
const fixture=read('tests/primary717.test.mjs');
const {exercise,day,ix,end}=Function('setup','sessions','ts','read','app','assert',
  fixture.slice(fixture.indexOf('const day='),fixture.indexOf('test("Scheduled'))+
  ';return {exercise,day,ix,end}')(setup,sessions,ts,read,app,assert);
const sd1=app.ewPorts['sd-1'],sd2=app.ewPorts['sd-2'],at=end+21400;
const evidence=async db=>Promise.all([app.k3.finalProof(db,day,at),sd1.proofAt(db,day,at),
  sd2.proofAt(db,day,at),sd2.priceAt(db,day,at),sd1.official(db,sessions[ix+1][0],sessions[ix+1][2]+21400)]);
const valid=([k,a,b,p,h])=>[!!k,!!a.proof,!!b.proof,p.status==='VERIFIED',!!h.source];
// Fault injection alters the result set of an in-memory read only.
function tamper(db,change){
  return {prepare(sql){
    const query=db.prepare(sql);
    const tweak=row=>{if(row)change(row,sql);return row;};
    return {bind(...v){query.bind(...v);return this;},first:()=>tweak(query.first()),
      all:()=>({results:query.all().results.map(tweak)})};
  }};
}
function alterComparison(fn){
  return (row,sql)=>{
    if(!sql.includes('eod_checks'))return;
    const k=row.comparison?'comparison':'payload',q=JSON.parse(row[k]);
    fn(q);row[k]=JSON.stringify(q);
  };
}
const staleReceipt=(r,sql)=>{if(sql.includes('FROM receipts465'))r.run_at_et='2026-12-30 20:15:00.000 ET';};
const removed=[false,false,false,false,false];
test('Dual evidence proves both linked seals, original lock and fresh request, and rejects replay and tampering',async t=>{
  const h=await exercise(t,{yahoo:'all'}),db=h.env.DB;
  const rows=await evidence(db);
  assert.deepEqual(valid(rows),[true,true,true,true,true]);
  assert.equal(rows[4].pct,100);
  for(const {source} of rows){
    assert.equal(source.evidence_reader,'dual-proof-v1');
    assert.equal(source.reader_sha256,sha(read('evidence/dual-proof/protocol.json')));
    assert.equal(source.locked_spy.source,'Tiingo EOD');
  }
  assert(!rows[0].snap.diagnostics.yahoo_prints?.SPY);
  assert.deepEqual(rows[0].source.yahoo_spy,h.q.yahooPrints.SPY);
  assert.equal(rows[3].source.evidence_scope,'SPY_PRICE_ONLY');
  for(const [label,fn] of Object.entries({
    staleReceipt,
    replay:alterComparison(q=>q.yahoo_observations.SPY.at(-1).observed_at='2026-12-31T22:45:00.000Z'),
    reused:alterComparison(q=>q.yahoo_reuse={symbols:['SPY']}),
    vendor:alterComparison(q=>q.yahooPrints.SPY.source='Tiingo EOD'),
    unknown:alterComparison(q=>q.yahoo_lineage.provider='Unverified'),
    split:alterComparison(q=>q.yahoo_observations.SPY.at(-1).split_checked=false),
    price:alterComparison(q=>q.yahoo_observations.SPY.at(-1).adj+=.001),
    swappedSeal:r=>{if(r.mode==='extra_patient_me'&&r.seal)r.seal='e'.repeat(64);},
    newerRevision:r=>{if(r.latest)r.latest++;},
    alteredLock:r=>{if(r.snapshot&&r.mode==='base_me')r.snapshot+=' ';}
  }))assert.deepEqual(valid(await evidence(tamper(db,fn))),removed,label);
  assert.deepEqual(valid(await evidence(db)),[true,true,true,true,true]);
});
test('Pre-policy dual locks replay unchanged. A bad receipt still fails every reader',async t=>{
  const h=setup();t.after(()=>h.db.close());
  const legacy=await stage(h,day);
  await legacy.settle();
  const rows=await evidence(h.env.DB);
  assert.deepEqual(valid(rows),[true,true,true,true,true]);
  assert.equal(rows[0].source.evidence_reader,undefined);
  assert.deepEqual(valid(await evidence(tamper(h.env.DB,staleReceipt))),removed);
});
test('Absence of a secondary sector blocks full evidence but leaves independent SPY price available',async t=>{
  const h=await exercise(t,{yahoo:'XLB'});
  assert(h.accepted);
  const rows=await evidence(h.env.DB);
  assert.deepEqual(valid(rows),[false,false,false,true,false]);
  assert.equal(rows[3].spy,100);
});
test('A small disagreement inside 10 bps cannot substitute for exact SPY identity',async t=>{
  const h=await exercise(t,{yahoo:'all',mark:100.01});
  assert(h.accepted);
  const rows=await evidence(h.env.DB);
  assert.deepEqual(valid(rows),removed);
  assert.equal(rows[1].reason,'DUAL_EXACT_SPY');
});
for(const [scenario,opts,ok] of [['matching',{yahoo:'all'},true],['reader disabled',{yahoo:'all',disabled:true},false],['unavailable',{},false],['12 bps',{yahoo:'all',mark:100.12},false],['16 bps',{yahoo:'all',mark:100.16},false]]){
  test('Signed K3 and coordinated EW capture with absent macro and VIX, '+scenario,async t=>{
    const h=await exercise(t,opts),{db,env,ctx}=h;
    const operating=()=>['ledger46','journal465','correction_delivery','receipts465','eod_checks'].map(table=>
      sha(JSON.stringify(db.prepare('SELECT * FROM '+table).all())));
    const before=operating();
    for(const x of ['0026_k3_research','0027_severe','0028_sd2','0037_early_warning'])db.exec(read('drizzle/'+x+'.sql'));
    db.function('strftime',(fmt,now)=>new Date(at*1000).toISOString());
    t.mock.method(Date,'now',()=>at*1000);
    if(opts.disabled)env.HQ_DUAL_PROOF_DISABLED='1';
    env.HQ_SD_JOB='test-research-only';env.HQ_K3_JOB='test-different-identity';
    for(const p of Object.values(app.ewPorts))await p.register(env.DB,()=>at);
    const post=(url,opts)=>worker.fetch(new Request(url,opts),env,ctx);
    const dispatch=()=>severe(env.HQ_SD_JOB,new Date(at*1000),post);
    const r=await dispatch();
    assert.equal(r.allocation_authority_pct,0);
    assert.equal((await dispatch()).latest.digest,r.latest.digest);
    const rows=db.prepare('SELECT model_id,snapshot,body FROM hq_ew WHERE as_of_close_date=?').all(day);
    assert.equal(rows.length,3);
    for(const {body,snapshot,model_id:id} of rows){
      const m=JSON.parse(body).record_meta,x=JSON.parse(snapshot);
      assert.equal(sha(snapshot),m.input_snapshot_sha256);
      assert.equal(m.status,'ABSTENTION');
      assert.equal(m.verification_passed,false);
      assert.equal(x.verified,ok,id+' '+x.detail);
      assert.equal(x.data.spot_vix,null);
      assert(x.data.macro?.stale||!x.data.macro);
      if(ok)assert.equal(x.proof.evidence_reader,'dual-proof-v1');
      else if(opts.disabled)assert.equal(x.detail,'DUAL_READER_DISABLED');
      else assert(x.detail);
      if(id==='sd-2')assert.equal(x.issue.price_status==='VERIFIED',ok);
    }
    const receipt=await k3(env.HQ_K3_JOB,new Date(at*1000),post);
    assert.equal(receipt.allocation_authority_pct,0);
    const record=JSON.parse(db.prepare("SELECT body FROM k3_journal WHERE day=? AND event='ISSUE'").get(day).body);
    assert.equal(record.verified,ok,record.reason);
    assert.equal(record.tape[0],ok?100:null);
    assert.equal(record.tape[1],null);
    assert.deepEqual(operating(),before);
  });
}
