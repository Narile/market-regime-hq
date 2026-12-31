// Offline, deterministic evidence import. No network access or writes to any market table.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const [root,baseline]=process.argv.slice(2), read=p=>JSON.parse(fs.readFileSync(p)),day='2026-12-30';
const dates=read('seed/sessions.json').map(r=>r[0]).filter(d=>d<=day).slice(-127);
const snapshot=read(baseline+'/_api_snapshot.body'),ledger=read(baseline+'/_api_ledger_verify.body');
const {row_id:revision,row_sha256:seal,reading_date_et}=ledger.latest;
assert.ok(ledger.verified&&day===reading_date_et&&snapshot.day===day&&snapshot.vintage.core.status==='matched');
const sectors='XLB XLE XLF XLI XLK XLP XLU XLV XLY'.split(' ');
const prices={},sources={},adjusted={},filters={};
const get=p=>{const b=fs.readFileSync(root+'/'+p+'.json');return [JSON.parse(b),createHash('sha256').update(b).digest('hex'),fs.statSync(root+'/'+p+'.json').mtime.toISOString()]};
for(const symbol of ['SPY','HYG','LQD',...sectors,'UUP','IWM']){
 const [data,yHash,yAt]=get(symbol),[rows,tHash,tAt]=get('tiingo-'+symbol);
 const q=data.chart.result[0];
 assert.equal(q.meta.symbol,symbol);
 const y=new Map(q.timestamp.map((v,i)=>[new Date(v*1000).toISOString().slice(0,10),q.indicators.adjclose[0].adjclose[i]]));
 const t=new Map(rows.map(v=>[v.date.slice(0,10),v.adjClose]));
 assert.equal(y.size,q.timestamp.length);assert.equal(t.size,rows.length);
 const pair=[y,t].map(m=>dates.map(d=>m.get(d)));
 assert.ok(pair.flat().every(n=>Number.isFinite(n)&&n>0),symbol);
 assert.equal(rows.at(-1).date.slice(0,10),day);
 assert.ok(!rows.at(-1).divCash&&rows.at(-1).splitFactor===1);
 const datesAt=[yAt,tAt];assert.ok(datesAt.every(x=>x>day+'T21:00:00Z'));
 sources[symbol]={yHash,tHash,yAt,tAt};
 prices[symbol]=pair.map(a=>a.at(-1));
 const delta=Math.abs(10000*(prices[symbol][0]/prices[symbol][1]-1));
 console.log(symbol,delta.toFixed(4));assert.ok(delta<=(['SPY','HYG','LQD'].includes(symbol)?5:25));
 if(sectors.includes(symbol))adjusted[symbol]=pair[0].slice(-50);
 if(['XLI','XLU','UUP'].includes(symbol))filters[symbol]=pair;
}
const at=Object.values(sources).flatMap(r=>[r.yAt,r.tAt]).sort().at(-1);
const result={day,revision,seal,at,digest:snapshot.vintage.core.digest,prices,sources,filters,dates,
 sector:{day,dates:dates.slice(-50),source:"Yahoo Finance",adjusted}};
fs.writeFileSync('seed/review711.json',JSON.stringify(result)+'\n');
