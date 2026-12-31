// New observational clocks only. All examples are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {macroFred,macroSample,macroStep,macroPack,macroUnpack} from '../../worker/macro.js';
import {parseFed82,fedStatus82,nextFed82} from '../../worker/capital.mjs';
import {treasuryClosed,prints81,rateTable} from '../../worker/split/adapter.mjs';
import {rates} from '../../worker/split/rates.mjs';
const read=f=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
const calendar=JSON.parse(read('seed/sessions.json')).map(x=>x[0]);
const day='2026-12-30', t=calendar.indexOf(day), plus=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const y=(d,ms=0)=>new Date(Date.parse(d+'T22:00:00Z')+ms).toISOString();
const at=Date.parse(y(day));
const slow=JSON.parse(read('seed/capital.json'));
function attested(key){
  const x=slow[key];
  return {...x,received_at:y(x.released),validated_at:y(x.released,1),
    metadata_digest:'a'.repeat(64),digest:'b'.repeat(64),source:'FRED',evidence:'matched_release',
    unit:key==='TOTCI'?'USD billions':'percent',
    next_due_date:key==='TOTCI'?plus(x.period,22):null};
}
test('HQ-22 weekly and quarterly release clocks use the observation period, actual receipt and exclusive validation',()=>{
  for(const [s,max] of [['TOTCI',21],['DRTSCILM',105]]){
    const x=attested(s),end=plus(x.period,max);
    const status=(p,d=end,clk={})=>fedStatus82(p,d,Date.parse(y(d)),clk);
    assert.equal(status(x).value,x.value);
    assert.equal(status(x,plus(end,1)).state,'Stale — Halted');
    assert.equal(status({...x,released:end,published_at:y(end,-100),received_at:y(end,-10),validated_at:y(end,-1)},plus(end,1)).state,'Stale — Halted');
    assert.equal(status({...x,next_due_date:end}).value,null);
    assert.equal(status({...x,disputed:true}).value,null);
    assert.equal(status({...x,validated_at:y(end)}).value,null);
    assert.equal(status({...x,unit:'wrong'}).value,null);
    assert.equal(status({...x,received_at:undefined}).value,null);
    assert.equal(status(x,end,{expected:plus(x.period,7)}).value,null);
  }
  assert.equal(nextFed82('Next Release Date: <span class="label">Dec 31, 2026</span>'),'2026-12-31');
  assert.equal(nextFed82('Next Release Date: <span>Not Available</span>'),null);
  assert.throws(()=>parseFed82('NCBEILQ027S','','',at));
});
test('HQ-22 wrong federal holiday does not suppress a printed Treasury pair; funds have a seven-day calendar',()=>{
  for(const d of ['2016-06-20','2017-06-19','2017-11-10','2018-06-19','2019-06-19','2020-06-19','2021-06-18','2023-11-10'])assert.equal(treasuryClosed(d),false,d);
  for(const d of ['2022-06-20','2024-11-11','2025-06-19','2026-10-12'])assert.equal(treasuryClosed(d),true,d);
  const table=rateTable(calendar.slice(0,t+1),{});
  assert(table.every(r=>!r.noPublication.includes('DFF')));
  const raw='DATE,DGS10\n2026-12-29,0\n2026-12-29,';
  const f=x=>prints81('DGS10',raw+x,y(day),'v1','2026-12-01',day)[0];
  assert.equal(f('0').accepted,true);assert.equal(f('1').accepted,false);
});
test('HQ-22 paired returns reject a cut-off tie for new reads and retain the frozen inclusive boundary',()=>{
  const sessions=calendar.slice(t-75,t+1);
  const rows=sessions.map(d=>({day:d,...Object.fromEntries(['DFII10','T10YIE'].map(k=>[k,
    {series:k,day:d,value:0,accepted:true,receivedAt:y(day,-1),availableAt:y(day,-2),validatedAt:y(day,-1),vintage:'v1'}]))}));
  const p=rows.at(-2);
  p.DFII10.value='0.15000001';p.T10YIE.value='-0.10000001';
  const f=(strict=true)=>rates({sessions,rows,cutoff:y(day),strict}).tightening;
  assert.equal(f().state,'Tightening');
  p.DFII10.value='.15';assert.equal(f().state,'Unavailable');
  p.DFII10.value='0.15';assert.equal(f().state,'Clear');
  p.DFII10.receivedAt=p.DFII10.validatedAt=y(day);
  assert.equal(f().state,'Unavailable');assert.equal(f(false).state,'Clear');
});
test('HQ-22 stale changes are locally withheld in live and cached reads, native offset retained',()=>{
 const terms=(lag=0,anchor=0)=>new Map([[calendar[t],80],[calendar[t-1-lag],2],[calendar[t-127-anchor],1]]);
 const asset=(lag=0)=>new Map([[calendar[t-lag],103],[calendar[t-126],100]]);
 const sample=z=>macroSample(calendar,t,{DFII10:terms(),THREEFYTP10:terms(),GLD:asset(),DBC:asset(),...z},{closed:treasuryClosed});
 const a=sample({});
 assert.deepEqual(a.values,[1,1,.03,.03]);
 for(const [n,msg] of [[1,'overdue'],[2,'stale']]){
   const s=sample({GLD:asset(n)});assert.equal(s.endpoints[2].reason,msg);
   assert.equal(s.values[2],null);assert.equal(s.values[0],1);
   assert.equal(macroUnpack(day,macroPack(s)).tile11.gld_126,null);
   assert.equal(macroStep(day,s).tile10.halted,false);
 }
 assert.equal(sample({THREEFYTP10:terms(0,7)}).values[1],1);
 for(const src of [terms(0,8),terms(8),new Map([[calendar[t-1],1]])]){
   const s=sample({THREEFYTP10:src});
   assert.equal(s.values[1],null); assert.equal(s.values[0],1);
   assert.equal(macroStep(day,s).tile11.halted,false);
 }
 const invalid='DATE,DFII10\n'+calendar[t-1]+',3\n'+calendar[t-1]+',4\n'+calendar[t-2]+',2\n'+calendar[t-127]+',1';
 assert.equal(sample({DFII10:macroFred(invalid,'DFII10')}).endpoints[0].reason,'invalid_or_disputed');
});
test('HQ-22 production collector links first evidence, suppresses disputes and can recover on a new vintage',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(read('drizzle/0030_capital.sql'));
  db.exec(read('drizzle/0032_observation_cache.sql'));
  const conn={prepare:sql=>({bind:(...args)=>({run:()=>db.prepare(sql).run(...args),first:()=>db.prepare(sql).get(...args)})})};
  const api=Function('fetch','capitalSeed','archiveCapital88','disputedCapital88',
    read('worker/publications.js')+'\n'+read('worker/capital.mjs').replace(/^export /gm,'')+'\n'+read('worker/capital-feed.js')+';return capital82');
  let clock=at,modified='2026-11-02T13:02:00-06:00',val=1.7;
  const q='DRTSCILM',seen=new Map(),conflicts=new Set();
  const listener=async(_,p)=>{
    if(seen.has(p.release)&&seen.get(p.release)!==p.digest)conflicts.add(p.release);
    if(!seen.has(p.release))seen.set(p.release,p.digest);
    return {disputed:conflicts.has(p.release)};
  };
  const collector=api(async url=>{
    const id=new URL(url).searchParams.get("series_id");
    if(id){
      if(id==="NCBEILQ027S")return new Response("",{status:403});
      const observations=id===q?[{date:"2026-10-01",value:String(val)}]:
        Array.from({length:105},(_,i)=>({date:plus("2026-12-16",7*(i-104)),value:"100"}));
      return Response.json({count:observations.length,offset:0,observations});
    }
    return new Response(url.includes(q)?
      '"https://fred.stlouisfed.org/series/DRTSCILM" Percent "dateModified":"'+modified+'" end:2026-10-01; class="series-meta-observation-value">'+val:
      '"https://fred.stlouisfed.org/series/TOTCI" Billions of U.S. Dollars "dateModified":"2026-12-28T15:25:00-06:00" end:2026-12-16; class="series-meta-observation-value">100 Next Release Date: <span>Dec 31, 2026</span>');
  },slow,listener,async (_,s,p,r)=>conflicts.has(r));
  const load=async()=>{await collector.collect(conn,day,()=>clock/1000,'fixture-only');return collector.read(conn,day,++clock)};
  let x=await load();assert.equal(x[q].value,1.7);assert.equal(x.TOTCI.value,0);
  assert.equal(x.privateMoney.value,null);
  await load(); assert.equal(seen.size,2);
  val=2;x=await load();assert.equal(x[q].value,null);assert.equal(x.TOTCI.value,0);
  modified='2026-12-30T15:30:00-06:00';x=await load();assert.equal(x[q].value,2);assert.equal(seen.size,3);
  assert.equal((await collector.read(conn,'2026-12-31',Date.parse(y('2026-12-31')))).TOTCI.value,null);
  assert.equal(db.prepare('select count(*) n from hq_capital_vintages').get().n,3);
  db.close();
});
