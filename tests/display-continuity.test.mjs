// Replays six market days through the built worker, polls it like an open
// browser, and requires that the close on screen never steps back.
// A close shown at noon once vanished when the next session ended.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setup,sessions,ts} from "./helpers.mjs";
const read=p=>readFileSync(p,"utf8");
let source=read("dist/server/index.js").split("export default {")[0];
const hook="edition=await official704.select(db,now,url.searchParams.get('edition'));";
if(!source.includes(hook))throw Error("hook");
source=source.replace(hook,"edition=globalThis.__edition(now);");
const app=Function(source+";return {route,delivery90,seedClose,decisionsAt,latest,verifyLedger,officialBook,validateComparison,correctionDetails,primary717,assessReading,recordOf,validateInputs,validateSnapshot,checkObservation,close710,official704,sync,latest,observedPrint,dailyFeeds,readBundle}")();
const day="2026-12-31", ix=sessions.findIndex(s=>s[0]===day), end=sessions[ix][2];
const at=[end+900,end+6300,end+15300],effective=sessions[ix+1][2];
const stamp=t=>new Date(t*1000).toISOString();

const S=d=>sessions.find(r=>r[0]===d);
const PAID=["2026-02-02", "2026-03-02", "2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-03", "2026-09-01", "2026-10-01", "2026-11-02", "2026-12-01", "2026-12-18", "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-03", "2027-06-01", "2027-07-01", "2027-08-02", "2027-09-01", "2027-10-01", "2027-11-01", "2027-12-01", "2027-12-17", "2028-02-01", "2028-03-01", "2028-04-03", "2028-05-01", "2028-06-01", "2028-07-03"];
function bars(k,through){
  const credit=k==="HYG"||k==="LQD",n=sessions.findIndex(r=>r[0]===through);
  const paid=PAID.filter(x=>x<=through);
  return sessions.slice(n-324,n+1).map(([date,time],j,all)=>{const last=date>="2026-12-31";
    const close=k==="SPY"?(last?100:97):k==="HYG"?(last?101:100):100;
    const adj=credit?close*.99**paid.filter(x=>x>date).length:close;
    return {date:date+"T00:00:00.000Z",ticker:k,close,adjClose:adj,divCash:credit&&paid.includes(date)?1:0,splitFactor:1,time}});
}
async function replay(t,{drop=[],dispute=null}={}){
  const h=setup(),{db,env,ctx}=h;t.after(()=>db.close());
  db.exec(read("drizzle/0039_primary_policy.sql"));
  let now=ts("2026-12-29T21:15:00Z");
  await app.seedClose(env.DB,ts("2026-12-26T19:00:00Z"));
  env.TIINGO_API_KEY="fixture";
  const today=()=>sessions.findLast(r=>r[2]<=now)[0];
  t.mock.method(globalThis,"fetch",async url=>{
    const u=new URL(url),host=u.hostname;
    if(host==="www.ishares.com")return new Response(PAID.filter(x=>x<=today()).map(x=>{const f=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short",day:"numeric",year:"numeric"}).format(new Date(x));return [f,f,f,"$1.00"].join(" ")}).join(" "));
    if(host==="api.tiingo.com"&&u.pathname.startsWith("/tiingo/daily/"))
      return Response.json(bars(u.pathname.split("/")[3],today()).filter(r=>r.date.slice(0,10)>=u.searchParams.get("startDate")));
    return new Response(null,{status:host.endsWith("finance.yahoo.com")?429:503});
  });
  // Dec 29 and Dec 30 closes come from the earlier Yahoo rule, as in production.
  const old=(day,at)=>{
    const snap=structuredClone(JSON.parse(read("seed/close.json"))),d=snap.diagnostics;
    snap.as_of=stamp(at);snap.day=snap.inputs.day=day;snap.locked=true;snap.issues=[];d.yahoo_prints={};d.observedAt={};d.tnx_at=stamp(at-1000);
    for(const s in d.price_dates){d.price_dates[s]=day;d.sources[s]="Yahoo Finance";d.observedAt[s]=s==="^TNX"?d.tnx_at:day+"T14:30:00.000Z";}
    const tape={};
    for(const s of ["SPY","HYG","LQD"]){
      const list=app.dailyFeeds.calendar(s,day).map(x=>[x,100,100,0,1]);
      tape[s]=list;
      const rows=Object.assign(new Map(list.map(([x])=>[x,{close:100,adj:100,bar_at:x+"T14:30:00.000Z"}])),{source:"Yahoo Finance"});
      const p=d.yahoo_prints[s]=app.observedPrint(s,rows,day,snap.as_of);
      if(s==="SPY")Object.assign(snap.inputs,{spy:100,sma:100,epPct:100,epPassCount:126});
      else{snap.inputs[s.toLowerCase()]=0;Object.assign(d.credit[s],{start_adj:p.start_adj,end_adj:p.end_adj,adjusted_pct:0});}
    }
    Object.assign(snap.inputs,{t11Start:null,t11LastTrigger:null,t11SessionsElapsed:0,t11SessionsRemaining:0});
    return {snap,tape};
  };
  for(const day of ["2026-12-29","2026-12-30"]){
    now=S(day)[2]+900;const {snap,tape}=old(day,now);
    await app.sync(env,now,await app.latest(env.DB),db.prepare("SELECT * FROM sync45").get()??null,async()=>structuredClone(snap));
    assert.equal((await app.latest(env.DB)).day,day,JSON.stringify(db.prepare("select problem from sync45").get()));
    if(day==="2026-12-30")for(const [s,b] of Object.entries(tape))
      db.prepare("INSERT INTO hq_feed_windows(symbol,through_day,received,source,bars) VALUES(?,?,?,?,?)").run(s,day,stamp(now),"Tiingo EOD",JSON.stringify(b));
  }
  // The research edition stays on Dec 29, so nothing else can move the screen.
  globalThis.__edition=n=>({day:"2026-12-29",id:"2026-12-29.15",revision:15,pending:"x",q:{checked_at:"2026-12-30T01:15:39.000Z"}});
  let seen=null;const rows=[],saved=[];
  const look=async(at,label)=>{
    now=at;
    const r=await app.route(h.req("/api/regime-snapshot"),env,ctx,at,()=>at);await Promise.allSettled(h.pending);
    const b=await r.json();let client="ok";
    const before=seen;
    if(r.status!==200)client="HTTP "+r.status+" "+(b.error??"");
    else try{app.assessReading(structuredClone(b),at,seen);seen=b;}catch(e){client="HALTED · "+e.message;}
    saved.push({at,b,back:!!before&&b.lastLocked<before.lastLocked});
    rows.push({label,shown:b.day,locked:b.locked,core:b.vintage?.core?.status??null,stale:b.stale,missed:b.missed_closes,share:b.share_in_force_pct,pending:b.decisions?.base_me.pending?.share??null,client,back:!!before&&b.lastLocked<before.lastLocked,hold:b.hold?.day??null});
  };
  const job=async(day,n,name)=>{
    if(drop.includes(day+" "+n))return;
    now=S(day)[2]+[900,6300,15300][n];
    const r=await app.delivery90.deliverOnce(env,now,ctx,()=>now,name);await Promise.allSettled(h.pending);
    rows.push({job:day+" "+name,status:r.receipt?.status??r.status,fault:r.fault});
  };
  const names=["eod_close","eod_verification","correction_verification"];
  const et=(day,mins)=>S(day)[2]+mins*60;
  await look(et("2026-12-30",60),"Dec 30 17:00");
  await look(et("2026-12-31",-180),"Dec 31 13:00");
  for(const day of ["2026-12-31","2027-01-04","2027-01-05"]){
    const d=day.slice(5);
    await look(et(day,5),d+" 16:05");
    await job(day,0,names[0]);await look(et(day,20),d+" 16:20");
    await job(day,1,names[1]);await look(et(day,120),d+" 18:00");
    if(day===dispute){
      const side=(trend_diff)=>({trend_diff,credit_spread:1,epPct:50,epPassCount:63});
      db.prepare("INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)").run(day,et(day,130),JSON.stringify({primary:side(1),secondary:side(-1)}));
    }
    await job(day,2,names[2]);await look(et(day,260),d+" 20:20");
    const next=sessions[sessions.findIndex(r=>r[0]===day)+1];
    await look(next[1]-3600,d+" next morning");
  }
  const book=["book45","journal465","receipts465"].map(n=>db.prepare("SELECT * FROM "+n).all());
  return {rows,saved,book};
}
const D="2026-12-31",J="2027-01-04";
const looks=x=>x.rows.filter(r=>r.label);
const on=(x,label)=>looks(x).find(r=>r.label===label);
for(const [name,drop] of [
  ["every job arrives",[]],
  ["the 16:15 job is missing",[D+" 0",J+" 0"]],
  ["the 17:45 job is missing",[D+" 1",J+" 1"]],
  ["only the 20:15 month-end job is missing",[D+" 2"]],
  ["a full month-end day is missing",[D+" 0",D+" 1",D+" 2"]],
  ["two full days are missing",[D+" 0",D+" 1",D+" 2",J+" 0",J+" 1",J+" 2"]],
])test("The screen never steps back when "+name,async t=>{
  const x=await replay(t,{drop});
  for(const r of looks(x)){
    assert.equal(r.client,"ok",r.label+" · "+r.client);
    assert.equal(r.back,false,r.label+" stepped back");
  }
  // Dec 30 was matched but never became official. It stays until replaced.
  assert.equal(on(x,"12-31 16:05").shown,"2026-12-30");
  assert.equal(on(x,"12-31 16:20").shown,"2026-12-30");
  assert.equal(on(x,"12-31 16:20").core,"matched");
  // A month-end close that never got its last check stays visible, on hold.
  if(drop.length===1&&drop[0]===D+" 2"){
    const r=on(x,"12-31 next morning");
    assert.deepEqual([r.shown,r.hold,r.stale],[D,D,true]);
  }
  // Showing it never hides the missing close or authorizes anything.
  assert.equal(on(x,"12-31 16:20").stale,true);
  assert.equal(on(x,"12-31 16:20").missed,1);
  assert.equal(on(x,"12-31 16:20").share,0);
  assert.equal(on(x,"12-31 16:20").pending,null);
  const confirmed=!drop.includes(D+" 2");
  assert.equal(on(x,"12-31 next morning").pending,confirmed?100:null);
  assert.equal(on(x,"01-05 next morning").share,confirmed?100:0);
});
test("A real price dispute still takes that close off the screen",async t=>{
  const x=await replay(t,{drop:[D+" 2"],dispute:D});
  const after=on(x,"12-31 20:20");
  assert.equal(on(x,"12-31 18:00").shown,D);
  assert.equal(after.shown,"2026-12-30");
  assert.equal(after.hold,D);
  assert.equal(after.pending,null);
  assert.match(after.client,/rollback/);
});
