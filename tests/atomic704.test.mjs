import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {api,setup,ts} from './helpers.mjs';
const a=api.official704,archive=JSON.parse(readFileSync('seed/close704.json'));
const tick=t=>ts('2026-12-30T'+t+':00Z');
const withDB=(t)=>{const f=setup();t.after(()=>f.db.close());return f;};

test('Isolated staging uses three Eastern windows, respects DST and never stages a holiday',()=>{
  assert.equal(a.slotAt(tick('21:20')),null);
  for(const [utc,expected] of [['21:45','16:45'],['22:00','17:00'],['22:15','17:00'],['22:30','17:30']])
    assert.deepEqual(a.slotAt(tick(utc)),{day:'2026-12-30',slot:expected});
  assert.equal(a.slotAt(tick('22:45')),null);
  assert.equal(a.slotAt(ts('2026-12-25T21:45:00Z')),null);
  assert.equal(a.slotAt(ts('2026-07-08T20:45:00Z')).slot,'16:45');
});

test('A staged outage retries once per slot with no public control or settlement writes',async t=>{
  const {env,db,send}=withDB(t);
  const count=table=>db.prepare('select count(*) n from '+table).get().n;
  const counts=()=>['book45','journal465','eod_checks','hq_official_closes','receipts465'].map(count);
  const baseline=counts();
  assert.equal((await send('/api/scheduled/display-probe',{}, {},tick('21:45'))).status,403);
  assert.equal(count('hq_close_stages'),0);
  let hits=0;
  const get=async(symbol,day)=>{
    if(++hits===1)throw Error('offline');
    return {today:{day,symbol,close:101,adj:101,status:'complete',observed_at:'2026-12-30T21:45:00Z'}};
  };
  const sample=time=>a.probe(env,tick(time),get);
  const both=await Promise.all([sample('21:45'),sample('21:45')]);
  assert.deepEqual(both.map(r=>r.status).sort(),['duplicate','waiting_yahoo']);
  assert.equal((await sample('22:00')).status,'waiting_dual_feed');
  assert.equal((await sample('22:30')).status,'waiting_dual_feed');
  assert.equal(hits,9);
  assert.equal(count('hq_close_stages'),3);
  assert.deepEqual(counts(),baseline);
});

test('Keep UUP provenance, same-session and stale-panel checks independent of the historical spread',()=>{
  const {day,panels}=archive;
  assert.equal(a.checkPanels(day,panels,true),true);
  assert.equal(a.checkPanels(day,panels),false);
  const sample=structuredClone(panels);
  const g=sample['growth-dollar'];
  g.growth_dollar_quad.metrics.uup_dist_ma126_pct=1;
  Object.assign(g.verification,{tiingo_field:'adjClose',yahoo_field:'indicators.adjclose[0].adjclose',
    yahoo_distance_pct:1.5,uup_divergence_bps:0,uup_divergence_warning:false});
  assert.equal(a.checkPanels(day,sample),true);
  const stale=structuredClone(sample);
  stale['growth-dollar'].growth_dollar_quad.as_of_live='2026-12-28';
  assert.equal(a.checkPanels(day,stale),false);
  for(const invalid of [{yahoo_field:'close'},{tiingo_field:'close'},{yahoo_distance_pct:null},{dollar:'Yahoo Finance'}]){
    const bad=structuredClone(sample);
    Object.assign(bad['growth-dollar'].verification,invalid);
    assert.equal(a.checkPanels(day,bad),false);
  }
  g.verification.yahoo_distance_pct=1.499;
  assert.equal(a.checkPanels(day,sample),true);
  for(const [k,field] of [['corr-triangle','corr_triangle'],['vix-curve-radar','vix_curve_radar'],['yield-curve','yield_curve']]){
    const n=structuredClone(sample);n[k][field].stale=true;
    assert.equal(a.checkPanels(day,n),false);
  }
  g.verification.checked=false;
  assert.equal(a.checkPanels(day,sample),false);
});

test('A checked dollar history disagreement remains visible and cannot block other panels',async()=>{
  const e=structuredClone(archive),g=e.panels['growth-dollar'];
  Object.assign(g.verification,{tiingo_field:'adjClose',yahoo_field:'indicators.adjclose[0].adjclose',
    uup_divergence_bps:0,uup_divergence_warning:false});
  assert.equal(a.checkPanels(e.day,e.panels),true);
  const response=await a.report({},e,'growth-dollar',tick('21:45'));
  assert.equal(response.verification.uup_divergence_warning,true);
  assert.equal(response.verification.uup_divergence_bps.toFixed(2),'236.57');
  assert.equal(response.verification.threshold_bps,150);
  assert.equal(response.growth_dollar_quad.allocation_authority_pct,0);
  assert.equal(response.as_of_live,e.day);
});

test('An early or corrected Yahoo quote cannot qualify the price snapshot even with a vendor check',()=>{
  const snap={day:'2026-12-30',diagnostics:{yahoo_prints:{}}},q={checked_at:'2026-12-30T22:45:00Z',yahoo_observations:{}};
  for(const symbol of ['SPY','HYG','LQD']){
    snap.diagnostics.yahoo_prints[symbol]={close:99,adjClose:99};
    q.yahoo_observations[symbol]=[{day:snap.day,provider:'Yahoo Finance',symbol,close:99,adj:99,status:'complete',observed_at:q.checked_at}];
  }
  assert.equal(a.settled(snap,q),true);
  q.yahoo_observations.HYG[0].observed_at='2026-12-30T21:15:00Z';
  assert.equal(a.settled(snap,q),false);
  q.yahoo_observations.HYG[0].observed_at=q.checked_at;
  q.yahoo_observations.SPY[0].close=98.9;
  assert.equal(a.settled(snap,q),false);
});

test('SQL commit is atomic, ordered, idempotent, revision guarded and append-only',async t=>{
  const {env,db}=withDB(t);
  // Controlled revision index. Real public seals are verified separately in the replay.
  db.exec('CREATE TEMP TABLE journal465(audit_id INTEGER, payload TEXT, row_sha256 TEXT)');
  const write=(day,revision)=>a.commit(env.DB,{day,revision,seal:archive.seal,panels:archive.panels,published:'2027-01-01T01:00:00Z'});
  const add=(day,n)=>db.prepare('INSERT INTO journal465 VALUES(?,?,?)').run(n,JSON.stringify({reading_date_et:day}),archive.seal);
  add('2026-12-28',14);add(archive.day,15);
  assert.equal(await write(archive.day,14),0);
  const results=await Promise.all([write(archive.day,15),write(archive.day,15)]);
  assert.equal(results.reduce((x,y)=>x+y),1);
  assert.equal(await write('2026-12-28',14),0);
  add('2026-12-30',17);
  db.prepare('INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)').run('2026-12-30',123,'{}');
  assert.equal(await write('2026-12-30',17),0);
  assert.equal(db.prepare('SELECT count(*) n FROM hq_official_closes').get().n,1);
  assert.throws(()=>db.exec('DELETE FROM hq_official_closes'),/immutable/);
  assert.throws(()=>db.exec('UPDATE hq_official_closes SET revision=0'),/immutable/);
});
