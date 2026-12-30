// Historical research inputs are supplied separately to this offline program.
// The supplied model definition and data are pinned to the audited artifacts.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import assert from "node:assert/strict";
import {assess,columns,bit} from "./metrics.mjs";
import {prices,sessions,pathDetails} from "./paths.mjs";
import {dimensions} from "./dimensions.mjs";

export const sha256=data=>createHash("sha256").update(data).digest("hex");
const pins={
  "reference/forecast.mjs":"697f0ed7c1fbab38010da7ab460914396ad0bcbf7e0119bf5b0da608d726c0d4",
  "research/seed.csv":"a527b448a1c5d67aa6cd92ca723b7d2f6a7504624548f671a1d4a657845118c0",
  "research/audit-flags.csv":"9c187d051de8f1e803cc3d9e61d3e64be159e92ae427b95c9b9039da7a0cfd83",
  "research/initial-2027Q1.json":"56f8bd0f80d47097ea091a0fb5d3fa65322aeb5f8e96360c590b8e91010fa999"
};
function csv(data){
  const [head,...rows]=data.trim().split("\n").map(s=>s.split(","));
  return rows.map(a=>Object.fromEntries(head.map((k,i)=>[k,
    k==="date"||k==="due" ? a[i] : a[i]===""?null:+a[i]])));
}

export async function historical(kit,priceFile,calendarFile) {
  const source={};
  for(const [name,sha] of Object.entries(pins)){
    source[name]=readFileSync(join(kit,kit==="."?name.replace("reference/","worker/split/").replace("research/","evidence/split/"):name),"utf8").replaceAll("\r\n","\n");
    assert.equal(sha256(source[name]),sha,"changed handoff file "+name);
  }
  // Import the exact checked reference bytes, with no path-dependent resolution.
  const {fitQuarter,quarter,scoreShadow}=await import("data:text/javascript;base64,"+
    Buffer.from(source["reference/forecast.mjs"]).toString("base64"));
  const priceCSV=readFileSync(priceFile,"utf8"), calendarSource=readFileSync(calendarFile,"utf8");
  const calendar=sessions(JSON.parse(calendarSource)), raw=prices(priceCSV);
  const rows=csv(source["research/seed.csv"]), audit=csv(source["research/audit-flags.csv"]);
  const start=calendar.indexOf(rows[0].date),through=rows.at(-1).date;
  assert(rows.length===2761&&audit.length===rows.length&&start>=251);
  assert.equal(through,"2026-12-24");
  let confirmed=0;
  for(const [i,r] of rows.entries()){
    assert.equal(r.date,calendar[start+i]);
    assert.equal(r.date,audit[i].date);
    assert.equal(r.due,rows[i+63]?.date??"");
    const {label,stress,hitDate}=pathDetails(calendar,start+i,raw);
    assert.notEqual(stress,null);
    if(r.due){
      assert.equal(label?.event,r.y63,"mismatched raw SPY outcome at "+r.date);
      confirmed++;
    }else assert.equal(r.y63,null,"unlabelled seed tail must stay unlabelled");
    Object.assign(r,audit[i],{dimValid:r.valid===1,stress,known:r.due,hitDate:r.due?hitDate:null});
  }
  const newFit=fitQuarter(rows,"2027-01-04"), archived=JSON.parse(source["research/initial-2027Q1.json"]);
  assert(newFit.n===2597&&newFit.positives===517);
  const maxDiff=Math.max(...Object.entries(newFit.models).flatMap(([k,m])=>[
    Math.abs(m.intercept-archived.models[k].intercept),
    ...m.beta.map((v,i)=>Math.abs(v-archived.models[k].beta[i]))]));
  assert(maxDiff<1e-7);
  const tape=[], fits=[];
  let fit;
  for(const [n,r] of rows.entries()){
    if(r.date<"2020-01-01")continue;
    if(fit?.quarter!==quarter(r.date)){
      fit=fitQuarter(rows,r.date);
      fits.push({first:fit.firstSession,n:fit.n,positives:fit.positives});
    }
    const i=tape.length, row={...r,i,due:calendar[start+n+63]??null,
      y:r.y63,known:r.due||null,elapsed:!!r.due,
      hitIndex:r.hitDate?i+calendar.indexOf(r.hitDate)-start-n:null};
    if(!r.valid){
      tape.push({...row,status:"invalid",reason:"archive_mask"});
      continue;
    }
    assert(columns.every(k=>bit(r[k])));
    const time=r.date+"T23:59:00Z";
    const f=scoreShadow(fit,{...r,verified:true,receiptDay:r.date,asOfDay:r.date,availableAt:time,cutoff:time});
    assert.equal(f.status,"eligible");
    tape.push({...row,...f,frequency:fit.frequency,rateSwitch:f.split?f.rate:f.base,sectorSwitch:f.split?f.sector:f.base});
  }
  const report=assess(tape,"Historical discovery only. Revisable data, a one-session rate fill and assumed due-date knowledge. Prospective first prints require actual availability, verified timestamps and a documented common nonpublication. Timing selected after reviewing history.");
  const b=report.results.all.brier;
  assert(report.results.all.n===1681&&report.results.disagreement.n===234);
  assert(Math.abs(b.base-.1538685)<1e-7&&Math.abs(b.conditional-.1464463)<1e-7);
  const dims=dimensions(rows);
  assert(Math.abs(dims.panels.regular.latest-4.54150818)<1e-7);
  return {...report,checks:{sha256:{...pins,calendar:sha256(calendarSource),prices:sha256(priceCSV)},
    rawPathOutcomesValidated:confirmed,unlabelledTail:63,
    firstLiveFit:{n:newFit.n,positives:newFit.positives,maxCoefficientDifference:maxDiff},fits},
    dimensions:dims};
}
