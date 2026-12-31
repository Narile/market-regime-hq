import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditSources} from '../scripts/shadow-sources.mjs';
import {sessions} from './helpers.mjs';
test('F14 shadow-only 3-way price lineage, holiday, month end, early close, ex date, outage, late revision',()=>{
 const through='2026-12-31',end=sessions.findIndex(r=>r[0]===through);
 const symbols='SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY ^VIX ^MOVE ^TNX'.split(' ');
 const series=Object.fromEntries(symbols.map(k=>[k,sessions.slice(end-344,end+1).map(([day,,t])=>{
  const at=new Date(t*1000).toISOString(),ex=k==='HYG'&&day>='2026-12-24';
  return {day,bar_at:at,available:at,received:at,close:ex?99:100,adj:k==='HYG'?99:100,revision:'1',split:1,dividend:ex&&day==='2026-12-24'?1:0};
 })]));
 const contracts=['Alpha','Beta','Gamma'].map(provider=>({provider,upstream:provider,adjuster:provider,history:structuredClone(series)}));
 const input={through,contracts,synthetic:true};
 assert.throws(()=>auditSources({...input,synthetic:false}),/Licensing/);
 const a=auditSources(input);assert.equal(a.complete,20);assert.equal(a.comparable,true);assert(!a.can_activate);
 const g=contracts[2];g.history.XLY.pop();g.history.HYG.push({...g.history.HYG.at(-1),revision:'2',received:'2027-01-04T20:00:00Z'});
 g.history.SPY.at(-2).adj=100.6;
 const r=auditSources(input);assert.equal(r.complete,19);assert(!r.comparable);
 for(const reason of ['revision','history gap','price or adjustment conflict'])assert(r.issues.some(x=>x.reason===reason));
 g.upstream='Beta';assert.throws(()=>auditSources(input),/Shared/);
});
