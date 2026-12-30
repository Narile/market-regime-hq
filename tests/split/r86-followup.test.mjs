import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {rates} from "../../worker/split/rates.mjs";
import {journal,first} from "../../scripts/split-study/journal.mjs";
import {columns,models} from "../../scripts/split-study/metrics.mjs";
import {reference86} from "../../scripts/dimension-reference.mjs";
import {prospective7} from "../../worker/independence.mjs";
const json=f=>JSON.parse(readFileSync("seed/"+f+".json","utf8"));
const calendar=json("sessions");
for(const date of ["2026-11-27","2026-12-24","2026-12-28","2027-01-12","2027-01-15","2027-03-15","2027-11-08"]){
 test("Rate preview keeps the real cutoff and the official window on "+date,()=>{
  const t=calendar.findIndex(r=>r[0]===date);
  assert(t>20);
  const sessions=calendar.slice(t-19,t+1).map(r=>r[0]);
  for(const minutes of [495,645]){
   const cutoff=new Date((calendar[t][1]+minutes*60)*1000).toISOString();
   const days=Array.from({length:18},(_,k)=>new Date(Date.parse(date)-(18-k)*86400000))
     .filter(d=>d.getUTCDay()%6).map(d=>d.toISOString().slice(0,10));
   const rows=days.map(day=>({day,...Object.fromEntries(["DGS10","DFF"].map(series=>[series,
      {series,day,value:day===sessions.at(-2)&&series==="DGS10"?3:4,accepted:true,vintage:"fixture",receivedAt:cutoff}]))}));
   const last=rows.find(r=>r.day===sessions.at(-2));
   const sample=preview=>rates({sessions,cutoff,rows,preview}).curve;
   const official=sample(false);
   assert.equal(official.days.at(-1),sessions.at(-3));
   assert.equal(official.bps,0);
   assert.equal(sample(true).days.at(-1),sessions.at(-2));
   assert.equal(sample(true).days.length,5);
   assert.equal(sample(true).bps,-20);
   last.DGS10.receivedAt=new Date(Date.parse(cutoff)+1).toISOString();
   assert.equal(sample(true).state,"Unavailable");
   delete last.DGS10;
   assert.equal(sample(true).state,"Unavailable");
   assert.deepEqual(sample(false),official);
  }
 });
}
test("Disputes reduce complete dates. Missing research-only fields do not drop valid seven-bit evidence",()=>{
 const cal=calendar.filter(x=>x[0]>=first);
 const records=cal.slice(0,719).map(([day],i)=>{
   const row=Object.fromEntries(columns.map((key,k)=>[key,(i>>k)&1]));
   const forecast={...Object.fromEntries(models.map(m=>[m,.3])),status:"eligible",split:row.trend!==row.credit};
   return {record_id:day,day,study:"hq-split-1",event:"ISSUE",stored_at:day+"T22:45:00.000Z",
     cutoff:day+"T23:00:00.000Z",revision:"first",parent:null,body:{day,event:"ISSUE",study:"hq-split-1",
     allocation_authority_pct:0,alert_authority_pct:0,changes_the_share:false,confidence_change:0,row,forecast,due:cal[i+63][0]}};
 });
 const day=cal[755][0],run=rs=>journal(rs,cal,day,day+"T23:59:59.000Z").dimensions.panels.regular;
 assert.equal(run(records).latestCompleteDates,719);
 const original=records[0];
 const conflict={...original,event:"CONFLICT",record_id:"dispute",body:{...original.body,event:"CONFLICT"}};
 const result=run([...records,conflict]);
 assert.equal(result.latestCompleteDates,718);assert.equal(result.latest,null);
 assert.throws(()=>run([...records,original]));
 const absent=structuredClone(records);
 absent[5].body.row.disp=null;
 assert.throws(()=>run(absent),/incomplete issue/);
 absent[5].event=absent[5].body.event="GAP";
 absent[5].body.forecast={status:"partial",reason:"dispersion missing"};
 assert.equal(run(absent).latestCompleteDates,719);
});
test("The dated comparison preserves the locked seven and eight definitions",()=>{
 const a=reference86(json("intelligence-65").rows,json("history_daily_v465").spy);
 assert.equal(a.through,"2026-12-24");assert.equal(a.matched,750);
 assert.equal(a.windows,1442);assert.equal(a.atSix,0);
 assert.equal(a.rank.toFixed(6),"4.541508");assert.equal(a.median.toFixed(6),"4.454069");
 assert.equal(a.distribution.length,4711);assert.equal(a.medianEight.toFixed(6),"2.908757");
});
test("A duplicate prospective origin cannot qualify a study",()=>{
 const gate=json("architecture").fail_closed_operational_rules.prospective_validation_ledger;
 const i=calendar.findIndex(r=>r[0]==="2027-01-04"), [day,,time]=calendar[i];
 const value={day,origin:day,spy:100,engine:"v4.6.5",weight:0,at:new Date((time+5)*1000).toISOString()};
 const run=rows=>prospective7(calendar,rows,calendar[i+1][1],gate);
 assert.equal(run([value]).accepted,1);
 assert.equal(run([value,value]).accepted,0);assert.equal(run([value,value]).gaps,1);
 assert.equal(run([{...value,at:new Date(calendar[i+1][1]*1000).toISOString()}]).accepted,0);
});
