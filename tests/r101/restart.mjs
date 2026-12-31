// Exercise the built worker and the sealed reader, replacing the isolate
// between comparisons. The SQLite database is the only durable state.
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const fixture=pathToFileURL("tests/primary717.test.mjs");
const code=readFileSync(fixture,"utf8").split('test("Scheduled Tiingo')[0]
 .replace('"./helpers.mjs"',JSON.stringify(new URL('./helpers.mjs',fixture).href))
 .replace('const app=Function','const boot=()=>Function')
 .replace('const day=', 'let app=boot(); const day=')
 .replace('const tick=at[slot];', 'if(slot===2){app=boot(); if(opts.interrupt)db.prepare("UPDATE eod_checks SET payload=NULL WHERE day=? AND slot=1").run(day);} const tick=at[slot];')
 .replace('const data=bars(k,opts);',`
   if(slot===2&&opts.absent===k)return new Response(null,{status:404});
   const data=bars(k,opts);
   if(opts.flip&&slot===1&&k==="HYG")data.at(-64).adjClose=110;
   if(opts.offset&&k==="SPY")for(const v of data.slice(0,-1))v.adjClose=v.close=101;
   if(opts.offset&&k==="HYG")data.at(-64).adjClose=90;
   if(opts.partial&&k==="SPY"&&slot===1){
      for(const v of data.slice(0,-1))v.adjClose=v.close=101;
      if(host.startsWith("query2"))return new Response(null,{status:429});
   }
 `).replace('const r={meta:', 'if(opts.partial&&slot===1&&k==="SPY")data.at(-1).adjClose=null; const r={meta:')
 +'\nexport {exercise,app,day,at,effective};';
const f=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
for(const [label,options,accepted] of [
  ["minus 15 bps",{mark:99.85},true],["beyond minus 15 bps",{mark:99.8499},false],
  ["missing LQD cannot clear HYG spread",{flip:true,absent:"LQD"},false],
  ["crash between vendor batch and slot completion",{flip:true,interrupt:true,absent:"LQD"},false],
  ["missing HYG cannot clear spread",{flip:true,absent:"HYG"},false],
  ["fresh spread can clear without SPY",{flip:true,absent:"SPY"},true],
  ["opposed lights despite equal equity",{hyg:98,offset:true},false],
  ["partial raw trend survives retry and outage",{partial:true,lateOutage:true},false],
  ["partial raw trend resolved by comparable evidence",{partial:true},true],
  ["clean outage",{yahoo:"none"},true]
])test("Cold restart + duplicate delivery · "+label,async t=>{
  const x=await f.exercise(t,{yahoo:"all",...options});
  assert.equal(x.accepted,accepted);
  const before=x.calls.length;
  const repeat=await f.app.delivery90.deliverOnce(x.env,f.at[2]+300,x.ctx,()=>f.at[2]+300,"correction_verification");
  assert(repeat.duplicate);assert.equal(x.calls.length,before);
  assert.equal((await f.app.officialBook(x.env.DB,f.effective)).accepted.has(f.day),accepted);
  assert.equal(x.after.base_me.share_in_force_pct,accepted?100:0);
  assert.equal(x.after.extra_patient_me.share_in_force_pct,accepted?100:50);
  if(options.offset){
    const row=x.db.prepare("select quotes from tie_evidence465 where day=? and slot=2").get(f.day);
    const review=JSON.parse(row.quotes).decision_review;
    assert.equal(review.original.projected_share_pct,review.yahoo.projected_share_pct);
    assert.deepEqual(new Set(review.signal_conflicts.map(z=>z.signal)),new Set(["trend","credit"]));
  }
  const snap=await (await x.view('regime-snapshot')).json();
  assert.equal(snap.decisions.base_me.share_in_force_pct,0);
  if(!accepted){
    assert(!snap.decisions.base_me.pending);
    assert.notEqual(snap.vintage?.core?.status,'confirmed_tiingo_primary');
  }
  t.diagnostic(JSON.stringify({accepted,base:x.after.base_me.share_in_force_pct,shadow:x.after.extra_patient_me.share_in_force_pct}));
});
