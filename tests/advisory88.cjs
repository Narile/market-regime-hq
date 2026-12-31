// Exercise the real component renderers with dated fallback and expired-release fixtures.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const {get,db,faults}=await require('./ui-fixture.cjs')();
 const verified=require('./verified-close.cjs')();
 const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 try{
 for(const width of [320,390,1440])for(const mode of ['quant']){
   const p=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block',offline:true});
   await p.clock.setFixedTime(new Date(Date.now()));
   p.on('pageerror',e=>faults.push(e.message));
   await p.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin!=='https://hq.test'||route.request().method()!=='GET')return route.abort();
     if(u.pathname==='/api/eod-cross-check')return route.fulfill({json:verified});
     const r=await get(u.pathname+u.search,mode);
     let body=Buffer.from(await r.arrayBuffer());
     if(u.pathname==='/')body=body.toString()
       .replace('return {keys,board','return {rows,keys,board')
       .replace('  const warning = (b) =>',`  window.ready88=()=>!!now; window.probe88=(settled)=>{
         const day="2026-12-30", old="2026-12-28";
         const b={s:{...now.s,day,settled,agree:settled,blocked:false,r:{...now.s.r},i:{...now.s.i}},closed:settled?day:"2026-12-29",
           rows:now.rows.map(x=>({...x,asOf:day,observationDate:day,...(x.key==="small"?{current:null,then:-10,previousDate:old,observationDate:null}:{})}))};
         prepare(b);
         const x={day,capital:{DRTSCILM:{period:"2026-07-01",released:"2026-08-03",value:11,allocation_authority_pct:0}}};
         const rows=thresholdRadar.rows(b,x,false);
         const reader=document.querySelector('#reader');
         reader.innerHTML=evidencePages.radar(rows,true,false,b)+evidencePages.radar(rows,false,false,b);
         return {expired:rows.find(r=>r.key==='DRTSCILM').status,count:rows.length,old:last(b.rows.find(r=>r.key==='small'))?.date,
           core:rows.filter(r=>r.core&&r.m).length,groups:evidencePages.previewGauges(rows).map(z=>z.route.displayFamily)};
       };
       const warning = (b) =>`);
     return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body});
   });
   await p.goto('https://hq.test/?mode='+mode+'&today=home#signals/board');
   await p.waitForLoadState('networkidle'); await p.waitForFunction(()=>window.ready88?.(),null,{timeout:7000});
   await require("./reader-ready.cjs")(p);
   for(const settled of [false,true]){
     const info=await p.evaluate(x=>probe88(x),settled);
     assert.equal(info.old,'2026-12-28');assert.equal(info.core,2);
     assert.ok(info.count>=30&&info.groups.length<=3);
     assert.equal(new Set(info.groups).size,info.groups.length);
     const full=p.locator('#reader [data-radar=full]');
     assert.equal(await p.locator('#reader [data-radar=preview] [data-key=small]').count(),0);
     assert.equal(info.expired,'Stale — Halted');
     const expired=full.locator('[data-key=DRTSCILM]');
     assert.equal(await expired.getAttribute('data-score'),'');
     assert.match(await expired.innerText(),/11%[\s\S]*Released Aug 3[\s\S]*Last available/);
     const small=full.locator('[data-key=small]');
     assert.equal(await small.getAttribute('data-score'),'');
     assert.match(await small.innerText(),/Earlier close/);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     console.log('PASS',width,mode,settled?'verified':'provisional');
   }
   await p.close();
 }
 assert.deepEqual(faults,[]);
 }finally{await browser.close();db.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
