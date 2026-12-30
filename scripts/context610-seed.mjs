// Rebuild the warm-up from saved, dated Yahoo 2y adjusted bars and FRED
// graph CSVs. No rule states or future prices are included in the seed.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const raw=path=>fs.readFileSync(path,'utf8');
const [dir,day]=process.argv.slice(2);
const calendar=JSON.parse(raw('seed/sessions.json')).map(x=>x[0]).filter(x=>x<=day);
assert.equal(calendar.at(-1),day);
const hashes={},read=s=>{
  const bytes=raw(dir+'/'+s);
  hashes[s]=createHash('sha256').update(bytes).digest('hex');
  return bytes;
};
const sample=Function('positive',raw('worker/context610.js')+';return dispersionDay610')(x=>Number.isFinite(x)&&x>0);
const fred={};
for(const key of ['DFII10','T10YIE','DGS10','DFF']){
  const [header,...rows]=read(key).trim().split(/\r?\n/);
  assert.equal(header,'observation_date,'+key);
  fred[key]=rows.map(x=>x.split(',')).filter(([d,n])=>d>=calendar.at(-68)&&d<day&&n&&Number.isFinite(+n)).map(([d,n])=>[d,+n]);
}
function quotes(s) {
  const b=JSON.parse(read(s)).chart.result[0];
  assert.equal(b.meta.symbol,s);
  return new Map(b.timestamp.map((t,i)=>[new Date(t*1000).toISOString().slice(0,10),b.indicators.adjclose[0].adjclose[i]]));
}
const gold=quotes('GLD'), gld=calendar.slice(-126).map(d=>[d,gold.get(d)]);
assert(gld.every(([,n])=>n>0));
const sectors='XLB XLE XLF XLI XLK XLP XLU XLV XLY'.split(' ').map(quotes);
const daily=calendar.slice(-273,-1).map((d,i)=>{
 const x=sample(sectors.map(q=>[q.get(calendar.at(i-274)),q.get(d)]));
 assert(Number.isFinite(x));return [d,x];
});
console.log(JSON.stringify({day,hashes,fred,gld,daily}));
