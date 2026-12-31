// Run from a clean HQ Git root after node build.mjs, with Node 24.
// node /absolute/path/close-lookback.mjs --baseline    # R101 history check only
// node /absolute/path/close-lookback.mjs --accept      # proposed release gate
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
  // All current Yahoo/Tiingo pairs match. Only Yahoo lookbacks differ.
  if(k==="SPY"&&slot===opts.flipAt&&opts.leg==="trend")
    for(const row of data.slice(0,-1))row.close=row.adjClose=101;
  if(k==="HYG"&&slot===opts.flipAt&&opts.leg==="credit"){
    const start=data.at(-64); start.close=102; start.adjClose=100.98;
  }
  if(slot===2&&opts.omit&&k===(opts.leg==="trend"?"SPY":"HYG"))
    data.splice(-opts.omit,1);`)+ '\nexport {exercise,day};';
const {exercise,day}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
for(const [label,leg,flipAt,omit] of [
  ['Prior Base conflict then incomplete SMA200','trend',1,127],
  ['Prior credit conflict then missing HYG starting bar','credit',1,64],
  ['Fresh Base conflict, only older EP input missing','trend',2,205],
  ['Fresh Base conflict, full lookback control','trend',2,0],
]){
  test(mode+' '+label,async t=>{
    const x=await exercise(t,{yahoo:'all',leg,flipAt,omit});
    const proof=x.db.prepare("SELECT slot,status,json_extract(quotes,'$.decision_review.changed') changed FROM tie_evidence465 WHERE day=? ORDER BY slot").all(day);
    assert.equal(proof.find(r=>r.slot===1)?.status,flipAt===1?'disagreement':'agreed');
    assert.equal(x.q.max_core_bps,0);
    assert.equal(x.q.yahoo_missing.length,0);
    const correction=x.results[2].receipt?.status;
    const actual={leg,flipAt,omit,proof,correction,accepted:x.accepted,
      pending:x.pending.pending?.share??null,active:x.after.base_me.share_in_force_pct};
    t.diagnostic(JSON.stringify(actual));
    const allow=mode==='--baseline'&&omit!==0;
    assert.equal(x.accepted,allow,'An unresolved or independently observable conflict must hold');
    assert.equal(correction==='verified',allow);
    assert.equal(actual.pending,allow?100:null);
    assert.equal(actual.active,allow?100:0);
    if(!allow)assert(!proof.some(r=>r.slot===2&&r.status==='agreed'));
  });
}
