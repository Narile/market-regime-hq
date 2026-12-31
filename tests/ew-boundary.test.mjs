import {test} from 'node:test';
import assert from 'node:assert/strict';
import {anchorEW,cohortEW,horizonsEW} from '../worker/ew/models.mjs';
const day=i=>'d'+String(i).padStart(4,'0');
const candle=(i,px)=>[day(i),px,18];
const sample=(high,close)=>[...Array.from({length:251},(_,i)=>candle(i,high*.7)),candle(251,high),candle(252,close)];
const obs=[{day:day(252),inputs:{core_trend:1,core_credit:1,trend_diff:2,credit_spread:.2}}];
for (const [q,expected] of [[5,true],[10,false]]) {
 test('EW exact '+q+'% boundary on $512.80 and adjacent quotes',()=>{
  const high=51280,boundary=high*(100-q)/100;
  for(const cents of [boundary,boundary-1,boundary+1]){
   const bars=sample(high/100,cents/100);
   const prior=anchorEW(bars.slice(0,-1));
   const ok=cents*100<=high*95&&cents*100>high*90;
   if(cents===boundary)assert.equal(ok,expected);
   assert.equal(anchorEW(bars.slice(-252),prior).trigger,ok,'daily carry at '+cents);
   assert.equal(anchorEW(bars).trigger,ok,'batch at '+cents);
   assert.equal(cohortEW(bars,obs,[1]).length,Number(ok),'training at '+cents);
  }
 });
}
test('EW exact comparisons keep prices finer than a cent',()=>{
 for(const q of [5,10]){
  const hi=512812345678900n;
  for(const offset of [-1n,0n,1n]){
   const lo=hi*BigInt(100-q)/100n+offset;
   const bars=sample(Number(hi)/1e12,Number(lo)/1e12);
   const eligible=lo*100n<=hi*95n&&lo*100n>hi*90n;
   assert.equal(anchorEW(bars.slice(-252),anchorEW(bars.slice(0,-1))).trigger,eligible);
   assert.equal(cohortEW(bars,obs,[1]).length,Number(eligible));
  }
 }
});
test('EW matched target labels at and either side of each boundary',()=>{
 for(const hi of [512800,512300,543200,643600,542100,519900]){
  for(const [j,[q]] of horizonsEW.entries()){
   for(const offset of [0,-1,1]){
    const x=hi*(100-q)/100+offset;
    const bars=sample(hi/1000,hi*.94/1000);
    bars.push(candle(253,x/1000));
    for(let i=254;i<=504;i++)bars.push(candle(i,hi/1000));
    assert.equal(cohortEW(bars,obs,[1])[0].y[j],Number(x*100<=hi*(100-q)),[hi,q,x].join('/'));
   }
  }
 }
});
