// Local SQLite and synthetic inputs only. No contacts with live providers.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {setup,sessions} from './helpers.mjs';
import {dispatch} from '../scripts/closing-dispatch.mjs';
import {observation} from '../scripts/runner-health.mjs';
const body=read('dist/server/index.js','utf8').split('export default {')[0];
const stamp=s=>new Date(s*1000).toISOString();
const day="2026-12-31",prior="2026-12-30",[,open,bell]=sessions.find(s=>s[0]===day);
function harness(t){
 const {route,dailyFeeds:f}=Function(body+';return {route,dailyFeeds}')();
 const {env,req,ctx,db}=setup();t.after(()=>db.close());
 for(const n of ['0038_quote_preview','0039_primary_policy','0042_owner_continuity'])db.exec(read('drizzle/'+n+'.sql','utf8'));
 const owner={'oai-authenticated-user-email':env.HQ_FEEDBACK_OWNER};
 env.TIINGO_API_KEY='fixture';
 const query=async(at,q='',h=owner)=>route(req('/api/market-tape'+q,undefined,h),env,ctx,at,()=>at);
 return {env,db,owner,query,f};
}
for(const n of [18,17,0])test('Private owner, '+n+' available, Tiingo-only path and cached reload',async t=>{
 const {db,f,query}=harness(t),calls=[];
 t.mock.method(globalThis,'fetch',async url=>{
   calls.push(new URL(url).hostname);
   return Response.json(f.tickers.slice(0,n).map(ticker=>({ticker,tngoLast:112,timestamp:stamp(open+9)})));
 });
 for(const at of [open+10,open+12]){
   const res=await (await query(at)).json();assert.equal(res.quotes.length,n);assert.equal(res.missing.length,18-n);
   assert.equal(res.allocation_authority_pct,0);
 }
 db.prepare("UPDATE hq_quote_preview SET quotes=? WHERE scope='funds'").run(JSON.stringify([{symbol:'SPY',kind:'quote',source:'Yahoo Finance',price:200,intraday_as_of:stamp(open+10)}]));
 assert.equal((await (await query(open+15)).json()).quotes.length,0);
 assert.equal((await (await query(bell)).json()).feed_mode,'closed');
 assert.equal((await (await query(Date.parse('2027-01-01T17:00Z')/1000)).json()).feed_mode,'closed');
 assert.deepEqual(calls,['api.tiingo.com']);
});
test('Daily update preserves the whole preceding day during partial replacement without granting a decision',async t=>{
 const {db,f,env,query}=harness(t);
 const bars=(symbol,date)=>f.calendar(symbol,date).map((d,i)=>['HYG','LQD'].includes(symbol)?[d,i?99:100,99,i===1?1:0,1]:[d,100,100,0,1]);
 for(const k of f.tickers)db.prepare("insert into hq_feed_windows values(?,?,?,?,?)").run(k,prior,stamp(open-100),'Tiingo EOD',JSON.stringify(bars(k,prior)));
 t.mock.method(globalThis,'fetch',async()=>assert.fail('read must stay offline'));
 await f.storeWindow(env.DB,'SPY',day,{source:'Tiingo EOD',bars:bars('SPY',day)});
 db.exec("UPDATE hq_feed_windows SET received='2026-12-31T21:20:00Z' WHERE symbol='SPY'");
 const changes=()=>db.prepare('select total_changes() n').get().n;
 const before=changes();assert.equal((await query(bell+1800,'?close',{})).status,403);
 const z=await (await query(bell+1800,'?close')).json();
 assert.equal(Object.keys(z.previous.prices).length,18);assert.equal(z.previous.prices.SPY.day,prior);
 assert.deepEqual(Object.keys(z.prices),['SPY']);assert.equal(z.prices.SPY.day,day);
 assert.equal(z.verification.complete,false);assert.equal(z.inputs,null);
 assert.equal(z.delivery[0].status,'missing');assert.equal(z.delivery[0].escalate,true);
 assert.equal(z.delivery[1].due,'17:45');assert.equal(changes(),before);
 db.exec("UPDATE hq_preview_prior SET bars='[]' WHERE symbol='SPY'");
 const bad=await (await query(bell+1800,'?close')).json();
 assert.equal(bad.previous.prices.SPY,undefined);assert.equal(bad.prices.SPY.day,day);
});
test('Failure logging preserves every bad field, no raw prints, credentials or input imputation',async t=>{
 const {db,f,env}=harness(t);t.mock.method(console,'warn',()=>{});
 const reply=f.calendar('HYG',day).slice(1).map(date=>({date:date+'T00:00:00Z',close:101,adjClose:101,divCash:0,splitFactor:1}));
 Object.assign(reply.at(-1),{adjClose:null,divCash:null});
 await assert.rejects(f.equities(env,'HYG',day,async()=>Response.json(reply),true),/Independent print unavailable/);
 const record=db.prepare('select * from hq_window_diagnostics').get();
 assert.equal(record.reason,'history_gap');assert.deepEqual(JSON.parse(record.defects).map(d=>d[1]),['adjClose','divCash','missing']);
 assert(!record.defects.includes('fixture'));assert(!record.defects.includes('101'));
 assert.equal(db.prepare('select count(*) n from hq_feed_windows').get().n,0);
});
test('Uncertain delivery reconciles only. Runner diagnostics reject unstructured data',async()=>{
 for(const status of ['pending','claimed','unrecognized']){
  let n=0;
  const job='eod_verification';
  await dispatch({job,key:'fixture',watch:true,clock:()=>Date.parse(day+'T22:50Z'),request:async(_,init)=>{
   assert.notEqual(init.method,'POST');n++;
   return Response.json({day,events:[{day,job,status}]});
  }});
  assert.equal(n,1);
 }
 const entry=observation({claimed:'fixture',receipt_at:'fixture',count:'fixture',status:'claimed'});
 assert(!JSON.stringify(entry).includes('fixture'));assert(entry.escalate);
});
test('Both public views distinguish a verified first receipt from final confirmation and a previous edition',()=>{
 const js=read('app/dashboard.js','utf8');
 const describe=Function("continuity91","hqParts",js.slice(js.indexOf('function closeReason711('),js.indexOf('function bindCloseSummary('))+';return closeReason711')(()=>true,{day:s=>s});
 const r={day,job:'eod_verification',run_at:day+' 17:55:20.000 ET',policy:'tiingo_primary_15_v1',status:'verified',
   matched:12,conflict:[],pending:[],tiingo_missing:[],yahoo_missing:[],confirmation_status:'pending',next:'20:15 ET'};
 const show=(patch={},d=day)=>describe({day,vintage:{price_day:d,continuity:{latest:{...r,...patch},verified_through:'2026-12-29'}}}).join(' ');
 for(const x of [{},{yahoo_missing:['SPY']}]){
  const text=show(x);assert.match(text,/2026-12-31.*5:55 PM ET.*12 of 12.*pending.*8:15 PM ET.*previous allocation/);
  assert.doesNotMatch(text,/showing 2026-12-29|did not finish/);
 }
 for(const x of [{status:'pending'},{matched:11},{conflict:['SPY']},{pending:['LQD']},{tiingo_missing:['HYG']},{day:prior},{run_at:null}])
    assert(!show(x).includes('passed the first check'));
 assert(!show({},prior).includes('passed the first check'));
});
test('First-check display follows its own ET evidence through recovery and daylight time',()=>{
 const js=read('app/dashboard.js','utf8');
 const describe=Function("continuity91","hqParts",js.slice(js.indexOf('function closeReason711('),js.indexOf('function bindCloseSummary('))+';return closeReason711')(()=>true,{day:s=>s});
 for(const [day,hour] of [['2026-12-31','22'],['2026-07-31','21']])for(const n of [0,11,12])for(const slot of [1,2]){
   const first=day+'T'+hour+':52:08.000Z';
   const shared={day,slot,checked_at:slot===1?first:new Date(Date.parse(first)+9000000).toISOString(),policy:'tiingo_primary_15_v1',yahoo_missing:'SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY'.split(' ').slice(n),confirmation_status:'pending'};
   const q={...shared,state:'verified',checks:Array.from({length:12},(_,i)=>({bps:i<n?0:null,pending:[]}))};
   const show=clock=>{
     const latest={...shared,run_at:day+' '+clock+' ET',status:'verified',job:'eod_verification',first_verified:true,first_checked_at:first,matched:n,receipt_count:12};
     return describe({day,locked:true,lastLocked:day,missed_closes:0,issues:['Final verification pending'],serverTime:shared.checked_at,expires_at:Date.parse(shared.checked_at)/1000+600,vintage:{price_day:day,continuity:{latest}}},q).join(' ');
   };
   assert.match(show('17:52:08.000'),/passed the first check at 5:52 PM ET.*final decision is pending/);
   for(const clock of ['19:47:08.000','17:52:08.001','17:50:08.000'])assert.doesNotMatch(show(clock),/passed the first check|7:47 PM|5:50 PM/);
 }
});
