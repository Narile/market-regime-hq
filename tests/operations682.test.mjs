import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setup,ts,api} from './helpers.mjs';
import {deliver,ready} from '../scripts/correction-dispatch.mjs';
const name='correction_verification',key='test-key-alone',url='/api/scheduled/'+name;
const times=['2026-12-29T01:11:34Z','2026-12-29T01:15:00Z','2026-12-29T02:30:00Z','2026-12-29T02:31:00Z','2026-12-26T01:15:00Z','2027-07-16T00:15:00Z','2027-07-16T01:29:59Z','2027-07-16T01:30:00Z'];
const expected=['outside_window','attempt','outside_window','outside_window','skipped','attempt','attempt','outside_window'];
function scheduler(t){
 const r=setup();const old=global.fetch;
 global.fetch=async()=>{throw Error("Isolated outage")};
 t.after(async()=>{await Promise.allSettled(r.pending);global.fetch=old;r.db.close()});
 r.env.HQ_SCHEDULE_IDS=JSON.stringify({[name]:key});
 return r;
}
function headers(d){return {'X-HQ-Run':createHmac('sha256',key).update(name+"|"+d).digest('hex')}}
for(const [i,iso] of times.entries())test('ET boundary '+iso+" "+expected[i],async t=>{
 const {send}=scheduler(t),date=iso.slice(0,7)==="2027-07"?"2027-07-15":iso.includes("26T")?"2026-12-25":"2026-12-28";
 const r=await(await send(url,{},headers(date),ts(iso))).json();
 console.log(JSON.stringify(r.receipt));
 assert.equal(r.receipt.market_date,date);
 if(expected[i]==="attempt"){assert(['pending','review','failed'].includes(r.receipt.status));assert.equal(r.resolution,'unresolved')}
 else assert.equal(r.receipt.status,expected[i]);
});
test('Early signed dispatch, bounded fallback, duplicate, concurrent and failed-provider receipts',async t=>{
 const {send,db}=scheduler(t);const at=ts(times[0]),date='2026-12-28';
 assert.equal((await send(url,{},headers('2026-12-27'),at)).status,403);
 const early=await(await send(url,{},headers(date),at)).json();
 assert.equal(early.retry_at_et,date+' 20:20');
 const now=new Date('2026-12-29T01:20:00Z');
 const fallback=()=>deliver(key,now,(u,options)=>send(u,{},options.headers,+now/1000));
 const firsts=await Promise.all([fallback(),fallback()]);
 assert.equal(firsts.filter(x=>x.duplicate).length,1);
 const first=firsts.find(x=>!x.duplicate),again=await fallback();
 assert.deepEqual(again.receipt,first.receipt);
 assert.equal(again.checked_at,first.checked_at);
 assert.equal(db.prepare('select count(*) n from correction_delivery').get().n,1);
 const log=await (await send('/api/receipts',null,{},+now/1000)).json();
 assert.equal(log.recent.length,2);assert.equal(log.corrections[0].resolution,'unresolved');
 console.log(JSON.stringify({early:early.receipt,first,again,corrections:log.corrections}));
});
test("Atomic month-end comparison survives failed legacy marker, new requests and UTC rollover",async t=>{
 const {db,send,env}=scheduler(t);env.TIINGO_API_KEY='dummy';const day='2026-12-31',d0="2026-12-30",first=ts(day+"T22:33Z"),second=ts("2027-01-01T01:01Z");
 let reuse=false,requests=0;
 global.fetch=async raw=>{
 const url=new URL(raw),symbol=url.pathname.split('/').at(-1);
 if(url.hostname==='api.tiingo.com'){requests++;return Response.json([{date:day+"T00:00:00Z",adjClose:100,close:100,divCash:0}])}
 return Response.json({chart:{result:[{meta:{symbol},timestamp:[ts(d0),ts(day)],indicators:{quote:[{close:[100,reuse?null:100]}],adjclose:[{adjclose:[100,reuse?null:100]}]}}]}});
 };
 const get=async time=>api.eodCheck(api.scheduledFixture(env),time);
 const a=await get(first);assert.equal(a.state,'verified');
 db.exec("CREATE TRIGGER fail_marker BEFORE INSERT ON yahoo_eod_reuse BEGIN SELECT RAISE(ABORT,'marker unavailable'); END");
 assert.throws(()=>db.exec("INSERT INTO yahoo_eod_reuse VALUES('x','x','x','[]')"),/marker unavailable/);
 reuse=true; const both=await Promise.all([get(second),get(second)]);const b=both.find(x=>x.state==='verified');
 assert.equal(requests,24);
 const stored=JSON.parse(db.prepare('SELECT payload FROM eod_checks WHERE day=? AND slot=2').get(day).payload);
 assert.equal(b.yahoo_reuse.provider,'Yahoo Finance');assert.equal(b.yahoo_reuse.symbols.length,12);
 assert.equal(b.yahoo_reuse.observed_at,a.checked_at);assert.equal(b.yahoo_reuse.compared_at,b.checked_at);
 assert.deepEqual(b.yahoo_reuse,stored.yahoo_reuse);
 const restarted=setup();t.after(()=>restarted.db.close());restarted.env.TIINGO_API_KEY='dummy';
 restarted.db.prepare("INSERT INTO eod_checks(day,slot,started,payload) VALUES(?,2,?,?)").run(day,second,JSON.stringify(stored));
 const again=await(await restarted.send('/api/eod-cross-check',null,{},second+120)).json();
 assert.deepEqual(again.yahoo_reuse,b.yahoo_reuse);assert.equal(again.checked_at,b.checked_at);assert.equal(requests,24);
 console.log(JSON.stringify({marker:'forced failure',reloaded:again.yahoo_reuse,requests}));
});
test("Completed bar at midnight, delayed bar, prior cutoff, missing and halted",()=>{
 const code=readFileSync("app/signals.js","utf8").split("function boardInputs")[0];
 const eligible=Function("localStorage",code+";return eligibleCoin")({});
 const c=api.visibleLiquidity([["2026-12-22",81,100,"2026-12-23"]],"2026-12-23","2026-12-24","2026-12-24");
 const at=Date.parse(c.available_at_utc);
 assert(!eligible(c,at-1));assert(eligible(c,at));assert(!eligible(null,at));assert(!eligible({...c,halted:true},at));
 assert(!eligible({...c,available_at_utc:"2026-12-24T00:00:03Z"},at));
});
test("Yield, term premium, missing sibling and opposite crossing fixtures use independent raw values",async()=>{
 const source=readFileSync("app/signals.js","utf8");
 const {boardInputs,signalRows}=Function("dates","indexByDay","contextReadings","shownGrowth","shownCurve","shownTriangle","displayGap",
 source.split("function boardMarkup")[0]+";return {boardInputs,signalRows}")(["first","second"],new Map([["first",0],["second",1]]),{},()=>null,()=>null,()=>null,String);
 const report=(day,a,b)=>({as_of_et:day,macro:{tile10:{d_dfii126:a,d_tp126:b,halted:a==null||b==null},
 sources:{DFII10:{usable:a!=null},THREEFYTP10:{usable:b!=null}}}});
 const cases=[[.1,.35,.11,.35,"Deterioration","Persistent"],[.12,.34,.12,.35,"Persistent","Deterioration"],
 [.1,.34,.26,.35,"Deterioration","Deterioration"],[.1,.36,.26,.34999,"Deterioration","Recovery"],
 [.26,.35,.25,.35,"Recovery","Persistent"],[.21,.31,.12,null,"Persistent","Unavailable"],
 [.11,.31,null,.35,"Unavailable","Deterioration"],[null,null,.11,.35,"No prior","No prior"]];
 for(const [a,b,x,y,yr,pr] of cases){
  const rows=signalRows({day:"second",r:{},i:{}},{mode:"base_me"},report("second",x,y),report("first",a,b),{});
  assert.equal(rows.find(r=>r.key==="real").change,yr);
  assert.equal(rows.find(r=>r.key==="premium").change,pr);
 }
});

test('An early correction dispatcher waits for the window instead of being refused',async()=>{
  const wait=async iso=>{let t=Date.parse(iso),slept=0;await ready(()=>t,async ms=>{slept=ms;t+=ms;});return [slept>0,new Date(t).toISOString().slice(0,19)];};
  assert.deepEqual(await wait('2026-12-29T01:11:34Z'),[true,'2026-12-29T01:15:00']);
  assert.deepEqual(await wait('2026-07-09T00:05:10Z'),[true,'2026-07-09T00:15:00']);
  assert.deepEqual(await wait('2026-12-29T01:15:11Z'),[false,'2026-12-29T01:15:11']);
  assert.deepEqual(await wait('2026-12-28T23:00:00Z'),[false,'2026-12-28T23:00:00']);
});
