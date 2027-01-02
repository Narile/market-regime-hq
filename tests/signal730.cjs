// Offline visual fixtures. These are presentation states, never forecasts.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
const {audit}=require("./design.cjs");
const verified=require("./verified-close.cjs")();
const config=require("../seed/hq_signal_radar_14families_config.json");
const day=verified.day;
const shots=process.env.HQ_RADAR_SCREENSHOTS;
const cases={calm:[],air:[0],bear:[2,3,4],washout:[12,13],stale:[],cooldown:[2],mismatch:[]};
function fixture(name){
 const families=config.signal_families.map((f,i)=>{
  const paused=name==="stale"&&[1,5].includes(i),active=cases[name].includes(i);
  const levels=Array.from({length:63},(_,j)=>j===17?null:paused&&j>=60?null:
    Math.round(30+12*Math.sin((j+i)*.25)+5*Math.cos(j*.62)+(active?Math.max(0,j-54)*6:0)));
  return {...f,formula:f.trigger_expression,message:f.alert_message,outcome:f.target_outcome,horizon:f.horizon_days,
    status:paused?"stale":"ready",active:paused?null:active,fired:active&&name!=="cooldown",
    fired_date:active?(name==="cooldown"?"2026-12-23":day):null,remaining:active?f.cooldown_days-(name==="cooldown"?1:0):0,
    levels,level:levels.at(-1)};
 });
 return {day:name==="mismatch"?"2026-12-23":day,status:"available",weight:0,changes_the_share:false,families};
}
(async()=>{
 const {get,faults,db}=await require("./ui-fixture.cjs")();
 const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 try{
 for(const mode of ["quant","client"]){
  const p=await browser.newPage({offline:true,serviceWorkers:"block",viewport:{width:390,height:844},reducedMotion:"reduce"});
  await p.clock.setFixedTime(new Date(Date.now()));
  p.setDefaultTimeout(12000);
  p.on("pageerror",e=>faults.push(e.message));
  let name="calm",requests=0;
  await p.route("**/*",async r=>{
   const u=new URL(r.request().url());
   assert.equal(u.origin,"https://hq.test");assert.equal(r.request().method(),"GET");
   if(["/api/eod-cross-check","/api/price-evidence"].includes(u.pathname))return r.fulfill({json:verified});
   if(u.pathname==="/api/research/signal-radar"){
     requests++;
     return r.fulfill({json:name.startsWith("close")?{status:"unavailable",weight:0,changes_the_share:false}:fixture(name)});
   }
   if(u.pathname==="/api/research/signal-close"){
     requests++;
     const families=config.signal_families.map((f,i)=>{
       const status=[3,6].includes(i)?"definition":i===5?"stale":i===13?"missing":"ready";
       return {id:f.id,name:f.name,horizon:f.horizon_days,status,active:status==="ready"?i===1:null,
         missing:i===5?["MOVE history"]:i===13?["XLY / XLP history"]:[]};
     });
     return r.fulfill({json:{status:"close",day:name==="closeWrongDate"?"2026-12-23":day,
       secondary:"delayed",alerts:false,weight:0,changes_the_share:false,families,
       sources:[{symbol:"SPY",source:"Tiingo",day},{symbol:"DFII10",source:"FRED DFII10",day:"2026-12-23"}]}});
   }
   const x=await get(u.pathname+u.search,mode);
   return r.fulfill({status:x.status,headers:Object.fromEntries(x.headers),body:Buffer.from(await x.arrayBuffer())});
  });
  const radar=p.locator("[data-sr]"), banners=radar.locator('[data-sr-type="alert"]'),tiles=radar.locator('[data-sr-type="tile"]');
  await p.goto("https://hq.test/?mode="+mode+(mode==="quant"?"&today=home":""));
  if(mode==="client"){
    await p.locator(".gd-answer").first().waitFor(); await p.waitForLoadState("networkidle");
    assert.equal(await radar.count(),0);assert.equal(requests,0);
    console.log("Guide excludes radar markup and requests");await p.close();continue;
  }
  for(const key of Object.keys(cases)){
    name=key;
    if(key!=="calm")await p.reload();
    await p.waitForLoadState("networkidle");
    if(key==="mismatch"){
      await radar.locator("summary").click();
      assert.equal(await radar.getByText("Definition pending",{exact:true}).count(),2);
      assert.equal(await radar.getByText(/sessions · Awaiting data/).count(),12);
      await radar.getByText(/Signal Radar paused.*No verified edition for this close/).waitFor();assert.doesNotMatch(await radar.innerText(),/All Clear/);continue;
    }
    const summary=radar.locator("summary");
    try{await summary.waitFor();}catch(e){console.error((await p.locator("#reader").innerText()).slice(0,380),faults,requests);throw e;}
    assert.equal(await banners.count(),name==="cooldown"?0:cases[name].length);
    assert.equal(await tiles.count(),14);
    assert.equal(await tiles.first().isVisible(),false);
    assert.equal((await summary.innerText()).includes("All Clear"),name==="calm");
    for(const width of [320,390,1280]){
     await p.setViewportSize({width,height:width===1280?850:844});
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     if(shots&&width===390)await radar.screenshot({path:shots+"/"+name+".png"});
    }
    if(await banners.count()){
      assert.deepEqual(await banners.evaluateAll(xs=>xs.map(x=>x.dataset.srTone)),cases[name].map(i=>config.signal_families[i].tone));
      await banners.first().click();
      const sheet=p.locator("#sheet");
      await sheet.waitFor();
      assert.equal(await sheet.locator("[data-sr-formula]").textContent(),config.signal_families[cases[name][0]].trigger_expression);
      assert.equal(await sheet.locator("[data-sr-bar]").count(),2);
      assert.equal(await sheet.locator("svg path[stroke-dasharray]").count(),1);
      assert.match(await sheet.innerText(),/0% allocation weight/);
      if(shots&&name==="air")await sheet.screenshot({path:shots+"/inspect.png"});
      await p.keyboard.press("Escape");
    }
    await summary.focus();await p.keyboard.press("Enter");
    await tiles.first().waitFor();
    if(name==="stale")assert.equal(await radar.getByText("Data stale — paused",{exact:true}).count(),2);
    if(name==="cooldown")assert.match(await radar.innerText(),/62 sessions left/);
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:844});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if(shots&&width===1280&&["calm","stale"].includes(name))await radar.screenshot({path:shots+"/"+name+"-expanded.png"});
    }
    if(["calm","stale","air","washout","bear"].includes(name)){
      const previous=await p.evaluate(()=>document.documentElement.dataset.theme);
      await p.setViewportSize({width:390,height:844});
      for(const theme of ["daylight","original","ft-paper","obsidian-gold"]){
        await p.evaluate(v=>document.documentElement.dataset.theme=v,theme);
        await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await tiles.first().waitFor();
        const issues=await p.evaluate(audit);
        assert.deepEqual(issues,[],name+" / "+theme+" "+issues.join(", "));
      }
      await p.evaluate(v=>document.documentElement.dataset.theme=v,previous);
      await tiles.first().waitFor();
    }
    if(name==="calm"){
      await tiles.first().focus();await p.keyboard.press("Enter");await p.locator("#sheet").waitFor();
      assert.match(await p.locator("#sheet").innerText(),/Study alert if triggered/);
      await p.keyboard.press("Escape");
    }
    console.log("PASS",name);
  }
  name="close";await p.reload();
  const latest=radar.locator("summary").first();
  await latest.getByText("1 active · 9 off · 4 paused").waitFor();
  await latest.focus();await p.keyboard.press("Enter");
  assert.equal(await banners.count(),0);
  assert.equal(await radar.getByText("Off",{exact:true}).count(),9);
  assert.equal(await radar.getByText("Active",{exact:true}).count(),1);
  assert.equal(await radar.getByText("Pending",{exact:true}).count(),2);
  assert.match(await radar.innerText(),/Yahoo cross-check delayed/);
  assert.match(await radar.innerText(),/MOVE history/);
  await radar.getByText("Sources and dates").click();
  assert.match(await radar.innerText(),/FRED DFII10 · Dec 23/);
  for(const width of [320,390,1280]){
    await p.setViewportSize({width,height:844});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(await p.evaluate(audit),[]);
    if(shots&&width===390)await radar.screenshot({path:shots+"/close.png"});
  }
  name="closeWrongDate";await p.reload();
  await latest.getByText("Awaiting a verified close").waitFor();
  assert.equal(await radar.getByText("Off",{exact:true}).count(),0);
  console.log("PASS verified primary, dates, no alert and no false off");
  await p.close();
 }
 assert.deepEqual(faults,[]);
 console.log("PASS verified-day mismatch, 320/390/1280, keyboard, offline");
 }finally{await browser.close();db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
