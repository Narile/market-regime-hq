import {test} from 'node:test';
import assert from 'node:assert/strict';
import {api,ts,setup} from './helpers.mjs';
import {dispatch} from '../scripts/closing-dispatch.mjs';
import {probes} from '../scripts/display-probes.mjs';
const a=api.delivery90,job='eod_verification',at=t=>ts('2026-12-30T'+t+'Z');
test('F01 dispatcher waits without reserving, then reconciles a lost response',async()=>{
 let t=at('22:40:45')*1000,n=0,started;
 const result=await dispatch({job,key:'test',clock:()=>t,sleep:async ms=>{t+=ms},request:async(u,x)=>{
   if(x.method==='POST'){n++;started=t;throw Error('timeout');}
   return Response.json({day:'2026-12-30',events:[{day:'2026-12-30',job,verified:n===1}]});
 }});
 assert.equal(n,1);assert.equal(result.verified,true);assert.equal(Math.floor(started/1000),at('22:45:00'));
});
test('F02 F03 primary/watchdog race, early rejection, core alone never verifies',async t=>{
 const {env,db}=setup();t.after(()=>db.close());
 let writes=0,now=at('22:40:45');
 const run=()=>a.deliverOnce(env,now,null,()=>now,job,async(e,n,c,k,j,commit)=>{
  writes++;return commit({run_at_et:'2026-12-30 17:50:00.000 ET',status:'verified',symbols_verified:12});
 });
 assert.equal((await run()).receipt.status,'outside_window');
 assert.equal(db.prepare('select count(*) n from hq_due_jobs where claimed is not null').get().n,0);
 now=at('22:50:00');await Promise.all([run(),run()]);assert.equal(writes,1);
 assert.equal((await run()).duplicate,true);
 assert.equal(db.prepare("select count(*) n from receipts465 where status='verified'").get().n,1);
 db.exec("CREATE TEMP TABLE book45(reading_date_et TEXT);INSERT INTO book45 VALUES('2026-12-30')");
 const r=await a.audit(env.DB,now);
 const item=r.events.find(x=>x.day===r.day&&x.job==='eod_close');
 assert(item.escalate&&item.core_saved&&!item.verified&&!item.receipt_at);
 assert.equal(r.events.find(x=>x.day===r.day&&x.job===job).rejected,1);
 assert.deepEqual(r.windows.map(x=>x.sessions),[20,60]);
});
test('F04 same workflow runs only remaining display slots. No holiday or later call',async()=>{
 for(const [d,expected] of [['2026-12-30T21:40Z',['16:45','17:00','17:30']],['2026-12-30T21:48Z',['17:00','17:30']],['2027-01-01T21:44Z',[]],['2026-12-30T22:45Z',[]]]){
  let n=Date.parse(d),i=0;
  const rows=await probes('test',()=>n,async ms=>{n+=ms},async url=>{
   assert(url.endsWith('/api/scheduled/display-probe'));
   const slot=new Date(n-18000000).toISOString().slice(11,16);
   assert.equal(slot,expected[i++]);return Response.json({day:'2026-12-30',slot,status:'waiting_yahoo'});
  });
  assert.deepEqual(rows.map(r=>r.slot),expected);assert(rows.every(r=>r.status==='waiting_yahoo'));
 }
});
test('F15 holiday, early close, DST and crash after claim cannot spend twice',async t=>{
 assert.deepEqual(a.jobs('2027-01-01'),[]);assert.equal(a.jobs('2026-12-24')[0],'early_close');
 for(const date of ['2026-07-08T21:45Z','2026-12-31T22:45Z'])assert.equal(a.delta(ts(date),job),0);
 const {db,env}=setup();t.after(()=>db.close());const now=at('22:50:00');
 let spent=0;
 const go=()=>a.deliverOnce(env,now,null,()=>now,job,async()=>{spent++;throw Error('stopped')});
 await assert.rejects(go(),/stopped/);assert.equal((await go()).status,'reconcile_only');assert.equal(spent,1);
 assert.equal(db.prepare('select count(*) n from receipts465').get().n,0);
});
