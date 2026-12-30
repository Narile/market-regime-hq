import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {scatter7,add7,rank7,panel7,observe7,metrics7,prospective7,conflicts7} from "../worker/independence.mjs";
import {coreAge7,coreDelay7} from "../app/core-delay.mjs";
const json=f=>JSON.parse(readFileSync(f,"utf8"));
const spec=json("seed/architecture.json"), gate=spec.fail_closed_operational_rules.prospective_validation_ledger;
const sessions=json("seed/sessions.json"),map=new Map(sessions.map(([d],i)=>[d,i]));
const limit=spec.canonical_conflict_and_sequence_scenarios[6].n_eff_compression_threshold;
const i={trend_diff:1,credit_spread:.3,c06_cnt:5,vix_gap:2,rv20:14,vix_ratio:.9,spy_ief:-.15,iwm_spy:2};
const run=(overrides={},context={},rank=4)=>conflicts7({...i,...overrides},{c06_cnt:5},{joint:false,loans:1,...context},rank,limit);
test("Eight scenarios, priority, shared shock, equality boundaries and missing inputs",()=>{
 const single=run({trend_diff:-1,credit_spread:0,vix_gap:6,rv20:22});
 assert.equal(single.stress,4);assert.equal(single.families.filter(Boolean).length,1);
 assert.equal(single.primary,0);
 assert.equal(run({iwm_spy:-.1}).primary,1);
 assert.equal(run({trend_diff:0,c06_cnt:1},{loans:-1.5}).primary,2);
 assert.equal(run({credit_spread:0}).primary,2);
 assert.equal(run({spy_ief:.15},{joint:true}).primary,3);
 assert.equal(run({c06_cnt:1,trend_diff:-1,vix_ratio:1}).primary,4);
 assert.equal(run({c06_cnt:6,credit_spread:0,trend_diff:-1}).primary,5);
 assert.equal(run({},{},3.65).primary,6);
 assert.equal(run({},{},3.651).primary,null);
 for(const k of Object.keys(i))assert.equal(run({[k]:null}).primary,7,k);
 assert.equal(run({credit_spread:-1},{joint:null}).primary,7);
 assert.equal(run().primary,null);
});
test("Participation and entropy at both theoretical bounds, no imputation, no future values",()=>{
 for(const same of [false,true]){
  const s=scatter7(2);
  for(const [a,b] of [[1,1],[1,-1],[-1,1],[-1,-1]])add7(s,[a,same?a:b]);
  add7(s,[1,null]);
  for(const k of ["entropy","effective"])assert(Math.abs(rank7(s)[k]-(same?1:2))<1e-10);
  assert.equal(s.skipped,1);
 }
 const p=panel7();
 observe7(p,"2026-12-24",99,i,null);
 assert.equal(metrics7(p).window.effective,null);
 assert.throws(()=>observe7(p,"2026-12-23",90,i,null));
});
test("A single missing market day warns, two halt, NYSE early close and holiday count as one session",()=>{
 const expected="2026-12-29",d={lastLocked:expected,staleSeries:[{ticker:"HYG",lastDate:"2026-12-28"}]};
 assert.equal(coreDelay7(d,expected,null,map).hard,false);
 d.staleSeries[0].lastDate="2026-12-24";
 assert.equal(coreAge7(d,expected,map).lag,2);
 assert.match(coreDelay7(d,expected,null,map).text,/Fail-Closed Halt.*HYG/);
 const s=sessions[map.get("2026-12-24")];
 assert.equal(new Date(s[2]*1000).toISOString(),"2026-12-24T18:00:00.000Z");
 assert.equal(coreDelay7({lastLocked:expected},expected,{day:expected,state:"verified"},map,coreAge7(d,expected,map)),null);
});
test("Prospective gates count only on-time original observations and high-water resets across ten years",()=>{
 const dates=sessions.filter(([day])=>day>="2027-01-01"&&day<"2037-01-01");
 const rows=dates.map(([day,,close],k)=>({day,origin:day,at:new Date(close*1000+3600000).toISOString(),spy:[1,2,3].includes(k)?80:100,weight:0,engine:"v4.6.5"}));
 const check=()=>prospective7(sessions,rows,dates.at(-1)[2]+7200,gate);
 assert.equal(check().bears,1);assert(!check().eligible);
 rows[7].spy=80;assert(check().eligible);
 rows[5].at=rows[6].at;assert(!check().eligible);
 assert.equal(check().gaps,1);
 assert.equal(prospective7(sessions,rows,Date.parse("2026-12-31")/1000,gate).accepted,0);
});
test("No substitutions in the deployed intelligence read, no writes and no research authority",async()=>{
 const realNow=Date.now,realFetch=globalThis.fetch;
 const k=await (await import("./ui-fixture.cjs")).default();
 try{
  const before=k.db.prepare("SELECT total_changes() n").get().n;
  const res=await k.get("/api/independence","quant");
  const x=await res.json();
  assert.equal(x.changes_the_share,false);
  assert.deepEqual([x.alert_authority_pct,x.confidence_change,x.allocation_authority_pct],[0,0,0]);
  assert.equal(x.journal.accepted,0);
  assert.deepEqual(x.metrics,json("evidence/benchmark7.json").metrics);
  assert.equal(x.matrix.primary,7);
  assert.equal(k.db.prepare("SELECT total_changes() n").get().n,before);
 }finally{Date.now=realNow;globalThis.fetch=realFetch;k.db.close();}
});
