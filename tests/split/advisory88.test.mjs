import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {adapter} from '../../sqlite.mjs'
import {treasuryClosed} from '../../worker/split/adapter.mjs'
import {sessions} from '../helpers.mjs'
const read=p=>readFileSync(p,'utf8'),routes=JSON.parse(read('seed/advisory-routes.json'))
const dates=sessions.map(r=>r[0]),index=new Map(dates.map((d,i)=>[d,i]))
const day='2026-12-29', prior='2026-12-28', cut='2026-12-29T23:01:00.000Z', at='2026-12-29T22:30:00.000Z'
const stamp=t=>new Date(t*1000).toISOString()
const a=Function('advisoryRoutes88','sessions','dates','indexByDay','stamp','contextRules','recordOf','auditHash','percentChange',
  read('worker/observations88.js')+';return advisory88')(routes,sessions,dates,index,stamp,{treasuryClosed},r=>r,async r=>r.row_sha256,(x,y)=>100*(x/y-1))
const spy={series:'SPY',source:'Yahoo Finance',period:day,unit:'USD',adjustment:'unadjusted_close',release:day,
  revision:34,available:at,received:at,validated:at,value:740,quality:'verified'}
const t=()=>{const db=new DatabaseSync(':memory:')
  db.exec(read('drizzle/0031_advisory.sql'))
  db.exec("create table intelligence_daily(day text,revision integer);insert into intelligence_daily values ('2026-12-29',34);"+
    "create table journal465(audit_id integer,reading_date_et text,crossCheckStatus text,row_sha256 text);"+
    "insert into journal465 values(34,'2026-12-29','verified','fixture')")
  return {db,client:adapter(db)}}
test('advisory routes preserve the two weights and 32 silent definitions',()=>{
 assert.equal(new Set(routes.map(x=>x.id)).size,34)
 assert.deepEqual(routes.filter(r=>r.baseWeight).map(r=>[r.key,r.baseWeight]),[['trend',.5],['credit',.5]])
 assert.equal(routes.find(x=>x.key==='privateMoney').clock,'BLOCKED')
})
test('strict clocks reject unknown, future, partial, disputed and wrong conventions. Signed rates and genuine extremes remain valid',()=>{
 const check=(x,when=cut)=>a.validate({...spy,...x},day,when)
 for(const x of [{unit:'index'},{value:-1},{adjustment:'adjusted_close'},{partial:true},{revision:null},{validated:null},{split_conflict:true},{period:'2026-12-30'},{received:cut}])assert.equal(check(x),'QUARANTINED')
 assert.equal(check({value:7e6}),'ELIGIBLE')
 assert.equal(check({disputed:true}),'DISPUTED')
 assert.equal(check({validated:cut}),'LATE')
 assert.equal(check({validated:cut},'2026-12-29T23:01:00.001Z'),'ELIGIBLE')
 for(const value of [-1,0])assert.equal(check({series:'DFII10',value,period:prior,unit:'percent',adjustment:'level'}),'ELIGIBLE')
 const bar={series:'BTC-USD',adjustment:'utc_close',period:prior}
 assert.equal(check(bar),'ELIGIBLE')
 assert.equal(check({...bar,available:prior+'T23:59:59.999Z'}),'QUARANTINED')
})
test('first missed expected close warns, second halts. Early close and holiday count only after due time',()=>{
 const missed=(d,cc)=>a.knownMisses('2026-12-23',d,cc)
 assert.equal(missed('2026-12-24','2026-12-24T18:00:00.000Z'),0)
 assert.equal(missed('2026-12-24','2026-12-24T18:00:00.001Z'),1)
 assert.equal(missed(prior,'2026-12-28T20:59:00.000Z'),1)
 assert.equal(missed(prior,'2026-12-28T21:01:00.000Z'),2)
})
test('corrections link to originals, identical evidence deduplicates, interruption cannot overwrite proof',async()=>{
 const {db,client}=t()
 const save=(rev,v)=>a.retain(client,'close',{...spy,revision:rev},{day,revision:rev,source:{SPY:spy},readings:{}},[v])
 const x=await save(34,1);assert.deepEqual(await save(34,1),x)
 assert.throws(()=>db.exec("update hq_observations88 set revision=123"),/Immutable/)
 assert.throws(()=>db.exec("delete from hq_observations88"),/Immutable/)
 const first=db.prepare("select * from hq_observations88").get()
 assert.equal((await save(34,2)).disputed,true)
 const now=Date.now()/1000+5
 assert.equal((await a.audit(client,day,34,now)).disputed,true)
 db.exec("begin");await save(35,5);db.exec("rollback")
 assert.equal(db.prepare("select count(*) as n from hq_observations88").get().n,2)
 const {digest}=await save(35,5)
 db.exec("update intelligence_daily set revision=35")
 assert.equal((await a.audit(client,day,35,now)).snapshot_id,digest)
 assert.equal((await a.forRow(client,{day,proof88:x.digest},34,now)).disputed,true)
 assert.deepEqual(db.prepare("select * from hq_observations88 where digest=?").get(x.digest),first)
 assert.ok(db.prepare("select parent from hq_observations88 where revision='35'").get().parent)
})
test('a complete close receipt can lose one secondary vendor without losing unrelated core proof',async()=>{
 const {db,client}=t()
 const record={day,asOf:{spy:day,hyg:day,lqd:day},prints:{spy:740,sma:720,hyg:102,lqd:101,hyg_tr63:2,lqd_tr63:1,epPassCount:80},
 inputs:{trend_diff:2.7,credit_spread:1.58,core_lights:2,iwm_spy:.25,iwm_status:'verified'},macro:[[.11,-.45,1,-1]]}
 const snap={as_of:at,diagnostics:{credit:{HYG:{start_adj:100,end_adj:102},LQD:{start_adj:100,end_adj:101}}}}
 const item={...spy,adjustment:'adjusted_close',usable:true,anchor_value:90,digest:'d'.repeat(64)}
 const proof88=await a.capture(client,record,snap,34,[],{GLD:item,DBC:item},{IWM:item,SPY_ADJ:item})
 const proof=await a.forRow(client,{day,proof88},34,Date.now()/1000+5)
 assert.equal(proof.rows.trend.eligible,true)
 assert.equal(proof.rows.credit.eligible,true)
 assert.equal(proof.rows.small.value,null)
 assert.ok(proof.rows.small.blocked_dependencies.includes('IWM_TIINGO'))
 assert.equal(proof.rows.physical.value,1)
 assert.equal(proof.rows.commodities.value,-1)
 assert.equal(proof.rows.privateMoney.eligible,false)
 assert.equal(proof.rows.gold.value,null)
 const receipt=JSON.parse(db.prepare('select body from hq_observations88').get().body)
 assert.equal(receipt.freeze.snapshot_id,proof88)
 assert.equal(receipt.allocation_authority_pct,0)
})
test('conflicting cross-vendor small-cap values cannot mask a valid trend or select a winner',async()=>{
 const {client}=t(), obs={...spy,adjustment:'adjusted_close',usable:true,anchor_value:90,digest:'e'.repeat(64)}
 const snap={as_of:at,diagnostics:{}}
 const record={day,asOf:{spy:day},prints:{spy:740,sma:720},inputs:{trend_diff:2.7,iwm_spy:0,iwm_status:'verified'}}
 const ids=[]
 for(const value of [740,741])ids.push(await a.capture(client,record,snap,34,[],{},{
   IWM:{...obs,value},IWM_TIINGO:{...obs,value},SPY_ADJ:obs}))
 const cutoff=Date.now()/1000+5
 for(const proof88 of ids){
   const x=await a.forRow(client,{day,proof88},34,cutoff)
   assert.equal(x.rows.trend.value,2.7)
   assert.equal(x.rows.small.value,null)
   assert.equal(x.rows.small.state,'DISPUTED')
 }
})
