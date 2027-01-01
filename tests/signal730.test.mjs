// No requests, schedules, live credentials or production databases.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {api,initial,setup,ts} from "./helpers.mjs";
const read=p=>readFileSync(p,"utf8");
const bundle=read("dist/server/index.js").split("export default")[0];
const {signalRules730:rules,signalInputs730:inputs,signalSeed730:config,signalStore730:store,dates,dailyFeeds,
 sessions,sectorSymbols,twelve}=Function(bundle+";return {signalRules730,signalInputs730,signalSeed730,signalStore730,dates,dailyFeeds,sessions,sectorSymbols,twelve}")();
const day="2026-12-31",t=dates.indexOf(day), now=sessions[t][2]+4.5*3600;
const tickers=Object.values(config.data_feeds).flat();
const set=rules.parse(config);
const fire=(i,data)=>set[i].read([data]);
function data(){
 const src={};
 for(const k of tickers){
  const series=dates.slice(t-815,t+1).map(d=>[d,({"^VIX":20,BAA10Y:2,T10Y2Y:1,DGS2:4,DFII10:1})[k]??100]);
  src[k]={rows:new Map(series),raw:new Map(series)};
 }
 return src;
}
const calc=(x=data())=>inputs.factors(day,{green:true},x,Array(756).fill(18)).frames;
test("configuration identity and zero-weight boundary",()=>{
 assert.deepEqual(config,JSON.parse(read("seed/hq_signal_radar_14families_config.json")));
 assert.equal(set.length,14);
 assert.equal(new Set(config.signal_families.flatMap(f=>f.rule_ids)).size,35);
 for(const expr of ["vix > 0 || x","eval(vix)","__proto__","vix > 2; fetch()","x > 5","vix AND vix","streak_days(vix > 0) >= 9999"]){
   assert.throws(()=>rules.compile(expr));
 }
 const bad=structuredClone(config);
 bad.governance.observational_allocation_weight=.01;
 assert.throws(()=>rules.parse(bad));
});
test("all expressions parse, unresolved definitions pause, missing history is blank",()=>{
 const r=rules.evaluate(config,calc(),day,dates);
 assert.equal(r.families.filter(x=>x.status==="ready").length,12);
 assert.deepEqual(r.families.filter(x=>x.status==="definition").map(x=>x.id),[set[3].config.id,set[6].config.id]);
 assert.ok(r.families.every(x=>x.levels.length===63&&x.levels.slice(0,62).every(v=>v===null)&&!x.fired));
 assert.equal(r.families[3].active,null);
});
test("14 independent trigger fixtures, exact inequalities, and no substitution of missing terms",()=>{
 const bear={...calc().at(-1),vix:33,core_2of2_green:true,baa10y_gt_sma252:true,baa10y:3,baa10y_sma252:1,
  move_pctile:94,rv20_pctile:89,spy:80,spy_sma200:100,spx:90,spx_sma200:100,spx_sma50:95,
  xly_xlp_63d:-.08,iwm_spy_63d:-.03,dfii10_63d_chg_bp:50,spx_21d_ret:-.07,dgs2_21d_chg_bp:-25,
  gold_spx_63d_rel_ret:.11,baa10y_21d_chg_bp:25,four_pillar_z756:1.1,yc_uninvert_active:true};
 for(const [i,f] of set.entries())assert.equal(f.read(Array(10).fill(bear)).active,true,"formula "+i);
 assert.equal(fire(0,{...bear,vix:20}).active,false);
 assert.equal(fire(2,{...bear,dgs2_21d_chg_bp:-24.99}).active,false);
 assert.equal(fire(3,{...bear,four_pillar_z756:1}).active,false);
 assert.equal(fire(4,{...bear,gold_spx_63d_rel_ret:.1}).active,false);
 assert.equal(fire(9,{...bear,rv20_pctile:null}).active,null);
 assert.equal(fire(10,{...bear,baa10y_21d_chg_bp:24.999}).active,false);
 assert.equal(set[5].read(Array(10).fill({...bear,move_pctile:50})).active,true);
 assert.equal(set[5].read(Array(9).fill({...bear,move_pctile:50})).active,null);
});
test("macro data lag one trading session, max age two, stale only affects dependent families",()=>{
 const src=data(), m=src.BAA10Y.rows;
 m.set(day,99);m.set(dates[t-1],2.25);
 assert.equal(calc(src).at(-1).baa10y_21d_chg_bp,25);
 m.delete(dates[t-1]);assert.equal(calc(src).at(-1).baa10y,2);
 m.delete(dates[t-2]);
 const report=rules.evaluate(config,calc(src),day,dates);
 assert.equal(report.families[10].status,"stale");
 assert.equal(report.families[2].status,"ready");
 for(const d of dates.slice(t-2,t+1))src["^GSPC"].rows.delete(d);
 assert.equal(set[2].read(calc(src)).status,"stale");
 assert.equal(inputs.macroRows({observations:[],offset:0,count:1},day),null);
 const rows=inputs.macroRows({observations:[{date:dates[t-1],value:"2"},{date:day,value:"3"}],offset:0,count:2},day);
 assert.deepEqual([...rows.rows],[[dates[t-1],2]]);
});
test("split bases for SPY, adjusted ETF ratio, independent rejection of mismatched windows",()=>{
 const src=data();
 src.SPY.rows.set(day,106);
 src.SPY.raw.set(day,99);
 src.XLY.rows.set(day,97);src.XLP.rows.set(day,110);
 const x=calc(src).at(-1);
 assert.equal(x.spy,99);assert.equal(x.spy_sma200,99.995);
 assert.ok(Math.abs(x.spy_63d_ret-.06)<1e-9);
 assert.ok(Math.abs(x.xly_xlp_63d-(97/110-1))<1e-9);
 const other=structuredClone(src.IWM);
 other.rows.set(day,100.15);assert.ok(inputs.checkedHistory(src.IWM,other));
 other.rows.set(day,100.151);assert.equal(inputs.checkedHistory(src.IWM,other),null);
 other.rows.delete(day);assert.equal(inputs.checkedHistory(src.IWM,other),null);
});
test("synthetic paired feeds cover 14 ETFs, 6 spot and 4 macro series without secret output",async()=>{
 const {db,env}=setup(),checks=[], seen=[];
 try{
 for(const symbol of [...twelve,"IWM","RSP"]){
  const bars=dailyFeeds.calendar(symbol,day).map(d=>[d,100,100,0,1]);
  db.prepare("INSERT INTO hq_feed_windows VALUES(?,?,?,?,?)").run(symbol,day,new Date((now-100)*1000).toISOString(),"Tiingo EOD",JSON.stringify(bars));
  if(twelve.includes(symbol))checks.push({symbol,tiingoDate:day,yahooDate:day,tiingoSource:"Tiingo EOD",yahooSource:"Yahoo Finance",primary:[100,100],secondary:[100,100],bps:0});
 }
 const get=async url=>{
  const u=new URL(url),k=u.searchParams.get("series_id")||decodeURIComponent(u.pathname.split("/").at(-1));
  seen.push(k);
  if(u.searchParams.has("series_id")){
    assert.equal(u.searchParams.get("observation_end"),dates[t-1]);
    const observations=dates.slice(t-270,t).map(date=>({date,value:"2"}));
    return Response.json({observations,count:observations.length,offset:0});
  }
  const timestamp=sessions.slice(t-810,t+1).map(x=>x[2]);
  const vals=timestamp.map(()=>100);
  return Response.json({chart:{result:[{meta:{symbol:k,currency:"USD"},timestamp,indicators:{quote:[{close:vals}],adjclose:[{adjclose:vals}]}}]}});
 };
 const result=await inputs.load({...env,FRED_API_KEY:"synthetic-only"},day,{checks},now,get);
 assert.equal(seen.length,14);
 assert.deepEqual(Object.keys(result.input).sort(),[...tickers].sort());
 const out=inputs.factors(day,{green:false},result.input,result.rvPrior);
 assert.ok(Object.values(out.status).every(x=>x==="ready"));
 assert.doesNotMatch(JSON.stringify(out),/synthetic-only/);
 db.prepare("UPDATE hq_feed_windows SET through_day=? WHERE symbol='IWM'").run(dates[t-3]);
 const held=await inputs.load(env,day,{checks},now,get);
 const checked=inputs.factors(day,{green:true},held.input,held.rvPrior);
 assert.equal(checked.status.IWM,"stale");
 assert.equal(checked.through.IWM,dates[t-3]);
 assert.equal(set[0].read(checked.frames).status,"stale");
 checks[0].secondary=[101,101];
 assert.ok(!(await inputs.load(env,day,{checks},now,get)).input[checks[0].symbol]);
 }finally{db.close();}
});
test("non-overlap and historical gaps use exchange sessions at 21, 63 and 126",()=>{
 for(const span of [21,63,126]){
  const c=structuredClone(config),f=c.signal_families[0];
  f.trigger_expression="vix > 20";f.horizon_days=f.cooldown_days=span;
  const run=(i,h)=>rules.evaluate(c,[{day:dates[t+i],vix:30}],dates[t+i],dates,h);
  const a=run(0,[]),b=run(span-1,[a]),d=run(span,[a,b]);
  assert.equal(a.families[0].fired,true);
  assert.equal(b.families[0].fired,false);assert.equal(b.families[0].remaining,1);
  assert.equal(d.families[0].fired,true);
  assert.equal(d.families[0].levels.at(-2),b.families[0].level);
  assert.equal(d.families[0].levels.at(-3),null);
 }
});
test("14 simultaneous forced alerts, readback and replay cannot change the model or verified journal",async()=>{
 const {env,db}=setup();
 try{
 db.exec(read("drizzle/0043_signal_radar.sql"));
 await api.seedClose(env.DB,ts("2026-12-26T19:00Z"));
 const before=await api.verifyLedger(env.DB), target=api.model(initial.inputs);
 assert.equal(before.verified,true);
 const all=structuredClone(config);
 for(const f of all.signal_families)f.trigger_expression="vix > 10";
 db.prepare("INSERT INTO hq_signal_configs VALUES(?,?)").run(day,JSON.stringify(all));
 assert.deepEqual(await store.configFor(env.DB,dates[t-1]),config);
 assert.equal(await store.capture(env,day,now),false);
 // Simulate a final proof only within the private fixture, against the real SQLite adapter.
 const q={day,secondary_status:"matched",checks:twelve.map(symbol=>({symbol})),checked_at:"fixture"};
 let confirmed=true, loads=0;
 const mocks={signalSeed730:config,dates,indexByDay:new Map(dates.map((d,i)=>[d,i])),signalRules730:rules,
  primary717:{confirmation:async()=>confirmed?{ledger_head:before.head_sha256}:null},
  sectorDay:()=>day,cachedCheck:async()=>q,positive:n=>n>0,
  recordOf:r=>({...JSON.parse(r.payload),reading_date_et:day,checkedAt:"fixture",crossCheckStatus:"verified",spy_close:10,sma200:10,credit_spread:.01,digest:r.row_sha256}),
  auditHash:async r=>r.digest,signalInputs730:{load:async()=>{loads++;return {input:data(),rvPrior:Array(756).fill(18)}},factors:inputs.factors}};
 const isolated=Function(...Object.keys(mocks),read("worker/signal-store.js")+";return signalStore730")(...Object.values(mocks));
 q.secondary_status="delayed";assert.equal(await isolated.capture(env,day,now),false);assert.equal(loads,0);
 q.secondary_status="matched";assert.equal(await isolated.capture(env,day,now),true);
 assert.equal(await isolated.capture(env,day,now),false);assert.equal(loads,1);
 const saved=await isolated.read(env,now);
 assert.equal(saved.families.filter(f=>f.fired).length,14);
 assert.equal(saved.weight,0);assert.equal(saved.changes_the_share,false);
 confirmed=false;assert.equal((await isolated.read(env,now)).status,"unavailable");
 assert.deepEqual(api.model(initial.inputs),target);
 const after=await api.verifyLedger(env.DB);
 assert.deepEqual(after,before);
 console.log("Forced 14/14 · target %",target.projected_share_pct,"· verified rows",after.rows_verified,"· unchanged SHA-256",after.head_sha256);
 }finally{db.close();}
});
test("public radar read cannot initiate work or expose input data",async()=>{
 const {env,db}=setup();
 try{
 db.exec(read("drizzle/0043_signal_radar.sql"));
 const changes=()=>db.prepare("SELECT total_changes() AS n").get().n;
 const n=changes();
 const url="https://hq.test"+store.path;
 const r=await store.handle(new Request(url),env,now);
 assert.deepEqual(await r.json(),{status:"unavailable",changes_the_share:false,weight:0});
 assert.equal((await store.handle(new Request(url,{method:"POST"}),env,now)).status,400);
 assert.equal(changes(),n);
 }finally{db.close();}
});
