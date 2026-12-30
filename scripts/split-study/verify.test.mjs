import {test} from "node:test";
import assert from "node:assert/strict";
import {assess,bootstrap,calibration,clusters,columns,models} from "./metrics.mjs";
import {dimensions,participation} from "./dimensions.mjs";
import {drawdown,prices,pathDetails,sessions} from "./paths.mjs";
import {journal,first} from "./journal.mjs";

const days=Array.from({length:900},(_,i)=>new Date(Date.parse(first)+i*864e5).toISOString().slice(0,10));
const stamp=d=>days[d]+"T22:00:00.000Z";
const calendar=days.map(d=>[d,0,Date.parse(d+"T21:00:00.000Z")/1000]);
const probs=Object.fromEntries(models.map(k=>[k,.2]));
const issue=(i,patch={})=>({i,date:days[i],...Object.fromEntries(columns.map(k=>[k,0])),...probs,
  status:"eligible",y:null,due:days[i+63],elapsed:false,...patch});
const lead=(i,dx)=>issue(i,{elapsed:true,known:days[i+63],y:1,hitIndex:i+dx,hitDate:days[i+dx]});
const input=(i,event,extra={},stored=i)=>({
  record_id:days[i]+event,day:days[i],study:"hq-split-1",event,stored_at:stamp(stored),
  cutoff:days[i]+"T23:00:00.000Z",revision:"first",parent:null,
  body:{day:days[i],event,study:"hq-split-1",allocation_authority_pct:0,alert_authority_pct:0,
    changes_the_share:false,confidence_change:0,...extra}
});
const eligible=i=>input(i,"ISSUE",{due:days[i+63],row:Object.fromEntries(columns.map(k=>[k,0])),
  forecast:{status:"eligible",split:false,...probs}});
const frozen=()=>[eligible(0),...days.slice(0,64).map((_,i)=>input(i,"CLOSE",{spy:i===1?"90":"100"})),
  input(0,"OUTCOME63",{due:days[63],known:days[63],result:{event:1,drawdown:-10}},63)];
const run=(entries,to=63,cut=to)=>journal(entries,calendar,days[to],stamp(cut));

test("Raw paths require 64 positive prices and use a running peak",()=>{
  assert.equal(drawdown([100,80]),null);
  const path=Array(64).fill(100);
  path[1]=120;path[2]=108;
  assert.equal(drawdown(path).first,2);assert.equal(drawdown(path).event,1);
  path[63]=null;
  assert.equal(drawdown(path),null);
  assert.throws(()=>prices("date,SPY_A\n2020-01-02,3"));
  assert.throws(()=>sessions(["2026-01-02","2026-01-02"]));
});
test("Stress requires 252 consecutive prices including the current observation",()=>{
  const raw=new Map(days.map(d=>[d,100]));
  raw.set(days[251],90);
  assert.equal(pathDetails(days,250,raw).stress,null);
  assert.equal(pathDetails(days,251,raw).stress,true);
  raw.delete(days[0]);
  assert.equal(pathDetails(days,251,raw).stress,null);
});
test("Seven and expanded dimensions separate constants, missing data and stress",()=>{
  const rows=days.slice(0,756).map((_,i)=>({...issue(i),...Object.fromEntries(columns.map((c,j)=>[c,(i>>j)&1])),
    dimValid:true,stress:i<256}));
  const d=dimensions(rows);
  assert(d.panels.regular.latest>6.9);
  assert.equal(d.panels.regular.stressSubsetDescriptive.pooled,7);
  assert.equal(d.panels.withJoint.latest,null);
  assert.equal(participation(rows,["trend","trend"]),1);
  rows.slice(0,37).forEach(r=>r.dimValid=false);
  assert.equal(dimensions(rows).panels.regular.eligible,1);
  rows[37].dimValid=false;
  assert.equal(dimensions(rows).panels.regular.eligible,0);
});
test("Calibration detects separation and recovers its intercept and slope",()=>{
  assert.equal(calibration([{base:.1,y:0},{base:.8,y:1}],"base").slope,null);
  const rows=[...[0,0,0,1].map(y=>({y,base:.25})),...[1,1,1,0].map(y=>({y,base:.75}))];
  const c=calibration(rows,"base");
  assert(Math.abs(c.slope-1)<1e-7&&Math.abs(c.intercept)<1e-7);
});
test("Paired bootstrap retains missing dates, reports empty and degenerate draws",()=>{
  const tape=days.slice(0,32).map((_,i)=>issue(i));
  tape[1]=lead(1,4);
  const b=bootstrap(tape,4,500);
  assert(b.empty>0);
  assert.equal(b.conditionalGainPct.base.degenerate,true);
  assert.equal(b.conditionalGainPct.base.undefinedDraws,b.empty);
  assert.deepEqual(bootstrap(tape,4,500),b);
  assert.equal(bootstrap([issue(0,{base:0,y:0})],1,4).conditionalGainPct.base.usable,0);
});
test("Warning budget uses earlier tied dates and counts clusters once",()=>{
  const tape=days.slice(0,93).map((_,i)=>issue(i,i<30?{elapsed:true,y:0,known:days[i+63]}:{}));
  tape[0]=lead(0,4);tape[1]=lead(1,2);tape[20]=lead(20,5);
  const r=assess(tape,'test'),w=r.warningAudit.base;
  assert.equal(w.budget,3);assert.deepEqual(w.falseDates,[days[2]]);
  assert.equal(w.detected,1);assert.equal(w.medianLead,3);
  assert.equal(r.clusterDeletion[0].retained.n,9);
  assert.equal(r.offsets.length,63);
  assert.equal(clusters([lead(0,1),lead(63,1),lead(127,2)]).length,2);
});
test("Missing capture, partial forecast and pending issue never enter common scoring",()=>{
  const stats=run([eligible(0),input(1,"GAP",{forecast:{status:"partial"},row:{trend:1,credit:0}})],2);
  assert.deepEqual(stats.coverage.all,{expected:3,eligible:1,invalid:1,partial:1,
    matured:0,immature:1,unscored:3,missingAfterDue:0});
  assert.equal(stats.coverage.trendFails.partial,1);
  assert.equal(stats.results.all.conditionalGainPct.base,null);
  assert.equal(stats.changes_the_share,false);
});
test("Only booked outcomes with complete matching paths are scored",()=>{
  const firstPass=run(frozen());
  assert.equal(firstPass.coverage.all.matured,1);
  assert.equal(firstPass.results.all.positives,1);
  assert.equal(run(frozen(),62).coverage.all.matured,0);
  const missing=frozen().filter(x=>x.event!=="CLOSE" || x.day!==days[40]);
  assert.equal(run(missing).coverage.all.missingAfterDue,1);
  const mismatch=frozen();mismatch.at(-1).body.result.drawdown=-11;
  assert.throws(()=>run(mismatch),/price path/);
  const revised={...input(1,"REVISION",{spy:"99"},24),parent:days[1]+"CLOSE",revision:"v2"};
  assert.equal(run([...frozen(),revised]).results.all.positives,1);
});
test("Delayed reconstruction preserves gaps and does not revise an earlier forecast",()=>{
  const rows=frozen().filter(x=>x.event!=="CLOSE" || x.day!==days[1]);
  rows.push(input(1,"GAP",{reason:"no_price"}));
  rows.push({...input(1,"RECONSTRUCTION",{spy:"90"},65),parent:days[1]+"GAP",revision:"late"});
  const label=rows.find(r=>r.event==="OUTCOME63");
  label.stored_at=stamp(65);label.body.known=days[65];
  assert.equal(run(rows,63).coverage.all.matured,0);
  const reviewed=run(rows,65);
  assert.equal(reviewed.coverage.all.matured,1);
  assert.equal(reviewed.daily[1].status,"invalid");
  assert.throws(()=>run([...rows,eligible(1)],65),/competing/);
});
test("Invalid dates, nonzero authority, wrong branch or duplicate ID fail closed",()=>{
  assert.throws(()=>run([eligible(0),eligible(0)]),/duplicate/);
  for(const mutate of [r=>r.body.confidence_change=1,r=>r.body.due=days[3],
      r=>r.stored_at=days[0]+"T19:00:00.000Z",r=>r.body.forecast.base=.1]){
    const row=eligible(0);mutate(row);assert.throws(()=>run([row],1));
  }
});
test("Paired bootstrap recovers a fixed gain despite calendar holes",()=>{
  const tape=Array.from({length:90},(_,i)=>issue(i,{y:i%5===0?null:0,base:.2,conditional:.1}));
  const b=bootstrap(tape,21);
  assert.equal(b.seed,7912);assert.equal(b.draws,5000);
  const x=b.conditionalGainPct.base;
  assert.equal(x.usable,5000);
  assert(Math.abs(x.low-75)<1e-9 && Math.abs(x.high-75)<1e-9);
});
test("Before the first session prospects remain empty and no score is invented",()=>{
  const r=journal([],[["2026-12-31",0,0],...calendar],"2026-12-31","2026-12-31T23:59:00.000Z");
  assert.equal(r.coverage.all.expected,0);assert.equal(r.firstIssue,null);
  assert.equal(r.results.all.brier.base,null);assert.equal(r.requirements.baseGainAtLeast5,false);
});
