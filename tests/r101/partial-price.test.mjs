// Run from the rebuilt HQ checkout on Node 24. Reuses the existing in-memory
// scheduled-close fixture, changing only the mocked Yahoo responses in memory.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const mode=process.argv[2];
assert(['--baseline','--accept'].includes(mode),'Choose --baseline or --accept');
globalThis.fetch=async()=>{throw Error('Offline only')};
const {setup,sessions,ts}=await import(pathToFileURL(resolve("tests/helpers.mjs")));
const suite=read("tests/primary717.test.mjs","utf8");
const start=suite.indexOf("const read=p=>"),end=suite.indexOf('test("Scheduled Tiingo close');
assert(start>=0 && end>start,"Primary fixture moved. Port this test to the same isolated simulated jobs.");
let body=suite.slice(start,end);
const bind=(needle,replacement)=>{
  assert.equal(body.split(needle).length,2,"Check test fixture hook "+needle);
  body=body.replace(needle,()=>replacement);
};
bind('const data=bars(k,opts);',`
  if(k==="SPY" && host.startsWith("query2.") && opts.retryDown)
    return new Response(null,{status:429});
  const data=bars(k,opts);`);
bind('data.at(-1).close=data.at(-1).adjClose=mark;',`
  data.at(-1).close=mark;
  data.at(-1).adjClose=null;`);
const exercise=Function("readFileSync","setup","sessions","ts","assert",body+";return exercise;")(read,setup,sessions,ts,assert);
for(const [title,mark,retryDown,expected] of [
  ["Uncontradicted partial price followed by 429",100,true,true],
  ["Conflicting partial price repeated on second host",105,false,false],
  ["Conflicting partial price followed by 429",105,true,mode==="--baseline"],
])test(title,async t=>{
  const x=await exercise(t,{mark,retryDown,yahoo:"all"});
  const trace=x.db.prepare("SELECT detail FROM hq_leg_attempts WHERE provider='Yahoo' AND symbol='SPY'").all()
    .map(r=>JSON.parse(r.detail)).map(d=>[d.slot,d.attempt,d.current?.raw??null,d.current?.adjusted??null,d.http]);
  console.log({title,trace,accepted:x.accepted,pending:x.pending.pending?.share??null});
  assert(trace.some(([,attempt,raw,adj])=>attempt===1 && raw===mark && adj===null));
  assert.equal(x.accepted,expected,"A retry without price evidence cannot clear a conflicting observation");
  assert.equal(x.pending.pending?.share,expected?100:undefined);
  assert.equal(x.after.base_me.share_in_force_pct,expected?100:0);
  assert.equal(x.after.extra_patient_me.share_in_force_pct,expected?100:50);
});
