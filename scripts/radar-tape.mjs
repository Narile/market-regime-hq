// Offline reconstruction. The released tape contains derived comparisons only.
// Inputs: prior vetted Yahoo daily archive and the FRED CSV observations.
// Never used for live evidence, warnings, target setting or study labels.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {acceptedPrice,prints81,rateTable} from "../worker/split/adapter.mjs";
import {rates} from "../worker/split/rates.mjs";
import {spyEpisode} from "../worker/split/episode.mjs";
import {sectorReading} from "../worker/split/dispersion.mjs";
import assert from "node:assert/strict";
const [raw,fred]=process.argv.slice(2), hashes={};
function read(p) {
  const text=fs.readFileSync(p,"utf8");
  hashes[p.split("/").pop()]=createHash("sha256").update(text).digest("hex");
  return text;
}
const data=JSON.parse(read('seed/history_daily_v465.json'));
const calendar=JSON.parse(read('seed/time-machine.json')).dates;
const dates=calendar.filter(d=>d<=data.days.at(-1)&&d>="2003-01-02");
const config=JSON.parse(read('seed/thresholds.json'));
const series=config.indicator_3b_state_machine.condition_1.tickers.map(name=>{
  const bar=JSON.parse(read(raw+'/'+name+'.json')).chart.result[0];
  assert.equal(bar.meta.symbol,name);
  const out=new Map(bar.timestamp.map((t,i)=>[new Date(t*1000).toISOString().slice(0,10),bar.indicators.adjclose[0].adjclose[i]]));
  assert.equal(out.size,bar.timestamp.length);
  return out;
});
const cutoff="2026-12-30T11:45:08.000Z";
const input=['DFII10','T10YIE','DGS10','DFF'].map(name=>[name,new Map(prints81(name,read(fred+'/'+name),cutoff,'replay',dates[0],dates.at(-1)).map(r=>[r.day,r]))]);
const days=dates.map((day,i)=>{
  const returns=series.map(x=>x.get(day)>0&&x.get(dates[i-1])>0?x.get(day)/x.get(dates[i-1])-1:null);
  const mean=returns.reduce((a,b)=>a+b,0)/9;
  const value=returns.every(Number.isFinite)?Math.sqrt(returns.reduce((a,b)=>a+(b-mean)**2,0)/8):null;
  return {day,value,accepted:value!=null};
});
const intel=JSON.parse(read('seed/intelligence-65.json')).rows;
const prices=[],payload=[],events={},vols=[],previews=[];
const first=dates.indexOf(data.days[0]);
const rank=(x,a)=>!Number.isFinite(x)||!a.length?null:+(100*a.filter(v=>v<=x).length/a.length).toFixed(4);
let anchor=0,spent=false;
for(let i=0;i<data.days.length;i++){
  const day=data.days[i],t=first+i;
  assert.equal(dates[t],day);
  const c=dates.slice(t-65,t+1);
  const rawRates=Object.fromEntries(input.map(([name,m])=>[name,Array.from({length:100},(_,j)=>m.get(new Date(Date.parse(day)-j*86400000).toISOString().slice(0,10))).filter(Boolean)]));
  const table=rateTable(c,rawRates);
  const {tightening:a,curve:b}=rates({sessions:c,cutoff,rows:table});
  previews.push(rates({sessions:[...c, new Date(Date.parse(day)+86400000).toISOString().slice(0,10)],cutoff,rows:table}).curve_bps);
  const r=days.slice(t-272,t+1),d=sectorReading(dates.slice(t-272,t+1),r);
  const m=d.bit==null?[]:Array.from({length:252},(_,j)=>r.slice(j,j+21).reduce((sum,h)=>sum+h.value,0)/21);
  const u=+acceptedPrice(data.spy[i]);
  prices.push({day,symbol:'SPY',basis:'raw',accepted:true,close:acceptedPrice(data.spy[i]),jHigh:payload.at(-1)?.[1]??null,kFlatOrInverted:b.bps!=null?b.bps<=0:null});
  if(i>=251&&u>=Math.max(...prices.slice(-252).map(x=>+x.close))){anchor=u;spent=false;}
  if(anchor&&!spent&&u<=anchor*.901){
    const ev=spyEpisode({sessions:data.days.slice(0,i+1),rows:prices,asOf:day});
    if(ev.spentOn===day){
      events[day]={...ev,curve_bps:b.bps??null,curve_dates:b.days||[],curve_as_of:b.asOf??null};
      spent=true;
    }
  }
  const rv=intel[i].inputs.rv20;
  payload.push([rank(d.mean21,m),d.bit==null?null:!!d.bit,a.real_bps??null,a.breakeven_bps??null,b.bps??null,
    vols.length?rank(rv,vols):null,d.mean21==null?null:+d.mean21.toFixed(9),d.p90==null?null:+d.p90.toFixed(9),
    a.real_date?c.indexOf(a.real_date)-65:null,a.real_base?c.indexOf(a.real_base)-65:null]);
  if(Number.isFinite(rv))vols.push(rv);
}
console.log('events',Object.entries(events).map(([d,e])=>[d,e.result,e.curve_bps]));
console.log(payload[data.days.indexOf('2020-02-26')],events['2020-02-27'],events['2026-11-20']);
fs.writeFileSync('seed/threshold-history.json',JSON.stringify({hashes,through:data.days.at(-1),first:data.days[0],payload,events,previews})+'\n');
