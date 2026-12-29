import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {adapter} from '../sqlite.mjs';
import {stage} from './settled-fixture.mjs';
import {api,ts,setup} from './helpers.mjs';

const dec='2026-12-31',jan='2027-01-29',feb='2027-02-26',fill=api.fillTime(dec);
const later=ts('2027-04-01T20:00Z');
const control=api.startingDecisions();
const build=readFileSync('dist/server/index.js','utf8').split('export default {')[0];
const restart=()=>Function(build+';return {decisionsAt,verifyLedger,officialBook,liveStudy}')();
const history=db=>db.prepare('SELECT audit_id,row_sha256 FROM journal465 ORDER BY audit_id').all();
const get=async(h,path,at=fill)=>{const r=await h.send('/api/'+path,null,{},at);
  assert.equal(r.status,200,path);
  return path.includes('csv')?r.text():r.json()};
global.fetch=async()=>{throw Error('offline')};

test('No implicit allocation on empty book or lost manual seal, including operations and widget',async()=>{
 const h=setup(),{env:{DB},db}=h;
 await assert.rejects(api.decisionsAt(DB,fill),/holding unavailable/);
 await api.seedClose(DB,ts('2026-12-26T19:00Z'));
 assert.deepEqual(await api.decisionsAt(DB,fill),control);
 db.exec("DROP TRIGGER immutable_update465; UPDATE audit465 SET payload=json_set(payload,'$.share_in_force_pct',50) WHERE audit_id=0");
 for(const name of ['regime-snapshot','alerts','widget','operations']){
   const r=await h.send('/api/'+name,null,{},ts("2026-12-26T19:00Z")), x=await r.json();
   assert(x.withheld);assert.match(x.error||x.fault,/holding unavailable/);assert.equal(x.share_in_force_pct,undefined);
 }
 db.close();
});

test('CSV first, concurrent readers, retained original seals, no approval on retry, cold start and safe rollback',async()=>{
 const h=await stage(setup(),dec,{HYG:101});await h.settle(false);
 const {db,env:{DB}}=h,before=history(db);
 assert.match(await get(h,'ledger.csv',later),/,Withheld,/);
 const [ops,widget,alerts,screen]=await Promise.all(['operations','widget','alerts','regime-snapshot'].map(x=>get(h,x,later)));
 assert.deepEqual(ops.decisions,control);assert.deepEqual(screen.decisions,control);
 assert.equal(widget.decision_date_et,'2026-11-30');assert.equal(widget.share_in_force_pct,0);
 assert.equal(alerts.decision_status,widget.summary);assert(alerts.paused);
 for(const e of db.prepare('SELECT body FROM notices43').all())assert.doesNotMatch(e.body,/target in force|takes effect|order to/i);
 const gzip=await h.send("/data/history_daily_v465.json.gz",null,{},later);
 assert.deepEqual(JSON.parse(gzip.headers.get("X-HQ-Authorized")),[["2026-11-30",0,50]]);
 const ledger=(await get(h,'decision-history',later)).ledger;
 assert.equal(ledger.records.filter(x=>x.reading_date_et===dec&&x.month_end_verification==='Withheld').length,2);
 assert.equal(db.prepare("SELECT count(*) n FROM discrepancies46 WHERE reviewed IS NULL").get().n,1);
 assert.deepEqual(history(db),before);
 const dir=mkdtempSync(tmpdir()+'/hq-authority-'),file=dir+'/restart.db';
 try{
   db.prepare('VACUUM INTO ?').run(file);db.close();
   for(const reader of [restart(),api,restart()]){
     const disk=new DatabaseSync(file),link=adapter(disk);
     assert.deepEqual(await reader.decisionsAt(link,later),control);
     assert((await reader.verifyLedger(link)).verified);
     assert.deepEqual(history(disk),before);
     disk.close();
   }
 } finally {rmSync(dir,{recursive:true,force:true})}
});

test('Exact paired proof, every seal and original inputs, idempotent retry and source-level fault matrix',async()=>{
 const h=await stage();await h.settle();
 const {db,env:{DB}}=h,seal=history(db);
 const retry=await api.runScheduled(h.env,h.second+300,h.ctx,()=>h.second+300,'correction_verification');
 assert(retry.duplicate);assert.deepEqual(history(db),seal);
 const x=await api.decisionsAt(DB,fill-1),y=await api.decisionsAt(DB,fill);
 assert.equal(x.base_me.pending.share,50);assert.equal(x.base_me.decision_date_et,'2026-11-30');
 for(const key of Object.keys(y)){
   assert.equal(y[key].share_in_force_pct,50);assert.equal(y[key].decision_date_et,dec);
   assert.equal(y[key].pending,undefined);
 }
 const mutations={
  missing:"DELETE FROM correction_trace;DELETE FROM correction_delivery",
  duplicate:"INSERT INTO receipts465(job_name,run_at_et,market_date,status,symbols_verified) SELECT job_name,run_at_et,market_date,status,symbols_verified FROM receipts465 WHERE job_name='correction_verification'",
  late:"UPDATE correction_delivery SET claimed_at='2027-01-01T02:30:00.000Z',completed=json_set(completed,'$.receipt.run_at_et','2026-12-31 21:30:00.000 ET');DROP TRIGGER immutable_receipt465;UPDATE receipts465 SET run_at_et='2026-12-31 21:30:00.000 ET' WHERE job_name='correction_verification'",
  coverage:"UPDATE correction_delivery SET completed=json_remove(completed,'$.coverage[10]')",
  sibling:"UPDATE correction_delivery SET completed=json_set(completed,'$.ledger_head',(SELECT row_sha256 FROM audit465 WHERE audit_id=6))",
  target:"DROP TRIGGER immutable_update465;UPDATE audit465 SET payload=json_set(payload,'$.projected_share_pct',0) WHERE audit_id=6",
  mode:"DROP TRIGGER immutable_update465;UPDATE audit465 SET payload=json_set(payload,'$.mode','base_me') WHERE audit_id=7",
  absent:"DROP TRIGGER immutable_delete465;DELETE FROM audit465 WHERE audit_id=6",
  disputed:"UPDATE eod_checks SET payload=json_set(payload,'$.tiingoPrints.SPY.sma',101) WHERE slot=2",
  sector:"UPDATE eod_checks SET payload=json_set(payload,'$.checks[11].tiingoDate','2026-12-30') WHERE slot=2",
  inputs:"UPDATE eod_checks SET payload=json_set(payload,'$.yahooPrints.HYG.start_adj',100.01) WHERE slot=2",
  revision:"DROP TRIGGER immutable_update465;UPDATE audit465 SET payload=json_set(payload,'$.coreRowId',2) WHERE audit_id=7",
  unresolved:"INSERT INTO discrepancies46(day,detected,details) VALUES('2026-12-31',1,'{}')"
 };
 for(const [name,sql] of Object.entries(mutations)){
   db.exec('SAVEPOINT trial;'+sql);
   assert.deepEqual(await api.decisionsAt(DB,fill-1),control,name+' pending');
   assert.deepEqual(await api.decisionsAt(DB,later),control,name+' active');
   assert.equal((await api.closingLabels(DB,later))(dec),'Withheld',name);
   db.exec('ROLLBACK TO trial;RELEASE trial');
 }
 assert.deepEqual(history(db),seal);assert.deepEqual(await api.decisionsAt(DB,later),y);
 const entry=JSON.parse(db.prepare('SELECT snapshot FROM book45 WHERE row_id=3').get().snapshot);
 await api.appendCorrection(DB,entry,h.second+1,'same percent, different revision',3);
 assert.deepEqual(await api.decisionsAt(DB,fill),control);
 assert((await api.verifyLedger(DB)).verified);
 db.close();
});

test('Two skipped months cannot sell a verified 100% holding. A later valid 0% change executes once',async()=>{
 const ctx=setup(),{env:{DB},db}=ctx;
 const first=await stage(ctx,dec,{HYG:101});await first.settle();
 for(const d of [jan,feb]){
   const h=await stage(ctx,d,{SPY:95,declining:true});
   await h.settle(false);
   assert.equal((await api.latest(DB)).daily.results.base_me.projected_share_pct,0);
 }
 const when=ts('2027-03-12T21:00Z');await api.enforceClosingEvidence(DB,when);
 const held=await api.decisionsAt(DB,when);
 for(const a of Object.values(held))assert.deepEqual([a.decision_date_et,a.share_in_force_pct],[dec,100]);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM discrepancies46 WHERE reviewed IS NULL').get().n,2);
 assert.equal((await restart().liveStudy(DB,feb,when)).observed,0);
 const march='2027-03-31',h=await stage(ctx,march,{SPY:95,declining:true});
 await h.settle();
 const t=api.fillTime(march),e={};
 assert.equal((await restart().liveStudy(DB,march,t)).observed,1);
 const before=await api.decisionsAt(DB,t-1),after=await api.decisionsAt(DB,t,e);
 for(const mode of Object.keys(control)){
   assert.equal(before[mode].share_in_force_pct,100);assert.equal(before[mode].pending.share,0);
   assert.equal(after[mode].share_in_force_pct,0);assert.equal(after[mode].decision_date_et,march);
   assert.equal(e[mode].active.priorEquityPct,100);assert.equal(e[mode].active.priorDecisionDate,dec);
 }
 assert((await api.verifyLedger(DB)).verified);db.close();
});
