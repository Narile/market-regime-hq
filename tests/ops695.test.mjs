// Disposable database, offline reader. No vendor, production or delivery credentials.
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {createHmac} from "node:crypto";
import assert from "node:assert/strict";
import {setup,api,sessions,ts,initial,datedReading} from "./helpers.mjs";

for(const [day,job,path] of [
  ["2026-12-31","pre_close","/api/operations"],
  ["2030-11-29","early_pre_close","/api/half-day"]
])test(job+" · signed unattended near tie, public read, collision and retry",async t=>{
  const {db,env,send,ctx}=setup();
  t.after(()=>db.close());
  const index=sessions.findIndex(x=>x[0]===day), close=sessions[index][2], at=close-1800;
  await api.seedClose(env.DB,ts("2026-12-26T19:00Z"));
  const prior=datedReading(sessions[index-1][0]);
  await api.sync(env,ts(prior.as_of),initial,db.prepare("SELECT * FROM sync45").get(),async()=>prior);
  const ledger=await api.verifyLedger(env.DB);
  const status=async time=>(await send(path,null,{},time)).json();
  const read=await status(at);
  assert.equal(read.day,prior.day);
  assert.equal(read.stale,true);
  assert.equal(read.session,day);
  const route="/api/scheduled/"+job, key="local-fixture";
  env.HQ_PRE_CLOSE_IDS=JSON.stringify({[job]:key});
  const auth=d=>({"X-HQ-Run":createHmac("sha256",key).update(job+"|"+d).digest("hex")});
  const post=(when,d=day)=>api.route(new Request("https://hq.example.org"+route,{method:"POST",headers:auth(d)}),env,ctx,when);
  assert.equal((await post(at,prior.day)).status,403);
  assert.equal((await send(route,{price:10},auth(day),at)).status,400);
  assert.equal((await (await post(at-1)).json()).receipt.status,"outside_window");
  assert.equal((await (await post(close)).json()).receipt.status,"outside_window");
  const count=()=>db.prepare("SELECT count(*) n FROM notices43 WHERE token=?").get("pre-"+day).n;
  assert.equal(count(),0);
  let requests=0;
  const worker=()=>api.capturePreClose(env,at,()=>at,job,async()=>{
    requests++;
    return datedReading(day,{spy:initial.inputs.sma},false);
  });
  const pair=await Promise.all([worker(),worker()]);
  const done=pair.find(r=>r.receipt.status==="captured");
  assert.ok(done,JSON.stringify(pair));
  assert.equal(requests,1);
  assert.equal(done.receipt.symbols_verified,3);
  assert.equal(done.receipt.market_date,day);
  assert.equal(count(),1);
  assert.equal((await status(at+30)).day,day);
  const repeat=await (await post(at+60)).json();
  assert.deepEqual(repeat.receipt,{...done.receipt});
  assert.equal(repeat.duplicate,true);
  assert.equal(repeat.notice,true);
  assert.equal(count(),1);
  const log=await (await send("/api/receipts",null,{},at+60)).json();
  assert.equal(log.recent.filter(x=>x.job_name===job).length,1);
  assert.notEqual(log.latest_verified?.job_name,job);
  assert.deepEqual(await api.verifyLedger(env.DB),ledger);
});
test("Missing last report still retrieves prior close, rejects wrong dates",async()=>{
  const src=readFileSync("app/intelligence-live.js","utf8");
  const dates=["2026-12-24","2026-12-28","2026-12-29"];
  const index=new Map(dates.map((d,i)=>[d,i]));
  for(const ready of [false,true])for(const prior of [dates[0],dates[2]]){
    const get=async url=>url.includes("?date=")?
      Response.json({as_of_et:prior}):ready?Response.json({as_of_et:dates[1]}):new Response(null,{status:503});
    const code=src.slice(0,src.indexOf("function paintLiveIntel"))+src.slice(src.indexOf("async function refreshIntelligence"))+
      ";return async()=>{await refreshIntelligence();return [latestIntel?.as_of_et,previousIntel?.as_of_et]}";
    const fn=Function("fetch","bundle","validIntelligence","dates","indexByDay","hqDeadline","paintLiveIntel",code)(
      get,{day:dates[1],locked:true},()=>true,dates,index,()=>{},()=>{});
    assert.deepEqual(await fn(),[ready?dates[1]:undefined,prior===dates[0]?prior:undefined]);
  }
});
