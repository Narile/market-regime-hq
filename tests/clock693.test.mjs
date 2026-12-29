// Date, clock, and version boundaries for the comparison. Exercise the shipped
// presentation primitives and the real server assessment without feed calls.
import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {api,initial,setup,sessions,ts,datedReading} from "./helpers.mjs";

const signals=readFileSync("app/signals.js","utf8");
const live=readFileSync("app/intelligence-live.js","utf8");
const dates=sessions.map(r=>r[0]), index=new Map(dates.map((d,i)=>[d,i]));
const load=Function("spec","dates","indexByDay","validIntelligence","bundle","now","instant",
  live.slice(live.indexOf("function intelligenceClose"),live.indexOf("function scopedEvidence"))+
  signals.slice(signals.indexOf("const finiteReading"),signals.indexOf("function signalRows"))+
  signals.slice(signals.indexOf("const closeStudies"))+
  ";return {savedColumn,priceColumn,datedReports,intelligenceClose}");
const day="2026-12-28", preceding="2026-12-24", preview="2026-12-29", start=ts("2026-12-29T14:47:11Z");
const app=(elapsed=0)=>load({engineVersion:"v4.6.5"},dates,index,()=>true,
  {day:preview,as_of:"2026-12-29T14:47:11Z"},()=>start+elapsed,ts);
const sample={as_of_et:day,display_inputs:{vix_gap:-2.3,move_gap:5,rv20:20.28,c06_cnt:3,gold:-10},
  display_evidence:{session:day,engine:"v4.6.5",version:"hq-close-1",dates:{move:day,vix:day}},
  macro:{tile11:{gld_126:-.11},sources:{GLD:{usable:true,date:day}}}};
test("Match close and preview by exact exchange date across the Christmas gap and reversed arrival order",()=>{
  const {intelligenceClose,datedReports}=app(),old={as_of_et:preceding};
  assert.equal(intelligenceClose({day:preview,lastLocked:day}),day);
  assert.equal(intelligenceClose({day:preview,lastLocked:preceding}),null);
  assert.deepEqual(datedReports(day,old,sample),{current:sample,prior:old});
  assert.deepEqual(datedReports(preview,sample,old),{current:null,prior:sample});
});
test("Do not mix studies, late releases, missing fields, future dates, or unknown evidence versions",()=>{
  const saved=(key,patch={})=>app().savedColumn(day,{...sample,...patch},false,null)({key});
  assert.equal(saved("physical").n,-11);
  assert.equal(saved("gold").n,-10);
  assert.equal(saved("sectors").state,"Stored");
  assert.equal(saved("equityVol",{missing_inputs:["MOVE"]}).n,-2.3);
  assert.equal(saved("bondVol",{missing_inputs:["MOVE"]}).state,"Missing");
  assert.equal(saved("rv",{stale_sources:[{id:"rv20",as_of:preceding}]}).state,"Late");
  for(const p of [{session:preceding},{engine:"future"},{version:"other"},{dates:{vix:preview}}]){
    const v=saved("equityVol",{display_evidence:{...sample.display_evidence,...p}});
    assert.equal(v.state,"Conflict");
    assert.equal(v.n,null);
  }
});
test("Age approximate ETF previews only after 120 seconds and leave closing studies pending",()=>{
  const row={key:"trend",current:0};
  assert.equal(app(120).priceColumn(row,preview,true).state,"");
  assert.equal(app(121).priceColumn(row,preview,true).state,"Late");
  assert.equal(app().priceColumn({key:"rv",current:null},preview,true).state,"Awaiting close");
});
for (const [bad,good] of [["move","vix"],["vix","move"]]) {
  test("Missing or inconsistent "+bad+" preserves "+good+" only, and holds the joint state",async()=>{
    const {env}=setup();
    await api.seedClose(env.DB,ts("2026-12-26T18:00Z"));
    const snap=datedReading(day), now=ts(snap.as_of);
    await api.saveReading(env.DB,now,snap,initial,initial);
    const goodBundle=api.expose(await api.readBundle(env,now,false),"base_me",now);
    for(const variant of ["absent","gap"]){
      const b=structuredClone(goodBundle);
      if(variant==="absent") b.inputs[bad]=b.inputs[bad+"MA"]=null;
      else b.result[bad+"_gap"]+=1;
      const view=api.displayBundle(api.assessReading(b,now));
      const shown=api.viewOf(view,b.mode,now);
      assert.equal(view.inputs[bad],null);
      assert.equal(view.inputs[good],goodBundle.inputs[good]);
      assert.ok(Number.isFinite(shown.result[good+"_gap"]));
      assert.equal(shown.result[bad+"_gap"],null);
      assert.equal(shown.result.t11_tailwind,null);
      assert.equal(view.activeEquityPct,goodBundle.activeEquityPct);
    }
  });
}
test("An interrupted growth history needs all 127 sessions, including the oldest bar",()=>{
  const i=index.get(day), window=dates.slice(i-126,i+1);
  const m=Object.fromEntries(["XLI","XLU","UUP"].map(s=>[s,new Map(window.map(d=>[d,100]))]));
  const full=api.growthAt(m,i);
  assert.ok(full);
  for (const k of Object.keys(m)) {
    for(const d of window){
      m[k].delete(d);
      assert.equal(api.growthAt(m,i),null,k+" "+d);
      m[k].set(d,100);
    }
    assert.deepEqual(api.growthAt(m,i),full);
  }
});
