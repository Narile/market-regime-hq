import {attentionLines,attentionLevel} from '../app/crossing-state.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {api,ts,setup,sessions} from './helpers.mjs';
import {stage} from './settled-fixture.mjs';
import {threshold82,watch82} from '../app/threshold-math.mjs';
const day='2026-12-30',prev='2026-12-29',first=ts(day+'T22:45:00Z'),late=ts('2026-12-31T01:15:11Z');
const fields=api.observations91.fields;
function feeds(t,caseOf){
 const ctx=setup(),original=globalThis.fetch,calls={};
 ctx.env.TIINGO_API_KEY='local-only';
 t.after(()=>{ctx.db.close();globalThis.fetch=original;});
 globalThis.fetch=async url=>{
   const u=new URL(url),tiingo=u.hostname==='api.tiingo.com',symbol=u.pathname.split('/').at(tiingo?3:-1);
   const id=(tiingo?'T':'Y')+symbol,n=calls[id]=(calls[id]||0)+1,kind=caseOf(id,n);
   if(kind==='limit')return new Response('local-only',{status:429,headers:{'retry-after':'75'}});
   if(tiingo)return Response.json([prev,day].map(date=>({date,close:100,adjClose:100,divCash:0})));
   const empty=kind==='absent',blank=kind==='blank';
   return Response.json({chart:{result:[{meta:{symbol,currency:'USD'},timestamp:empty?[ts(prev)]:[ts(prev),ts(day)],indicators:{
     quote:[{close:empty?[100]:[100,blank||kind==='partial'?null:100]}],
     adjclose:[{adjclose:empty?[100]:[kind==='revision'?98:100,blank?null:100]}]}}]}});
 };
 return {...ctx,calls,logs:()=>ctx.db.prepare('select detail from hq_leg_attempts').all().map(r=>JSON.parse(r.detail))};
}
test('F05 previous only, blank, partial, revised pair and exhausted attempts stay separate',async t=>{
 const c=feeds(t,(k,n)=>k==='YSPY'&&n===1||k==='YXLE'?'absent':k==='YHYG'&&n===1?'partial':k==='YLQD'?n===1?'blank':'revision':'ok');
 const q=await c.runComparison(first);
 assert.deepEqual(q.missing,['HYG','LQD','XLE']);assert.equal(c.calls.YSPY,2);assert.equal(c.calls.YXLE,3);
 for(const code of ['date_missing','partial','blank','conflicting_quote'])assert(c.logs().some(x=>x.reason===code),code);
 assert(!JSON.stringify(c.logs()).match(/local-only|https:/));
 assert.throws(()=>c.db.exec('DELETE FROM hq_leg_attempts'),/immutable/);
});
test('F06 quota cooldown survives concurrent visits without acquiring new reservations',async t=>{
 const c=feeds(t,k=>k==='TSPY'?'limit':'ok');
 const q=await c.runComparison(first);assert.equal(q.state,'single');
 const n=JSON.stringify(c.calls);
 assert.equal(await api.dailyFeeds.capture(c.env,first+1),false);
 await Promise.all(Array.from({length:12},()=>c.send('/api/eod-cross-check',null,{},first)));
 assert.equal(n,JSON.stringify(c.calls));assert.equal(c.logs().find(x=>x.http===429).retry_after_seconds,75);
 assert(Object.keys(c.calls).filter(x=>x[0]==='T').length<=3);
});
test('F07 only the approved same-session pair can be archived, with original timestamp',async t=>{
 const c=feeds(t,(k,n)=>k.startsWith('Y')&&n>1?'blank':'ok');
 const a=await c.runComparison(first),b=await c.runComparison(late);
 assert.equal(a.state,'verified');assert.equal(b.state,'verified');
 assert.equal(c.logs().filter(r=>r.proof==='archive'&&r.original_time===a.checked_at).length,12);
});
test('F07 F08 zero of twelve persists beside supplemental recovery. No slot replay or ledger edit',async t=>{
 let repaired=false;
 const c=feeds(t,k=>!repaired&&k.startsWith('Y')?'absent':'ok');
 const original=await c.runComparison(late);assert.equal(original.missing.length,12);assert(!original.yahoo_reuse);
 const rows=()=>c.db.prepare('SELECT * FROM eod_checks').all(),copy=rows();
 c.db.prepare('INSERT INTO receipts465(job_name,run_at_et,market_date,status,symbols_verified) VALUES(?,?,?,?,?)').run('correction_verification',day+' 20:15:11.000 ET',day,'review',0);
 repaired=true;const before=JSON.stringify(c.calls);await c.runComparison(late+120);assert.equal(before,JSON.stringify(c.calls));
 const a=await api.observations91.attempt(c.env.DB,day,late+120);
 assert.equal(a.next,'Escalated');assert.equal(a.matched,0);assert.equal(a.yahoo_missing.length,12);
 await api.observations91.capture(c.env,day,late+120);
 c.db.prepare('INSERT INTO curve633(day,started,payload) VALUES(?,?,?)').run(day,late+160,JSON.stringify({vix_curve_radar:{as_of_live:day,allocation_authority_pct:0,metrics:{vix_ratio:.93}}}));
 await api.observations91.capture(c.env,day,late+180);
 const r=c.db.prepare('SELECT * FROM hq_field_manifest ORDER BY recorded').all();
 assert.equal(r.length,2);assert.notEqual(r[0].revision,r[1].revision);
 assert.equal(JSON.parse(r[0].body).fields.volatilityCurve.value,null);
 const v=JSON.parse(r[1].body).fields.volatilityCurve;assert.equal(v.value,.93);assert(!v.eligibility.study&&!v.eligibility.decision);
 assert.throws(()=>c.db.exec('UPDATE hq_field_manifest SET body=body'),/immutable/);
 assert.deepEqual(rows(),copy);
});
test('F09 active pending and effective policy clocks survive older edition and holiday',async t=>{
 const c=await stage(setup(),'2026-12-31',{HYG:101});t.after(()=>c.db.close());
 await c.settle();
 const db=c.env.DB,when=ts('2027-01-04T21:00:00Z');
 const e={day:prev,id:prev+'.15',q:{checked_at:prev+'T22:50:00Z'},pending:c.day};
 for(const clock of [c.second+60,when-1,when]){
   const b=await api.readBundle(c.env,clock,false);
   await api.gatePresentation(db,b,clock);
   const decisions=structuredClone(b.decisions);
   const view=await api.official704.project(db,b,e,clock);
   assert.equal(view.vintage.official.day,prev);
   assert.deepEqual(view.decisions,decisions);
   const policy=view.decisions.base_me;
   if(clock<when){assert.equal(policy.pending.at,when);assert.equal(policy.decision_date_et,'2026-11-30');}
   else {assert.equal(policy.decision_date_et,c.day);assert(!policy.pending);}
 }
});
test('F10 F16 current rankings never include held observations or obsolete private-credit lines',()=>{
 const cfg=JSON.parse(readFileSync('seed/thresholds.json'));
 const dates=sessions.map(r=>r[0]),index=new Map(dates.map((d,i)=>[d,i]));
 const radar=Function('attentionLines','attentionLevel','radarConfig','threshold82','watch82','document','sim','indexByDay','dates','monthEnds','homeChosen','homeView','pendingEdition704','dailyContext','closeStudies','savedColumn',
  readFileSync('app/thresholds.js','utf8').replace('return {keys,board','return {rows,keys,board')+';return thresholdRadar')(
  attentionLines,attentionLevel,{rows:cfg.threshold_radar_indicators,colors:{}},threshold82,watch82,{addEventListener(){}},false,index,dates,['2026-12-31'],()=>true,{last:()=>null},()=>({day}),{datedOnly:()=>null},{cycle:[]},()=>()=>({n:10,state:'',date:day}));
 const rows=radar.keys.map(key=>({key,current:null,asOf:day,evidence:{eligible:true}}));
 const z=radar.rows({s:{day,blocked:true,settled:true,agree:true,r:{trend_diff:1,credit_bps:1},i:{epPassCount:36}},item:{as_of_et:day},rows},null,false);
 assert(!z.some(x=>x.key==='score'));assert.equal(z.length,32);assert.equal(z.filter(x=>!x.core).length,30);assert(z.every(x=>!x.m));assert.equal(z.find(x=>x.key==='cycle').historical.n,10);
 const q=z.find(x=>x.key==='privateMoney');assert.equal(q.title,'Corporate equity liabilities');assert.doesNotMatch(q.description+q.output,/75|issuance/i);
});
test('F11 remove individual prerequisites, keep valid independent readings and unchanged certified gate',()=>{
 for(const key of ['privateMoney','gold','premium','matrix','small']){
  const ok=()=>({state:'Clear',allocation_authority_pct:0});
  const c={day,as_of:day,allocation_authority_pct:0,changes_the_share:false,joint:ok(),tightening:ok(),rv_rank:77,dispersion:ok(),escalation:{...ok(),prior_dispersion:{disp21:.01}},capital:{privateMoney:ok()}};
  const i={as_of_et:day,evidence_status:'COMPLETE',missing_inputs:[],macro:{tile10:{halted:false,d_tp126:.4}},display_inputs:{gold:1,iwm_spy:1,ief_single_worst_day:1},clusters:{B_credit_breadth:{iwm_status:'ok'}}};
  const m={verified:true,metrics:{through:day},matrix:{missing:[],families:[true,false,true,true,false,true,true],narrow:false}};
  assert(api.official704.complete(day,c,i,m));
  if(key==='gold')i.display_inputs.gold=null;
  if(key==='small')i.clusters.B_credit_breadth.iwm_status='missing';
  if(key==='privateMoney')c.capital.privateMoney.state='Unavailable';
  if(key==='premium')i.macro.tile10.d_tp126=null;
  if(key==='matrix')m.matrix.families[2]=null;
  assert(!api.official704.complete(day,c,i,m));const z=fields(day,c,i,m,day);
  assert.equal((key==='matrix'?z.matrix[2]:z[key]).eligibility.display,false);
  assert.equal(z.percentile.value,77);assert(!z.percentile.eligibility.scoring);
 }
});
test('F13 slower observations show publication vintage, archive, expiry and absence separately',()=>{
 const c={day,allocation_authority_pct:0,changes_the_share:false,capital:{TOTCI:{period:'2026-12-16',released:'2026-12-28',value:2,series:'TOTCI',allocation_authority_pct:0}}};
 const get=()=>fields(day,c,null,null,day).TOTCI;
 assert.equal(get().quality,'latest_release');assert.equal(get().available_at,'2026-12-28');
 c.capital.TOTCI.period='2026-11-01';assert.equal(get().quality,'expired');assert(!get().eligibility.study);
 c.capital.TOTCI=null;assert.equal(get().quality,'missing');assert.equal(get().value,null);
});
