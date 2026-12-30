// Node 24. Replays the audited binary panel. No site, vendor or network access.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fitQuarter,scoreShadow,quarter} from '../../worker/split/forecast.mjs';
const raw=fs.readFileSync(new URL('../../evidence/split/seed.csv',import.meta.url),'utf8').replaceAll('\r\n','\n');
assert.equal(createHash('sha256').update(raw).digest('hex'),'a527b448a1c5d67aa6cd92ca723b7d2f6a7504624548f671a1d4a657845118c0');
const [hdr,...body]=raw.trimEnd().split('\n').map(s=>s.split(','));
export const rows=body.map(a=>{
  const r=Object.fromEntries(hdr.map((k,i)=>[k,['date','due'].includes(k)?a[i]:a[i]===''?null:+a[i]]));
  return {...r,known:r.due};
});
assert.equal(rows.length,2761);
rows.forEach((r,i)=>{
  assert.equal(r.due,rows[i+63]?.date||'');
  if(i)assert(r.date>rows[i-1].date);
});
export const preds=[];
let fit;
for(const r of rows){
  if(r.date<'2020-01-01')continue;
  if(fit?.quarter!==quarter(r.date))fit=fitQuarter(rows,r.date);
  if(!r.valid||r.y63===null)continue;
  const time=r.date+'T23:59:00Z'; // historical eligibility fixture only
  const o=scoreShadow(fit,{...r,verified:true,receiptDay:r.date,asOfDay:r.date,availableAt:time,cutoff:time});
  assert.equal(o.status,'eligible');
  preds.push({...o,frequency:fit.frequency,trend:r.trend,credit:r.credit,y:r.y63,sectorSwitch:o.split?o.sector:o.base,rateSwitch:o.split?o.rate:o.base});
}
function summarize(name,subset){
  const loss=k=>subset.reduce((s,r)=>s+(r[k]-r.y)**2,0)/subset.length;
  const score=loss('base'),gain=k=>100*(1-loss(k)/score);
  console.log(name,subset.length,'Base',score.toFixed(7),'Pair',loss('pair').toFixed(7),'Conditional',loss('conditional').toFixed(7));
  console.log('Error reduction %',Object.fromEntries(['pair','conditional','sectorSwitch','rateSwitch'].map(k=>[k,+gain(k).toFixed(5)])));
  return gain('conditional');
}
assert.equal(preds.length,1681);
assert.equal(preds.filter(r=>r.split).length,234);
assert(Math.abs(summarize('All',preds)-4.8237293)<.001);
assert(Math.abs(summarize('Split',preds.filter(r=>r.split))-21.2428844)<.001);
const jan=fitQuarter(rows,'2027-01-04');
assert.equal(jan.n,2597);
if(process.argv.includes('--emit'))console.log(JSON.stringify(jan,null,2));
else {
 const saved=JSON.parse(fs.readFileSync(new URL('../../evidence/split/initial-2027Q1.json',import.meta.url)));
 assert.equal(saved.quarter,jan.quarter);assert.equal(saved.n,jan.n);assert.equal(saved.positives,jan.positives);
 for(const [key,m] of Object.entries(jan.models)){
   const v=saved.models[key];assert(Math.abs(m.intercept-v.intercept)<1e-7);
   m.beta.forEach((value,i)=>assert(Math.abs(value-v.beta[i])<1e-7));
 }
}
console.log('PASS — 63-session historical replay and initial fit');
