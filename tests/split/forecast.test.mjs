import {fitQuarter,scoreShadow} from '../../worker/split/forecast.mjs'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
const fit=JSON.parse(readFileSync(new URL('../../evidence/split/initial-2027Q1.json',import.meta.url)))
const date='2027-01-04', time=date+'T23:00:00Z'
const row={date,receiptDay:date,asOfDay:date,verified:true,availableAt:time,cutoff:time,trend:1,credit:0,breadth:0,vol:0,rates:1,liquidity:1,hedge:0,tight:0,disp:0}
const score=(patch,model=fit)=>scoreShadow(model,{...row,...patch})
test('all 512 binary states use exactly one branch, no authority',()=>{
  const keys='trend credit breadth vol rates liquidity hedge tight disp'.split(' ')
  for(let i=0;i<512;i++){
    const bits=Object.fromEntries(keys.map((k,j)=>[k,(i>>j)&1]))
    const s=score(bits)
    assert.equal(s.status,'eligible');assert.equal(s.split,bits.trend!==bits.credit)
    assert.equal(s.conditional,bits.trend===bits.credit?s.base:s.pair)
    for(const k of ['base','rate','sector','pair'])assert(s[k]>0&&s[k]<1)
    assert.equal(s.allocation_authority_pct,0);assert.equal(s.confidence_change,0)
    assert.equal(s.changes_the_share,false);assert.equal(s.alert_authority_pct,0)
  }
})
test('simultaneous signals are unnecessary and do not create a second vote',()=>{
  const a=score({}),b=score({disp:1}),c=score({tight:1})
  assert.equal(a.conditional,a.pair)
  assert.notEqual(b.conditional,a.conditional);assert.notEqual(c.conditional,a.conditional)
  assert.equal(a.base,b.base);assert.equal(a.base,c.base)
})
test('no substitution for missing context on disagreement',()=>{
 for(const k of ['tight','disp'])for(const x of [null,undefined,NaN,false,-1,'1']){
  const w=score({[k]:x});assert.equal(w.status,'partial');assert.equal(w.conditional,null)
  assert.equal(w.complete,false); assert(w.base>0)
 }
})
test('unsplit control remains available while comparison is excluded',()=>{
 const x=score({credit:1,tight:null})
 assert.equal(x.status,'partial');assert.equal(x.conditional,x.base);assert(!x.complete)
})
test('missing core, wrong day, stale or unverified evidence blocks scoring',()=>{
 for(const patch of [{trend:null},{credit:'0'},{verified:false},{receiptDay:'2027-01-03'},
   {asOfDay:'2027-01-05'},{vol:NaN},{availableAt:date+'T23:00:01Z'},{cutoff:null}])
    assert.equal(score(patch).status,'unavailable')
})
test('no carry across quarters and no invalid fit',()=>{
 assert.equal(score({}, {...fit,quarter:'2027Q2'}).status,'unavailable')
 assert.equal(score({}, {...fit,firstSession:'2027-01-05'}).status,'unavailable')
 assert.equal(score({}, {...fit,models:{}}).status,'unavailable')
})
const dates=Array.from({length:900},(_,i)=>new Date(Date.UTC(2021,0,1+i)).toISOString().slice(0,10))
const history=dates.slice(0,800).map((date,i)=>({...row,date,valid:1,trend:i%2,credit:+(i%3===0),disp:+(i%4===1),y63:+(i%5===1),due:dates[i+63],known:dates[i+63]}))
test('no future, unknown, late or same-day outcome may enter a fit',()=>{
 const cutoff=dates[850], f=fitQuarter(history,cutoff)
 assert.equal(f.n,787)
 assert.deepEqual(f,fitQuarter(history.map((r,i)=>i>=787?{...r,y63:1-r.y63}:r),cutoff))
 const delayed=history.map((r,i)=>i===0?{...r,known:cutoff}:r)
 assert.equal(fitQuarter(delayed,cutoff).n,786)
})
test('duplicate dates, underpowered and one-class fits rejected',()=>{
 for(const h of [[...history,history[1]],history.slice(0,700),history.map(r=>({...r,y63:0}))])
   assert.throws(()=>fitQuarter(h,dates[880]))
})
