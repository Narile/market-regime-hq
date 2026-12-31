// Offline only. No keys, network, persistence, access to settlement or promotion.
import {api,sessions} from '../tests/helpers.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const daily=sessions.map(x=>x[0]);
const core=['SPY','HYG','LQD'],sectors='XLB XLE XLF XLI XLK XLP XLU XLV XLY'.split(' '),indices=['^VIX','^MOVE','^TNX'];
const symbols=[...core,...sectors,...indices];
const pos=x=>Number.isFinite(x)&&x>0;
export function auditSources({contracts,through,days=20,synthetic=false}){
 assert(contracts.length>=3&&Number.isInteger(days)&&days>=20);
 for(const field of ['provider','upstream','adjuster']){
   assert(contracts.every(c=>typeof c[field]==='string'&&c[field].trim()));
   assert.equal(new Set(contracts.map(c=>c[field].trim().toLowerCase())).size,contracts.length,'Shared vendor or adjustment path');
 }
 const stop=daily.indexOf(through),dates=daily.slice(stop-days+1,stop+1);
 assert(stop>=days+323&&dates.some(d=>daily[daily.indexOf(d)+1]?.slice(0,7)!==d.slice(0,7)),'Need month-end');
 const issues=[],history=[],actions=new Set(),complete=[];
 for(const c of contracts){
  assert(synthetic||['public_display','derived_use','archival','independence'].every(k=>c.rights?.[k]===true)&&c.contract_reference,'Licensing evidence required');
  c.series=Object.fromEntries(symbols.map(symbol=>{
   const map=new Map();map.source=c.provider;
   for(const r of c.history[symbol]||[]){
    assert(daily.includes(r.day)&&pos(r.close)&&pos(r.adj)&&r.bar_at?.slice(0,10)===r.day&&r.revision&&
      Date.parse(r.received)>=Date.parse(r.available)&&Date.parse(r.available)>=Date.parse(r.bar_at)&&
      Number.isFinite(r.dividend)&&r.dividend>=0&&pos(r.split),'Quote convention or lineage');
    const cutoff=(sessions[daily.indexOf(r.day)][2]+(sessions[daily.indexOf(r.day)][2]-sessions[daily.indexOf(r.day)][1]===12600?27000:16200))*1000;
    if(Date.parse(r.received)>=cutoff||map.has(r.day)){
      issues.push({day:r.day,symbol,provider:c.provider,reason:map.has(r.day)?'revision':'late',detected_at:r.received});continue;
    }
    map.set(r.day,r);
   }
   return [symbol,map];
  }));
 }
 for(const day of dates){
  const j=daily.indexOf(day),results=[];
  for(const {provider,series} of contracts){
    const note=(symbol,reason)=>issues.push({day,provider,symbol,reason,detected_at:series[symbol].get(day)?.received??null});
    let absent=false;
    for(const symbol of symbols){
      const a=series[symbol],r=a.get(day);
      const n=indices.includes(symbol)?1:symbol==='SPY'?325:sectors.includes(symbol)?50:64;
      if(!daily.slice(j-n+1,j+1).every(d=>a.has(d))){absent=true;note(symbol,'history gap');continue;}
      if(r.dividend||r.split!==1){
        const p=a.get(daily[j-1]);
        const ratio=r.adj/r.close/(p.adj/p.close);
        if(!p||Math.min(Math.abs(p.close*(1-r.split/ratio)-r.dividend),Math.abs(r.close*(ratio-r.split)-r.dividend))>.0006)note(symbol,'action mismatch');
        actions.add(day+symbol);
      }
      if(!r)continue;
      const ref=contracts[0].series[symbol].get(day);
      if(!ref)continue;
      const limit=core.includes(symbol)?10:sectors.includes(symbol)?25:0;
      const gap=10000*Math.abs(ref.adj/r.adj-1);
      if(gap>limit+1e-9||r.dividend!==ref.dividend||r.split!==ref.split||Math.abs(ref.close/r.close-1)*10000>limit+1e-9)note(symbol,'price or adjustment conflict');
    }
    if(absent)continue;
    const [spy,hyg,lqd]=core.map(k=>api.observedPrint(k,series[k],day,series[k].get(day).received));
    const trend=100*(spy.spy/spy.sma-1),spread=hyg.return_pct-.42*lqd.return_pct;
    const breadth=api.sectorResult(day,series);
    assert.equal(breadth.sectors.length,9);
    const row={day,provider,sma:spy.sma,count:spy.epPassCount,trend,spread,hyg:hyg.return_pct,lqd:lqd.return_pct,breadth:breadth.count,
      near_tie:Math.abs(trend)<=.15||Math.abs(spread)<=.15,base:50*((trend>=0)+(spread>0)),comparison:50*((spy.epPassCount>=26)+(spread>0))};
    const ref=results[0];
    if(ref&&(row.base!==ref.base||row.comparison!==ref.comparison||row.breadth!==ref.breadth||Math.sign(row.spread)!==Math.sign(ref.spread)||
      Math.sign(row.trend)!==Math.sign(ref.trend)||Math.abs(row.trend-ref.trend)>.15||Math.abs(row.spread-ref.spread)>.15))note('SPY','decision or boundary difference');
    history.push(row);results.push(row);
  }
  if(results.length===contracts.length)complete.push(day);
 }
 return {contract:'hq-shadow-1',allocation_authority_pct:0,can_activate:false,synthetic,complete:complete.length,days,
   comparable:issues.length===0&&actions.size>0&&complete.length===days,distribution_or_split:actions.size,issues,history};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
 console.log(JSON.stringify(auditSources(JSON.parse(readFileSync(process.argv[2],'utf8')))));
