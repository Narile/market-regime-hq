import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {api,setup,sessions,ts} from "./helpers.mjs";
import worker from "../dist/server/index.js";
const day="2026-12-30",now=ts("2026-12-31T01:25:00Z"),utc="2026-12-31";
const feed=api.dailyFeeds,key="a".repeat(32),dates=sessions.map(s=>s[0]);
const fred=(date=day,value="1.20")=>Response.json({count:1,offset:0,observations:[{date,value}]});
const etf=s=>feed.calendar(s,day).map(d=>({date:d+"T00:00:00.000Z",close:90,adjClose:89,divCash:0,splitFactor:1}));
const coin=()=>[{ticker:"btcusd",priceData:Array.from({length:411},(_,i)=>({
  date:new Date(Date.parse(utc)+(i-410)*86400000).toISOString(),close:30000+i}))}];
const chart=(s,days)=>({chart:{result:[{meta:{currency:"USD",symbol:s},timestamp:days.map(d=>ts(d+"T14:30:00Z")),
  indicators:{quote:[{close:days.map(()=>20)}],adjclose:[{adjclose:days.map(()=>19)}]}}]}});
test("FRED v1 covers every configured rate, capital series and VIX backup without credential leakage",async t=>{
  const {db,env}=setup();t.after(()=>db.close());
  for(const k of ["VIXCLS","T10Y2Y","T10YIE","T10Y3M","DGS10","DFII10","DFF","TOTCI","NCBEILQ027S","THREEFYTP10","DRTSCILM"]){
    const run=get=>api.publications701.load(k,env.DB,{apiKey:key,get,delay:async()=>{}});
    const good=await run(async(url,opts)=>{
      const u=new URL(url);
      assert.equal(u.origin,"https://api.stlouisfed.org");assert.equal(u.searchParams.get("series_id"),k);
      assert.equal(u.searchParams.get("api_key"),key);assert.equal(u.searchParams.get("file_type"),"json");
      assert.equal(opts.redirect,"error");return fred();
    });
    assert.equal(good.cached,false);assert.equal(good.last,day);assert(!JSON.stringify(good).includes(key));
    const stale=await run(async()=>fred("2026-12-28"));
    assert.equal(stale.cached,true);assert.equal(stale.received,good.received);
    const bad=await run(async()=>Response.json({count:2,offset:0,observations:[{date:day,value:"9"}]}));
    assert.equal(bad.csv,good.csv);assert.equal(bad.received,good.received);
  }
});
test("18 unique funds use complete, native adjusted prices. Gaps and duplicates fail the whole window",async t=>{
  const {db,env}=setup();t.after(()=>db.close());
  assert.equal(new Set(feed.tickers).size,18);
  for(const k of feed.tickers){
    const r=etf(k),prices=feed.windowRows(k,day,r,true);
    assert.throws(()=>feed.windowRows(k,day,r.slice(0,-1),true));
    assert.throws(()=>feed.windowRows(k,day,[...r,r.at(-1)],true));
    assert.throws(()=>feed.windowRows(k,day,[...r.slice(0,-1),{...r.at(-1),adjClose:null}],true));
    await feed.storeWindow(env.DB,k,day,{source:"Tiingo EOD",bars:prices});
    assert.equal((await feed.adjusted(env.DB,k,day)).get(day),89);
    assert.equal(await feed.adjusted(env.DB,k,"2026-12-31"),null);
  }
  const report=await feed.health(env.DB,now);
  assert.equal(report.etfs.filter(q=>q.current).length,18);assert(!JSON.stringify(report).includes("bars"));
});
test("Yahoo fallback never receives Tiingo authorization or a partial Tiingo history",async()=>{
  const calls=[];
  const result=await feed.equities({TIINGO_API_KEY:key},"SPY",day,async(url,o)=>{
    calls.push(new URL(url).hostname);
    if(calls.length===1){assert.equal(o.headers.Authorization,"Token "+key);return Response.json(etf("SPY").slice(1));}
    assert.equal(o.headers.Authorization,undefined);
    return Response.json(chart("SPY",feed.calendar("SPY",day)));
  });
  assert.equal(result.source,"Yahoo Finance");assert(result.bars.every(([,c,a])=>c===20&&a===19));
  assert.deepEqual(calls,["api.tiingo.com","query1.finance.yahoo.com"]);
});
test("Bitcoin excludes the open UTC candle, remembers the vendor, and never splices providers",async t=>{
  const {env,db}=setup();t.after(()=>db.close());env.TIINGO_API_KEY=key;
  const rows=api.tiingoCoin(coin(),utc);assert.equal(rows.at(-1)[0],day);
  const broken=coin();broken[0].priceData.splice(43,1);assert.throws(()=>api.tiingoCoin(broken,utc));
  t.mock.method(global,"fetch",async(url,opts)=>{
    assert.equal(new URL(url).hostname,"api.tiingo.com");assert.equal(opts.headers.Authorization,"Token "+key);
    return Response.json(coin());
  });
  const read=await api.liquidityReading(env.DB,now,api.coinLoader(env,now));
  assert.equal(read.source,"Tiingo Crypto");assert.equal(read.as_of_btc_utc,day);
  assert.equal((await feed.health(env.DB,now)).btc.current,true);
  assert.deepEqual(await api.liquidityReading(env.DB,now,null),read);
});
test("Only a matching VIXCLS date can replace a missing Cboe close, with source carried through replay",async t=>{
  const {env,db}=setup();t.after(()=>db.close());env.FRED_API_KEY=key;
  const times=dates.slice(dates.indexOf(day)-29,dates.indexOf(day));
  const get=async(s,d,cboe)=>cboe?new Map(times.map(d=>[d,22])):new Map([[day,23]]);
  t.mock.method(global,"fetch",async()=>fred(day,"19.25"));
  const v=await api.curveSeries("^VIX",day,get,env);
  assert.equal(v.source,"FRED VIXCLS");assert.equal(v.rows.get(day),19.25);
  assert.equal((await api.curveSeries("^VIX3M",day,get,env)).source,"Yahoo Finance");
  assert.equal((await api.curveSeries("^VIX","2026-12-31",async(s,d,c)=>c?new Map():new Map([[d,25]]),env)).source,"Yahoo Finance");
});
test("MOVE accepts a fresh 756-bar window after three failed calls",async()=>{
  let attempts=0;const window=dates.filter(d=>d<=day).slice(-756);
  const rows=await api.moveHistory(day,async()=>++attempts===4?Response.json(chart("^MOVE",window)):new Response("",{status:503}),async()=>{});
  assert.equal(attempts,4);assert.equal(rows.get(day).close,20);
});
test("Production handler denies anonymous refreshes and does not fetch or disclose prices on public reads",async t=>{
  const {db,env,req,ctx}=setup();t.after(()=>db.close());
  t.mock.method(global,"fetch",async()=>{throw Error("unexpected fetch")});
  const token="c".repeat(64);
  env.HQ_FEED_PROBE=(Math.floor(Date.now()/1000)+1200)+"."+createHash("sha256").update(token).digest("hex");
  env.FRED_API_KEY=key;
  assert.equal((await worker.fetch(req("/api/provider-health",{}),env,ctx)).status,403);
  for(const p of ["/feed-health","/api/provider-health"]){
    const r=await worker.fetch(req(p),env,ctx);assert.equal(r.status,200);
    const body=await r.text();assert(body.includes("VIXCLS"));assert(!body.includes(key)&&!body.includes(token));
  }
  assert.equal(global.fetch.mock.callCount(),0);
});
test("A full isolated refresh claims each slot once and changes no ledger or settlement records",async t=>{
  const {env,db}=setup();t.after(()=>db.close());env.TIINGO_API_KEY=env.FRED_API_KEY=key;
  const before=await api.verifyLedger(env.DB);let n=0;
  t.mock.method(global,"fetch",async(url)=>{
    const u=new URL(url);
    if(u.hostname==="api.tiingo.com"){
      if(u.pathname.includes("/crypto/"))return Response.json(coin());
      n++;return Response.json(etf(u.pathname.split("/")[3]));
    }
    if(u.hostname==="api.stlouisfed.org")return fred();
    if(u.hostname==="cdn-api.cboe.com")return new Response("DATE,CLOSE\n12/30/2026,20");
    if(u.hostname.includes("yahoo"))return Response.json(chart(decodeURIComponent(u.pathname.split("/").at(-1)),dates.filter(d=>d<=day).slice(-756)));
    throw Error("unknown host");
  });
  const results=await Promise.all([1,2].map(()=>feed.capture(env,now,{probe:true})));
  assert.equal(results.filter(Boolean).length,1);assert.equal(n,18);
  const report=await feed.health(env.DB,now);
  assert.equal(report.indices.filter(x=>x.current).length,3);
  assert.equal(report.etfs.filter(x=>x.source==="Tiingo EOD").length,18);
  assert.equal(report.economy.filter(x=>x.check==="FRED API").length,11);
  assert.deepEqual(await api.verifyLedger(env.DB),before);
  assert.equal(db.prepare("SELECT count(*) n FROM eod_checks").get().n,0);
});
test("Research uses Tiingo histories with independent Yahoo IWM verification and preserves both providers",async t=>{
  const {db,env}=setup();t.after(()=>db.close());env.TIINGO_API_KEY=key;
  for(const k of ["IWM","SPY","GLD","IEF","DBC"]){
    const bars=feed.windowRows(k,day,etf(k),true);
    if(k==="IWM")bars[0][2]=80;
    await feed.storeWindow(env.DB,k,day,{source:"Tiingo EOD",bars});
  }
  const yahoo=async k=>new Map(feed.calendar(k,day).map(d=>[d,89]));
  const provider={yahoo,asset:yahoo,check:async()=>89};
  const sample=await api.intelligenceFeeds(env,day,provider);
  assert.equal(sample.iwm_status,"verified");
  assert.equal(sample.iwm_spy,100*(89/80-1));
  assert.equal(sample.macroInput.providerProvenance.IWM_PRIMARY.source,"Tiingo EOD");
  assert.equal(sample.macroInput.providerProvenance.IWM.source,"Yahoo Finance");
  assert.equal(sample.macroInput.provenance.DBC.source,"Tiingo EOD");
  const gap=await api.intelligenceFeeds(env,day,{...provider,yahoo:async k=>k==="IWM"?null:yahoo(k)});
  assert.equal(gap.iwm_spy,null);
  assert.equal(gap.iwm_status,"unavailable");
});
test("The installed handler rejects expired credentials and checks only the allowlisted feeds",async t=>{
  const {db,env,ctx}=setup();t.after(()=>db.close());
  const token="a".repeat(64);
  t.mock.method(Date,"now",()=>now*1000);
  env.TIINGO_API_KEY=env.FRED_API_KEY=key;
  const sign=expiry=>expiry+"."+createHash("sha256").update(token).digest("hex");
  const run=()=>worker.fetch(new Request("https://hq.test/api/provider-health",{method:"POST",headers:{Authorization:"Bearer "+token}}),env,ctx);
  env.HQ_FEED_PROBE=sign(now-1);
  assert.equal((await run()).status,403);
  env.HQ_FEED_PROBE=sign(now+2300);
  t.mock.method(global,"fetch",async url=>{
    const u=new URL(url);
    if(u.hostname==="api.tiingo.com")return Response.json(u.pathname.includes("/crypto/")?coin():etf(u.pathname.split("/")[3]));
    if(u.hostname==="api.stlouisfed.org")return fred();
    if(u.hostname==="cdn-api.cboe.com")return new Response("DATE,CLOSE\n12/30/2026,20");
    if(u.hostname.includes("yahoo"))return Response.json(chart(decodeURIComponent(u.pathname.split("/").at(-1)),dates.filter(d=>d<=day).slice(-756)));
    throw Error("unknown host");
  });
  const data=await (await run()).json();
  assert.equal(data.ran,true);assert.equal(data.btc.source,"Tiingo Crypto");
  assert.equal(data.etfs.filter(x=>x.current).length,18);
  assert.equal((await (await run()).json()).ran,false);
  assert.equal(db.prepare("SELECT count(*) n FROM journal465").get().n,0);
});
