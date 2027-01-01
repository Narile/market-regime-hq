import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
import {chromium} from "playwright";
import {setup,sessions} from "../helpers.mjs";
const code=read("dist/server/index.js","utf8").split("export default {")[0];
const {route,dailyFeeds}=Function(code+";return {route,dailyFeeds}")();
const ui=read("app/quote-preview.js","utf8");
const day="2026-12-31",i=sessions.findIndex(s=>s[0]===day), noon=sessions[i][1]+9000;
const stamp=t=>new Date(t*1000).toISOString();
test("Two owner tabs renew only from the shared cache and revoke without extending expired quotes",async t=>{
 const {db,env,ctx,req}=setup();
 t.after(()=>db.close()); db.exec(read("drizzle/0038_quote_preview.sql","utf8"));
 env.TIINGO_API_KEY="fixture";
 let now=noon,batches=0,owner=true,reads=0,rechecks=0;
 const started=Promise.withResolvers(),gate=Promise.withResolvers();
 t.mock.method(globalThis,"fetch",async url=>{
   assert.equal(new URL(url).hostname,"api.tiingo.com");
   batches++;
   if(batches===2){started.resolve();await gate.promise;}
   return Response.json(dailyFeeds.tickers.map(ticker=>({ticker,tngoLast:batches===1?102:103,timestamp:stamp(now-(batches===1?110:0))})));
 });
 const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 t.after(async()=>{gate.resolve();await browser.close()});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 async function tab(name){
  const p=await context.newPage();
  await p.clock.install({time:new Date((now-10)*1000)});
  await p.clock.pauseAt(new Date(now*1000));
  await p.route("**/*",async r=>{
    const u=new URL(r.request().url());
    if(u.origin!=="https://hq.test")return r.abort();
    if(u.pathname==="/")return r.fulfill({contentType:"text/html",body:'<html data-layout="home" data-quote-viewer><body><div id="ownerQuotes" data-hold="true"><h3></h3><div id="quoteBoard"></div></div></body></html>'});
    if(u.search)return r.fulfill({json:{quotes:[],allocation_authority_pct:0,changes_the_share:false,refresh_after_utc:stamp(now+180)}});
    const cache=r.request().headers()["x-hq-cache-only"]==="1";
    if(name==="B"){reads++;if(cache)rechecks++;}
    const h=owner?{"oai-authenticated-user-email":env.HQ_FEEDBACK_OWNER}:{};
    if(cache)h["X-HQ-Cache-Only"]="1";
    const response=await route(req("/api/market-tape",undefined,h),env,ctx,now,()=>now);
    return r.fulfill({status:response.status,body:await response.text(),contentType:"application/json"});
  });
  await p.goto("https://hq.test/");
  await p.evaluate(data=>{
    window.sessions=data;window.sim=false;window.hqDeadline=()=>undefined;
    window.hqParts={soft:x=>x,row:({name,value})=>name+"="+value+" ",fold:(o,...inside)=>inside.join(""),day:x=>x,keepOpen:()=>{}};window.ovIcon=()=>"";
  },sessions.slice(i-1,i+1));
  await p.addScriptTag({content:ui+"\nownerTape.mount();"});
  return p;
 }
 const wait=(page,text)=>page.locator("#quoteBoard").filter({hasText:text}).waitFor({timeout:12000});
 const a=await tab("A");await wait(a,"SPY=$102");
 now+=180;await a.clock.fastForward(180000);await started.promise;
 const b=await tab("B");await wait(b,"SPY=$102");
 gate.resolve();await wait(a,"SPY=$103");
 now+=10;await b.clock.runFor(10010);await wait(b,"SPY=Unavailable");
 now+=1;await b.clock.runFor(1000);await wait(b,"SPY=$103");
 assert.equal(batches,2);assert.equal(reads,2);assert.equal(rechecks,1);
 t.diagnostic(JSON.stringify({recovered_seconds:now-noon-180,reads,batches,rechecks}));
 owner=false;
 await b.locator("#refreshQuotes").evaluate(el=>el.click());await wait(b,"Sign in as the owner");
 assert.doesNotMatch(await b.locator("#quoteBoard").innerText(),/103/);
 await b.clock.runFor(240000);assert.equal(reads,3);
 assert.equal(batches,2);
 now+=240;
 const stale=await route(req("/api/market-tape",undefined,{"oai-authenticated-user-email":env.HQ_FEEDBACK_OWNER,"X-HQ-Cache-Only":"1"}),env,ctx,now,()=>now);
 assert.equal(stale.status,200);assert.equal(batches,2);
});
