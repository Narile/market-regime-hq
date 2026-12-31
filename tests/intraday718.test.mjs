// Exercise the actual worker. Synthetic prices never touch the hosted book.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
import {setup,sessions} from "./helpers.mjs";

const code=read("dist/server/index.js","utf8").split("export default {")[0];
const day="2026-12-31",prior="2026-12-30",ts=n=>new Date(n*1000).toISOString();
const [,open,close]=sessions.find(s=>s[0]===day);
function fixture(t,dividend=0){
  const {route,dailyFeeds}=Function(code+";return {route,dailyFeeds}")();
  const {db,req,env,ctx}=setup();
  t.after(()=>db.close());
  db.exec(read("drizzle/0038_quote_preview.sql","utf8"));
  const owner={"oai-authenticated-user-email":env.HQ_FEEDBACK_OWNER};
  const at=open+3600;
  const call=async(now=at,headers=owner)=>route(req("/api/market-tape?projection",undefined,headers),env,ctx,now,()=>now);
  const marks=async now=>(await call(now)).json();
  const quotes=["SPY","HYG","LQD"].map(symbol=>({symbol,source:"Tiingo IEX",kind:"indicative",
    price:100,intraday_as_of:ts(at)}));
  const store=()=>db.prepare("insert or replace into hq_quote_preview values('funds',?,?,?)").run(day,at,JSON.stringify(quotes));
  store();
  let requests=0;
  t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(new URL(url).hostname,"www.ishares.com");
    requests++;
    const ex=dividend?" Dec 31, 2026 Dec 31, 2026 Dec 31, 2026 $"+dividend:"";
    return new Response("Dec 18, 2026 Dec 18, 2026 Dec 18, 2026 $1.00"+ex);
  });
  for(const {symbol:k} of quotes){
    const bars=dailyFeeds.calendar(k,prior).map(d=>[d,k!=="SPY"&&d<"2026-12-18"?101:100,100,
      k!=="SPY"&&d==="2026-12-18"?1:0,1]);
    db.prepare("insert into hq_feed_windows values(?,?,?,?,?)").run(k,prior,ts(open-1),"Tiingo EOD",JSON.stringify(bars));
  }
  return {call,marks,store,db,quotes,at,count:()=>requests};
}

test("Private projection requires the owner. Stale, missing and closed quotes produce no estimate",async t=>{
  const {call,marks,store,quotes,at,count}=fixture(t);
  for(const who of [{},{"oai-authenticated-user-email":"other@example.org"}]){
    const res=await call(at,who);assert.equal(res.status,403);assert.match(res.headers.get("Cache-Control"),/no-store/);
  }
  for(const when of [open-1,at-1,at+300,close])assert.equal((await marks(when)).estimate,null);
  quotes.pop();store();assert.equal((await marks()).reason,"quotes");assert.equal(count(),0);
});
test("Same two boundary rules, raw 200-session average and adjusted credit, no governing writes",async t=>{
  const {marks,db,quotes,store,count}=fixture(t);
  const out=await marks();
  assert.deepEqual(out.estimate,{trend_pct:0,credit_bps:0,trend:true,credit:false,if_held_pct:50});
  assert.equal(out.allocation_authority_pct,0);assert.equal(out.alert_authority_pct,0);
  assert.equal(out.changes_the_share,false);assert.equal(out.official_close,false);
  assert.equal(out.day,day);assert.equal(out.through,prior);
  quotes[0].price=101;quotes[1].price=101;quotes[2].price=102;store();
  const r=(await marks()).estimate;
  assert.equal(r.if_held_pct,100);
  assert(Math.abs(r.trend_pct-100*(101/100.005-1))<1e-10);
  assert(Math.abs(r.credit_bps-16)<1e-10);
  quotes[0].price=99;quotes[1].price=99;store();
  assert.equal((await marks()).estimate.if_held_pct,0);
  assert.equal(count(),2);
  for(const tab of ["book45","journal465","receipts465","eod_checks","hq_close_stages"])
    assert.equal(db.prepare("select count(*) n from "+tab).get().n,0);
  assert.equal(db.prepare("select count(*) n from hq_feed_windows where through_day=?").get(prior).n,3);
});
test("Issuer cash on an ex-date offsets the price drop in a total-return estimate",async t=>{
  const {marks,quotes,store}=fixture(t,1);
  quotes[1].price=99;quotes[2].price=99;store();
  const r=await marks();
  assert.equal(r.estimate.credit_bps,0);assert.equal(r.estimate.if_held_pct,50);
});
test("Histories must be complete, exactly prior-session, undivided and from Tiingo",async t=>{
  const {marks,db,count}=fixture(t);
  for(const mutation of ["source='Yahoo Finance'","through_day='2026-12-29'","bars=json_remove(bars,'$[0]')",
    "received='2031-01-01T16:00:00Z'","bars=json_set(bars,'$[1][4]',2)"]){
    db.exec("savepoint tmp;update hq_feed_windows set "+mutation+" where symbol='SPY'");
    assert.equal((await marks()).reason,"history");db.exec("rollback to tmp;release tmp");
  }
  assert.equal(count(),0);
});
test("Missing issuer evidence withholds the estimate independently of quotes",async t=>{
  const {marks,call,db}=fixture(t);
  t.mock.method(globalThis,"fetch",async()=>new Response("",{status:503}));
  const r=await marks();
  assert.equal(r.reason,"distributions");assert.equal(r.estimate,null);
  assert.equal((await call()).status,200);
  assert.equal(JSON.parse(db.prepare("select quotes from hq_quote_preview").get().quotes).length,3);
});
