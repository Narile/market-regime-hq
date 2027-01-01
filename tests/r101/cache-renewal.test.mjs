// Run in the rebuilt HQ checkout on Node 24. Uses no live services or keys.
// Two tabs, one deferred vendor batch, a minimal DOM, and an in-memory DB.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const mode=process.argv[2];
assert(['--baseline','--accept'].includes(mode),'Choose --baseline or --accept');
globalThis.fetch=async()=>{throw Error('Offline only')};
const {api,sessions,setup} = await import(pathToFileURL(resolve("tests/helpers.mjs")));
const compiled=read("dist/server/index.js","utf8").split("export default {")[0];
const route=Function(compiled+";return route")();
const day="2026-12-31", noon=sessions.find(r=>r[0]===day)[1]+9000;
const stamp=t=>new Date(t*1000).toISOString();

test("A second tab catches up after renewal without another vendor call",async t=>{
  const {db,env,ctx,req}=setup();t.after(()=>db.close());
  db.exec(read("drizzle/0038_quote_preview.sql","utf8"));
  env.TIINGO_API_KEY="test";
  let calls=0,ts=noon;
  const call=()=>route(req("/api/market-tape",undefined,{"oai-authenticated-user-email":env.HQ_FEEDBACK_OWNER}),env,ctx,ts,()=>ts);
  const gate=Promise.withResolvers(),started=Promise.withResolvers();
  t.mock.method(globalThis,"fetch",async url=>{
    if(new URL(url).hostname!=="api.tiingo.com")return new Response(null,{status:503});
    calls++;
    if(calls===2){started.resolve();await gate.promise}
    const timestamp=stamp(ts-(calls===1?110:0));
    return Response.json(api.dailyFeeds.tickers.map(ticker=>({ticker,tngoLast:calls===1?102:103,timestamp})));
  });
  assert.equal((await (await call()).json()).quotes.length,18);
  ts+=180;
  const tabA=call();
  await started.promise;
  const renewal=ts;
  const board={innerHTML:"",contains:()=>false},root={dataset:{hold:"true"},querySelector:()=>({})};
  const doc={documentElement:{hasAttribute:()=>true,dataset:{layout:"home"}},hidden:false,
    addEventListener:()=>{},getElementById:id=>id==="quoteBoard"?board:id==="ownerQuotes"?root:{}};
  let timerId=0,reads=0;
  const events=new Map(),later=(fn,delay,repeats=false)=>{
    const key=++timerId;events.set(key,{at:ts+delay/1000,fn,recur:repeats?delay/1000:0});return key;
  };
  const settle=()=>new Promise(done=>setImmediate(done));
  const advance=async sec=>{
    const end=renewal+sec;
    let budget=75;
    while(true) {
      const next=[...events].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>end)break;
      assert(--budget>0,"timer loop");
      const [id,v]=next;ts=v.at;
      if(v.recur)v.at+=v.recur;else events.delete(id);
      v.fn();await settle();
    }
    ts=end;await settle();
  };
  const ui={soft:x=>x,fold:(o,...inside)=>inside.join(""),day:x=>x,row:({name,value})=>name+"="+value+" ",keepOpen:()=>{}};
  const bindings={hqParts:ui,document:doc,window:{addEventListener:()=>{}},sim:false,sessions,
    indexByDay:new Map(sessions.map(([day],i)=>[day,i])),hqDeadline:()=>undefined,
    Date:class extends Date{static now(){return Math.round(ts*1000)}},
    setInterval:(fn,n)=>later(fn,n,true),setTimeout:(fn,n)=>later(fn,n),clearTimeout:key=>events.delete(key),
    fetch:async url=>{
      if(url==="/api/market-tape"){reads++;return call()}
      return Response.json({quotes:[],allocation_authority_pct:0,changes_the_share:false,refresh_after_utc:stamp(renewal+180)});
    }};
  const owner=Function(...Object.keys(bindings),read("app/quote-preview.js","utf8")+";return ownerTape")(...Object.values(bindings));
  owner.mount();await settle();
  gate.resolve();
  const fresh=await (await tabA).json();
  assert.equal(fresh.quotes[0].price,103);
  await advance(11);
  assert.doesNotMatch(board.innerHTML,/SPY=\$102/,"Never extend the five-minute quote limit");
  await advance(25);
  const cache=await (await call()).json();
  console.log({tabB:board.innerHTML.match(/SPY=\S+/)?.[0],seconds:ts-renewal,cache:cache.quotes[0]?.price,reads,vendorCalls:calls});
  assert.equal(cache.quotes[0].price,103);
  assert.equal(calls,2,"The shared 180-second server reservation still applies");
  assert(reads<=4,"Avoid a client retry storm");
  const caughtUp=board.innerHTML.includes("SPY=$103");
  if(!caughtUp) {
    await advance(179);
    console.log({seconds:ts-renewal,tabB:board.innerHTML.match(/SPY=\S+/)?.[0],reads,vendorCalls:calls});
  }
  if(mode==="--baseline"){assert(!caughtUp);assert(board.innerHTML.includes("SPY=Unavailable"));return;}
  assert(caughtUp,"Tab B must catch up to the already renewed cache by T+25 seconds");
});
