import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import {sessions,api,setup} from './helpers.mjs';
import {compileSix} from '../scripts/six-seed.mjs';
import {sixMath} from '../worker/six/calculation.js';
import {sixEvidence} from '../worker/six/evidence.js';
import {sixFeeds} from '../worker/six/providers.js';
import {intelligenceSnapshot} from '../worker/intelligence.js';
const math=sixMath(),feeds=sixFeeds(),calc=sixEvidence(math,feeds);
const json=p=>JSON.parse(readFileSync(p,'utf8')),dates=sessions.map(x=>x[0]);
const iso=t=>new Date(t*1000).toISOString(),idx=new Map(dates.map((d,i)=>[d,i]));
const repo=Function("sessions","dates","indexByDay","stamp","et","sectorDay","intelligenceSnapshot","intelEvidence",
 compileSix(sessions)+"return researchSix;")(sessions,dates,idx,iso,api.et,api.sectorDay,intelligenceSnapshot,json("seed/cond_probs_v215.json"));
const csv=s=>s.trim().split('\n').map(line=>line.split(','));
const tape=csv(readFileSync('evidence/six/prices.csv','utf8')).slice(1).map(([day,raw,adj,vix,rsp])=>({day,raw:+raw,adj:+adj,vix:+vix,rsp:+rsp}));
const {records,h}=math.replay(tape), start="2027-01-04";
test('Every prefix matches full-run bits and independently supplied Python classifications',()=>{
 const [fields,...expected]=csv(gunzipSync(readFileSync('evidence/six/gauges.csv.gz')).toString());
 assert.equal(expected.length,5952);
 let worst=0;
 // Each prefix gets the frozen fits of its earlier prefixes, never a future row.
 const past={v:[],b:[]};
 for(const [i,row] of expected.entries()){
   const history=tape.slice(0,i+1);
   const point=math.point(past,math.raw(history,i));
   assert.deepEqual(point,records[i]);
   math.append(past,point);
   assert.equal(row[0],history.at(-1).day);
   for(let k=1;k<fields.length;k++){
    const name=fields[k],x=/^[vb]_/.test(name)?point[name[0]][name.slice(2)]:point[name],y=row[k]===''?null:+row[k];
    if(y===null||k>=16)assert.equal(x,y);
    else {assert.ok(Number.isFinite(x));worst=Math.max(worst,Math.abs(x-y))}
   }
 }
 console.log('5,952 prefixes, 19 fields. Maximum absolute error',worst);
 assert.ok(worst<=1e-8);
 assert.equal(records.findIndex(r=>r.union!=null),575);
 assert.equal(records.findIndex(r=>r.narrow!=null),439);
});
test('Boundary, either arm, co-firing, rank ties, flat regressors, no compression',()=>{
 for(const [s,v,b,low,inv,union,narrow] of [[0,20,20,0,0,0,0],[0,19,19,1,0,1,1],[-1,20,25,0,1,1,0],[-1,19,19,1,1,1,1],[-1,null,null,null,1,null,null]])
  assert.deepEqual(math.flags(s,v,b),{low,inverted:inv,union,narrow});
 assert.equal(math.fit(Array.from({length:251},(_,i)=>[i,0,0]),251,0).pct,100*126.5/252);
 assert.equal(math.fit(Array(251).fill([.01,3,1]),.01,3).gap,null);
 const a=tape.slice(-200);a[136]=null;
 assert.equal(math.raw(a,199).relative63,null);assert.equal(math.raw(a,199).trend_gap,null);
 assert.ok(Number.isFinite(math.raw(a,199).rv_adj));
 assert.ok(feeds.within(["100.10000"],["100"]));assert.ok(!feeds.within(["100.1000001"],["100"]));
 assert.ok(feeds.sameCash(.335,.334999));assert.ok(!feeds.sameCash(.336,.334999));
});
const template=json('seed/intelligence-65.json').rows.at(-1);
function sample(day=start){
 const t=idx.get(day),window=dates.slice(t-199,t+1),close=sessions[t][2],now=close+6300;
 const record=structuredClone(template);
 Object.assign(record,{day,prints:{vix:15,spy:740},asOf:{vix:day,spy:day},context67:{usd:false,gold:2,coin:{as_of_live:window.at(-2),halted:false,
    bar_date_utc:iso(close-86400).slice(0,10),available_at_utc:day+"T00:00:00Z",metrics:{liq_on:false,btc_dist_ma200_pct:-5}}}});
 const raw=(s,i)=>(s==="SPY"?740:180)-(199-i)*.02+(i===199?0:i%2);
 const body=(vendor,symbol)=>{
   const x=window.map((d,i)=>raw(symbol,i));
   if(vendor==="tiingo")return x.map((p,i)=>({date:window[i]+"T00:00:00Z",adjClose:p,close:p,divCash:0,splitFactor:1}));
   return {chart:{result:[{meta:{symbol,currency:"USD",instrumentType:"ETF"},timestamp:window.map(d=>sessions[idx.get(d)][1]),
     indicators:{quote:[{close:x}],adjclose:[{adjclose:x}]}}]}};
 };
 const quotes={};
 for(const v of ['yahoo','tiingo'])for(const s of ['RSP','SPY'])quotes[v+s]=feeds.parse(v,s,body(v,s),day,iso(now));
 const evaluate=(q=quotes,r=record)=>calc.derive(q,window,r,{tiingo:h,yahoo:h},close,now);
 const req=async url=>Response.json(body(url.includes('tiingo')?'tiingo':'yahoo',url.includes('RSP')?'RSP':'SPY'));
 const session={day,record,proof:{checked:iso(now),settled:iso(now)},revision:7};
 const receipt={market_date:day,symbols_verified:12,job_name:"eod_verification",status:"verified"};
 return {quotes,evaluate,record,window,close,now,req,session,receipt};
}
test('Independent outage, stale, wrong anchors, ex-dates, raw and adjusted disagreement, normalized factors',()=>{
 const {evaluate,quotes:q,window:w,record}=sample();
 const states=(v,b,a=q,r=record)=>{
  const g=evaluate(a,r).gates;assert.deepEqual([g.v.state,g.b.state],[v,b],JSON.stringify(g));
 };
 states("MATCH","MATCH");
 const fault=(k,fn)=>{const t=structuredClone(q);fn(t[k].rows);return t};
 states("MATCH","UNAVAILABLE",fault("yahooRSP",m=>delete m[start]));
 states("MATCH","STALE",fault("tiingoRSP",m=>{delete m[start];delete m[w.at(-2)]}));
 states("MATCH","UNAVAILABLE",fault("tiingoRSP",m=>delete m[w.at(-64)]));
 states("UNAVAILABLE","UNAVAILABLE",fault("tiingoSPY",m=>m[start].adj=null));
 states("REVIEW","REVIEW",fault("tiingoSPY",m=>m[start].raw+=1));
 states("MATCH","REVIEW",fault("tiingoRSP",m=>m[w.at(-64)].adj*=1.01));
 states("MATCH","REVIEW",fault("yahooRSP",m=>m[w.at(-4)].div=.01));
 states("MATCH","REVIEW",fault("tiingoRSP",m=>m[start].split=2));
 states("MATCH","MATCH",fault("tiingoRSP",m=>{for(const x of Object.values(m))x.adj*=2}));
 const split=fault("tiingoRSP",m=>{m[start].split=2;for(const d of w.slice(0,-1))m[d].raw*=2});split.yahooRSP.rows[start].split=2;states("MATCH","MATCH",split);
 states("UNAVAILABLE","MATCH",q,{...record,asOf:{spy:start,vix:w.at(-2)}});
 states("STALE","MATCH",q,{...record,asOf:{spy:start,vix:w.at(-3)}});
 const changed=fault("tiingoSPY",m=>{m[start].adj-=.50;m[start].raw-=.50});
 const y=evaluate(changed).vendors;
 const vix=(y.tiingo.rv_adj+y.yahoo.rv_adj)/2;
 states("REVIEW","MATCH",changed,{...record,prints:{spy:740,vix}});
});
function fixture(day=start){
 const {db,env}=setup();env.TIINGO_API_KEY="fixture";
 const data=sample(day), {session,receipt,now,req}=data;
 const capture=(s=session,r=receipt,t=now,fetcher=req)=>repo.capture(env,s,r,()=>t,fetcher);
 const read=async (d=day)=>repo.read(env,d,now);
 const count=table=>db.prepare("SELECT COUNT(*) n FROM "+table).get().n;
 const item=()=>db.prepare('SELECT * FROM six_capture WHERE day=?').get(day);
 return {db,env,read,count,capture,item,...data};
}
test("Atomic first print, slot budget, identical retry, corrected evidence, immutable history and rollback",async()=>{
 const {db,env,read,count,capture,item,session,receipt,now,req}=fixture();
 const before=await api.verifyLedger(env.DB);
 let calls=0;
 const request=url=>{calls++;return req(url)};
 await Promise.all(Array.from({length:3},()=>capture(session,receipt,now,request)));
 assert.equal(calls,4);assert.equal(count("six_capture"),1);
 const original=item(),p=JSON.parse(original.payload);
 assert.equal(p.kind,"PROSPECTIVE");
 assert.equal(p.forecast[21].status,"OK",JSON.stringify({w:p.warnings,v:p.gates,forecast:p.forecast[21]}));
 assert.equal(p.forecast[63].status,"OK");
 assert.ok(p.forecast[21].probabilities.plus_both>0);
 assert.ok(p.sources.context67.coin.available_at_utc);
 assert.equal((await read()).v.state,"MATCH");
 assert.doesNotMatch(JSON.stringify(await read()),/fixture|Token|probabilities/);
 const change=structuredClone(session);change.revision++;change.record.prints.vix+=1;
 const late={...receipt,job_name:"correction_verification"};
 await capture(change,late,now+9000,request);await capture(change,late,now+9001,request);
 assert.equal(calls,8);
 assert.equal(count("six_event"),1);
 assert.equal(db.prepare('SELECT event FROM six_event').get().event,"CORRECTION");
 assert.ok((await read()).subsequent_review);
 assert.deepEqual(item(),original);
 for(const table of ["six_capture","six_event"])for(const stmt of ["DELETE FROM "+table,"UPDATE "+table+" SET spec='tamper'","INSERT OR REPLACE INTO "+table+" SELECT * FROM "+table])
    assert.throws(()=>db.exec(stmt),/immutable|fixed/);
 env.HQ_SIX_DISABLED=1;assert.equal((await read()).b.state,"DISABLED");
 assert.equal((await read("2026-12-24")).v.state,"DISABLED");
 await capture();assert.deepEqual(item(),original);
 assert.deepEqual(await api.verifyLedger(env.DB),before);
 const fresh=fixture();await fresh.capture();await fresh.capture(fresh.session,late);assert.equal(fresh.count("six_event"),0);
});
test("Verify close first, holiday, early close, no backdating or silent pre-2027 origin",async()=>{
 const d="2026-12-31",{capture,session,receipt,count,read,item,now,close}=fixture(d);
 const early=sessions[idx.get("2026-12-24")];
 assert.equal(iso(early[2]).slice(11,16),"18:00");
 assert.equal(api.sectorDay(early[2]+899),"2026-12-23");
 assert.equal(api.sectorDay(early[2]+900),"2026-12-24");
 for(const patch of [{status:"pending"},{symbols_verified:11},{job_name:"eod"},{market_date:"2027-01-01"}])
  await capture(session,{...receipt,...patch});
 await capture(session,receipt,close-1);await capture(session,receipt,now+86400);
 assert.equal(count("six_attempt"),0);
 assert.equal((await read("2026-12-25")).v.flag,null);
 assert.equal((await read("2027-01-01")).v.flag,null);
 assert.equal((await read("2026-12-28")).v.flag,null);
 await capture();
 assert.equal(item().kind,"REPLAY");assert.equal(JSON.parse(item().payload).forecast,null);
 const x=await read("2020-02-05");assert.equal(x.v.inverted,0);assert.equal(x.v.low,1);assert.equal(x.b.flag,1);
 const y=await read("2026-12-24");assert.equal(y.v.inverted,1);assert.equal(y.v.low,1);assert.equal(y.b.flag,0);
});
test("A request timeout or interrupted write never clears a flag, alters a ledger or blocks the later slot",async()=>{
 const {env,db,session,receipt,capture,req,now,item,count,read}=fixture();
 const old=await api.verifyLedger(env.DB);
 db.exec("CREATE TRIGGER broken BEFORE INSERT ON six_capture BEGIN SELECT RAISE(ABORT,'power'); END;");
 await assert.rejects(capture(),/power/);assert.equal(count("six_capture"),0);
 assert.equal((await read()).b.flag,null);db.exec("DROP TRIGGER broken");
 const request=(url,options)=>url.includes('RSP')?
   new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error("timeout")))):req(url);
 const keep=setInterval(()=>{},1000);
 try{await capture(session,{...receipt,job_name:"correction_verification"},now+9000,request)}finally{clearInterval(keep)}
 const result=await read();
 assert.equal(result.b.state,"UNAVAILABLE");assert.equal(result.b.flag,null);assert.equal(result.v.state,"MATCH");
 assert.match(result.b.why,/timed out/);assert.equal(JSON.parse(item().payload).forecast[21].status,"MISSING_INPUT");
 assert.deepEqual(await api.verifyLedger(env.DB),old);
});
test("21/63-session outcomes append once, preserve missing paths, and never alter predictions",async()=>{
 const {db,env,item,capture}=fixture();
 await capture();const x=item();
 // Load frozen fixture origins as a contiguous price history to avoid calling any jobs.
 const put=db.prepare("INSERT INTO six_capture VALUES(?,?,?,?,?,?)"),t=idx.get(start);
 for(let i=1;i<=63;i++){
  const day=dates[t+i];
  if(i===21||i===63){
    const {session,receipt,now,req}=sample(day);
    await repo.capture(env,session,receipt,()=>now,req);
    const events=db.prepare('SELECT event,evidence FROM six_event WHERE day=?').all(start);
    assert.equal(events.length,i===21?1:2);
    const obj=JSON.parse(events.find(r=>r.event==="OUTCOME_"+i).evidence);
    assert.equal(obj.due,day);
    if(i===21){assert.equal(obj.result.event,1);assert.equal(obj.path.length,22)}
    else {assert.equal(obj.result,null);assert.deepEqual(obj.missing,[dates[t+27]])}
    continue;
  }
  if(i===27)continue;
  const p=JSON.parse(x.payload);p.day=p.row.day=day;p.row.spy=i===2?695:740;
  p.row.due21=dates[t+i+21];p.row.due63=dates[t+i+63];
  put.run(day,p.spec,p.kind,p.captured,JSON.stringify(p),'{}');
 }
 assert.deepEqual(item(),x);
});
test("RSP-only adjustment creates one later event while the original probability and ledger stay frozen",async()=>{
 const {db,env,read,count,capture,item,session,receipt,now,req}=fixture();
 await capture();
 const original=item(), ledger=await api.verifyLedger(env.DB);
 assert.equal((await read()).b.state,"MATCH");
 const respond=async url=>{
   const response=await req(url);
   if(!url.includes("tiingo") || !url.includes("RSP"))return response;
   const tape=await response.json();
   tape.at(-1).adjClose*=1.02;
   return Response.json(tape);
 };
 const later={...receipt,job_name:"correction_verification"};
 await capture(session,later,now+9000,respond);
 await capture(session,later,now+9001,respond);
 assert.equal(count("six_event"),1);
 const event=db.prepare("SELECT event,evidence FROM six_event").get();
 assert.equal(event.event,"CORRECTION");
 const record=JSON.parse(event.evidence).observation;
 assert.equal(record.gates.b.state,"REVIEW");
 assert.equal(record.gates.v.state,"MATCH");
 assert.deepEqual((await read()).reviewed,{v:false,b:true});
 assert.ok((await read()).subsequent_review);
 assert.deepEqual(item(),original);
 assert.deepEqual(await api.verifyLedger(env.DB),ledger);
});

test("Each study can rebuild from verified pairs without filling missed dates",()=>{
for(const lost of [126,127]){
 const count={v:0,b:0};
 const hist=Object.fromEntries(['yahoo','tiingo'].map(v=>[v,{v:[...h.v,...Array(lost).fill(null)],b:[...h.b,...Array(lost).fill(null)]}]));
 const a=sample();

 for(let i=0;i<510;i++){
  for(const key of ["tiingoSPY","yahooSPY"]) {const rows=a.quotes[key].rows; rows[a.window.at(-64)].adj=739+(i%8)/10;rows[a.window.at(-64)].raw=rows[a.window.at(-64)].adj}
  const points=calc.derive(a.quotes,a.window,{...a.record,prints:{spy:740,vix:15+i%11}},hist,a.close,a.now);
  for(let k of ['v','b']){
   if(points.gates[k].state==="MATCH")count[k]++;
   for(let v of Object.keys(hist))hist[v][k].push(points.pairs[v][k]);
  }
 }
 assert.deepEqual(count,lost===126?{v:510,b:510}:{v:385,b:385});
}
});
