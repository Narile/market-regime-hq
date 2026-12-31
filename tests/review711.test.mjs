import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(p,"utf8");
const src=read("dist/server/index.js");
const {review711,reviewSeed711:seed,archive704,observations91}=Function(src.slice(0,src.lastIndexOf("export default"))+
  ";return {review711,reviewSeed711,archive704,observations91}")();
const now=Date.parse(seed.at)/1000+1;
test("Same-session review checks all 12 adjusted closes and rejects late, dependent or disputed evidence",()=>{
 const checks=review711.validate(seed,now);
 assert.equal(checks.length,14);
 assert.equal(new Set(checks.map(c=>c.symbol)).size,14);
 assert.ok(checks.every(c=>c.bps<.001&&c.yahooDate===seed.day&&c.tiingoDate===seed.day));
 assert.throws(()=>review711.validate(seed,now-5));
 for(const key of ['SPY','HYG','XLU']){
   const copy=structuredClone(seed);
   copy.prices[key][0]*=1.003;
   assert.throws(()=>review711.validate(copy,now));
   copy.prices[key]=seed.prices[key];copy.sources[key].tHash=copy.sources[key].yHash;
   assert.throws(()=>review711.validate(copy,now));
 }
});
test("UUP distribution gap retains the native Tiingo reading, independently dated and zero weight",()=>{
 const g=review711.growth(seed,archive704.panels['growth-dollar'].growth_dollar_quad);
 assert.equal(g.allocation_authority_pct,0);
 assert.equal(g.as_of_live,seed.day);
 assert.equal(g.verification.uup_divergence_warning,true);
 assert.equal(g.verification.tiingo_distance_pct.toFixed(4),"6.1277");
 assert.equal(g.verification.yahoo_distance_pct.toFixed(4),"3.7807");
 assert.ok(g.verification.uup_divergence_bps>150);
});
test("Capital observations show their period without manufacturing a receipt or research eligibility",()=>{
 const day=seed.day,r={period:"2026-12-16",series:"TOTCI",history_only:true,eligible:false,
   allocation_authority_pct:0,value:.07,state:"Clear",released:"2026-12-28"};
 const sample=()=>observations91.fields(day,{day,capital:{TOTCI:r},changes_the_share:false,allocation_authority_pct:0},null,null,seed.at).TOTCI;
 const a=sample();assert.equal(a.verified_through,r.period);assert.equal(a.available_at,r.released);
 assert.equal(a.received_at,null);assert.equal(a.eligible,true);
 assert.deepEqual(a.eligibility,{display:true,scoring:false,decision:false,study:false,alert:false});
 r.disputed=true;assert.equal(sample().verified_through,null);assert.equal(sample().value,null);
});
