// Run from a clean HQ Git root after node build.mjs, with Node 24.
// node /absolute/path/close-conflict.mjs --baseline    # R101 symptom check only
// node /absolute/path/close-conflict.mjs --accept      # proposed release gate
// Uses the shipped primary717 fixture with in-memory SQLite and mocked vendors.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const mode=process.argv[2];
assert(['--baseline','--accept'].includes(mode),'Choose --baseline or --accept');
globalThis.fetch=async()=>{throw Error('Offline only')};
const fixture=pathToFileURL('tests/primary717.test.mjs');
const prefix=readFileSync(fixture,'utf8').split('test("Scheduled Tiingo')[0];
assert.equal(createHash('sha256').update(prefix).digest('hex'),
  'b578688e5639a006355f89ac1c19192ee0d0fe65fbc7d87b848b671f6e81dd6c',
  'Fixture setup changed. Review and port the cases before running.');
const source=prefix.replace('"./helpers.mjs"',JSON.stringify(new URL('./helpers.mjs',fixture).href))
  .replace('const data=bars(k,opts);',`const data=bars(k,opts);
  // Keep all 12 closing pairs identical. Vary the secondary history on pass one.
  if(slot===1&&opts.flip==="trend"&&k==="SPY")
    for(const row of data.slice(0,-1))row.close=row.adjClose=101;
  if(slot===1&&opts.flip==="credit"&&k==="HYG"){
    const start=data.at(-64); start.close=102; start.adjClose=100.98;
  }`)+ '\nexport {exercise,day};';
const {exercise,day}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
for(const flip of ['trend','credit'])for(const lateOutage of [true,false]){
  test(mode+' '+flip+' conflict then '+(lateOutage?'Yahoo 429':'fresh agreement'),async t=>{
    const x=await exercise(t,{yahoo:'all',flip,lateOutage});
    const q1=JSON.parse(x.db.prepare('SELECT payload FROM eod_checks WHERE day=? AND slot=1').get(day).payload);
    const proof=x.db.prepare("SELECT slot,status,json_extract(quotes,'$.decision_review.changed') changed FROM tie_evidence465 WHERE day=? ORDER BY slot").all(day);
    const seen=proof.find(r=>r.slot===1);
    assert.equal(q1.max_core_bps,0);
    assert.equal(seen?.status,'disagreement');
    assert(JSON.parse(seen.changed).includes('Yahoo Finance base_me'));
    assert.equal(x.q.yahoo_missing.length,lateOutage?12:0);
    const correction=x.results[2].receipt?.status;
    const actual={flip,lateOutage,proof,correction,accepted:x.accepted,
      pending:x.pending.pending?.share??null,active:x.after.base_me.share_in_force_pct};
    t.diagnostic(JSON.stringify(actual));
    const allow=mode==='--baseline'||!lateOutage;
    assert.equal(x.accepted,allow,'Only fresh comparable evidence clears a prior signal disagreement');
    assert.equal(correction==='verified',allow);
    assert.equal(actual.pending,allow?100:null);
    assert.equal(actual.active,allow?100:0);
    assert.equal(x.after.extra_patient_me.share_in_force_pct,allow?100:50);
    if(!allow)assert(!proof.some(r=>r.slot===2&&r.status==='agreed'));
  });
}
