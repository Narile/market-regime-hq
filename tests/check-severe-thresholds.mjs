// Run from a disposable candidate root with Node 24, using only local assets.
// Pass a successor seed-module path as argv[2] if it retains the severeAsset() contract.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const {severeAsset}=await import(pathToFileURL(resolve(process.argv[2] || 'scripts/severe-seed.mjs')))
const {code,asset}=severeAsset()
const sessions=JSON.parse(readFileSync('seed/sessions.json','utf8'))
const dates=sessions.map(s=>s[0]), indexByDay=new Map(dates.map((d,i)=>[d,i]))
const start=indexByDay.get(asset.protocol.first),band=asset.columns.indexOf('band')
assert.ok(Number.isInteger(start) && dates[start+127] && band>=0,'Required study calendar or depth-band feature missing')
const isME=d=>dates[indexByDay.get(d)+1].slice(0,7)!==d.slice(0,7)
const m=Function('sessions','dates','indexByDay','isME',code+';return {point,vector,track,label}')(sessions,dates,indexByDay,isME)
const state={bits:[1,1,0,0,0,0,0],sectors:2,ratio:1,trend:-2,credit:-1,attention:2,move:1}
const holding={pct:100,day:'2026-11-30'}
const tests=[]
for(const [q,high] of [[5,51280],[10,51230],[15,51280],[20,64010]]){
  // The oracle works in integer cents, independent of floating percentage calculations.
  const boundary=high*(100-q)/100
  assert.ok(Number.isSafeInteger(boundary))
  for(const offset of [-1,0,1]){
    const low=boundary+offset, h=q===20?126:63
    const crossed=t=>low*100<=high*(100-t)
    const errors=[]
    function expect(field,actual,wanted){
      if(actual!==wanted)errors.push(field+' expected '+String(wanted)+' got '+String(actual))
    }
    // Peak, candidate low, then a partial rebound. No new peak or deeper low.
    const tape=Array.from({length:251},()=>({spy:80,adjusted:80})),path=[]
    for(let i=0;i<=h+1;i++){
      const price=(i===0?high:i===1?low:low+10)/100
      const p=m.point(dates[start+i],price,1,path.at(-1),tape)
      path.push(p);tape.push(p);tape.shift()
    }
    const a=path[1].anchors.raw
    const f=m.vector(state,a,{runs:[3,1]},{trend:3,credit:.5},holding)
    const tracking=m.track(path[1].day,path[1],f,state,holding,null,true)
    for(const t of [5,10,15,20])expect('first'+t,a.first[t]??null,crossed(t)?path[1].day:null)
    expect('depthBand',f.x[band],[5,10,15,20].filter(crossed).length)
    expect('eligibleBefore10',tracking.eligible,!crossed(10))
    expect('priceNotice',tracking.warning.price.active,Number(crossed(5)))
    const label=m.label(path.slice(0,h+1),h)
    const after=m.label(path.slice(1),h)
    const hit=crossed(h===126?20:15)
    expect('firstLossLabel',label.y,Number(hit))
    expect('event',label.answers.raw.state,hit?'FIRST_BREACH':'NO_BREACH')
    expect('subsequentOrigin',after.answers.raw.state,hit?'ALREADY_BREACHED':'NO_BREACH')
    tests.push({threshold:q,offsetCents:offset,high:high/100,low:low/100,errors})
  }
}
const failed=tests.filter(t=>t.errors.length>0)
for(const t of tests) console.log(JSON.stringify(t))
console.log('Threshold gate',tests.length-failed.length,'passed,',failed.length,'failed')
if(failed.length)process.exitCode=1
