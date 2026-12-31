import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {api,initial,setup,ts} from './helpers.mjs';
import {run} from '../scripts/close-passes.mjs';
const day='2026-12-30',at=ts(day+'T21:45:00Z'),k='synthetic-test',clock=t=>new Date(t*1000).toISOString();
function sample(){
 const snap=structuredClone(initial),d=snap.diagnostics;
 snap.as_of=clock(at-1800);snap.day=snap.inputs.day=day;snap.locked=true;snap.issues=[];
 const tape={};d.yahoo_prints={};d.observedAt={};d.tnx_at=clock(at-2800);
 for(const s in d.price_dates){
   d.price_dates[s]=day;d.sources[s]='Yahoo Finance';
   d.observedAt[s]=s==='^TNX'?d.tnx_at:day+'T14:30:00.000Z';
 }
 for(const s of ['SPY','HYG','LQD']){
   const dates=api.dailyFeeds.calendar(s,day);
   const bars=dates.map(date=>[date,100,100,0,1]);
   tape[s]={bars,source:'Tiingo EOD',received:clock(at)};
   const rows=Object.assign(new Map(bars.map(([date])=>[date,{close:100,adj:100,bar_at:date+'T14:30:00.000Z'}])),{source:'Yahoo Finance'});
   const p=d.yahoo_prints[s]=api.observedPrint(s,rows,day,snap.as_of);
   if(s==='SPY')Object.assign(snap.inputs,{spy:100,sma:100,epPct:100,epPassCount:126});
   else{
    snap.inputs[s.toLowerCase()]=0;
    Object.assign(d.credit[s],{start_adj:p.start_adj,end_adj:p.end_adj,adjusted_pct:0});
   }
 }
 Object.assign(snap.inputs,{t11Start:null,t11LastTrigger:null,t11SessionsElapsed:0,t11SessionsRemaining:0});
 return {snap,tape};
}
test('Four independent Eastern passes, original probes, no holiday or out-of-window calls',async t=>{
 const {env,db,ctx}=setup();t.after(()=>db.close());env.HQ_DISPLAY_PROBE_SECRET=k;
 const out=[];
 for(const time of ['21:45','22:00','22:15','22:30','23:00','00:30']){
   const now=ts((time==='00:30'?'2026-12-31':day)+'T'+time+':05Z');
   out.push(...await run(k,now*1000,async(url,opt)=>{
     assert.equal(opt.method,'POST');assert.equal(opt.redirect,'error');
     if(url.includes('display-probe'))return Response.json({day,slot:time==='21:45'?'16:45':time==='22:00'?'17:00':'17:30',status:'waiting_yahoo'});
     return api.route(new Request(url,opt),env,ctx,now);
   }));
 }
 assert.deepEqual(out.filter(x=>x.type==='prices').map(x=>x.slot),['16:45','17:15','18:00','19:30']);
 assert.equal(out.filter(x=>x.status==='waiting').length,4);
 assert.equal(out.filter(x=>x.status==='waiting_yahoo').length,3);
 assert.equal(api.close710.slot(ts('2026-07-08T20:49:00Z')).slot,'16:45');
 for(const d of ['2027-01-01T21:45:00Z','2026-12-30T21:44:00Z','2026-12-31T00:45:01Z']){
   assert.equal(api.close710.slot(ts(d)),null);assert.deepEqual(await run(k,Date.parse(d)),[]);
 }
});
test('Operator token is scoped, no date input, no job or book write, duplicate is cheap',async t=>{
 const {env,db,ctx}=setup();t.after(()=>db.close());
 const call=(key,path='')=>api.route(new Request('https://test.invalid/api/admin/refresh'+path,{method:'POST',headers:{Origin:'https://test.invalid',Authorization:'Bearer '+key}}),env,ctx,at);
 const token='d'.repeat(64);
 assert.equal((await call(token)).status,403);
 env.HQ_REFRESH_TOKEN_SHA256=createHash('sha256').update(token).digest('hex');
 assert.equal((await call(token,'?day=2026-12-31')).status,403);
 assert.equal((await call('f'.repeat(64))).status,403);
 assert.equal((await (await call(token)).json()).status,'waiting');
 assert.equal((await (await call(token)).json()).status,'duplicate');
 for(const name of ['book45','journal465','eod_checks','receipts465'])assert.equal(db.prepare('select count(*) n from '+name).get().n,0);
});
test('Proof uses six exact dates, three independent windows, inclusive 5 bps, and no secondary veto',()=>{
 const {snap,tape}=sample();
 const check=()=>api.close710.verify(snap,tape,at);
 tape.UUP={divergence_bps:236.6};assert.equal(check().length,3);
 tape.SPY.bars.at(-1)[2]=99.951;assert(check()[0].bps<5);
 tape.SPY.bars.at(-1)[2]=99.949;assert.throws(check,/mismatch/);
 tape.SPY.bars.at(-1)[2]=100;
 for(const s of Object.keys(snap.diagnostics.price_dates)){
   snap.diagnostics.price_dates[s]='2026-12-29';assert.throws(check);snap.diagnostics.price_dates[s]=day;
 }
 tape.HYG.source='Yahoo Finance';assert.throws(check,/Tiingo/);
 tape.HYG.source='Tiingo EOD';tape.LQD.bars.at(-1)[3]=1;assert.throws(check,/distribution/);
});
test('Adjusted 50-session breadth exactly reproduces Dec 29 and fails on one absent adjusted value',()=>{
 const x=JSON.parse(readFileSync('seed/sector-review710.json'));
 const series=Object.fromEntries(Object.entries(x.adjusted).map(([s,a])=>[s,new Map(x.dates.map((d,i)=>[d,{close:1,adj:a[i]}]))]));
 const r=api.sectorResult(x.day,series);
 assert.equal(r.count,6);assert.equal(r.period,50);assert.equal(r.basis,'adjusted_close');
 assert.deepEqual(r.sectors.filter(q=>q.above).map(q=>q.symbol),['XLE','XLI','XLP','XLU','XLV','XLY']);
 series.XLE.get(x.day).adj=null;assert.equal(api.sectorResult(x.day,series).count,null);
});
test('Licensed optional second source precedes free fallback and cannot qualify as Tiingo',async()=>{
 const hosts=[];
 const load=(url)=>{const host=new URL(url).hostname;hosts.push(host);return Promise.resolve(host==='api.tiingo.com'?new Response('',{status:503}):Response.json(api.dailyFeeds.calendar("SPY",day).map(date=>({date,close:10,adjusted_close:11}))));};
 const env={TIINGO_API_KEY:k,EODHD_API_KEY:k};
 assert.equal((await api.dailyFeeds.equities(env,'SPY',day,load)).source,'EODHD');
 assert.deepEqual(hosts,['api.tiingo.com','eodhd.com']);
 await assert.rejects(api.dailyFeeds.equities(env,'SPY',day,load,true));
});
test('Saved independent tapes restore a locked price day, never a decision or an ETF certificate',async t=>{
 const {env,db}=setup();t.after(()=>db.close());
 const {snap,tape}=sample();
 await api.seedClose(env.DB,at-3000);
 await api.sync(env,at-1800,initial,db.prepare('SELECT * FROM sync45').get(),async()=>structuredClone(snap));
 const b=await api.readBundle(env,at,false);
 assert.equal(b.lastLocked,day);
 const old={day:initial.day,id:'old',pending:day,q:{checked_at:initial.as_of}};
 const book=()=>JSON.stringify(['book45','journal465','eod_checks','receipts465'].map(name=>db.prepare('SELECT * FROM '+name).all()));
 const before=book();
 for(const [symbol,row] of Object.entries(tape)){
   db.prepare('INSERT INTO hq_feed_windows(symbol,through_day,received,source,bars) VALUES(?,?,?,?,?)').run(symbol,day,row.received,row.source,JSON.stringify(row.bars));
 }
 const view=await api.official704.project(env.DB,structuredClone(b),old,at);
 assert.equal(view.day,day);
 assert.equal(view.vintage.core.status,'matched');
 assert.equal(view.vintage.official.day,initial.day);
 assert.notEqual(view.vintage.verified,day);
 assert.deepEqual(view.decisions,b.decisions);
 const result=api.assessReading(api.expose(view,'base_me',at),at);
 assert.equal(result.stale,false);assert.equal(result.missed_closes,0);assert.equal(result.alerts_paused,false);
 const report=await api.observations91.manifest(env,at,old,result);
 assert.equal(report.policy.held,true);assert.equal(report.policy.active,b.decisions.base_me.share_in_force_pct);
 db.prepare("DELETE FROM hq_feed_windows WHERE symbol='HYG'").run();
 assert.equal((await api.official704.project(env.DB,structuredClone(b),old,at)).day,initial.day);
 assert.equal(book(),before);
});
