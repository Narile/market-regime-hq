import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setup,sessions,ts} from "./helpers.mjs";
const read=p=>readFileSync(p,"utf8");
const source=read("dist/server/index.js").split("export default {")[0];
const app=Function(source+";return {route,delivery90,seedClose,decisionsAt,latest,verifyLedger,officialBook,validateComparison,correctionDetails,primary717,assessReading,recordOf,validateInputs,validateSnapshot,checkObservation}")();
const day="2026-12-31", ix=sessions.findIndex(s=>s[0]===day), end=sessions[ix][2];
const at=[end+900,end+6300,end+15300],effective=sessions[ix+1][2];
const stamp=t=>new Date(t*1000).toISOString();
function bars(symbol,opts={}){
  const k=symbol,credit=k==="HYG"||k==="LQD",paid="2026-12-01";
  return sessions.slice(ix-324,ix+1).map(([date,time])=>{
    const close=date===day?(k==="SPY"?opts.spy??100:k==="HYG"?opts.hyg??101:100):k==="SPY"?97:100;
    const adj=credit&&date<paid?99:close;
    return {date:date+"T00:00:00.000Z",ticker:k,close,adjClose:adj,divCash:credit&&date===paid?1:0,splitFactor:1,time};
  });
}
async function exercise(t,opts={}){
  const h=setup(),{db,env,ctx}=h;
  db.exec(read("drizzle/0039_primary_policy.sql"));
  await app.seedClose(env.DB,ts("2026-12-26T19:00:00Z"));
  env.TIINGO_API_KEY="fixture";
  const calls=[],results=[];
  let slot=0;
  t.after(()=>db.close());
  t.mock.method(globalThis,"fetch",async url=>{
    const u=new URL(url),host=u.hostname;
    if(host==="www.ishares.com")return new Response("Dec 4, 2026 Dec 1, 2026 Dec 1, 2026 $1.00");
    if(host==="api.tiingo.com"&&u.pathname.startsWith("/tiingo/daily/")){
      const k=u.pathname.split("/")[3];
      calls.push([k,slot]);
      const data=bars(k,opts).filter(r=>r.date.slice(0,10)>=u.searchParams.get("startDate"));
      if(opts.missing===k||opts.skipInitial&&slot===0)data.pop();
      if(opts.split===k)data.at(-1).splitFactor=2;
      if(opts.cash===k)data.find(r=>r.divCash).divCash=0;
      if(opts.revised&&slot===2&&k==="SPY")data.at(-1).close=data.at(-1).adjClose=90;
      return Response.json(data);
    }
    if(host.endsWith("finance.yahoo.com")){
      const k=decodeURIComponent(u.pathname.split("/").at(-1)),missing=opts.yahoo??"none";
      if(k.startsWith("^")||missing==="none"||missing===k||opts.lateOutage&&slot===2)return new Response(null,{status:missing===k?404:429});
      const data=bars(k,opts);
      if(k==="SPY"){
        const mark=opts.marks?.[slot]??opts.mark??data.at(-1).close;
        data.at(-1).close=data.at(-1).adjClose=mark;
      }
      const r={meta:{symbol:k,currency:"USD"},timestamp:data.map(x=>x.time),events:{dividends:data.filter(x=>x.divCash).map(x=>({amount:x.divCash,date:x.time}))},
        indicators:{quote:[{close:data.map(x=>x.close)}],adjclose:[{adjclose:data.map(x=>x.adjClose)}]}};
      return Response.json({chart:{result:[r]}});
    }
    return new Response(null,{status:503});
  });
  const jobs=["eod_close","eod_verification","correction_verification"];
  for(slot=0;slot<=2;slot++){
    const tick=at[slot];
    const run=await app.delivery90.deliverOnce(env,tick,ctx,()=>tick,jobs[slot]);
    await Promise.allSettled(h.pending);
    results.push(run);
    if(slot<2)assert.equal((await app.decisionsAt(env.DB,tick+1)).base_me.pending,undefined);
  }
  const report=await app.verifyLedger(env.DB);
  assert(report.verified);
  const view=async(path,clock=at[2]+5)=>app.route(h.req('/api/'+path),env,ctx,clock,()=>clock);
  const q=JSON.parse(db.prepare("SELECT payload FROM eod_checks WHERE slot=2 AND day=?").get(day)?.payload??"null");
  const accepted=(await app.officialBook(env.DB,at[2]+5)).accepted.has(day);
  const pending=(await app.decisionsAt(env.DB,effective-1)).base_me;
  const after=await app.decisionsAt(env.DB,effective);
  if(process.env.DEBUG_PRIMARY)console.log(JSON.stringify({results:results.map(x=>[x.receipt?.status,x.fault,x.decision_status,x.settlement,x.day]),accepted,q:[q?.state,q?.missing,q?.divergent],info:db.prepare('select problem from sync45').get(),pending}));
  return {...h,view,results,accepted,report,pending,after,q,calls};
}
test("Scheduled Tiingo close under total Yahoo 429, no index prices, paired seals and T+1 close",async t=>{
  const x=await exercise(t);
  assert.equal(x.results[2].receipt.status,"verified");
  assert(x.accepted);
  assert.equal(x.pending.share_in_force_pct,0);
  assert.equal(x.pending.pending.share,100);
  assert.equal(x.pending.pending.at,effective);
  assert.equal(x.after.base_me.share_in_force_pct,100);
  assert.equal(x.after.extra_patient_me.share_in_force_pct,100);
  assert.equal(x.report.latestGoverning.primary_vendor,"Tiingo EOD");
  assert.equal(x.q.yahoo_missing.length,12);
  assert.equal(x.q.max_core_bps,null);
  assert(x.q.checks.every(z=>!z.yahooSource&&z.bps===null));
  const before=x.calls.length;
  const duplicate=await app.delivery90.deliverOnce(x.env,at[2]+300,x.ctx,()=>at[2]+300,"correction_verification");
  assert(duplicate.duplicate);assert.equal(x.calls.length,before);
});
test("Same official price session and truthful secondary status across live consumers",async t=>{
  const x=await exercise(t);
  for(const path of ["regime-snapshot","snapshot","eod-cross-check","price-evidence?day="+day,"observation-status"]){
    const r=await x.view(path),s=await r.json();
    assert.equal(r.status,200,path+" "+JSON.stringify(s).slice(0,180));
    if(path.endsWith("snapshot")){
      app.assessReading(s,at[2]+5);
      assert.equal(s.day,day);
      assert.equal(s.vintage.official.day,day);
      assert.equal(s.vintage.core.status,"confirmed_tiingo_primary");
      assert.equal(s.vintage.continuity.verified_through,day);
      assert.match(s.feed_edition,/Tiingo EOD · Yahoo cross-check delayed/);
      assert.equal(s.decisions.base_me.pending.share,100);
      assert.equal(s.activeEquityPct,0);
    }else if(path==="observation-status"){
      assert.equal(s.latest.confirmed,true);assert.equal(s.latest.matched,0);
      assert.equal(s.verified_through,day);assert.equal(s.latest.next,null);
    }else{
      assert.equal(s.day,day);assert.equal(s.confirmation_status,"confirmed_tiingo_primary");
      assert.equal(s.secondary_status,"delayed");assert.equal(s.max_core_bps,null);
    }
  }
});
for(const [name,opts,ok] of [
  ["inclusive 15 bps",{yahoo:"all",mark:100.15},true],
  ["strictly beyond 15 bps",{yahoo:"all",mark:100.15001},false],
  ["partial Yahoo missing HYG",{yahoo:"HYG"},true],
  ["first pass discrepancy resolves at correction",{yahoo:"all",marks:{1:100.16,2:100.14}},true],
  ["Yahoo outage cannot erase an earlier conflict",{yahoo:"all",mark:100.16,lateOutage:true},false],
  ["one 429 limits the remaining Yahoo batch",{yahoo:"all",lateOutage:true},true],
  ["no primary SPY",{missing:"SPY",yahoo:"all"},false],
  ["no primary sector",{missing:"XLE",yahoo:"all"},false],
  ["Tiingo revised direction",{revised:true},false],
  ["Tiingo initial late recovery",{skipInitial:true},true],
  ["unsafe split",{split:"SPY"},false],
  ["missing distribution",{cash:"HYG"},false]
])test(name,async t=>{
  const x=await exercise(t,opts);
  assert.equal(x.accepted,ok);
  assert.equal(x.pending.pending?.share,ok?100:undefined);
  assert.equal(x.after.base_me.share_in_force_pct,ok?100:0);
  assert.equal(x.after.extra_patient_me.share_in_force_pct,ok?100:50);
  if(ok){
    assert.equal(x.results[2].receipt.status,"verified");
    assert.equal(x.q.secondary_status,opts.yahoo==="all"&&!opts.lateOutage?"matched":"delayed");
    if(opts.mark)assert.equal(x.q.max_core_bps,15);
    if(opts.yahoo==="HYG")assert.deepEqual(x.q.yahoo_missing,["HYG"]);
  }else assert.notEqual(x.results[2].receipt?.status,"verified");
});

test("Signal Radar remains independent of the verified close even with 14 forced breaches",async t=>{
  const x=await exercise(t,{yahoo:"all"});
  assert.equal(x.q.secondary_status,"matched");
  assert.equal(x.q.checks.length,12);
  assert.equal(x.results[2].receipt.status,"verified");
  const {signalStore730,dailyFeeds}=Function(source+";return {signalStore730,dailyFeeds}")();
  x.db.exec(read("drizzle/0043_signal_radar.sql"));
  const config=JSON.parse(read("seed/hq_signal_radar_14families_config.json"));
  for(const f of config.signal_families)f.trigger_expression="spy > 0";
  x.db.prepare("INSERT INTO hq_signal_configs(effective_day,body) VALUES(?,?)").run(day,JSON.stringify(config));
  for(const k of config.data_feeds.etf_dual_verified_yahoo_tiingo){
    const rows=dailyFeeds.windowRows(k,day,bars(k).slice(-dailyFeeds.calendar(k,day).length),true);
    x.db.prepare("INSERT INTO hq_feed_windows(symbol,through_day,received,source,bars) VALUES(?,?,?,?,?)")
      .run(k,day,stamp(at[2]),"Tiingo EOD",JSON.stringify(rows));
  }
  const before=await app.verifyLedger(x.env.DB);
  const calls=x.calls.length;
  assert.equal(await signalStore730.capture(x.env,day,at[2]+5),true);
  assert.equal(await signalStore730.capture(x.env,day,at[2]+6),false);
  const out=await (await x.view("research/signal-radar")).json();
  assert.equal(out.status,"available");
  assert.equal(out.families.filter(f=>f.fired).length,14);
  assert.equal(out.changes_the_share,false);
  assert.equal(out.weight,0);
  assert.doesNotMatch(JSON.stringify(out),/fixture|tiingo|https?:|@|received|api_key/i);
  assert.equal(x.calls.length,calls);
  assert.deepEqual(await app.verifyLedger(x.env.DB),before);
  assert.deepEqual(await app.decisionsAt(x.env.DB,effective),x.after);
  console.log("Matched close · 14 forced · verified",before.rows_verified,"· target",x.after.base_me.share_in_force_pct,"· unchanged SHA-256",before.head_sha256);
});
test("Tiingo-only close remains authoritative while Signal Radar waits for paired evidence",async t=>{
  const x=await exercise(t);
  const store=Function(source+";return signalStore730")();
  x.db.exec(read("drizzle/0043_signal_radar.sql"));
  assert.equal(x.results[2].receipt.status,"verified");
  assert.equal(x.q.secondary_status,"delayed");
  assert.equal(await store.capture(x.env,day,at[2]+5),false);
  assert.equal((await (await x.view("research/signal-radar")).json()).status,"unavailable");
  assert.equal(x.after.base_me.share_in_force_pct,100);
  assert.deepEqual(await app.verifyLedger(x.env.DB),x.report);
});
test("Latest close is display only, even when all 12 Yahoo prices are absent",async t=>{
  const x=await exercise(t);
  const {signalClose731:reader,dailyFeeds}=Function(source+";return {signalClose731,dailyFeeds}")();
  x.db.exec(read("drizzle/0043_signal_radar.sql"));
  for(const k of [...x.q.checks.map(c=>c.symbol),"IWM"]){
    const rows=dailyFeeds.windowRows(k,day,bars(k).slice(-dailyFeeds.calendar(k,day).length),true);
    x.db.prepare("INSERT INTO hq_feed_windows(symbol,through_day,received,source,bars) VALUES(?,?,?,?,?)")
      .run(k,day,stamp(at[2]),"Tiingo EOD",JSON.stringify(rows));
  }
  const now=at[2]+5,before=x.db.prepare("SELECT total_changes() n").get().n,seen=[];
  x.env.FRED_API_KEY="local-only";
  let stale=false;
  const get=async url=>{
    const u=new URL(url),key=u.searchParams.get("series_id")||decodeURIComponent(u.pathname.split("/").at(-1));
    seen.push(key);
    if(u.hostname==="api.stlouisfed.org"){
      const close=["SP500","VIXCLS"].includes(key);
      const records=sessions.slice(ix-280,ix+(close?1:stale&&key==="BAA10Y"?-3:0));
      const observations=records.map(([date])=>({date,value:key==="SP500"?"5000":key==="VIXCLS"?"19":key==="BAA10Y"&&date===sessions[ix-1][0]?"2.50":"2"}));
      return Response.json({observations,count:observations.length,offset:0});
    }
    const timestamp=sessions.slice(ix-810,ix+1).map(x=>x[2]),vals=timestamp.map(()=>100);
    return Response.json({chart:{result:[{meta:{symbol:key,currency:"USD"},timestamp,indicators:{quote:[{close:vals}],adjclose:[{adjclose:vals}]}}]}});
  };
  assert.equal(x.q.yahoo_missing.length,12);
  const a=await reader.read(x.env,now,get);
  assert.equal(a.status,"close");
  assert.equal(a.day,day);assert.equal(a.secondary,"delayed");
  assert.equal(a.alerts,false);assert.equal(a.changes_the_share,false);assert.equal(a.weight,0);
  assert.equal(a.families.filter(f=>f.status==="ready").length,12);
  assert.equal(a.families.filter(f=>f.status==="definition"&&f.active===null).length,2);
  assert.equal(a.families[10].active,true);
  assert.equal(a.families[2].active,false);
  assert.equal(a.sources.find(r=>r.symbol==="BAA10Y").day,sessions[ix-1][0]);
  assert.equal(a.sources.find(r=>r.symbol==="^VIX").day,day);
  assert.doesNotMatch(JSON.stringify(a),/local-only|raw|received|api_key|fired|row_sha256|adjClose|https:|@/i);
  const count=seen.length;
  assert.deepEqual(await reader.read(x.env,now+1,get),a);
  assert.equal(seen.length,count);
  assert.equal(x.db.prepare("SELECT total_changes() n").get().n,before);
  assert.equal(x.db.prepare("SELECT count(*) n FROM hq_signal_radar").get().n,0);
  assert.deepEqual(await app.verifyLedger(x.env.DB),x.report);
  assert.deepEqual(await app.decisionsAt(x.env.DB,effective),x.after);
  stale=true;
  const partial=await reader.read(x.env,now+21601,get);
  assert.equal(partial.families[10].active,null);
  assert.equal(partial.families[10].status,"stale");
  assert.equal(partial.families[2].active,false);
  assert.equal(partial.families[6].status,"definition");
  const w=x.db.prepare("SELECT * FROM hq_feed_windows WHERE symbol='SPY'").get();
  const proof={q:x.q,close:x.q.checks.find(c=>c.symbol==='SPY').primary[0]};
  assert(reader.windowFor(w,day,proof,now));
  const bad=JSON.parse(w.bars);bad.at(-1)[1]+=1;
  assert.equal(reader.windowFor({...w,bars:JSON.stringify(bad)},day,proof,now),null);
  assert.equal(reader.windowFor({...w,received:stamp(now+100)},day,proof,now),null);
  assert.equal(reader.windowFor({...w,through_day:"2026-12-30"},day,proof,now),null);
  x.db.prepare("UPDATE hq_feed_windows SET bars=? WHERE symbol='SPY'").run(JSON.stringify(bad));
  stale=false;
  const damaged=await reader.read(x.env,now+22502,get);
  assert.equal(damaged.status,"close");
  assert(!damaged.sources.some(s=>s.symbol==="SPY"));
  assert(damaged.families.some(f=>f.status==="missing"&&f.active===null));
  assert(damaged.families.some(f=>f.status==="ready"&&typeof f.active==="boolean"));
  x.db.prepare("INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)").run(day,now,"{}");
  assert.equal((await reader.read(x.env,now+22503,get)).status,"unavailable");
});
