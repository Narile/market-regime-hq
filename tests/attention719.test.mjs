import test from "node:test";
import assert from "node:assert/strict";
import {attentionLevel as band, advanceAttention as step, groupAttention} from "../app/crossing-state.mjs";

test("Exact unrounded near and active edges including strict zero and bank boundaries",()=>{
  for (const [k,...values] of [
    ["trend",1.500001,1.5,0,-1e-10],
    ["credit",50.001,50,0,-1e-9],
    ["bondVol",7.999,8,9.9999,10],
    ["commodities",8.49999,8.5,9.99999,10],
    ["premium",34.999,35,49.9999,50],
    ["TOTCI",-2.499,-2.5,-4.9999,-5],
    ["DRTSCILM",10,10.0001,19.9999,20]
  ]) {
    assert.deepEqual(values.map(x=>band(k,x)),[0,1,1,2],k);
    for (const bad of [NaN,null,"",undefined,Infinity,"10"]) assert.equal(band(k,bad),null);
  }
  assert.equal(band("privateMoney",60),null);
});
test("No initial alarms, new event on worsening, repeated near and active states suppressed",()=>{
  const run=(day,value,last,prior)=>step("credit",day,day-1,value,prior,last);
  assert.equal(run(1,-20).last.event,null);
  let z=run(1,33,null,70);
  const near=z.last.event.id;
  assert.equal(run(1,33,z,70).last.event.id,near);
  z=run(2,29,z);assert.equal(z.last.event.id,near);
  z=run(3,64,z); z=run(4,48,z);assert.equal(z.last.event,null);
  z=run(5,-10,z);assert.equal(z.last.event.id,"credit.5.2");
  z=run(6,0,z);z=run(7,-1,z);assert.equal(z.last.event,null);
  assert.equal(run(3,4,z),z);
});
test("Only three distinct consecutive calm closes rearm. Gap, refresh and correction are not closes",()=>{
  const run=(day,value,last)=>step("trend",day,day-1,value,null,last);
  let z=run(1,-1);
  z=run(2,3,z);z=run(2,3,z);z=run(2,3,z);assert.equal(z.last.calm,1);
  z=run(3,4,z);z=run(3,-1,z);assert.equal(z.last.event,null);
  z=run(4,3,z);z=run(5,3,z);z=run(6,null,z);z=run(7,3,z);assert.equal(z.last.calm,1);
  z=run(8,3,z);z=run(9,3,z);z=run(10,-0.2,z);
  assert.equal(z.last.event.id,"trend.10.2");
});
test("Group related crossings only within one close, separate slow releases and different days",()=>{
 const events=["trend","credit","bondVol","TOTCI","DRTSCILM"].map(key=>({day:"2026-12-31",key}));
 const second={day:"2026-12-30",key:"premium"};
 assert.deepEqual(groupAttention([...events,second]).map(g=>g.length),[3,1,1,1]);
 assert.deepEqual(groupAttention([events[0],events[2],second]).map(g=>g.length),[1,1,1]);
});
