const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const {get,db}=await require('./ui-fixture.cjs')();
 const origin='https://dashboard.test',browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 try{
 for(const w of [390,1280]){
 const p=await browser.newPage({offline:true,hasTouch:w===390,viewport:{width:w,height:844},reducedMotion:"reduce"});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(6000);
 await p.clock.setFixedTime(new Date(Date.now()));
 let missing=false,forced=false;
 await p.route("**/*",async r=>{
 const url=new URL(r.request().url()),z=url.pathname;
 if(url.origin!==origin||r.request().method()!=='GET')return r.abort();
 if(missing&&z==='/api/sector-breadth')return r.fulfill({status:503,json:{}});
 const response=z==='/api/eod-cross-check'?Response.json(require('./verified-close.cjs')()):await get(z+url.search,"quant");
 if(forced && z==="/api/intelligence-snapshot"){
 const q=await response.json();q.display_inputs.c06_cnt=3;q.clusters.B_credit_breadth.primary[1]="Breadth 3/9";
 return r.fulfill({json:q})
 }
 await r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
 });
 const open=async(sel,re)=>{
 const target=p.locator(sel).first();
 await target.focus();await p.keyboard.press("Enter");await p.waitForSelector("#sheet[open]");
 const t=await p.innerText("#dialogBody");
 for(const pattern of re)assert.match(t,pattern);
 console.log(w,sel,re.join(),t.length);
 await p.keyboard.press("Escape");await p.waitForSelector("#sheet[open]",{state:"hidden"});
 };
 await p.goto(origin+"/?mode=quant",{waitUntil:'networkidle'});
 await open('#researchLinks [data-open-reading=macroMatrix]',[/Real Yield Pressure/i,/Physical Inflation Shock/i,/0 votes|1 vote/,/Small.C ap|Small.Cap Breadth/i,/Term premium only/i]);
 await open('#researchLinks [data-open-reading=intelEvidence]',[/Independent episodes|Insufficient Historical Evidence/i,/Prospective Model-Only Ledger/i,/15 independent episodes/i,/No values are interpolated/i]);
 await p.click('#researchLinks a[href="#marketBackdrop"]');
 assert.equal(await p.innerText("#backdropState"),"Mixed");
 assert.equal(await p.locator("#backdropPillars dd").count(),4);
 await p.click("#boardToggle");
 for(const r of await p.locator(".sb-row").all()){
 const val=await r.locator('[data-col="Reading"]').innerText(),name=await r.locator('.sb-name b').innerText();
 await r.focus();await p.keyboard.press("Enter");
 const proof=await p.locator("#sheet[open] .sb-observation").innerText();
 assert(proof.includes(name)&&proof.includes(val)&&proof.includes("2026-12-24"),[name,val,proof].join("|"));
 await p.keyboard.press("Escape");assert(await r.evaluate(n=>n===document.activeElement));
 }
 console.log(w,"25 exact row names, readings, dates and focus returns");
 await p.goto(origin+"/history?mode=quant&model=low-turnover&date=2026-12-24",{waitUntil:'networkidle'});
 assert.match(await p.innerText("#domainWeight"),/0% live weight/);assert.equal(await p.locator('.sb-row:has-text("Comparison")').count(),2);
 assert.equal(await p.locator('.sb-row:has-text("Governing")').count(),0);
 await p.click('[data-view=client]');assert.equal(await p.locator('#boardToggle').count(),0);assert.match(await p.innerText('#domainWeight'),/Month-End.*50%/);
 await p.click('[data-view=quant]');assert.equal(await p.locator('.sb-row').count(),25);
 console.log(w,"Comparison then Client then Quant");
 missing=forced=true;await p.goto(origin+'/?mode=quant',{waitUntil:'networkidle'});
 await p.click("#intelFactors summary");
 assert.doesNotMatch(await p.innerText('#intelligence'),/Breadth 3\/9|wider sector/i);
 assert.match(await p.innerText('#intelligence'),/Sector count unavailable/);
 assert.match(await p.innerText('.sb-row[data-metric=sectors]'),/Unavailable/i);
 assert.match(await p.innerText('.ov-position'),/50%/);
 console.log(w,"Missing sector grid withheld count and retained conditional projection");
 assert.deepEqual(errors,[]);await p.close();
 }
 }finally{await browser.close();db.close()}
})()
