import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {treasuryClosed} from "../worker/split/adapter.mjs";
import worker from "../dist/server/index.js";
const read=file=>readFileSync(file,"utf8");
const dates=JSON.parse(read("seed/sessions.json")).map(d=>d[0]);
const index=new Map(dates.map((d,i)=>[d,i]));
const sectors=JSON.parse(read("seed/spec.json")).tier_3_tactical_radar_info_only.signals.c06.symbols;
const day="2026-12-31", t=index.get(day), green={trend:true,credit:true};
const {evaluate,states,sequence,feeds}=Function("dates","indexByDay","sectorSymbols","contextRules",read("worker/regime-radar.js")+";return regimeRadar720")(dates,index,sectors,{treasuryClosed});
const {advance}=Function("hqParts","indexByDay",read("app/regime-radar.js")+";return regimeView720")({},index);
const {stored,fred,yahoo}=Function("positive","dates","indexByDay","sectorSymbols","regimeRadar720","decodePrices",read("worker/regime-inputs.js")+";return regimeInputs720")(x=>Number.isFinite(x)&&x>0,dates,index,sectors,{funds:["XLP"]},b=>b.mock);
function fixture(){
 const src={};
 for(const k of feeds){
   const series=dates.slice(t-800,t+1).map((d,i)=>[d,({DFII10:1,BAA10Y:2,"^VIX":20,GLD:100+i%7,TLT:100+i%9})[k]??100]);
   src[k]={source:"Test",rows:new Map(series),raw:new Map(series)};
 }
 return src;
}
test("Assembled page executes as valid JavaScript and bears the active stamp",async()=>{
 const html=await(await worker.fetch(new Request("https://hq.test/?mode=quant&today=home"),{},{})).text();
 assert.match(html,/v7\.4\.1-board/);
 const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].filter(m=>m[1].includes("regimeView720"));
 assert.equal(scripts.length,1);new vm.Script(scripts[0][1]);
});
test("QA-1 and all overlapping shock states",()=>{
 const b={baa_wide:true,vix_elev:true,xly_lag:true,rsp_lag:true};
 assert.equal(states({...b,core_green:false}).shock,"Muted");
 assert.equal(states({...b,core_green:true}).shock,"Air pocket");
 assert.equal(states({...b,core_green:true,baa_wide:false}).shock,"Chop watch");
 assert.equal(states({...b,core_green:true,vix_elev:false}).shock,"Calm");
 const src=fixture();
 src.BAA10Y.rows.set(day,3);src["^VIX"].rows.set(day,21);src.IWM.rows.set(day,90);
 for(const c of [{trend:false,credit:false},{trend:true,credit:false},{trend:false,credit:true}])assert.equal(evaluate(day,c,src).states.shock,"Muted");
 assert.equal(evaluate(day,green,src).states.shock,"Air pocket");
});
test("QA-2 stricter confirmation and washout suppression",()=>{
 const b={eq_washout:true,dfii10_shock:true};
 assert.equal(states(b).stress,"Neutral");
 for(const k of ["credit_red","dxy_surge","move_spike"])assert.equal(states({...b,[k]:true,def_seq_lead:true}).stress,"Macro shock");
 assert.equal(states({...b,def_seq_lead:true}).stress,"Defensive sequence");
 assert.equal(states({eq_washout:true}).stress,"Washout bounce");
 assert.equal(states({eq_washout:true,move_spike:true}).stress,"Neutral");
 assert.equal(states({bond_gold:true}).hedge,"Quiet");
 assert.equal(states({bond_gold:true,dfii10_shock:true}).hedge,"Bond hedge risk");
 assert.equal(states({dxy_six:true,gold_above:true}).hedge,"Bond hedge risk");
 const s=fixture();s.IWM.rows.set(day,91);s.DFII10.rows.set(day,1.5);
 let x=evaluate(day,green,s);
 assert.equal(x.legs.eq_washout,true);assert.equal(x.states.stress,"Neutral");
 assert.equal(x.legs.move_spike,false);assert.equal(x.legs.vix_elev,false);
 s["DX-Y.NYB"].rows.set(day,105);assert.equal(evaluate(day,green,s).states.stress,"Macro shock");
 s["DX-Y.NYB"].rows.set(day,106);assert(evaluate(day,green,s).legs.dxy_six);
 s.IWM.rows.set(day,92);assert(!evaluate(day,green,s).legs.eq_washout);
 s.IWM.rows.set(day,90);s.XLI.rows.set(day,102);s.XLE.rows.set(day,102);assert(!evaluate(day,green,s).legs.eq_washout);
});
test("Defensive rotation uses fresh crossings with inclusive 5–30 session lead and 21-session life",()=>{
 for(const age of [0,20,21])for(const lead of [4,5,30,31]){
  const tape=n=>new Array(n).fill(100),raw=tape(221),x=tape(115),u=tape(115);
  raw.fill(90,220-age);x.fill(90,114-age-lead);
  assert.equal(sequence(raw,x,u),age<21&&lead>=5&&lead<=30);
 }
});
test("Causal adjusted data, real-yield carry and stale/missing fail closed",()=>{
 const src=fixture(),baseline=evaluate(day,green,src);
 assert.equal(baseline.status,"Ready");
 for(const k of feeds)src[k].rows.set(dates[t+1],500);
 assert.deepEqual(evaluate(day,green,src),baseline);
 src.SPY.raw.set(day,82);assert.equal(evaluate(day,green,src).legs.rsp_lag,false);
 src.DFII10.rows.delete(day);assert.equal(evaluate(day,green,src).as_of.DFII10,dates[t-1]);
 for(let i=0;i<6;i++)src.DFII10.rows.delete(dates[t-i]);
 assert.equal(evaluate(day,green,src).status,"Data stale");
 const u=fixture();for(let j=0;j<3;j++)u.GLD.rows.delete(dates[t-j]);
 assert.equal(evaluate(day,green,u).status,"Data stale");
 const m=fixture();m.GLD.rows.delete(dates[t-22]);assert.equal(evaluate(day,green,m).transition,false);
 const z=fixture();z["^MOVE"].rows.delete(dates[t-756]);assert.equal(evaluate(day,green,z).status,"Incomplete");
 const p=fixture();p["^MOVE"].rows.set(day,101);assert(evaluate(day,green,p).legs.move_spike);
 assert.equal(evaluate(day,null,p).status,"On hold");
});
test("QA-3 deduplicates repeated states through reloads and corrections, rearms at 21 trading sessions",()=>{
 const at=(d,state,o)=>advance(o,{day:dates[t+d],states:{stress:state},transition:true,status:"Ready"});
 let x=at(-1,"Neutral",{});x=at(0,"Macro shock",x);assert(x.records.stress.event);
 assert.deepEqual(at(0,"Macro shock",x),x);
 x=at(1,"Macro shock",x);assert.equal(x.records.stress.onset,day);assert(!x.records.stress.event);
 assert.equal(advance(x,{day:dates[t+2],transition:false}),x);
 for(let i=2;i<21;i++){
   x=at(i,i%2||i===20?"Neutral":"Macro shock",x);assert(!x.records.stress.event);
 }
 x=at(21,"Macro shock",x);assert(x.records.stress.event);
 assert(!at(24,"Washout bounce",x).records.stress.event);
});
test("Source validation rejects mismatched instruments, raw adjusted substitutions, duplicates and future dates",()=>{
 const series={symbol:"XLP",through_day:day,source:"Tiingo EOD",bars:JSON.stringify([[day,100,88]])};
 assert.equal(stored("XLP",day,series).rows.get(day),88);
 assert.equal(stored("RSP",day,series),null);
 assert.equal(stored("XLP",day,{...series,bars:JSON.stringify([[day,2,null]])}),null);
 const body={chart:{result:[{meta:{symbol:"XLP",currency:"USD"}}]},mock:[[day,{close:80}]]};
 assert.equal(yahoo("XLP",day,body).rows.size,0);
 assert.equal(yahoo("TLT",day,body),null);
 const f={offset:0,count:2,observations:[{date:day,value:"2.1"},{date:dates[t+1],value:"3.5"}]};
 assert.equal(fred("BAA10Y",day,f).rows.size,1);
 assert.equal(fred("BAA10Y",day,{...f,count:3}),null);
 f.observations.reverse();assert.equal(fred("BAA10Y",day,f),null);
});
test("QA-4 no Core, ledger, settlement or order references and no writes from the new endpoint",async()=>{
 for(const file of ["model","ledger","launch","primary-policy","market","delivery","audit","operations","validation","eod-provider","providers","reconcile"])
   assert.doesNotMatch(read("worker/"+file+".js"),/regimeInputs720|regimeRadar720|regime-radar/);
 for(const file of ["regime-inputs","regime-radar"])
   assert.doesNotMatch(read("worker/"+file+".js"),/\b(INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP)\b|TIINGO_API_KEY|\.run\(/);
 assert.equal((await worker.fetch(new Request("https://hq.test/api/research/regime-radar",{method:"POST"}),{},null)).status,400);
 assert.equal((await worker.fetch(new Request("https://hq.test/api/research/regime-radar?symbol=SPY"),{},null)).status,400);
});

test("Actual historical MOVE closures supply 756 distinct prior observations without carrying bond prices",()=>{
 const s=fixture(), rows=JSON.parse(read("seed/t11-history.json")).MOVE;
 const prior=Object.keys(rows).at(-1), i=index.get(prior);
 const gaps=dates.slice(i-756,i).filter(d=>!rows[d]);
 assert.equal(gaps.length,6);
 assert(gaps.every(treasuryClosed));
 s["^MOVE"].rows=new Map(Object.entries(rows));
 const result=evaluate(prior,green,s);
 assert.equal(result.status,"Ready");
 const history=Object.entries(rows).filter(([d])=>d<prior).slice(-756).map(([,v])=>v).sort((a,b)=>a-b);
 assert.equal(result.legs.move_spike,rows[prior]>history[604]);
 s["^MOVE"].rows.delete(dates[i-2]);
 assert.equal(evaluate(prior,green,s).status,"Incomplete");
});
