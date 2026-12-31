// Run from a clean, locally built R101 Git checkout using Node 24.
// Only simulated prices, a local in-memory database and mocked requests.
// --baseline passes when it *reproduces* the R101 defect.
// --accept tests the same scenarios against a compatible new build.
// Update test accessors in an isolated copy if the new code changes private APIs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
assert(['--baseline','--accept'].includes(process.argv[2]),'Choose --baseline or --accept');
const candidate = process.argv[2]==='--accept';
const ref='1ca90849476c126acb9807a6a31f67f2206950ec';
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(!candidate)assert.equal(head,ref,'Run --baseline mode in the R101 checkout');
const fixture=execFileSync('git',['show',ref+':tests/primary717.test.mjs'],{encoding:'utf8'});
assert.equal(createHash('sha256').update(fixture).digest('hex'),'11c0eb982175dad7fb281f50547d1fa52158ed83cd38f6d489dba6f62b9f1e87');
globalThis.fetch=async()=>{throw Error('No network in this test')};
console.log=console.error=console.warn=console.info=()=>{};
const {setup,sessions,ts}=await import(pathToFileURL(resolve('tests/helpers.mjs')));
const read=f=>readFileSync(f,'utf8');
// Expose existing private readers in memory only. No reader logic is changed.
const compiled=read('dist/server/index.js').split('export default {')[0];
const pos=compiled.indexOf('return {handle};',compiled.indexOf('function k3Service('));
assert(pos>0);
const instrumented=compiled.slice(0,pos)+compiled.slice(pos).replace('return {handle};','return {handle,finalProof};');
const app=Function(instrumented+';return {route,delivery90,seedClose,decisionsAt,verifyLedger,officialBook,ewPorts,k3}')();
assert.equal(typeof app.k3.finalProof,'function');
const body=fixture.slice(fixture.indexOf('const day='),fixture.indexOf('test("Scheduled'));
const {exercise,day,ix,end}=Function('setup','sessions','ts','read','app','assert',body+';return {exercise,day,ix,end}')(setup,sessions,ts,read,app,assert);
const rows=[];
for(const [scenario,opts,accepted] of [['identical',{yahoo:'all'},true],['secondary_unavailable',{},true],['secondary_12bp',{yahoo:'all',mark:100.12},true],['secondary_16bp',{yahoo:'all',mark:100.16},false]]){
  const cleanup=[];
  const t={after:fn=>cleanup.push(fn),mock:{method(obj,key,fn){const orig=obj[key];obj[key]=fn;cleanup.push(()=>{obj[key]=orig})}}};
  try{
    const x=await exercise(t,opts),db=x.env.DB,at=end+21400;
    const a=app.ewPorts['sd-1'],b=app.ewPorts['sd-2'];
    const k3=await app.k3.finalProof(db,day,at);
    const sd1=await a.proofAt(db,day,at),sd2=await b.proofAt(db,day,at);
    const price=await b.priceAt(db,day,at);
    const next=await a.official(db,sessions[ix+1][0],sessions[ix+1][2]+21400);
    const lock=JSON.parse(x.db.prepare("SELECT snapshot FROM ledger46 WHERE mode='base_me' AND reading_date_et=? ORDER BY row_id DESC LIMIT 1").get(day)?.snapshot??'{}');
    const row={scenario,accepted:x.accepted,verifiedLedger:x.report.verified,secondaryMissing:x.q.yahoo_missing.length,
      spyInLockYahoo:!!lock.diagnostics?.yahoo_prints?.SPY,spyInComparisonYahoo:!!x.q.yahooPrints?.SPY,
      maxCoreBps:x.q.max_core_bps,k3Proof:!!k3,sd1Proof:sd1.reason??'OK',sd2Proof:sd2.reason??'OK',
      sd2Price:price.status,sd1Next:next.reason??next.pct};
    rows.push(row);
    assert.equal(row.accepted,accepted,scenario);assert.equal(row.verifiedLedger,true);
    if(scenario==='identical'){
      assert.equal(row.secondaryMissing,0);assert.equal(row.maxCoreBps,0);
      assert.equal(row.spyInLockYahoo,false);assert.equal(row.spyInComparisonYahoo,true);
    }
    const expected=candidate&&scenario==='identical';
    assert.equal(row.k3Proof,expected,JSON.stringify(row));
    for(const proof of [sd1,sd2])assert.equal(!!proof.proof,expected,JSON.stringify(row));
    assert.equal(price.status==='VERIFIED',expected,JSON.stringify(row));
    if(expected)assert.equal(row.sd1Next,100,JSON.stringify(row));
    else assert(next.reason,JSON.stringify(row));
  }finally{for(const f of cleanup.reverse())f()}
}
process.stdout.write(JSON.stringify({head,mode:candidate?'candidate proof checks':'R101 reproduction only',scope:'Synthetic month-end settlement and proof readers only. No forecast accuracy or live claims.',rows},null,2)+'\n');
