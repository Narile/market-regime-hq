import test from 'node:test'
import assert from 'node:assert/strict'
import {sectorReading} from '../../worker/split/dispersion.mjs'
const cal=Array.from({length:274},(_,i)=>new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10))
const rows=()=>cal.map(day=>({day,accepted:true,value:.001}))
test('same day is allowed in the daily study only',()=>{
 const r=rows();r.at(-1).value=.003
 assert.equal(sectorReading(cal,r).bit,1)
 assert.equal(sectorReading(cal,r,1).bit,0)
 assert.equal(sectorReading(cal,r,1).day,cal.at(-2))
})
test('a clear current day must not conceal a high dispersion crossing',()=>{
 const r=rows();r.at(-22).value=.003
 assert.equal(sectorReading(cal,r).bit,0)
 assert.equal(sectorReading(cal,r,1).bit,1)
})
test('prior study is independent of current input failure',()=>{
 const r=rows();r.at(-1).value=null
 assert.equal(sectorReading(cal,r).bit,null)
 assert.equal(sectorReading(cal,r,1).bit,0)
})
test('no skipping gaps, duplicates or insufficient history',()=>{
 const r=rows()
 assert.equal(sectorReading(cal,r.slice(2)).bit,null)
 assert.equal(sectorReading(cal,[...r,r[4]]).bit,null)
 assert.equal(sectorReading(cal,r.slice(1),1).bit,null)
})
