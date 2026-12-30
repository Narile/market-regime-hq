// Supplementary offline checks. Never include these outputs or retrospective
// inputs in the client or mix them with prospective first observations.
import {rows,preds} from './replay.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const audit=readFileSync(new URL('../../evidence/split/audit-flags.csv',import.meta.url),'utf8').trim().split(/\r?\n/).slice(1);
assert.equal(audit.length,rows.length);
const z=rows.map((r,i)=>{
 const [d,...a]=audit[i].split(',');
 assert.equal(r.date,d);
 const [narrow,union,joint756,danger]=a.map(x=>x===''?null:+x);
 if(r.valid)assert([narrow,union,joint756,danger].every(x=>x===1||x===0));
 return {...r,narrow,union,joint756,danger};
});
const regular='trend credit breadth vol rates liquidity hedge'.split(' ');
const panels={regular,substitution:'trend credit narrow union rates liquidity hedge'.split(' '),
 expanded:[...regular,'tight','disp'],withJoint:[...regular,'tight','disp','joint756']};
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
function pr(rows,cols){
 const n=rows.length,p=cols.length;
 const arrays=cols.map(k=>rows.map(r=>r[k]));
 const m=arrays.map(mean);
 if(m.some(v=>v===0||v===1))return null;
 let s=p;
 for(let i=0;i<p;i++)for(let j=0;j<i;j++){
   let ab=0;
   for(let t=0;t<n;t++)ab+=arrays[i][t]*arrays[j][t];
   s+=2*(ab/n-m[i]*m[j])**2/(m[i]*(1-m[i])*m[j]*(1-m[j]));
 }
 return p*p/s;
}
const windows=[];
for(let i=755;i<z.length;i++){
 const v=z.slice(i-755,i+1).filter(r=>r.valid);
 if(v.length>=719)windows.push({date:z[i].date,n:v.length,...Object.fromEntries(Object.entries(panels).map(([k,c])=>[k,pr(v,c)]))});
}
console.log('Last complete window',windows.at(-1));
for(const k of Object.keys(panels)){
 const v=windows.map(x=>x[k]).filter(Number.isFinite).sort((a,b)=>a-b);
 console.log(k,'eligible',v.length,'median',((v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2).toFixed(4),'at least six',v.filter(x=>x>=6).length);
}
const latest=z.slice(-756).filter(r=>r.valid);
console.log('Joint vs T11',latest.filter(r=>r.joint756===r.danger).length,'same states out of',latest.length, 'both on',latest.filter(r=>r.joint756&&r.danger).length);
assert(Math.abs(windows.at(-1).regular-4.541508)<1e-5);
const loss=(s,k)=>mean(s.map(r=>(r[k]-r.y)**2));
const improve=(s,k,ref='base')=>100*(1-loss(s,k)/loss(s,ref));
const splits=preds.filter(r=>r.split);
console.log('First and last origin',preds[0].date,preds.at(-1).date);
for(const [name,ss] of [['both pass',preds.filter(r=>!r.trend&&!r.credit)],['split',splits],['both fail',preds.filter(r=>r.trend&&r.credit)]]){
 console.log(name,ss.length,'dates, pair gain %',improve(ss,'pair').toFixed(3),'mean pair',mean(ss.map(r=>r.pair)).toFixed(4),'observed',mean(ss.map(r=>r.y)).toFixed(4));
}
console.log('Conditional gain % vs sector switch',improve(preds,'conditional','sectorSwitch').toFixed(3),'vs frequency',improve(preds,'conditional','frequency').toFixed(3));
const clusters=[];
preds.forEach((r,i)=>{
 if(!r.y)return;
 if(!clusters.length||i-clusters.at(-1).last>63)clusters.push({start:i,last:i,pos:0,splitPos:0});
 const c=clusters.at(-1);c.last=i;c.pos++;c.splitPos+=+r.split;
});
console.log('Grouped by gaps of more than 63 matched forecasts. Sensitivity excludes the whole span from scoring only.');
for(const c of clusters){
 const sample=preds.filter((r,i)=>i<c.start||i>c.last);
 console.log(preds[c.start].date,preds[c.last].date,'positive',c.pos,'split positives',c.splitPos,'remaining gain %',improve(sample,'conditional').toFixed(2));
}
assert.equal(clusters.length,5);
