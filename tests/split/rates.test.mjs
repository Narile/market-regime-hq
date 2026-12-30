import test from 'node:test'
import assert from 'node:assert/strict'
import {rates} from '../../worker/split/rates.mjs'

// Synthetic weekday calendar used to test exchange offsets independently of holidays.
const t='2026-03-18', cutoff=t+'T21:00:00.000Z'
const sessions=Array.from({length:110},(_,i)=>new Date(Date.parse(t)-(109-i)*86400000))
  .filter(d=>d.getUTCDay()%6!==0).map(d=>d.toISOString().slice(0,10))
const print=(day,series,value)=>({day,series,value,accepted:true,vintage:'fixture',receivedAt:cutoff})
function fixture() {
  const rows=sessions.map(day=>({day,...Object.fromEntries(
    Object.entries({DFII10:2,T10YIE:2,DGS10:4,DFF:4}).map(([k,v])=>[k,print(day,k,v)])
  )}))
  rows.at(-2).DFII10.value=2.16
  rows.at(-2).T10YIE.value=1.89
  return {sessions,cutoff,rows}
}
const holiday=r=>{delete r.DFII10;delete r.T10YIE;r.noPublication=['DFII10','T10YIE']}
const treasuryClosed=r=>{delete r.DGS10;r.noPublication=['DGS10']}
test('Tightening uses the matched prior close and 63-session change',()=>{
  const f=fixture();f.rows.at(-1).DFII10.value=-50
  const {tightening:r}=rates(f)
  assert.deepEqual([r.state,r.real_bps,r.breakeven_bps],['Tightening',16,-11])
  assert.deepEqual([r.real_date,r.breakeven_date,r.real_base,r.breakeven_base],
    [sessions.at(-2),sessions.at(-2),sessions.at(-65),sessions.at(-65)])
})
test('Strict ties and negative yields use decimal arithmetic',()=>{
  for (const [name,x] of [['DFII10',2.15],['T10YIE',1.90]]) {
    const f=fixture();f.rows.at(-2)[name].value=x
    assert.equal(rates(f).tightening.state,'Clear')
  }
  const f=fixture();f.rows.at(-65).DFII10.value='-0.28';f.rows.at(-2).DFII10.value='-0.12'
  assert.equal(rates(f).tightening.state,'Tightening')
})
test('Never fill a missing, invalid, unverified or wrongly dated leg',()=>{
  for(const bad of [{value:null},{value:NaN},{value:Infinity},{value:''},{accepted:false},
                     {series:'DFF'},{day:sessions.at(-3)},{vintage:''}]){
    const f=fixture();Object.assign(f.rows.at(-2).DFII10,bad)
    assert.equal(rates(f).tightening.state,'Unavailable')
    assert.equal(rates(f).curve_bps,0)
  }
})
test('One explicit joint holiday permits one synchronized step at either endpoint',()=>{
  const f=fixture();holiday(f.rows.at(-2));holiday(f.rows.at(-65))
  const r=rates(f).tightening
  assert.equal(r.real_date,sessions.at(-3));assert.equal(r.breakeven_date,r.real_date)
  assert.equal(r.real_base,sessions.at(-66));assert.equal(r.breakeven_base,r.real_base)
  holiday(f.rows.at(-3));assert.equal(rates(f).tightening.state,'Unavailable')
})
test('Partial or contradictory holiday evidence is unavailable',()=>{
  for(const marker of [['DFII10'],['DFII10','T10YIE']]) {
    const f=fixture();f.rows.at(-2).noPublication=marker
    delete f.rows.at(-2).DFII10
    assert.equal(rates(f).tightening.state,'Unavailable')
  }
})
test('Cutoff is inclusive. Late receipts and out-of-order publication are rejected',()=>{
  for(const bad of [{receivedAt:t+'T21:00:00.001Z'},{publishedAt:t+'T21:01:00Z'},
                     {receivedAt:null},{receivedAt:t+'T24:00:00Z'}]) {
    const f=fixture();Object.assign(f.rows.at(-65).T10YIE,bad)
    Object.assign(f.rows.at(-3).DFF,bad)
    assert.equal(rates(f).tightening.state,'Unavailable');assert.equal(rates(f).curve_bps,null)
  }
})
test('Five distinct matched pairs through t minus two, flat qualifies',()=>{
  const f=fixture();f.rows.at(-1).DGS10.value=200;f.rows.at(-2).DFF.value=-200
  const r=rates(f)
  assert.equal(r.curve_bps,0);assert.equal(r.curve.state,'Flat or inverted')
  assert.deepEqual(r.curve.days,sessions.slice(-7,-2));assert.equal(r.curve.asOf,sessions.at(-3))
  f.rows.at(-3).DGS10.value=4.00000001
  assert.equal(rates(f).curve.state,"Positive")
})
test('The previous spread flip cannot occur when t minus one vanishes',()=>{
  const f=fixture()
  for(const r of f.rows) r.DGS10.value=4.01
  f.rows.at(-3).DGS10.value=3.97
  assert.equal(rates(f).curve_bps,0.2)
  delete f.rows.at(-2).DGS10
  assert.equal(rates(f).curve_bps,0.2)
  delete f.rows.at(-4).DGS10
  assert.equal(rates(f).curve_bps,null)
})
test('Skip a declared nonpublication date without repeating a prior pair',()=>{
  const f=fixture();treasuryClosed(f.rows.at(-4));f.rows.at(-8).DFF.value=4.02
  const r=rates(f).curve
  assert.equal(r.bps,-0.4);assert.equal(new Set(r.days).size,5)
  assert(!r.days.includes(sessions.at(-4)))
})
test('Newest pair can be seven calendar days old, no older',()=>{
  const f=fixture()
  for(let k=3;k<=7;k++) treasuryClosed(f.rows.at(-k))
  assert.equal(rates(f).curve_bps,0)
  treasuryClosed(f.rows.at(-8));assert.equal(rates(f).curve_bps,null)
})
test('Unknown is distinct from zero. No duplicate, partial or out-of-order input',()=>{
  const f=fixture();f.rows.push(f.rows.at(-3));assert.equal(rates(f).curve_bps,null)
  const g=fixture();g.rows.at(-3).DFF.value=null;assert.equal(rates(g).curve_bps,null)
  const h=fixture();h.sessions=sessions.slice(-10)
  assert.equal(rates(h).tightening.state,'Unavailable');assert.equal(rates(h).curve_bps,0)
  assert.equal(rates({...fixture(),sessions:[...sessions].reverse()}).curve_bps,null)
})
