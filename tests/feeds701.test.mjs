import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
import {api,setup,sessions,ts,initial,datedReading} from "./helpers.mjs";
import {equityGrowth701} from "../worker/capital.mjs";
import {macroStep,macroSample,macroUnpack} from "../worker/macro.js";
import {sectorReading} from "../worker/split/dispersion.mjs";
const js=name=>read("worker/"+name+".js","utf8");
const json=name=>JSON.parse(read("seed/"+name+".json","utf8"));
const seed=json("repair701"),dates=sessions.map(s=>s[0]),idx=new Map(dates.map((d,i)=>[d,i]));
const fred=Function(js("publications")+";return publications701")();
const {reviewed701,priorDispersion701}=Function("repairSeed701","dates","indexByDay","contextTape","sectorSymbols",
 "macroSample","macroStep","contextRules","instant","positive","percentChange",
 [js("context610"),js("context610-feed"),js("feed-repair"),"return {reviewed701,priorDispersion701}"].join("\n"))(
 seed,dates,idx,json("context610"),json("spec").tier_3_tactical_radar_info_only.signals.c06.symbols,
 macroSample,macroStep,{sectorReading},ts,x=>Number.isFinite(x)&&x>0,(x,y)=>100*(x/y-1));
const now=ts(seed.received)+1;
test("FRED retries invalid and failed responses, retains original clock and refuses an older overwrite",async t=>{
 const {env,db}=setup();t.after(()=>db.close());
 const delays=[],settings=[],key="THREEFYTP10",csv="observation_date,"+key+"\n2026-12-24,0.8966\n";
 let n=0;
 const run=get=>fred.load(key,env.DB,{apiKey:"test",get,delay:async ms=>delays.push(ms)});
 const first=await run(async(url,o)=>{
   assert.equal(new URL(url).origin,"https://api.stlouisfed.org");assert.equal(new URL(url).searchParams.get("series_id"),key);
   settings.push(o);
   if(!n++)throw Error("timeout");
   return Response.json({count:1,offset:0,observations:[{date:"2026-12-24",value:n===2?".":"0.8966"}]});
 });
 assert.equal(first.csv,csv);
 assert.equal(settings.length,3);assert.ok(settings.every(s=>s.headers["User-Agent"]&&s.signal));
 assert.deepEqual(delays,[250,500]);
 for(const bad of ["","error","DATE,"+key+"\n2026-12-20,2","DATE,DFF\n2026-12-25,1"]){
   const held=await run(async()=>bad.includes("2026-12-20")?Response.json({count:1,offset:0,observations:[{date:"2026-12-20",value:"2"}]}):new Response(bad));
   assert.equal(held.csv,csv);assert.equal(held.received,first.received);assert.equal(held.cached,true);
 }
 assert.equal(db.prepare("SELECT count(*) n FROM hq_observation_cache").get().n,1);
});
test("The reviewed close restores dated term, gold, IWM and IEF on the matching revision only",()=>{
 const raw={day:seed.day,inputs:{iwm_status:"unavailable",ief_worst:.43222291},prints:{spy:seed.spy},
   macro:[[.71,null,0,0],[0,null,0,0],[0,null,0,0],["2026-12-28",null,seed.day,seed.day],null,null,2.87,null]};
 const saved=structuredClone(raw);
 const r=reviewed701(raw,seed.revision,now);
 assert.deepEqual(raw,saved);
 assert.equal(reviewed701(raw,seed.revision,now-2),raw);
 assert.equal(reviewed701(raw,seed.revision+1,now),raw);
 assert.equal(reviewed701({...raw,day:"2026-12-30"},seed.revision,now).inputs.iwm_spy,undefined);
 const macro=macroUnpack(r.day,r.macro);
 assert.equal(macro.tile10.halted,false);
 assert.equal(macro.sources.THREEFYTP10.date,"2026-12-24");
 assert.equal(macro.sources.THREEFYTP10.value,.8966);
 assert.ok(Number.isFinite(macro.tile10.d_tp126));
 assert.equal(macroUnpack("2027-01-04",r.macro).tile10.halted,true);
 assert.equal(r.inputs.iwm_spy.toFixed(2),"-0.75");assert.equal(r.context67.gold.toFixed(2),"-13.20");
 assert.equal(r.inputs.ief_worst_date,"2026-11-05");
 assert.equal(r.inputs.ief_worst_day.toFixed(2),"0.34");
});
test("Sector reconstruction needs the additional day and cannot modify a frozen crossing",()=>{
 const data={day:seed.day,as_of:seed.received,escalation:{crossing:true,prior_dispersion:{state:"Unavailable"}}};
 priorDispersion701(data,now);assert.equal(data.escalation.prior_dispersion.state,"Unavailable");
 data.escalation.crossing=false;priorDispersion701(data,now);
 assert.equal(data.escalation.prior_dispersion.day,"2026-12-28");
 assert.equal(data.escalation.prior_dispersion.state,"Clear");
});
test("Equity liabilities use four quarters, a 75-day lag from quarter-end, 105-day expiry and an inclusive line",()=>{
 const get=(rows,d)=>equityGrowth701(new Map(rows),d,Date.parse(d));
 assert.equal(get(seed.equity,"2026-12-13").period,"2026-04-01");
 const q=get(seed.equity,"2026-12-29");
 assert.equal(q.period,"2026-07-01");assert.equal(q.released,"2026-12-14");
 assert.equal(q.age,15);assert.equal(q.yoy,100*(84181482/70533574-1));assert.equal(q.state,"Elevated");
 assert.equal(get(seed.equity,"2027-03-29").age,105);
 assert.equal(get(seed.equity,"2027-03-30").value,null);
 assert.equal(get([["2025-07-01",200],["2026-07-01",217]],"2026-12-14").state,"Elevated");
 assert.equal(get([["2025-07-01",200],["2026-07-01",216]],"2026-12-14").state,"Clear");
 assert.equal(get([["2026-07-01",217]],"2026-12-14").state,"Unavailable");
});
test("In market hours the default snapshot uses the prior lock, aliases agree, and preview stays independent",async t=>{
 const {db,env,send}=setup();t.after(()=>db.close());
 const clock=ts("2026-12-28T20:30:00Z");
 await api.seedClose(env.DB,clock,env);
 const preview=datedReading("2026-12-28",{},false);
 preview.as_of=new Date(clock*1000).toISOString();
 db.prepare("INSERT OR REPLACE INTO sync45(id,started,finished,intraday) VALUES(1,?,?,?)").run(clock,clock,JSON.stringify(preview));
 const read=async p=>(await send("/api/"+p,null,{},clock)).json();
 const live=await read("snapshot"),alias=await read("regime-snapshot");
 assert.equal(live.day,initial.day);assert.equal(live.locked,true);assert.deepEqual(live,alias);
 assert.equal(live.inputs.spy,initial.inputs.spy);assert.equal(live.releaseVersion,"v7.4.1-board");assert.equal(live.engineVersion,"v4.6.5");
 assert.equal((await read("snapshot?view=intraday")).day,"2026-12-28");
 assert.deepEqual(await read("ledger"),await read("ledger/verify"));
});
