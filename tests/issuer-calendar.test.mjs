// Compiled Worker tests. Actual issuer cash amounts with synthetic fund prices.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
import {sessions, setup} from "./helpers.mjs";
const code = read("dist/server/index.js","utf8").split("export default {")[0];
const load = () => Function(code+";return {issuerWindow,issuerCalendars,parseIssuerDates,auditCredit,dailyFeeds,route}")();
const {issuerWindow,issuerCalendars,parseIssuerDates,auditCredit} = load();
const {funds,schedule} = JSON.parse(read("evidence/issuer-calendar-source.json"));
const dates = sessions.map(s => s[0]);
const previous = day => dates[dates.indexOf(day)-1];
const pretty = date => new Date(date+"T00:00Z").toLocaleDateString("en-US",
  {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});
function page(k,nav,ex) {
  const rows = Object.entries(ex).map(([d,cash]) =>
    [pretty(d), pretty(d), pretty(d), "$"+cash, "$"+cash, "$0 $0 $0"].join(" ")).join(" ");
  return '<title>Fund | '+k+'</title> NAV as of '+pretty(nav)+
    ' Record Date Ex-Date Payable Date Total Distribution Income ST Cap Gains LT Cap Gains Return of Capital '+
    rows+' 1 to '+Object.keys(ex).length+' of 100';
}
function bars(days, ex) {
  const m = new Map();
  let close = 100;
  for (const day of days) {
    const div = ex[day] ?? 0;
    close -= div;
    m.set(day, {div,close,adj:100});
  }
  return m;
}
function audit(k,day,market,declared=market,nav=previous(day),mutate=()=>{}) {
  const i = dates.indexOf(day), frame = bars(dates.slice(i-63,i+1),market);
  mutate(frame);
  return auditCredit(k,frame,i,parseIssuerDates(k,page(k,nav,declared)));
}
const without = (ex,d) => Object.fromEntries(Object.entries(ex).filter(([k]) => k!==d));
const all = ds => Object.fromEntries(ds.map(d=>[d,1]));
for(const k of ["HYG","LQD"]) {
  const ex = funds[k].actual;
  test(k+" pinned distribution evidence. Jan 29 declaration is not the Feb 1 ex-date",()=>{
    const c = issuerCalendars[k];
    assert.deepEqual(c.required,schedule.required);
    assert.deepEqual(c.contingent,schedule.contingent);
    assert.equal(c.sha256,schedule.sha256);
    assert.equal(c.fund,funds[k].source);
    assert.equal(c.retrievedAt,schedule.retrievedAt);
    const jan = issuerWindow(k,"2027-01-29",dates[dates.indexOf("2027-01-29")-63]);
    assert.equal(jan.nextDue,"2027-02-01");
    assert.deepEqual(jan.required,["2026-11-02","2026-12-01","2026-12-18"]);
    for(const d of ["2027-01-04","2027-01-29"]) {
      assert.equal(audit(k,d,ex).adjusted_pct,0);
      for (const missing of Object.keys(ex))
        assert.throws(()=>audit(k,d,without(ex,missing)), /scheduled dividend/);
    }
    const feb = {...ex,"2027-02-01":1};
    assert.throws(()=>audit(k,"2027-02-01",ex),/scheduled dividend/);
    assert.equal(audit(k,"2027-02-01",feb).adjusted_pct,0);
    assert.equal(audit(k,"2027-03-01",{...feb,"2027-03-01":1}).adjusted_pct,0);
    assert.throws(()=>audit(k,"2027-03-01",feb),/scheduled dividend/);
  });
  test(k+" discretionary payments require independent native cash and a matching adjustment",()=>{
    const day = "2027-01-04", contingent={...ex,"2026-12-30":0.2};
    assert.equal(audit(k,day,contingent).adjusted_pct,0);
    assert.throws(()=>audit(k,day,contingent,ex),/ex-date mismatch/);
    assert.throws(()=>audit(k,day,ex,contingent),/ex-date mismatch/);
    assert.throws(()=>audit(k,day,ex,{...ex,"2026-12-18":1}),/ex-date mismatch/);
    assert.throws(()=>audit(k,day,{...ex,"2026-12-29":1}),/unexplained/);
    assert.throws(()=>audit(k,day,ex,ex,"2026-12-30"),/stale/);
    assert.throws(()=>audit(k,day,ex,ex,"2027-01-05"),/ahead/);
    assert.throws(()=>audit(k,day,ex,ex,undefined,r=>r.get(day).adj=85),/reconciliation/);
    assert.throws(()=>audit(k,day,ex,ex,undefined,r=>r.get(day).splitFactor=2),/split/);
  });
  test(k+" both Dec 2027 dates required, renewal warning, lapse and out-of-coverage hold",()=>{
    const day="2027-12-31", regs=all(["2027-10-01","2027-11-01","2027-12-01","2027-12-17"]);
    assert.equal(audit(k,day,regs).adjusted_pct,0);
    for(const d of ["2027-12-01","2027-12-17"])
      assert.throws(()=>audit(k,day,without(regs,d)),/scheduled dividend/);
    assert.equal(issuerWindow(k,day,"2027-10-01").expiryWarning,true);
    assert.equal(issuerWindow(k,day,"2027-10-01").nextDue,"2028-02-01");
    assert.throws(()=>audit(k,"2028-01-03",regs),/expired/);
    assert.throws(()=>issuerWindow(k,"2028-07-05","2028-05-01",{...issuerCalendars[k],reviewThrough:"2029-01-31"}),/coverage/);
    assert.throws(()=>issuerWindow(k,"2026-04-01","2026-01-01"),/coverage/);
  });
}
test("Issuer parser rejects unavailable, wrong fund, duplicate, truncated and malformed rows",()=>{
  const html=page("HYG","2026-12-31",funds.HYG.actual);
  for(const bad of ["",html.replace("HYG","LQD"),html.replace("NAV",""),
    html.replaceAll("Dec 18","Dec 01"),html.replace("1 to 3","1 to 4"),
    html.replace("0.421375","0"),html.replace("0.421375","0.oops"),
    html.replaceAll("Dec 18","Dec 32"),html.slice(0,-10)])
    assert.throws(()=>parseIssuerDates("HYG",bad));
  assert.deepEqual(Object.keys(parseIssuerDates("HYG","Dec 1, 2026 Dec 18, 2026 Dec 23, 2026 $1.00")),["2026-12-18"]);
});

test("Signed-in projection uses the same ex-date gate, preserving valid quotes independently", async t=>{
  const {db,env,req,ctx}=setup();
  t.after(()=>db.close());
  db.exec(read("drizzle/0038_quote_preview.sql","utf8"));
  const owner={"oai-authenticated-user-email":env.HQ_FEEDBACK_OWNER};
  let day, variant;
  t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(new URL(url).hostname,"www.ishares.com");
    const k=url.includes("239565")?"HYG":"LQD", declared={...funds[k].actual};
    if(variant==="paid") declared[day]=1;
    if(variant==="mismatch") declared["2026-12-18"]=1;
    const nav = variant==="stale" ? previous(previous(day)) : previous(day);
    return new Response(page(k,nav,declared));
  });
  for([day,variant] of [["2027-01-04","ordinary"],["2027-01-29","ordinary"],
     ["2027-01-29","stale"],["2027-01-29","mismatch"],["2027-02-01","absent"],["2027-02-01","paid"]]) {
    const {route,dailyFeeds}=load();
    const prior=previous(day),open=sessions[dates.indexOf(day)][1],now=open+600;
    const ts=n=>new Date(n*1000).toISOString();
    const quotes=["SPY","HYG","LQD"].map(symbol=>({symbol,source:"Tiingo IEX",kind:"indicative",
      price:100,intraday_as_of:ts(now)}));
    db.prepare("insert or replace into hq_quote_preview values('funds',?,?,?)").run(day,now,JSON.stringify(quotes));
    for(const {symbol:k} of quotes){
      const frame = bars(dailyFeeds.calendar(k,prior),funds[k]?.actual??{});
      const values = Array.from(frame,([d,{close,adj,div}])=>[d,close,adj,div,1]);
      db.prepare("insert or replace into hq_feed_windows values(?,?,?,?,?)").run(k,prior,ts(open-1),"Tiingo EOD",JSON.stringify(values));
    }
    const call=async suffix=>(await route(req("/api/market-tape"+suffix,undefined,owner),env,ctx,now,()=>now)).json();
    const result=await call("?projection");
    if(["ordinary","paid"].includes(variant)) assert(result.estimate,JSON.stringify(result));
    else { assert.equal(result.estimate,null); assert.equal(result.reason,"distributions"); }
    assert.equal((await call("")).quotes.length,3);
    assert.equal(result.allocation_authority_pct,0);
    assert.equal(db.prepare("select count(*) n from book45").get().n,0);
  }
});
