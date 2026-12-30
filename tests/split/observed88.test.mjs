import test from 'node:test'
import assert from 'node:assert/strict'
import {api,sessions} from '../helpers.mjs'
const day='2026-12-30',ix=sessions.findIndex(r=>r[0]===day)
const history=new Map(sessions.slice(ix-128,ix+1).map(([d])=>[d,100]))
const csv=k=>'DATE,'+k+'\n'+[ix-127,ix-1,ix].map((i,j)=>sessions[i][0]+','+(j===0?0:j===1?-0.5:12)).join('\n')
const provider={yahoo:async()=>history,check:async()=>100,asset:async()=>history,term:async()=>csv('THREEFYTP10'),real:async()=>csv('DFII10')}
const load=async options=>(await api.intelligenceFeeds({},day,{...provider,...options})).macroInput
test('HQ-22 matched ETF history and dated rate endpoints retain independent source evidence',async()=>{
  const input=await load()
  for(const [series,x] of Object.entries({...input.providerProvenance,...input.provenance})){
    assert.equal(x.usable,true,series)
    assert.match(x.digest,/^[a-f0-9]{64}$/)
    assert(x.available<=x.received&&x.received<=x.validated)
    if(x.unit==='percent'){
      assert.equal(x.period,sessions[ix-1][0])
      assert.equal(x.baseline,sessions[ix-127][0])
      assert.equal(x.value,-0.5)
      assert.equal(x.baseline_value,0)
    }
  }
  assert.equal(input.providerProvenance.IWM_TIINGO.source,'Tiingo EOD')
  assert.equal(input.providerProvenance.SPY_ADJ.adjustment,'adjusted_close')
  assert.equal(input.providerProvenance.IEF.observations,64)
  assert.equal(input.providerProvenance.IWM.digest,(await load()).providerProvenance.IWM.digest)
})
test('HQ-22 gaps and delayed vendor prints affect only the matching dependencies',async()=>{
  const a=await load({check:async()=>90})
  assert.equal(a.providerProvenance.IWM.usable,false)
  assert.equal(a.providerProvenance.IWM_TIINGO.usable,false)
  assert.equal(a.providerProvenance.IEF.usable,true)
  const partial=new Map(history);partial.delete(sessions[ix-20][0])
  const b=await load({yahoo:async k=>k==='IEF'?partial:history})
  assert.equal(b.providerProvenance.IEF.usable,false)
  assert.equal(b.providerProvenance.IWM.usable,true)
  const c=await load({term:async()=>({cached:true,csv:csv('THREEFYTP10')})})
  assert.equal(c.provenance.THREEFYTP10.usable,false)
  assert.equal(c.provenance.DFII10.usable,true)
})
