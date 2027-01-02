// In-memory Worker and synthetic observations. No live requests or credentials.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
const verified=require("./verified-close.cjs")();
(async()=>{
 const {get,faults,db}=await require("./ui-fixture.cjs")();
 const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 let requests=0;
 try{
 for(const mode of ["quant","client"]){
  const p=await browser.newPage({offline:true,serviceWorkers:"block",viewport:{width:390,height:844},reducedMotion:"reduce"});
  await p.clock.setFixedTime(new Date(Date.now()));
  p.setDefaultTimeout(35000);
  p.on("pageerror",e=>faults.push(e.message));
  p.on("console",m=>{if(["error","assert"].includes(m.type()))faults.push(m.text())});
  const sample={day:verified.day,weight:0,changes_the_share:false,status:"Ready",transition:true,
    core:{trend:true,credit:false},states:{shock:"Muted",stress:"Macro shock",hedge:"Bond hedge risk"},
    legs:{core_green:false,dfii10_shock:true,dxy_surge:true,credit_red:true,move_spike:false,def_seq_lead:false,eq_washout:true,dxy_six:true,gold_above:true,bond_gold:false},
    as_of:{DFII10:"2026-12-23","DX-Y.NYB":verified.day},sources:{DFII10:"FRED","DX-Y.NYB":"Yahoo Finance"}};
  await p.route("**/*",async r=>{
   const u=new URL(r.request().url());
   assert.equal(u.origin,"https://hq.test");assert.equal(r.request().method(),"GET");
   if(["/api/eod-cross-check","/api/price-evidence"].includes(u.pathname))return r.fulfill({json:verified});
   if(u.pathname==="/api/research/regime-radar"){requests++;return r.fulfill({json:sample});}
   const x=await get(u.pathname+u.search,mode);
   return r.fulfill({status:x.status,headers:Object.fromEntries(x.headers),body:Buffer.from(await x.arrayBuffer())});
  });
  await p.goto("https://hq.test/?mode="+mode+(mode==="quant"?"&today=home":""));
  // Guide links to it. In Quant the signal board does.
  if(mode==="quant")await p.locator('#reader [data-sb="home"] a').first().click();
  await p.locator('#reader a[href="#signals/regime"]').first().click();
  const panel=p.locator('[data-view="regime"]');
  await panel.waitFor();
  await p.waitForFunction(()=>!document.querySelector('[data-view="regime"]')?.innerText.includes("Checking the verified"));
  console.log(mode,requests,(await panel.innerText()).slice(0,315));
  assert.match(await panel.innerText(),/Macro shock/);
  assert.match(await panel.innerText(),/Muted/);
  assert.match(await panel.innerText(),/0% allocation weight/);
  await panel.locator('details[data-fold="regime-stress"] summary').focus();
  await p.keyboard.press("Enter");
  await panel.locator("details[data-fold=regime-stress]").getByText("Real yield up at least 50 bps").waitFor();
  for(const width of [320,390,1280]){
    await p.setViewportSize({width,height:width===1280?800:844});
    for(const size of [100,125]){
      await p.evaluate(n=>document.documentElement.style.fontSize=n+"%",size);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await p.evaluate(()=>document.documentElement.style.fontSize="");
    if(width===390)await p.screenshot({path:".tmp/regime-"+mode+".png",fullPage:true});
  }
  await p.reload();
  await panel.getByText("Macro shock",{exact:true}).waitFor();
  assert.doesNotMatch(await panel.innerText(),/New at this close/);
  sample.status="Data stale";sample.states={shock:"Muted",stress:"Data stale",hedge:"Data stale"};sample.transition=false;
  await p.reload();
  await panel.getByText("Data stale",{exact:true}).first().waitFor();
  assert.doesNotMatch(await panel.innerText(),/Macro shock|New at this close/);
  await p.close();
 }
 assert.deepEqual(faults,[]);
 console.log("Both views, mobile, desktop, zoom, keyboard, reload, stale and no external requests passed");
 } finally {await browser.close();db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
