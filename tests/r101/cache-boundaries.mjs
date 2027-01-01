import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sessions} from "../helpers.mjs";
const body=readFileSync("app/quote-preview.js","utf8");
const i=sessions.findIndex(s=>s[0]==="2026-12-31"),now=sessions[i][1]+3600;
const date=t=>new Date(t*1000).toISOString();
for(const action of ["offline","hidden","closed","revoked","delayed","source","time","price","valid"])
 test("Quote expiration · "+action,async()=>{
  const jobs=new Map(),handlers={},board={contains:()=>false},btn={},root={dataset:{hold:"false"},querySelector:()=>({})};
  const later=(fn,n)=>{const k=Symbol();jobs.set(k,{fn,n});return k;};
  const events={addEventListener:(k,fn)=>handlers[k]=fn};
  const doc={...events,documentElement:{hasAttribute:()=>true,dataset:{layout:"home"}},hidden:false,
    getElementById:k=>({quoteBoard:board,refreshQuotes:btn,ownerQuotes:root})[k]};
  const nav={onLine:true};
  let reads=0,sec=0;
  const stamp=(delay=0)=>date(now+sec+delay);
  const load=async(url,opts)=>{
    const data={allocation_authority_pct:0,changes_the_share:false,day:sessions[i][0],refresh_after_utc:date(now+180)};
    if(url.includes("?indices"))return Response.json({...data,quotes:[]});
    if(url.endsWith("market-tape")){
      if(++reads>1){
        assert.equal(opts.headers["X-HQ-Cache-Only"],"1");
        if(action==="revoked")return new Response(null,{status:403});
        if(action==="delayed")return Response.json({...data,quotes:[]});
      }
    }
    const quotes=["SPY","HYG","LQD"].map(symbol=>({symbol,source:"Tiingo IEX",kind:"trade",price:101,
      intraday_as_of:reads===1?date(now-299):date(now)}));
    if(url.endsWith("?projection")){
      if(action==="price")quotes[1].price=102;
      if(action==="source")quotes[2].source="Yahoo Finance";
      if(action==="time")quotes[0].intraday_as_of=stamp(-50);
      return Response.json({...data,quotes,feed_mode:"intraday_preview",official_close:false,through:sessions[i-1][0],
        estimate:{trend_pct:1,credit_bps:2,trend:true,credit:true,if_held_pct:100}});
    }
    return Response.json({...data,quotes,feed_mode:"intraday_live"});
  };
  const bindings={ovIcon:()=>"",hqParts:{soft:x=>x,fold:(o,...inside)=>inside.join(""),day:x=>x,row:r=>r.name+"="+r.value+" ",keepOpen:()=>{},facts:()=>"FULL ESTIMATE",number:String},
    document:doc,navigator:nav,window:events,sim:false,sessions,indexByDay:new Map(sessions.map(([d],k)=>[d,k])),
    hqDeadline:()=>undefined,Date:class extends Date{static now(){return (now+sec)*1000}},
    setTimeout:later,clearTimeout:id=>jobs.delete(id),setInterval:()=>1,fetch:load};
  const owner=Function(...Object.keys(bindings),body+";return ownerTape")(...Object.values(bindings));
  const settle=()=>new Promise(done=>setImmediate(done));
  const step=async()=>{
    const n=[...jobs].sort((a,b)=>a[1].n-b[1].n)[0];
    if(!n||n[1].n>15000)return;
    jobs.delete(n[0]);sec+=n[1].n/1000;await n[1].fn();await settle();
  };
  owner.mount();await settle();await step();
  assert(!board.innerHTML.includes("FULL ESTIMATE"));
  if(action==="offline"){nav.onLine=false;handlers.offline();}
  if(action==="hidden"){doc.hidden=true;handlers.visibilitychange();}
  if(action==="closed")handlers.pagehide();
  for(let j=0;j<5;j++)await step();
  assert.equal(reads,["offline","hidden","closed"].includes(action)?1:action==="delayed"?4:2);
  assert.equal(board.innerHTML.includes("FULL ESTIMATE"),action==="valid");
  if(action==="revoked")assert.match(board.innerHTML,/Sign in as the owner/);
 });
