import assert from "node:assert/strict";
import fs from "node:fs";
const src=file=>fs.readFileSync(file,"utf8");
const tape=JSON.parse(src("seed/context610.json"));
const dates=JSON.parse(src("seed/sessions.json")).map(x=>x[0]).filter(x=>x<=tape.day);
const symbols="XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ");
import { rulesSource } from "../scripts/split-build.mjs";
const contextRules=Function("return "+rulesSource())();
const api=Function("contextRules","positive","sectorSymbols",src("worker/context610.js")+src("worker/context610-feed.js")+
  ";return {joint610,rates610,dispersionDay610,dispersion610,crossing610,verifiedDaily610}")(contextRules,n=>Number.isFinite(n)&&n>0,symbols);
const {joint610,rates610,dispersionDay610,dispersion610,crossing610,verifiedDaily610}=api;
const vs=Array.from({length:756},(_,i)=>[i,90,15]);
const vol=(m,v)=>joint610([...vs,[756,m,v]],756);
assert.equal(vol(91,16).state,"Stress");
assert.equal(vol(90,16).state,"Clear");
assert.equal(vol(91,15).state,"Clear");
assert.equal(vol(null,15).state,"Unavailable");
vs[0][1]=null;
assert.equal(vol(91,16).state,"Unavailable");
vs.unshift([-1,90,15]);
assert.equal(vol(91,16).move_p80,90);
const fred=Object.fromEntries(Object.entries(tape.fred).map(([k,v])=>[k,new Map(v)]));
const cutoff="2026-12-29T23:00:00.000Z";
const rates=()=>rates610(dates,contextRules.rateTable(dates,Object.fromEntries(Object.entries(fred)
  .map(([series,map])=>[series,Array.from(map,([day,n])=>({series,day,value:+n.toFixed(8),accepted:true,
    vintage:"fixture",receivedAt:cutoff}))]))),cutoff);
assert.equal(rates().curve.asOf,"2026-12-24");
assert.deepEqual(rates().curve.days,["2026-12-18","2026-12-21","2026-12-22","2026-12-23","2026-12-24"]);
assert.equal(rates().tightening.real_date,"2026-12-28");
assert.equal(rates().tightening.real_base,"2026-09-28");
assert.equal(rates().tightening.real_bps,-3);
assert.equal(rates().tightening.breakeven_bps,-17);
assert.equal(rates().curve_bps,87.8);
for (const key of ["DFII10","T10YIE","DGS10","DFF"]) fred[key].set(dates.at(-1),-900);
assert.equal(rates().tightening.real_bps,-3);
assert.equal(rates().curve_bps,87.8);
for(const [real,inf,expected] of [[.15,-.11,"Clear"],[.16,-.10,"Clear"],[.16,-.11,"Tightening"]]){
  for(const [k,x] of [["DFII10",real],["T10YIE",inf]])fred[k].set(dates.at(-2),fred[k].get(dates.at(-65))+x);
  assert.equal(rates().tightening.state,expected);
}
fred.DFII10.delete(dates.at(-2));
assert.equal(rates().tightening.state,"Unavailable");
assert.equal(rates().tightening.real_date,undefined);
fred.DFII10.delete(dates.at(-3));
assert.equal(rates().tightening.state,"Unavailable");
assert.equal(rates().curve_bps,87.8);
assert.equal(dispersionDay610(Array(8).fill([1,1])),null);
assert.equal(dispersionDay610([...Array(8).fill([1,1]),[1,4]]),1);
const quiet=dispersion610(Array(273).fill(0));
assert.equal(quiet.state,"Clear");
const active=dispersion610([...Array(272).fill(0),.21]);
assert.equal(active.state,"High Dispersion");
assert.equal(active.disp_p90,0);
assert.equal(active.disp21,.21/21);
assert.equal(dispersion610(Array(272).fill(.1)).state,"Unavailable");
const q={state:"verified",day:tape.day,yahoo_observations:{},checks:[]};
for(const symbol of symbols){
  q.checks.push({symbol,yahooDate:q.day,tiingoDate:q.day,status:200});
  q.yahoo_observations[symbol]=[dates.at(-2),q.day].map(day=>({day,adj:1,status:"complete",request:"primary"}));
}
assert.equal(verifiedDaily610(q,dates.at(-2)),0);
q.yahoo_reuse={symbols:["XLY"],observed_at:"receipt"};
assert.equal(verifiedDaily610(q,dates.at(-2)),null);
assert.equal(verifiedDaily610(q,dates.at(-2),{at:"receipt",bars:{XLY:[dates.at(-2),q.day].map(day=>({adj:1,bar_at:day+"T14:30:00Z"}))}}),0);
q.state="warning";
assert.equal(verifiedDaily610(q,dates.at(-2)),null);
const scan=(path,spread=0,disp=active)=>{
  const prices=Array(252).fill(99).concat(100,path);
  const calendar=dates.slice(-prices.length);
  return crossing610(prices.map((x,i)=>[calendar[i],0,x]),calendar.at(-1),disp,{bps:spread},calendar);
};
assert.equal(scan([90]).state,"Active");
assert.equal(scan([90.01]).state,"Idle");
assert.equal(scan([80]).skipped,true);
assert.equal(scan([79,90]).state,"Idle");
assert.equal(scan([90],.0001).state,"Idle");
assert.equal(scan([90],null).state,"Unavailable");
assert.equal(scan([90],0,quiet).state,"Idle");
assert.equal(scan([90,91,89]).crossing,false);
assert.equal(scan([90,101,90]).state,"Active");
assert.equal(scan([null,91,89]).state,"Unavailable");
assert([vol(91,16),active,quiet,rates().tightening,scan([90])].every(x=>x.allocation_authority_pct===0));
console.log("PASS · 756 prior observations, lagged FRED, dual-source returns, 252 prior means, first crossing and rearm, 0% weight");
