import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {api,sessions,setup} from './helpers.mjs';
import {makeMarketTape} from '../worker/tiingo-tape.mjs';
import {inspectPrimaryClose} from '../worker/tiingo-review.mjs';

const day='2026-12-31', stamp=t=>new Date(t*1000).toISOString();
const [_,open,close]=sessions.find(r=>r[0]===day),noon=open+9000;
const config=(get,clock=()=>noon)=>makeMarketTape({sessions,tickers:api.dailyFeeds.tickers,get,clock});
const funds=api.dailyFeeds.tickers, auth={'oai-authenticated-user-email':'owner@example.org'};
const batch=(at=noon)=>funds.map(ticker=>({ticker,tngoLast:102,timestamp:stamp(at),prevClose:191}));
const yahoo=(symbol,t)=>Response.json({chart:{result:[{meta:{symbol,currency:"USD",regularMarketPrice:105,regularMarketTime:t}}]}});
const index=sessions.findIndex(r=>r[0]===day);
const priceWindows=()=>Object.fromEntries(funds.map(k=>{
 const period=api.dailyFeeds.calendar(k,day);
 return [k,{source:"Tiingo EOD",through_day:day,received:stamp(close+1200),bars:period.map((d,j)=>
   ["HYG","LQD"].includes(k)?[d,j?99:100,99,j===1?1:0,1]:[d,100,100,0,1])}];
}));
const compiled=read("dist/server/index.js","utf8").split("export default {")[0];
const {trend,creditCheck,percentChange,route,preview716}=Function(compiled+";return {trend,creditCheck,percentChange,route,preview716}")();
test("Owner quotes use one batch. Never use previous close, a stale sale, or leak authorization",async()=>{
 let requests=0;
 const tape=config(async(url,opt)=>{
   requests++;assert.equal(new URL(url).hostname,"api.tiingo.com");
   assert.equal(opt.headers.Authorization,"Token placeholder");
   assert.equal(opt.redirect,"error");
   const rows=batch();rows[0].lastSaleTimestamp=stamp(noon-370);rows[0].last=14;
   rows[1].lastSaleTimestamp=stamp(noon-20);rows[1].last=101;
   rows[2].timestamp="2026-12-31T11:59:59.212730094-05:00";
   return Response.json(rows);
 });
 const output=tape.view(await tape.readFunds("placeholder"));
 assert.equal(requests,1);assert.equal(output.feed_mode,"intraday_live");
 assert.equal(output.quotes.length,18);assert.equal(output.quotes[0].price,102);
 assert.equal(output.quotes[1].price,101);assert.equal(output.quotes[1].kind,"trade");
 assert.equal(output.intraday_as_of,stamp(noon-20));
 assert(!JSON.stringify(output).includes("placeholder"));assert.equal(output.changes_the_share,false);
});
test("Per-symbol freshness and identity. Invalid or missing rows fall back independently; prior days never live",async()=>{
 let t=noon,backups=0;
 const tape=config(async(url,opt)=>{
   if(url.includes("tiingo.com")){
     const rows=batch();
     rows[0].timestamp=stamp(noon-300);
     rows[1].timestamp=stamp(noon-86400);
     rows[2].timestamp=stamp(noon+60);
     rows[3].tngoLast=null;
     rows.push(rows[4]);rows[5].timestamp=stamp(noon-299);
     return Response.json(rows);
   }
   backups++;assert(!opt.headers?.Authorization);
   const k=new URL(url).pathname.split("/").at(-1);
   return k==="SPY"?yahoo(k,t):k==="HYG"?yahoo("SPY",t):k==="LQD"?yahoo(k,t-86400):new Response("",{status:429});
 },()=>t);
 const quotes=await tape.readFunds("sample");
 assert.equal(backups,5);
 assert.equal(quotes.find(x=>x.symbol==="SPY").source,"Yahoo Finance");
 assert.deepEqual(tape.view(quotes).missing,funds.slice(1,5));
 t+=1;assert.deepEqual(tape.view(quotes).missing,funds.slice(1,6));
 t+=300;assert.equal(tape.view(quotes).feed_mode,"unavailable");
 t=close;assert.equal(tape.view(quotes).feed_mode,"closed");assert.deepEqual(tape.view(quotes).quotes,[]);
});
test("No polling outside NYSE hours, including holidays, shortened days and a close during a request",async()=>{
 let t=close,called=0;
 const tape=config(async()=>{called++;t=close;return Response.json(batch(close-1))},()=>t);
 for(const ts of [open-1,close,close+1,Date.parse("2026-12-25T16:00:00Z")/1000,Date.parse("2026-11-27T18:00:00Z")/1000]){
   t=ts;assert.deepEqual(await tape.readFunds("secret"),[]);assert.deepEqual(await tape.indexQuotes(),[]);
 }
 assert.equal(called,0);t=close-2;assert.deepEqual(await tape.readFunds("secret"),[]);assert.equal(called,1);
});
test("An index outage or a delayed index does not block IEX. FRED is dated EOD context only",async()=>{
 let t=noon;
 const tape=config(async url=>url.includes("tiingo.com")?Response.json(batch()):
   url.includes("VIX")?yahoo("^VIX",noon-908):new Response(null,{status:429}),()=>t);
 const [rows,indices]=await Promise.all([tape.readFunds("secret"),tape.indexQuotes()]);
 assert.equal(rows.length,18);assert.equal(tape.view(indices,"indices").feed_mode,"intraday_delayed");
 assert.equal(indices[0].delayed,true);
 const backup={day,series:"DGS10",received:stamp(close+1600),value:5};
 assert.equal(tape.dailyIndex("^TNX",day,null,backup),null);
 t=close+3000;
 assert.equal(tape.dailyIndex("^TNX",day,null,backup).symbol,"DGS10");
 assert.equal(tape.dailyIndex("^VIX",day,null,{...backup,series:"VIXCLS"}).symbol,"VIXCLS");
 assert.equal(tape.dailyIndex("^MOVE",day,null,backup),null);
 assert.equal(tape.dailyIndex("^TNX",day,null,{...backup,day:"2026-12-30"}),null);
 assert.equal(tape.dailyIndex("^TNX",day,null,{...backup,received:stamp(t+1)}),null);
});
test("One atomic reservation, two tabs, no public quote proxy or write to the official book",async t=>{
 const {db,env,ctx,req}=setup();t.after(()=>db.close());
 db.exec(read("drizzle/0038_quote_preview.sql","utf8"));env.TIINGO_API_KEY="private-test-key";
 let calls=0,ts=noon;
 const call=(query="",who=auth)=>route(req("/api/market-tape"+query,undefined,who),env,ctx,ts,()=>ts);
 t.mock.method(globalThis,"fetch",async url=>{
   calls++;
   if(url.includes("tiingo.com"))return Response.json(batch(ts));
   return new Response("",{status:429});
 });
 assert.equal((await call("",{})).status,403);
 assert.equal((await call("",{"oai-authenticated-user-email":"other@example.org"})).status,403);
 assert.equal((await call("?tickers=FREE")).status,400);assert.equal(calls,0);
 const outputs=await Promise.all([call(),call()]);assert.equal(calls,1);
 for(const r of outputs){assert.equal(r.status,200);assert(!JSON.stringify(await r.json()).includes("private-test-key"))}
 ts+=179;assert.equal((await(await call()).json()).quotes.length,18);assert.equal(calls,1);
 ts++;assert.equal((await(await call()).json()).quotes.length,18);assert.equal(calls,2);
 for(const name of ["book45","journal465","hq_feed_windows","eod_checks","receipts465","hq_close_stages"]){
    assert.equal(db.prepare("select count(*) n from "+name).get().n,0,name);
 }
 ts=close;assert.equal((await(await call()).json()).feed_mode,"closed");assert.equal(calls,2);
});
test("Tiingo EOD SPY is raw, credit is 63-session adjusted return. Yahoo absence cannot manufacture a verified decision",()=>{
 const windows=priceWindows(),yahoo={};
 const compare=()=>inspectPrimaryClose({day,now:close+1300,sessions,provider:api.dailyFeeds,trend,creditCheck,percentChange,windows,yahoo});
 const a=compare();assert.equal(a.inputs.spy,100);assert.equal(a.inputs.epPassCount,126);
 assert.equal(a.inputs.hyg,0);assert.equal(a.inputs.lqd,0);assert.equal(a.prices.HYG.close,99);
 assert.equal(a.price_status,"secondary_delayed");assert.equal(a.verification.complete,false);
 assert.equal(a.allocation_authority_pct,0);assert.equal(a.changes_the_share,false);
 for(const k of funds.slice(0,3)){
   const {close:c,adjClose}=a.prices[k];
   yahoo[k]={symbol:k,source:"Yahoo Finance",day,bar_at:stamp(open),observed_at:stamp(close+900),close:c,adjClose};
 }
 assert.equal(compare().price_status,"available");
 for(const x of [100.15,99.85]){yahoo.SPY.close=x;assert.deepEqual(compare().over_15_bps,[]);}
 yahoo.SPY.close=100.16;assert.deepEqual(compare().over_15_bps,["SPY"]);
 yahoo.SPY.close=100;assert.equal(compare().over_15_bps.length,0);
 windows.SPY.bars.pop();assert.equal(compare().inputs,null);
});
test("No stale, spliced or mixed-provider windows, and optional funds fail independently",()=>{
 const win=priceWindows();
 const show=()=>inspectPrimaryClose({day,now:close+1300,sessions,provider:api.dailyFeeds,trend,creditCheck,percentChange,windows:win});
 win.GLD.received=stamp(open);assert.deepEqual(show().rejected,["GLD"]);assert.equal(show().inputs.spy,100);
 win.HYG.source="Yahoo Finance";assert.equal(show().inputs,null);
 win.HYG.source="Tiingo EOD";win.HYG.bars[1][3]=0;assert.equal(show().inputs,null);
 win.HYG=priceWindows().HYG;win.LQD.bars[2][0]=day;assert.equal(show().inputs,null);
});
test("Primary quote and Yahoo outages both fail closed. No inference from previous closes or invented prices",async()=>{
 const tape=config(async url=>url.includes("tiingo.com")?Response.json(batch().map(r=>({...r,tngoLast:null}))):new Response(null,{status:429}));
 const result=tape.view(await tape.readFunds("private-test-key"));
 assert.equal(result.feed_mode,"unavailable");assert.equal(result.intraday_as_of,null);
 assert.deepEqual(result.missing,funds);assert.deepEqual(result.quotes,[]);
});
test("Close preview reads validated Tiingo windows independently. A partial tape never becomes official",async t=>{
 const {db,env}=setup();t.after(()=>db.close());
 for(const [k,x] of Object.entries(priceWindows())){
   db.prepare("insert into hq_feed_windows values (?,?,?,?,?)").run(k,x.through_day,x.received,x.source,JSON.stringify(x.bars));
 }
 const before=db.prepare("select total_changes() n").get().n;
 const result=await preview716.endOfDay(env,()=>close+1800);
 assert.equal(result.day,day);assert.equal(result.inputs.spy,100);assert.equal(result.inputs.hyg,0);
 assert.equal(result.price_status,"secondary_delayed");assert.equal(result.verification.complete,false);
 assert.equal(result.official_close,false);assert.equal(Object.keys(result.prices).length,18);
 assert.equal(db.prepare("select total_changes() n").get().n,before);
});
test("Only a current FRED release can supplement the daily index view",async t=>{
 const {db,env}=setup();t.after(()=>db.close());
 for(const [series,v] of [["DGS10",4.8],["VIXCLS",20]])
   db.prepare("insert into hq_observation_cache values(?,?,?,?)").run(series,day,stamp(close+1200),"observation_date,"+series+"\n"+day+","+v+"\n");
 const a=await preview716.indexClose(env,()=>close+1600);
 assert.deepEqual(a.readings.map(x=>x.observation?.symbol??null),["DGS10","VIXCLS",null]);
 assert.equal(a.allocation_authority_pct,0);
 db.prepare("UPDATE hq_observation_cache set through_day='2026-12-30'").run();
 assert((await preview716.indexClose(env,()=>close+1600)).readings.every(x=>x.observation===null));
});
