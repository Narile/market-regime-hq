// Synthetic dates and amounts. Exercises the built close path in memory.
// No market calls, writes outside the test DB, or production tasks.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const mode="--accept";
assert(['--baseline','--accept'].includes(mode),'Choose --baseline or --accept');
globalThis.fetch=async()=>{throw Error('Offline only')};
const fixture=pathToFileURL('tests/primary717.test.mjs');
const prefix=readFileSync(fixture,'utf8').split('test("Scheduled Tiingo')[0];
assert.equal(createHash('sha256').update(prefix).digest('hex'),
  'b578688e5639a006355f89ac1c19192ee0d0fe65fbc7d87b848b671f6e81dd6c',
  'Fixture changed. Port the cases before running.');
// First exercise starts with a fresh book. Each following one uses that same
// local book. No live jobs. The calendar is sampled at key boundaries.
function make(day,scenario){
 const cash=['2026-10-01','2026-11-02','2026-12-01','2026-12-18'];
 if(scenario==='paid')cash.push('2027-02-01');
 const markup=scenario==='issuerMissing'?'':cash.map(d=>{
   const s=new Date(d+'T00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
   return [s,s,s,d==='2026-12-18'&&scenario==='cashMismatch'?'$1.02':'$1.00'].join(' ');
 }).join(' ');
 const src=prefix.replace('"./helpers.mjs"',JSON.stringify(new URL('./helpers.mjs',fixture).href))
   .replace('const day="2026-12-31"', 'const day="'+day+'"')
   .replace('return {...h,view,results,','return {...h,nextState:h,view,results,')
   .replace('const h=setup(),','const h=opts.prior??setup(),')
   .replace('db.exec(read(', 'if(!opts.prior)db.exec(read(')
   .replace('await app.seedClose','if(!opts.prior)await app.seedClose')
   .replace('t.after(()=>db.close());','if(!opts.prior)t.after(()=>db.close());')
   .replace('const adj=credit&&date<paid?99:close;', 'const cash='+JSON.stringify(cash)+';const adj=credit?close*Math.pow(0.99,cash.filter(d=>date<d).length):close;')
   .replace('divCash:credit&&date===paid?1:0','divCash:credit&&cash.includes(date)?1:0')
   .replace('"Dec 4, 2026 Dec 1, 2026 Dec 1, 2026 $1.00"',JSON.stringify(markup))+'\nexport {exercise};';
 return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
}
async function run(t,prior,day,scenario){
 const {exercise}=await make(day,scenario);
 const x=await exercise(t,{yahoo:'all',prior});
 t.mock.restoreAll();
 const last=x.results[2];
 const z={day,scenario,comparison:x.q?.state,receipt:last.receipt?.status,latest:x.report.latestGoverning?.reading_date_et,fault:last.fault??null};
 t.diagnostic(JSON.stringify(z));
 assert(x.report.verified);
 const pass=['bothDecember','paid'].includes(scenario)||(scenario==='notDue'&&mode==='--accept');
 if(pass){
   assert.equal(z.latest,day);
   assert.equal(z.fault,null);
   if(day==="2026-12-31") {
     assert.equal(x.accepted,true);
     assert.equal(x.pending.share_in_force_pct,0);
     assert.equal(x.pending.pending.share,100);
     assert.equal(x.pending.pending.at,Date.parse("2027-01-04T21:00:00Z")/1000);
     assert.equal(x.after.base_me.share_in_force_pct,100);
   }
   // On R101 the failed January month-end leaves an intentionally stale
   // holding. The Feb 1 paid control tests the credit input, not a waiver.
   if(mode==='--baseline'&&scenario==='paid'){
     assert.equal(z.receipt,'review');assert.equal(last.stale,true);
   }else assert.equal(z.receipt,'verified');
 }else{
   assert.notEqual(z.latest,day);assert.equal(x.accepted,false);assert.notEqual(z.receipt,'verified');
 }
 if(scenario==='notDue'&&mode==='--baseline'){
   assert.equal(z.comparison,'verified');assert.match(z.fault,/dividend|adjusted close/i);
 }
 return x.nextState;
}
for(const label of ['paid','dueButAbsent'])test(mode+' December to February, '+label,async t=>{
  let prior;
  for(const [day,scenario] of [['2026-12-31','bothDecember'],['2027-01-04','notDue'],['2027-01-29','notDue'],['2027-02-01',label]])
    prior=await run(t,prior,day,scenario);
});
for(const reason of ['issuerMissing','cashMismatch'])test(mode+' January '+reason,async t=>{
  await run(t,null,'2027-01-04',reason);
});
