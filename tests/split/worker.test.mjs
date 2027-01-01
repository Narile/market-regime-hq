import {fixtureClock} from '../fixture-clock.mjs';
// Exercise the assembled worker, including its private fit and selected inputs.
// Test bindings exist in memory only. No new handler or route.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {adapter} from '../../sqlite.mjs';
const code=readFileSync('dist/server/index.js','utf8');
const source=code.slice(0,code.lastIndexOf("export default")).replace('return {schedule,read,remember',
  'return {schedule,read,remember,quarterly,assemble,forecasts,warningRow,columns,register,registration,append,find,issue,gap,deadline,mature,inputsBefore,monitor,STUDY,CONTEXT,reviewedSeed');
const {context81:c,sessions,dates,contextRules:rules,crossing610,verifiedDaily610,latest,publicFiles}=Function(source+';return {context81,sessions,dates,contextRules,crossing610,verifiedDaily610,latest:intelSeed.latest,publicFiles}')();
const first="2027-01-04",k=dates.indexOf(first),ts=i=>sessions[i][1]+8.25*3600,at=i=>new Date(1000*ts(i)).toISOString();
const clock=()=>ts(k),stamp=at(k),dbOf=(i=k)=>{
  const db=new DatabaseSync(':memory:');
  // Drive the private SQLite fixture and the simulated worker from the
  // same historical calendar. Keep the migration, trigger and cutoff intact.
  let now=at(i);
  fixtureClock(db,()=>now);
  db.exec(readFileSync('drizzle/0029_context.sql','utf8'));
  return {...adapter(db),advance(j){assert(at(j)>=now);now=at(j);}};
};
test('Private storage stamps the simulated close and rejects a late original entry',async()=>{
  const db=dbOf();
  await c.append(db,c.CONTEXT,first,'ATTEMPT',{}, {limit:c.deadline(first)});
  assert.equal((await c.find(db,c.CONTEXT,first,'ATTEMPT')).stored_at,stamp);
  db.advance(k+1);
  await assert.rejects(c.append(db,c.STUDY,first,'CLOSE',{spy:'99'},{limit:c.deadline(first)}),/CHECK constraint failed/);
  assert.equal(await c.find(db,c.STUDY,first,'CLOSE'),null);
});
test('Bundle excludes study, training data and scoring routes from all public assets',()=>{
  assert(!/hq-split-1|scoreShadow|hq_context_log|sectorSwitch|hq-context-2|a527b448a1c5d67aa/.test(JSON.stringify(publicFiles)));
  assert(!Object.keys(publicFiles).some(k=>/split-study|audit-flags|seed.csv/.test(k)));
});
test('Dated cutover preserves proved anchor, original spread and separate dispersion window',()=>{
  const q=c.reviewedSeed();
  assert.deepEqual([q.day,q.escalation.anchorClose,q.escalation.spentOn,q.escalation.result,q.escalation.curve_bps],
    ['2026-12-29','779.09','2026-11-20','already_seen',87.8]);
  assert.deepEqual([q.tightening.real_bps,q.tightening.breakeven_bps],[-3,-17]);
  assert.equal(q.escalation.curve_as_of,'2026-12-24');
  assert.equal(q.escalation.state,'Idle');
  assert.equal(q.dispersion.day,q.day);
});
test('Compiled radar: 10%, 20%, tie, prior high, tick, missing, aging, once per episode',()=>{
  const run=(tail,prior='High Dispersion',curve=0)=>{
    const x=Array(251).fill(50).concat(tail),cal=dates.slice(k+1-x.length,k+1);
    return crossing610(x.map((v,i)=>[cal[i],0,v]),first,{state:prior,day:cal.at(-2)},{bps:curve},cal);
  };
  for(const [p,expected] of [
    [['300.20','270.18'],'flagged'],[['300.20','270.19'],'outside'],[['300.20','270.17'],'flagged'],
    [['300.45','240.36'],'skipped_20'],[['300.45','240.37'],'flagged'],[['300.45','240.35'],'skipped_20'],
    [[100,90,100,90],'flagged'],[[100,90,99,87],'already_seen'],[[100,null,111,90],'unavailable'],
    [[100,...Array.from({length:255},(_,i)=>99-i/100),90],'flagged']])assert.equal(run(p).result,expected);
  assert.equal(run([100,90],'Unavailable').result,'abstained');
  assert.equal(run([100,90,85],'Unavailable').result,'already_seen');
  const ix=k+420,day=dates[ix],calendar=dates.slice(0,ix+1);
  const rows=calendar.slice(c.registration.checkpoint.start).map((d,i,a)=>[d,0,i===a.length-1?90:100]);
  const history=new Map(calendar.slice(-274).map(d=>[d,{daily:.002}]));
  history.get(calendar.at(-22)).daily=.01;
  const rates=calendar.slice(-13).map(day=>({day,...Object.fromEntries(['DGS10','DFF'].map(series=>[series,{day,series,accepted:true,value:1,vintage:'fixture',receivedAt:at(ix)}]))}));
  for(const x of [.002,null]){
    history.get(day).daily=x;
    const data=c.assemble(day,history,rows,rates,at(ix),{},null);
    assert.equal(data.escalation.state,'Active');assert.equal(data.escalation.prior_dispersion.day,calendar.at(-2));
    assert.equal(data.dispersion.state,x?'Clear':'Unavailable');
  }
});
test('No invented clocks, unproved splits, nonpublication fills or duplicate vintages',()=>{
  for(const day of ['2026-12-24','2027-01-04','2027-03-15','2027-11-26']){
    const t=dates.indexOf(day);
    for(const [job,start] of [['eod_verification',ts(t)],['correction_verification',ts(t)+9000]]){
      for(const delta of [-7200,-1,0,4499,4500,86400])assert.equal(rules.eligibleClock(day,start+delta,sessions,job),delta>=0&&delta<4500);
    }
  }
  assert(!rules.eligibleClock('2027-01-01',clock(),sessions,'eod_verification'));
  const p={symbol:'SPY',day:first,bar_at:first+'T14:30:00Z',observed_at:stamp,close:Math.fround(270.18)};
  const q={day:first,state:'verified',checked_at:stamp,tiingoPrints:{SPY:{...p,source:'Tiingo EOD',close:270.18}},
    yahoo_observations:{SPY:[{...p,provider:'Yahoo Finance',status:'complete',split_checked:true}]}};
  const record={day:first,asOf:{spy:first},prints:{spy:p.close}};
  assert.equal(rules.rawClose(first,record,q),'270.18');
  q.yahoo_observations.SPY[0].split_checked=false;
  assert.equal(rules.rawClose(first,record,q),null);
  assert.equal(verifiedDaily610(q,dates[k-1]),null);
  assert.equal(rules.prints81('DGS10','DATE,DGS10\n2026-12-31,1\n2026-12-31,2',stamp,'test',dates[k-1],first)[0].accepted,false);
  assert.equal(rules.rateTable(dates.slice(0,k+1),{}).find(x=>x.day==='2026-11-11').noPublication.length,3);
});
test('Compiled conditional forecasts and controls, nulls, corrupt coefficients and quarter cutoff',async()=>{
  const db=dbOf(k-1),entry=await c.quarterly(db,dates[k-1],()=>ts(k-1)),fit=entry.body.fit;
  assert.deepEqual([fit.n,fit.positives],[2597,517]);
  for(let i=0;i<512;i++){
    const row=Object.fromEntries(c.columns.map((f,j)=>[f,(i>>j)&1]));
    const p=c.forecasts(fit,row,first,stamp,stamp),split=row.trend!==row.credit;
    assert.equal(p.status,'eligible');
    for(const [a,b] of [['conditional','pair'],['sectorSwitch','sector'],['rateSwitch','rate']])assert.equal(p[a],split?p[b]:p.base);
    assert.deepEqual([p.allocation_authority_pct,p.alert_authority_pct,p.confidence_change,p.changes_the_share],[0,0,0,false]);
    if(split){
      assert.equal(c.forecasts(fit,{...row,tight:null},first,stamp,stamp).conditional,null);
      assert.equal(c.forecasts(fit,{...row,disp:null},first,stamp,stamp).conditional,null);
    }
  }
  const invalid=structuredClone(fit);invalid.models.rate.intercept=Infinity;
  assert.equal(c.forecasts(invalid,Object.fromEntries(c.columns.map(k=>[k,0])),first,stamp,stamp).status,'unavailable');
  assert.equal(c.forecasts(fit,{},'2027-04-01',stamp,stamp).reason,'fit_vintage');
  db.advance(dates.indexOf('2027-04-01'));
  const next=await c.quarterly(db,'2027-04-01',()=>ts(dates.indexOf('2027-04-01')));
  assert.notEqual(next.record_id,entry.record_id);
  assert.equal(next.body.fit.n,fit.n);
});
test('First live-eligible issue, original masks, 64-price path, delayed knowledge and no early retraining',async()=>{
  const db=dbOf(k-1);
  await c.quarterly(db,dates[k-1],()=>ts(k-1));
  db.advance(k);
  const record={...latest,day:first,asOf:Object.fromEntries(['spy','hyg','lqd','vix','move','vix3m','y10','t10y3m'].map(key=>[key,first])),
    prints:{spy:100},context67:{usd:true,gold:3},inputs:{...latest.inputs,core_trend:1,core_credit:0}};
  const evidence={cutoff:stamp,availableAt:stamp,hashes:{},data:{tightening:{state:'Clear'},dispersion:{day:first,state:'High Dispersion'}}};
  const row=c.warningRow(record,evidence.data);
  assert.deepEqual([row.trend,row.credit,row.disp,row.tight],[0,1,1,0]);
  assert(Object.values(row).every(Number.isInteger),JSON.stringify(row));
  const session={day:first,record};
  await c.issue(db,session,evidence,'snapshot',clock);
  const origin=await c.find(db,c.STUDY,first,'ISSUE');
  assert.equal(origin.body.due,'2027-04-06');
  assert.equal(origin.body.forecast.conditional,origin.body.forecast.pair);
  assert.equal(origin.body.forecast.split,true);
  await c.append(db,c.STUDY,first,'CLOSE',{spy:'100'},{limit:c.deadline(first)});
  const gapDay=dates[k+1];
  db.advance(k+1);
  await c.issue(db,{day:gapDay,record:{...record,day:gapDay,asOf:Object.fromEntries(Object.keys(record.asOf).map(x=>[x,gapDay]))}},{
    ...evidence,cutoff:at(k+1),availableAt:at(k+1),data:{tightening:evidence.data.tightening}},'s2',()=>ts(k+1));
  const gap=await c.find(db,c.STUDY,gapDay,'GAP');
  assert.equal(gap.body.forecast.conditional,null);assert.equal(gap.body.forecast.status,'partial');
  assert.deepEqual(gap.body.missing,['disp']);
  let missing;
  for(let i=1;i<64;i++){
    db.advance(k+i);
    const price=await c.append(db,c.STUDY,dates[k+i],'CLOSE',{spy:i===4?null:i===1?'90':'100'},{limit:c.deadline(dates[k+i])});
    if(i===4)missing=price;
    if(i===62){await c.mature(db,dates[k+i],()=>ts(k+i));assert.equal(await c.find(db,c.STUDY,first,'OUTCOME63'),null);}
  }
  await c.mature(db,dates[k+63],()=>ts(k+63));assert.equal(await c.find(db,c.STUDY,first,'OUTCOME63'),null);
  db.advance(k+64);
  await c.append(db,c.STUDY,dates[k+4],'RECONSTRUCTION',{spy:'100'},{parent:missing.record_id,revision:'genuine-repair'});
  await c.mature(db,dates[k+64],()=>ts(k+64));
  const booked=await c.find(db,c.STUDY,first,'OUTCOME63');
  assert.equal(booked.body.known,dates[k+64]);
  assert.deepEqual(booked.body.result,{drawdown:-10,event:1});
  assert.equal((await c.inputsBefore(db,dates[k+64])).length,2597);
  assert.equal((await c.inputsBefore(db,dates[k+65])).length,2598);
  assert.equal((await c.find(db,c.STUDY,first,'ISSUE')).record_id,origin.record_id);
});
test('Idempotent concurrent leases, independent gap monitor, no backdating and conflict quarantine',async()=>{
  const db=dbOf(),claim=()=>c.append(db,c.CONTEXT,first,'ATTEMPT',{source:'one'},{limit:c.deadline(first)});
  const attempts=await Promise.all([claim(),claim(),claim()]);
  assert.equal(attempts.filter(x=>x.inserted).length,1);
  assert.equal(new Set(attempts.map(x=>x.record_id)).size,1);
  await assert.rejects(c.append(db,c.CONTEXT,first,'ATTEMPT',{source:'two'},{limit:c.deadline(first)}),/conflicting_duplicate/);
  assert(await c.find(db,c.CONTEXT,first,'CONFLICT'));
  db.advance(k+1);
  await c.monitor({DB:db},dates[k+1],()=>ts(k+1));
  assert(await c.find(db,c.STUDY,first,'GAP'));assert.equal(await c.find(db,c.STUDY,first,'ISSUE'),null);
  assert.equal(await c.find(db,c.CONTEXT,first,'CROSSING'),null);
  await assert.rejects(c.append(db,c.STUDY,first,'RECONSTRUCTION',{spy:'99'},{revision:'wrong',parent:attempts[0].record_id}),/invalid_parent/);
});
