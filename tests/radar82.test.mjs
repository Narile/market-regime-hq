import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {meter82,threshold82,watch82} from '../app/threshold-math.mjs';
import {parseFed82,fedStatus82,priorRank82} from '../worker/capital.mjs';

const read=f=>readFileSync(f,'utf8');
const rows=JSON.parse(read('seed/thresholds.json')).threshold_radar_indicators;
const slow=JSON.parse(read('seed/capital.json'));
const dates=JSON.parse(read('seed/time-machine.json')).dates.concat(JSON.parse(read('seed/sessions.json')).map(r=>r[0]).filter(d=>d>'2026-12-24'));
const cal=new Map(dates.map((d,i)=>[d,i]));
const tape=JSON.parse(read('seed/threshold-history.json'));
test('31 standing definitions plus three conditional or comparison displays, no new authority',()=>{
  assert.equal(new Set(rows.map(r=>r.id)).size,34);
  assert.deepEqual(rows.filter(r=>r.weight!==0).map(r=>[r.id,r.weight]),[['core_equity_trend',.5],['core_credit_health',.5]]);
  for(const r of rows.flatMap(r=>r.leg1?[r.leg1,r.leg2]:[r])){
    assert.equal(meter82(r,r.calm),0);
    assert.equal(meter82(r,r.trigger),1);
    assert.equal(meter82(r,r.severe),1.5);
    assert.equal(meter82(r,r.calm*2-r.trigger),0);
    assert.ok(Math.abs(meter82(r,(r.trigger+r.calm)/2)-.5)<1e-12);
    for(const n of [NaN,null,undefined,Infinity,'1'])assert.equal(meter82(r,n),null);
  }
  assert.equal(threshold82(rows[0],[-1]).score,1.2);
  assert.equal(threshold82(rows[4],[.875]).score,.5);
  assert.equal(threshold82(rows[8],[99,null]),null);
  assert.deepEqual(threshold82(rows[8],[60,98]),{score:.5,tick:1.5,distance:.5});
  assert.equal(threshold82(rows[19],[45,-5]).score,.5);
  assert.equal(threshold82(rows[19],[22.5,-15]).score,1.25);
});
test('At -7% start the preview. Invalid, missing or contrary evidence cannot create a pulse',()=>{
  const day='2026-12-29', e={asOf:day,result:'outside',allocation_authority_pct:0,high:100,armed:true,spy:93.01,preview_bps:0};
  const x={day,escalation:e,dispersion:{day,state:'High Dispersion',disp21:2,disp_p90:1}};
  const state=()=>watch82(x,cal).state;
  assert.equal(state(),'HIDDEN');
  e.spy=93;assert.equal(state(),'PRE_ALERT');
  e.spy=91.5;assert.equal(watch82(x,cal).gap,1.5);
  e.preview_bps=0.001;assert.equal(state(),'APPROACHING');
  e.preview_bps=null;assert.equal(state(),'APPROACHING');
  e.preview_bps=-1;x.dispersion.day='2026-12-28';assert.equal(state(),'APPROACHING');
  x.dispersion.day=day;x.dispersion.disp21=1;assert.equal(state(),'APPROACHING');
  e.spy=90;assert.equal(state(),'HIDDEN');
  e.spy=92;e.spentOn='2026-11-20';assert.equal(state(),'HIDDEN');
  e.spentOn=null;e.armed=false;assert.equal(state(),'HIDDEN');
  e.armed=true;e.allocation_authority_pct=50;assert.equal(state(),'HIDDEN');
});
test('Locked Feb 2020 crossing is visible for exactly 21 exchange dates. Clear and skipped episodes spend the check',()=>{
  const day='2020-02-27',lock={...tape.events[day],state:'Active',crossing:true,allocation_authority_pct:0,prior_dispersion:{state:'High Dispersion'}};
  assert.equal(lock.curve_bps,-13.4);
  const next=(i,extra={})=>{
    const d=dates[cal.get(day)+i];
    return watch82({day:d,escalation:i===0?lock:{...lock,...extra,asOf:d,crossing:false,result:'already_seen'},locked_watch:lock},cal);
  };
  assert.equal(next(0).remaining,21);assert.equal(next(20).remaining,1);
  assert.equal(next(21).state,'HIDDEN');assert.equal(next(10,{spentOn:null}).state,'HIDDEN');
  assert.equal(next(1,{anchorDay:'2020-02-28'}).state,'HIDDEN');
  assert.equal(tape.events['2026-11-20'].result,'not_flagged');
  for(const result of ['skipped_20','not_flagged','abstained']){
    const w=watch82({day,escalation:{...lock,result}},cal);
    assert.equal(w.state,'HIDDEN');assert.equal(!!w.incomplete,result==='abstained');
  }
});
const asof=Date.parse('2027-02-01');
test('Weekly and quarterly freshness gates, release embargo and held-out percentiles',()=>{
  for(const [series,age] of [['TOTCI',21],['DRTSCILM',105]]){
    const r=slow[series],at=i=>new Date(Date.parse(r.period)+i*86400000).toISOString().slice(0,10);
    assert.equal(fedStatus82(r,at(age),asof).value,r.value);
    assert.equal(fedStatus82(r,at(age+1),asof).state,'Stale — Halted');
    assert.equal(fedStatus82(r,at(age+1),asof).value,null);
    assert.equal(fedStatus82(r,r.period,asof).state,'Unavailable');
    assert.equal(fedStatus82(r,r.released,Date.parse(r.published_at)-1).state,'Unavailable');
    assert.equal(fedStatus82({...r,allocation_authority_pct:1},r.released,asof).state,'Unavailable');
  }
  assert.equal(priorRank82(4,[1,3,4,5]),75);
  assert.equal(priorRank82(1,[]),null);
  assert.equal(priorRank82(1,[2,null]),null);
});
function release(series,period,value,csv){
  const html='/series/'+series+' "dateModified":"2026-12-28T15:25:00-06:00" end:'+period+'; class="series-meta-observation-value">'+value;
  return parseFed82(series,'observation_date,'+series+'\n'+csv,html,asof);
}
test('Weekly prior 52 peaks exclude today. Fail closed on holes, publication mismatch and wrong instrument',()=>{
  const day='2026-12-16',rows=Array.from({length:105},(_,i)=>new Date(Date.parse(day)+(i-104)*604800000).toISOString().slice(0,10)+','+(i<53?100:110));
  const run=n=>release('TOTCI',day,n,[...rows.slice(0,-1),day+','+n].join('\n'));
  assert.equal(run(108.5).state,'Rollover');assert.equal(run(108.51).state,'Clear');
  assert.equal(run(100).state,'Contraction');assert.ok(run(120).value>9.9);
  assert.throws(()=>release('TOTCI',day,110,rows.slice(1).join('\n')));
  assert.throws(()=>release('TOTCI',day,109,rows.join('\n')));
  assert.throws(()=>release('NCBEILQ027S',day,110,rows.join('\n')));
  const survey=n=>release('DRTSCILM','2026-10-01',n,'2026-10-01,'+n);
  assert.equal(survey(10).state,'Clear');assert.equal(survey(10.01).state,'Tightening');
  assert.equal(survey(40).state,'Severe');
});
test('Append-only slow store survives replay, forbids revisions in place and rejects authority',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(read('drizzle/0030_capital.sql'));
  const table='hq_capital_vintages',insert=db.prepare('INSERT OR REPLACE INTO '+table+' VALUES (?,?,?,?)');
  const row=slow.TOTCI,args=['TOTCI',row.published_at,'2026-12-29'];
  assert.equal(insert.run(...args,JSON.stringify(row)).changes,1);
  assert.equal(insert.run(...args,JSON.stringify({...row,value:777})).changes,0);
  assert.throws(()=>insert.run('TOTCI','later','2026-12-30','{}'));
  assert.throws(()=>insert.run('TOTCI','later','2026-12-30','{"allocation_authority_pct":1}'));
  assert.throws(()=>db.exec('DELETE FROM '+table));assert.throws(()=>db.exec('UPDATE '+table+' SET body=NULL'));
  assert.deepEqual(JSON.parse(db.prepare('SELECT body FROM '+table).get().body),row);
  db.close();
});

test('Guide expansion uses only the public flat spread. Date, vintage and signed input mismatches fail closed',async()=>{
  const spec=JSON.parse(read('seed/spec.json')),initial=JSON.parse(read('seed/close.json'));
  const a=JSON.parse(read('seed/history_daily_v465.json')),s=JSON.parse(read('seed/sessions.json'));
  const f={day:initial.day,spy:a.spy.slice(-200),hyg:a.hyg_adj.slice(-64),lqd:a.lqd_adj.slice(-64)};
  for(const key of ['hyg','lqd']){
    const anchor=initial.diagnostics.credit[key.toUpperCase()];
    f[key][0]=anchor.start_adj;f[key][63]=anchor.end_adj;
  }
  const {gzipSync}=await import('node:zlib');
  const i=initial.inputs,day=i.day;
  const row={reading_date_et:day,spy_close:i.spy,sma200:i.sma,hyg_63d_tr:i.hyg,lqd_63d_tr:i.lqd,credit_spread:i.hyg-.42*i.lqd};
  const run=Function('sessions','spec','initial','forwardSeed','archivedFile',read('worker/model.js')+'\n'+read('app/forward.js')+'\n'+read('worker/flat-radar.js')+'\nreturn flatRadarSpread;')(s,spec,initial,f,async version=>({through:day,archive:gzipSync(JSON.stringify({version,captured:[{day,inputs:i}]}))}));
  assert.equal((await run(spec.engineVersion,day,row)).toFixed(2),'-4.89');
  assert.equal(await run('old',day,row),null);
  assert.equal(await run(spec.engineVersion,day,{...row,sma200:i.sma+.1}),null);
  assert.equal(await run(spec.engineVersion,day,{...row,reading_date_et:'2026-12-23'}),null);
  assert.match(read('app/thresholds.js'),/!clientView\(\)&&flatResult/);
});
