import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {scatter7,rank7,observe7,panel7,metrics7,overlapWindow7,cleanRead7,dimensions7} from "../../worker/independence.mjs";
import {datedWarnings88} from "../../scripts/split-study/journal.mjs";
const calendar=JSON.parse(readFileSync("seed/sessions.json","utf8")).slice(-1600).map(a=>a[0]);
const signs=(i,keys)=>Object.fromEntries(keys.map((k,j)=>[k,(i>>j)&1]));
const input=i=>Object.fromEntries(dimensions7.map((k,j)=>[k,Math.sin(i*(j+1))+(k==="rv20"?1:0)]));
test("Fixed seven slots require 719 clean rows and the current observation",()=>{
  const keys="trend credit breadth vol rates liquidity hedge".split(" ");
  const rows=calendar.slice(0,757).map((date,i)=>({date,dimValid:true,...signs(i,keys)}));
  for(const r of rows.slice(1,38))r.dimValid=false;
  const result=datedWarnings88(rows).current;
  assert.equal(result.complete,719);assert.equal(result.rejected,37);
  assert.ok(result.effective>6.9&&result.effective<=7);
  assert.equal(result.largest.length,3);
  assert.equal(result.from,rows[1].date);
  assert.equal(result.through,rows.at(-1).date);
  rows[38].reason="disputed_record";
  const blocked=datedWarnings88(rows).current;
  assert.equal(blocked.complete,718);assert.equal(blocked.effective,null);
  assert.notEqual(result.snapshot_id,blocked.snapshot_id);
  rows[1].dimValid=rows[2].dimValid=true;
  rows.at(-1).dimValid=false;
  const x=datedWarnings88(rows);
  assert.equal(x.current.effective,null);
  assert.equal(x.current.reason,"missing_current_close");
  assert.ok(x.prior.effective>6);
  assert.equal(x.prior.through,rows.at(-2).date);
  assert.equal(datedWarnings88([]).current.reason,"incomplete_window");
});
test("Reject sparse, constant, non-finite and impossible inputs without a floor",()=>{
  const fields=["a","b","c"];
  assert.equal(overlapWindow7(Array.from({length:63},(_,i)=>[i,i,i]),fields).effective,1);
  for(const row of [Array(3),[0,0,NaN],[0,0,Infinity],[1,2]]){
    assert.equal(overlapWindow7(Array.from({length:63},(_,i)=>i?[i,i,i]:row),fields).effective,null);
  }
  assert.equal(overlapWindow7(Array.from({length:63},(_,i)=>[i,i,3]),fields).effective,null);
  const x=scatter7(3); x.n=63;
  x.sum=[[1,0,0],[.8,1,0],[-.8,.8,1]];
  assert.equal(rank7(x).effective,null);
  x.sum[1][0]=1.1;
  assert.equal(rank7(x).effective,null);
});
test("63 complete dates can span holes but an incomplete latest date cannot score",()=>{
  const p=panel7();
  for(let i=0;i<65;i++)if(i!==18)observe7(p,calendar[i],110,i===40?{}:input(i),calendar[i-1]);
  assert.equal(p.gaps,1);assert.equal(metrics7(p).window.n,63);
  assert.equal(p.tailDates[0],calendar[0]);assert.equal(p.tailDates.at(-1),calendar[64]);
  assert.ok(metrics7(p).window.effective>5);
  observe7(p,calendar[65],110,{},calendar[64]);
  assert.equal(metrics7(p).window.effective,null);
  observe7(p,calendar[66],110,input(66),calendar[65]);
  assert.ok(metrics7(p).window.effective>5);
  assert.equal(p.tailDates[0],calendar[1]);
});
test("Close proofs cannot cross dates, revisions, snapshots or disputes",()=>{
  const row={day:calendar[7],dateKey:calendar[7],revision:12,proof88:"fixture",spy:100,...input(7)};
  const proof={day:row.day,revision:12,snapshot_id:"fixture",rejected:[],disputed:false};
  assert.equal(cleanRead7(row,proof,true).inputs.trend_diff,row.trend_diff);
  for(const p of [null,{...proof,disputed:true},{...proof,day:calendar[8]},{...proof,snapshot_id:"stale"},{...proof,revision:11}])
    assert.deepEqual(cleanRead7(row,p,true).inputs,{});
  const x=cleanRead7(row,{...proof,rejected:["t10y3m"]},true);
  assert.equal(x.inputs.t10y3m,null);assert.equal(x.inputs.credit_spread,row.credit_spread);
  assert.notEqual(row.t10y3m,null);
});

test("Assembling an overlap snapshot is read-only, dated, fail-closed and revision-specific",async()=>{
  // Exercise the actual worker reader, including its SQL, in an isolated SQLite database.
  const {DatabaseSync}=await import("node:sqlite");
  const sql=new DatabaseSync(":memory:");
  try{
    sql.exec("CREATE TABLE intelligence_daily(day TEXT PRIMARY KEY,revision INTEGER,spy REAL,record TEXT);CREATE TABLE intelligence_shadow_log(market_date,logged_at_utc,raw_features,frozen_forecasts,app_version,allocation_authority_pct)");
    const db={prepare(q){return {bind(...args){return {all:async()=>({results:sql.prepare(q).all(...args)})}}}}};
    const panel=panel7();
    for(let j=0;j<63;j++)observe7(panel,calendar[j],100,input(j),calendar[j-1]);
    const [d,e]=calendar.slice(63);
    let cutoff=d;
    const proofs=new Map(),where=new Map(calendar.map((v,i)=>[v,i]));
    const scope={
      dates:calendar,sessions:calendar.map(d=>[d,0,1]),indexByDay:where,
      sectorDay:()=>cutoff,
      independenceSeed:{panel,rules:{gate:{start_year:2099,min_horizon_years:10},limit:3.65}},
      intelSeed:{latest:{inputs:input(62)}},sourceBatch88:async()=>proofs,
      context81:{read:async(env,day)=>({day,changes_the_share:false,allocation_authority_pct:0,as_of:"verified"})}
    };
    const body=f=>readFileSync(new URL("../../worker/"+f,import.meta.url),"utf8").replace(/^export /gm,"");
    const read=Function(...Object.keys(scope),body("independence.mjs")+"\n"+body("independence-read.js")+"\nreturn independence7;")(...Object.values(scope));
    const put=(day,revision,id,values)=>{
      sql.prepare("INSERT OR REPLACE INTO intelligence_daily VALUES(?,?,100,?)").run(day,revision,JSON.stringify({day,proof88:id,inputs:values}));
      proofs.set(day,{day,revision,snapshot_id:id,rejected:[],blocked:[],disputed:false});
    };
    const fetch=async day=>{
      const before=sql.prepare("SELECT total_changes() AS n").get().n;
      const out=await read({DB:db},day,1,{stale_sources:[],missing_inputs:[]});
      assert.equal(before,sql.prepare("SELECT total_changes() AS n").get().n);
      assert.equal(out.changes_the_share,false);
      assert.deepEqual([out.allocation_authority_pct,out.alert_authority_pct,out.confidence_change],[0,0,0]);
      return out;
    };
    put(d,1,"a",input(63));
    const initial=await fetch(d);
    assert.equal(initial.matchedWindow.status,"verified");
    assert.equal(initial.matchedWindow.elapsed,63);
    assert.ok(initial.metrics.window.effective>5);
    cutoff=e;
    const late=await fetch(d);
    assert.equal(late.metrics.window.effective,null);
    assert.equal(late.matchedWindow.prior.through,d);
    assert.equal(late.matchedWindow.prior.effective,initial.metrics.window.effective);
    assert.equal(late.matrix.states[6],null);
    put(e,2,"b",input(64));
    proofs.get(e).blocked=["slope"];
    const missing=await fetch(e);
    assert.equal(missing.metrics.window.effective,null);
    assert.equal(missing.matchedWindow.rejected,1);
    assert.equal(missing.matchedWindow.prior.through,d);
    put(e,3,"c",input(64));
    const approved=await fetch(e);
    assert.ok(approved.metrics.window.effective>5);
    assert.notEqual(approved.matchedWindow.snapshot_id,missing.matchedWindow.snapshot_id);
    proofs.get(e).disputed=true;
    const dispute=await fetch(e);
    assert.equal(dispute.metrics.window.effective,null);
    assert.equal(dispute.verified,false);
    assert.equal(dispute.matrix.states[6],null);
    assert.equal(dispute.matchedWindow.prior.through,d);
    proofs.clear();
    assert.equal((await fetch(e)).metrics.window.effective,null);
  }finally{sql.close()}
});
