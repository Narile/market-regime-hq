import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sessions,setup} from "./helpers.mjs";
import {pairTape7,observePair7,pairedResult7,dimensions7} from "../worker/independence.mjs";
const read=f=>readFileSync(f,"utf8"),src=read("dist/server/index.js").split("export default {")[0];
const {w,route,seed}=Function(src.replace("return {trained,dispatch,report","return {seed,ewMacroCase,trained,dispatch,report")+
 ";return {w:earlyWarning,route,seed:independenceSeed}")();
const ui=Function("benchmark7","esc","ovIcon",read("app/parts.js")+"\n"+
  read("app/independence.js").replace("return {page,glance,summary","return {pairedView,page,glance,summary")+
  "\n"+read("app/early-warning.js")+";return {ew:earlyWarningView,overlap:independenceView}")({paired:seed.paired.archive},String,()=>"");
const close=(x,y)=>assert(Math.abs(x-y)<1e-9,JSON.stringify({x,y}));
test("Fixed common dates. Archive API and research panel reproduce the reference without changing the original rank",async t=>{
  const old=Date.now,get=global.fetch;
  const h=await (await import("./ui-fixture.cjs")).default();
  t.after(()=>{Date.now=old;global.fetch=get;h.db.close()});
  const x=await (await h.get("/api/independence","quant")).json();
  assert.deepEqual(x.metrics,JSON.parse(read("evidence/benchmark7.json")).metrics);
  assert.equal(x.metrics.window.effective.toFixed(6),"1.721867");
  const {archive:a,latest}=x.pairEvidence;
  assert.deepEqual([a.windows,a.normal.windows,a.stress.windows],[4630,3020,1610]);
  assert.equal(a.last.status,"archive");
  assert.equal(a.last.matched,63);assert.equal(a.last.sessions,67);
  assert.deepEqual(a.last.excluded,["2026-10-12","2026-10-13","2026-11-11","2026-11-12"]);
  assert.deepEqual([a.last.from,a.last.through],["2026-09-22","2026-12-24"]);
  assert.equal(a.last.days.length,63);assert.deepEqual(latest,a.last);
  close(a.last.levels.effective,1.781837052121712);close(a.last.changes.effective,3.9110355050840417);
  close(a.normal.levels.effective,3.0706405532790066);close(a.normal.changes.effective,4.7608300459906845);
  close(a.stress.levels.effective,2.6707991580451393);close(a.stress.changes.effective,4.755783773639061);
  close(a.stress.levels.meanAbs,.46805599132686704);close(a.stress.changes.meanAbs,.2410105148941642);
  for (const [key,rho] of [["levels",-.8498802732464368],["changes",-.8427332430752745]]) {
    const p=a.stress[key].largest[0];
    assert.deepEqual([p.a,p.b],["trend_diff","vix_gap"]);close(p.rho,rho);
  }
  const html=ui.overlap.pairedView(x);
  for(const text of ["1.78 / 3.91","63 pairs over 67 sessions","Oct 13","Nov 12","4,630","−0.85","−0.84","Archive"])
    assert(html.includes(text),text);
  t.diagnostic(JSON.stringify({normal:a.normal,stress:a.stress,archive:a.last}));
});
test("A gap breaks two pairs. Either flat matrix suppresses both results",()=>{
  const days=sessions.slice(-80).map(([d])=>d);
  for(const fault of ["gap","missing","flat level","flat change","none"]){
    const tape=pairTape7();
    for(const [i,d] of days.entries()){
      if(i===30&&fault==="gap")continue;
      const input=Object.fromEntries(dimensions7.map((s,j)=>[s,Math.sin(i*(j+1))]));
      if(fault==="flat level")input.rv20=1;
      if(fault==="flat change")input.rv20=i;
      if(fault==="missing"&&i===30)input.rv20=null;
      observePair7(tape,d,days[i-1],input,i<23);
    }
    const x=pairedResult7(tape,days.at(-1),days,"verified");
    if(fault.startsWith("flat")){
      assert.equal(x.status,"unavailable");assert.equal(x.levels,null);assert.equal(x.changes,null);
    }else{
      assert.equal(x.status,"mixed");
      assert.deepEqual(x.excluded,fault==="none"?[]:days.slice(30,32));
      const html=ui.overlap.pairedView({pairEvidence:{latest:x},metrics:{through:x.through}});
      assert(html.includes(x.archived+" historical pairs"));
      assert(html.includes(x.levels.effective.toFixed(2)+" / "+x.changes.effective.toFixed(2)));
    }
    assert.equal(pairedResult7(tape,days.at(-1),days,"unavailable").levels,null);
  }
});
const stamp=s=>new Date(s*1000).toISOString();
const model="ew_bench_lights_sma200_vix", i0=sessions.findIndex(x=>x[0]==="2026-12-31");
async function origin(i,problem){
  const [day,,end]=sessions[i], at=stamp(end+4500);
  const core={share:100,trend:"GREEN",credit:"GREEN",dist:1,spread:.3};
  const ok=!["core","both"].includes(problem);
  const info={verified:ok,checked:{source:ok?{review:"verified"}:null},
    holding:{source:{review:"verified"},pct:100},core};
  const bars=sessions.slice(i-324,i+1).map(([d])=>[d,d===day?94:100,100]);
  const missing=!["healthy","core"].includes(problem);
  const dgs={value:3},window=Array.from({length:64},()=>dgs);
  const term={value:.4,lag_business_days:5,lag_calendar_days:7};
  const data={day,spy:94,spot_vix:20,vix:{obs_date:day,cboe:20,yahoo:20,value:20},
    macro:{stale:missing,dgs10:dgs,dgs10_window:window,threefytp10:missing?null:term},
    anchor:w.anchorEW(bars),fast:w.clusterEW(20,22,.9),prices:{spy:{bars,received:at}}};
  if(problem==="two")window[1]=null;
  if(problem==="price")data.prices.spy=null;
  const ready=ok&&!missing;
  const estimates=w.escalationEW(w.seed.training,100,[1,1,1,20,6,.3],ready,500,ready?await w.trained(100):null);
  const input=w.packet(model,data,info,null,false,estimates,false);
  return input;
}
test("Counterfactual only. No macro-only label when sample support is absent",async()=>{
  const x=await origin(i0,"optional");
  const meta={as_of_close_date:sessions[i0][0],recorded_at_utc:stamp(sessions[i0][2]+6000),verification_passed:true};
  assert.equal(w.ewMacroCase(x,meta,[]),null);
  assert.equal(w.ewMacroCase(x,{...meta,recorded_at_utc:stamp(sessions[i0+1][1])}),null);
  assert.equal(w.ewMacroCase({...x,proof:{review:"pending"}},meta),null);
  assert.equal(w.ewMacroCase(x,{...meta,verification_passed:false}),null);
  assert.equal(w.ewMacroCase(x,{...meta,recorded_at_utc:stamp(sessions[i0][2]+10)}),null);
});
test("Sealed EW evidence counts macro blocks once, excludes mixed retries, keeps Fast shock a single reading",async t=>{
  const h=setup(),db=h.env.DB;
  t.after(()=>h.db.close());
  for(const f of ["0027_severe","0028_sd2","0037_early_warning"])h.db.exec(read("drizzle/"+f+".sql"));
  let now;
  h.db.function("strftime",(format,time)=>stamp(now));
  const cases=["core","both","price","mixed","optional","two","healthy"];
  for(const [j,key] of cases.entries()){
    const i=i0+j,day=sessions[i][0];
    now=sessions[i][2]+6000;
    const x=await origin(i,key);
    const row=await w.seal(db,model,day,()=>now,x);
    assert.equal((await w.seal(db,model,day,()=>now+5,null)).digest,row.digest);
    if(key==="mixed")h.db.prepare("INSERT INTO hq_ew_check(model_id,day,version,status) VALUES(?,?,'hq-ew-v1.0.0','FAILED')").run(model,day);
  }
  const before=h.db.prepare("SELECT total_changes() n").get().n;
  const get=async()=>(await route(h.req("/api/research/early-warning"),h.env,h.ctx,now,()=>now)).json();
  const out=await get(),v=out.macroCoverage;
  assert.deepEqual(v,(await get()).macroCoverage);
  assert.equal(h.db.prepare("SELECT total_changes() n").get().n,before);
  assert.equal(v.denominator,3);assert.equal(v.blocked,2);
  assert.deepEqual(v.eligible.map(x=>x.day),sessions.slice(i0+4,i0+7).map(x=>x[0]));
  assert.deepEqual(v.eligible.map(x=>x.missing.map(m=>m.series)),[["THREEFYTP10"],["DGS10","THREEFYTP10"],[]]);
  assert.equal(v.excluded.length,4);assert.equal(v.allocation_authority_pct,0);
  const html=ui.ew.render(out);
  for(const label of ["2 of 3","10-year Treasury history","Term premium unavailable","Rounded mean of three historical ranks","0–100 scale","One reading"])
    assert(html.includes(label),label);
  h.env.HQ_MACRO_COVERAGE_DISABLED="1";
  const off=await get();
  assert.deepEqual(off.macroCoverage,{disabled:true});
  assert.deepEqual(off.records,out.records);
  assert.equal(h.db.prepare("SELECT total_changes() n").get().n,before);
  assert(!ui.ew.render(off).includes("Term premium unavailable"));
  assert.equal(ui.overlap.pairedView({pairEvidence:{disabled:true}}),"");
  t.diagnostic(JSON.stringify(v));
});
