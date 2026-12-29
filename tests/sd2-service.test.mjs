import {DatabaseSync} from 'node:sqlite';
import {adapter} from '../sqlite.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {api,ts,sessions,initial,setup} from './helpers.mjs';
import {severeAsset} from '../scripts/sd2-seed.mjs';
import {deliver} from '../scripts/sd2-dispatch.mjs';
import release from '../dist/server/index.js';
const read=p=>readFileSync(p,'utf8');
const {code,asset}=severeAsset(),seed=JSON.parse(read('evidence/severe/seed.json'));
const dates=sessions.map(r=>r[0]),idx=new Map(dates.map((x,i)=>[x,i])),start=idx.get(asset.protocol.first);
const stamp=t=>new Date(t*1000).toISOString(),enc=new TextEncoder();
const raw={bits:[1,1,0,0,0,0,0],sectors:2,ratio:1,trend:-2,credit:-1,attention:2,move:1};
const origFetch=global.fetch,oldNow=Date.now;
function prepare(t,h=setup()){
 h.db.exec(read('drizzle/0027_severe.sql'));
 h.db.exec(read('drizzle/0028_sd2.sql'));
 h.utc=()=>sessions[start][2];
 h.db.function('strftime',(fmt,now)=>{assert.equal(now,'now');return stamp(h.utc())});
 h.env.HQ_SD2_JOB='test-only';
 t.after(()=>{global.fetch=origFetch;Date.now=oldNow;h.db.close()});
 return h;
}
function stored(h,event,day=asset.protocol.first){
 return JSON.parse(h.db.prepare('SELECT body FROM sd2_journal WHERE event=? AND day=?').get(event,day)?.body??'null');
}
function fingerprint(db){
 const hash=createHash('sha256');
 for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name!='sd2_journal' ORDER BY name").all())
   hash.update(JSON.stringify([name,db.prepare('SELECT * FROM "'+name+'"').all()]));
 return hash.digest('hex');
}
function tick(h,utc){
 const at=new Date(utc);Date.now=()=>+at;
 return deliver(h.env.HQ_SD2_JOB,at,(url,o)=>release.fetch(new Request(url,o),h.env,h.ctx));
}
function synthetic(t,kind="DELAYED",h=prepare(t)){
 const stall=false;
 const clockFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
 let blocked=false;let temporary=true;
 const fake=Function('sessions','dates','indexByDay','stamp','enc','isME','fillTime','eodClock','et','start','stall','block','raw','muted','kind',
 code.replace('return {handle};','return {handle,run,training};')+`
 bridge=async()=>({day:'2026-12-28',spy:800});
 adjustedPair=async(db,day,s,p)=>s&&p?{adjusted:[p,s],ratio:s/p}:null;
 priceAt=async(db,day)=>{const j=indexByDay.get(day)-start;
   return j===7&&muted()&&kind!=='DECISION'?{day,spy:null,status:kind,source:{vintage:j}}:
     {day,spy:800+j,status:'VERIFIED',source:{vintage:j}}};
 proofAt=async(db,day)=>indexByDay.get(day)===start+7&&muted()?({reason:'FINAL_VERIFICATION_MISSING_OR_DISPUTED'}):({proof:true,day});
 official=async()=>({day:'2026-11-30',pct:100,source:{base_seal:'fixture'}});
 observe=async(db,day)=>{if(stall)block();const j=indexByDay.get(day)-start;return {...raw,bits:[0,0,1,0,0,0,0],spy:800+j,source:{base_seal:'fixture'}}};
 return sd2Service`)(sessions,dates,idx,stamp,enc,d=>dates[idx.get(d)+1].slice(0,7)!==d.slice(0,7),
  api.fillTime,clockFmt,api.et,start,stall,()=>blocked=true,raw,()=>temporary,kind)(asset);
 const run=j=>{h.utc=()=>sessions[start+j+1][1]-1800;return fake.run(h.env.DB,h.utc)};
 return {h,run,fake,restore:()=>temporary=false};
}
for(const kind of ['DELAYED','DECISION','PRICE_MISSING','PRICE_DISPUTED']){
 test('Separate immutable issue, price lineage and eligibility: '+kind, async t=>{
   const {h,run,fake,restore}=synthetic(t,kind),before=fingerprint(h.db),day=dates[start+7];
   const ok=kind==='DELAYED'||kind==='DECISION';
   let original,empty=0;
   for(let j=0;j<=(kind==='DELAYED'?260:14);j++){
     const {latest:x}=await run(j);
     if(!x.n)empty++;
     assert.equal(x.deadline,stamp(sessions[start+j+1][1]));
     const calendar={'2026-12-31':'2027-01-04T14:30:00.000Z','2027-03-12':'2027-03-15T13:30:00.000Z',
       '2027-07-02':'2027-07-06T13:30:00.000Z','2027-11-05':'2027-11-08T14:30:00.000Z',
       '2027-11-26':'2027-11-29T14:30:00.000Z'};
     if(calendar[x.day]){
       assert.equal(x.deadline,calendar[x.day]);
       if(x.day==='2027-11-26')assert.equal(stamp(sessions[start+j][2]),'2027-11-26T18:00:00.000Z');
       console.log(x.day,'validated exchange cutoff',x.deadline);
     }
     assert.equal(Object.keys(x.coverage).length,22);
     assert.equal(x.n,Object.values(x.coverage).filter(v=>v==='ISSUED').length);
     if([6,7,8,9,12,13,260].includes(j)) console.log(kind,j,x.n,JSON.stringify([x.coverage_by_reference,x.coverage]));
     if(j===7){
       original=stored(h,'ISSUE',day);
       assert.equal(x.n,0);assert.equal(x.reason,'FINAL_VERIFICATION_MISSING_OR_DISPUTED');
       if(ok){
         restore();h.utc=()=>sessions[start+j+1][1]-1200;
         const b=await fake.run(h.env.DB,h.utc);
         assert.equal(b.latest.n,0);
         if(kind==='DELAYED')assert.equal(stored(h,'RESTORED',day).replaces,
           h.db.prepare("select digest from sd2_journal where event='PRICE' and day=?").get(day).digest);
       }
     }
     if(j===8){
       for(const k of ['raw','adjusted','full'])assert.equal(x.coverage_by_reference[k],ok);
       for(const k of [63,126])assert.equal(x.coverage['depth_'+k],ok?'ISSUED':'NO_CONTIGUOUS_ANCHOR');
       if(ok&&j===8)assert.equal(x.n,22);
     }
     if(ok&&j===12)assert.equal(x.n,16);
     if(ok&&j===13){
       assert.equal(x.n,22);
       const r=stored(h,'ISSUE',x.day);
       for(const a of r.challenger){
         const [p,q]=['joint','spine'].map(name=>r.forecasts.find(b=>b.name===name&&b.h===a.h));
         assert.equal(a.probability,(p.probability+q.probability)/2);
       }
     }
   }
   assert.deepEqual(original,stored(h,'ISSUE',day));
   if(kind==='DELAYED'){
     assert.equal(empty,1);
     for(const e of ['DUE63','DUE126'])assert.equal(stored(h,e,day).result.status,'UNISSUED');
   }
   assert.equal(before,fingerprint(h.db));
 });
}
for (const delta of [-.010,0,.050])test('Persistence time at next open '+delta+'s, restart, duplicate, independent read, mature training',async t=>{
 const {h,fake}=synthetic(t),db=h.env.DB,at=sessions[start+1][1];
 let clock=at-.010;h.utc=()=>clock;
 const wrap={prepare(sql){
   const q=db.prepare(sql);
   if(!sql.startsWith('INSERT INTO sd2_journal'))return q;
   return {bind(...vals){
    const stmt=q.bind(...vals);
    return {async run(){if(vals[2]==='ISSUE')clock=at+delta;return stmt.run();}};
   }};
 }};
 const r=await fake.run(wrap,()=>clock);
 const {body,digest,persisted_at}=h.db.prepare("SELECT * FROM sd2_journal WHERE event='ISSUE'").get();
 const saved=JSON.parse(body);
 console.log('Receipt',delta,persisted_at,'cut',stamp(at),saved.n,saved.reason);
 assert.equal(persisted_at,stamp(at+delta));
 assert.equal(saved.n,delta<0?16:0);
 if(delta>=0)assert.equal(saved.reason,'MISSED_OPEN');
 const dir=mkdtempSync(tmpdir()+'/sd2-restart-');
 const file=dir+'/reopened.db';
 h.db.exec("VACUUM INTO '"+file+"'");
 const disk=new DatabaseSync(file);
 t.after(()=>{disk.close();rmSync(dir,{recursive:true,force:true})});
 const reopened=adapter(disk);
 const fresh=synthetic(t,'DELAYED',h).fake;
 const retry=await fresh.run(reopened,()=>at+180);
 assert.equal(retry.latest.digest,digest);
 assert.equal(retry.latest.n,saved.n);
 assert.equal(r.latest.n,saved.n);
 assert.equal(h.db.prepare("select count(*) n from sd2_journal where event='ISSUE'").get().n,1);
 assert.throws(()=>h.db.exec("UPDATE sd2_journal SET persisted_at='0'"),/Frozen/);
 assert.throws(()=>h.db.exec('DELETE FROM sd2_journal'),/Preserve/);
 const rows=await fresh.training(reopened,dates[start+2],at+3600);
 assert.equal(rows.some(x=>x[0]===dates[start]),delta<0);
});
test('Isolated dispatcher, signed worker, registration idempotence, zero authority and denied wrong job',async t=>{
 const h=prepare(t),before=fingerprint(h.db);
 global.fetch=()=>{throw Error('External access')};
 const when='2026-12-29T20:15:00Z';
 h.utc=()=>Date.parse(when)/1000;
 const a=await tick(h,when),b=await tick(h,when);
 assert.equal(a.registration,b.registration);assert.equal(a.state,'ARMED');
 for(const k of ['allocation_authority_pct','alert_authority_pct','confidence_change'])assert.equal(a[k],0);
 h.env.HQ_SD2_DISABLED='1';await assert.rejects(tick(h,when),/503/);
 delete h.env.HQ_SD2_DISABLED;
 await assert.rejects(deliver('wrong',new Date(when),(url,o)=>release.fetch(new Request(url,o),h.env,h.ctx)),/403/);
 assert.equal(before,fingerprint(h.db));
});
test('Production service reads authenticated final price on exact approval and rejects a substituted vendor print',async t=>{
 const {stage}=await import('./settled-fixture.mjs');
 const h=prepare(t),a=await stage(h);
 await a.settle();
 const now=a.second+5400;
 h.utc=()=>now;
 const internal=Function(read('dist/server/index.js').split('\nexport default {')[0].replace('return sd2Service(','return {priceAt,proofAt,official};return sd2Service(')+';return sd2Study;')();
 const day=a.day;
 const print=await internal.priceAt(h.env.DB,day,now);
 assert.equal(print.status,'VERIFIED');
 assert.equal(print.spy,100);
 assert.ok((await internal.proofAt(h.env.DB,day,now)).proof);
 assert.equal((await internal.official(h.env.DB,day,now)).pct,0);
 const summary=await tick(h,stamp(now));
 assert.equal(summary.latest.price_status,'VERIFIED');
 assert.equal(summary.latest.day,day);
 assert.equal(stored(h,'ISSUE',day).decision_in_force.pct,0);
 h.db.prepare("UPDATE eod_checks SET payload=json_set(payload,'$.tiingoPrints.SPY.close',299) WHERE slot=2 AND day=?").run(day);
 assert.equal((await internal.priceAt(h.env.DB,day,now)).status,'PRICE_DISPUTED');
});
