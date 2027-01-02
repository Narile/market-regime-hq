// The signal board, on Home and on its own page. Offline presentation states,
// never forecasts. HQ_BOARD_SHOTS=folder also saves pictures.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
const {audit}=require("./design.cjs");
const verified=require("./verified-close.cjs")();
const config=require("../seed/hq_signal_radar_v741_18families_config.json");
const day=verified.day, shots=process.env.HQ_BOARD_SHOTS, themes=["original","daylight","ft-paper","obsidian-gold"];
const undefinedNow=new Set(["w4_four_pillar_stress_zscore","w2_yc_uninversion_bear"]);
// signals on by index, the stress states, then anything unusual.
const cases={
  calm:{on:[],half:true,pills:["WORKING","CALM_CHOP"],shock:"Calm",stress:"Neutral",hedge:"Quiet"},
  slide:{on:[2,3,4,5,7,8,9,11,15],pills:["FAILING","ELEVATED"],shock:"Muted",stress:"Macro shock",hedge:"Bond hedge risk",legs:{dfii10_shock:true,dxy_surge:true,credit_red:true,def_seq_lead:true,dxy_six:true,gold_above:true}},
  washout:{on:[5,7,8,9,10,12,13,16,17],shock:"Muted",stress:"Washout bounce",hedge:"Quiet",legs:{eq_washout:true}},
  recent:{on:[],recent:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17],shock:"Calm",stress:"Neutral",hedge:"Quiet"},
  // A night when the index prices are late, and the service as it was in v7.3.0.
  partial:{on:[2],wait:[0,1,9,11,12,13,14,15,16],shock:"Muted",stress:"Neutral",hedge:"Quiet"},
  older:{on:[4],old:true,shock:"Muted",stress:"Neutral",hedge:"Quiet"},
  noedition:{missing:true,shock:"Air pocket",stress:"Neutral",hedge:"Quiet"},
  otherday:{on:[2],other:true,hold:true},
};
const wave=(i,j)=>Math.round(300+110*Math.sin((j+i*9)*.21)+60*Math.cos(j*.5+i))/10;
function radar(c){
  if(c.missing)return {status:"unavailable",weight:0,changes_the_share:false};
  const families=config.signal_families.slice(0,c.old?14:18).map((f,i)=>{
    const defined=!c.old||!undefinedNow.has(f.id),ready=defined&&!c.wait?.includes(i),on=ready&&c.on.includes(i),recent=c.recent?.includes(i);
    const levels=Array.from({length:63},(_,j)=>!ready||j<6?null:on?Math.min(92,wave(i,j)*.9+Math.max(0,j-48)*5):Math.min(46,wave(i,j)));
    if(on)levels[62]=Math.max(60,levels[62]);
    return {...f,formula:f.trigger_expression,message:f.alert_message,outcome:f.target_outcome,horizon:f.horizon_days,status:ready?"ready":defined?"pending":"definition",...(f.silent_precursor_substatus&&{precursor:ready?!!c.half:null}),
      active:ready?on:null,fired:on&&i%2===1,fired_date:on?(i%2?day:"2026-12-16"):recent?"2026-12-10":null,remaining:on?f.cooldown_days:recent?Math.max(11,f.cooldown_days-10):0,levels,level:levels.at(-1)};
  });
  return {day:c.other?"2026-12-23":day,status:"available",weight:0,changes_the_share:false,families,...(c.pills&&{pills:[{id:"pill_bond_hedge_state",state:c.pills[0]},{id:"pill_vol_tape_state",state:c.pills[1]}]})};
}
const legs=Object.fromEntries("core_green baa_wide vix_elev rsp_lag xly_lag iwm_lag dfii10_shock dxy_surge move_spike credit_red def_seq_lead eq_washout dxy_six gold_above bond_gold".split(" ").map(k=>[k,false]));
const stress=(c,core)=>c.hold?{status:"On hold"}:{day,weight:0,changes_the_share:false,status:"Ready",transition:true,core,states:{shock:c.shock,stress:c.stress,hedge:c.hedge},
  legs:{...legs,...c.legs},as_of:{SPY:day},sources:{SPY:"Tiingo EOD"}};

(async()=>{
 const {get,faults,db}=await require("./ui-fixture.cjs")();
 const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 const open=async(mode,motion="reduce")=>{
  const p=await browser.newPage({serviceWorkers:"block",viewport:{width:390,height:844},reducedMotion:motion});
  await p.clock.setFixedTime(new Date(Date.now()));
  p.setDefaultTimeout(12000);p.on("pageerror",e=>faults.push(e.message));
  p.state={name:"calm",requests:0};
  await p.route("**/*",async r=>{
   const u=new URL(r.request().url());
   assert.equal(u.origin,"https://hq.test");assert.equal(r.request().method(),"GET");
   if(["/api/eod-cross-check","/api/price-evidence"].includes(u.pathname))return r.fulfill({json:verified});
   if(u.pathname==="/api/research/signal-radar"){p.state.requests++;return r.fulfill({json:radar(cases[p.state.name])});}
   if(u.pathname==="/api/research/signal-close"){
     const name=p.state.name;
     if(!name.startsWith("close"))return r.fulfill({json:{status:"unavailable"}});
     assert.equal(r.request().headers().cookie,undefined);
     const families=config.signal_families.slice(0,14).map((f,i)=>{
       const status=[3,6].includes(i)?"definition":i===5?"stale":i===13?"missing":"ready";
       return {id:f.id,name:f.name,horizon:f.horizon_days,status,active:status==="ready"?i===1:null,
         missing:i===5?["MOVE history"]:i===13?["XLY / XLP history"]:[]};
     });
     return r.fulfill({json:{status:"close",day:name==="closeWrongDate"?"2026-12-23":day,
       secondary:"delayed",alerts:false,weight:0,changes_the_share:false,families,
       sources:[{symbol:"SPY",source:"Tiingo",day},{symbol:"DFII10",source:"FRED DFII10",day:"2026-12-23"}]}});
   }
   if(u.pathname==="/api/research/regime-radar"){
    // The stress radar must agree with the close on screen, or it is on hold.
    const snap=await (await get("/api/regime-snapshot",mode)).json(),x=snap.today?.crossing;
    return r.fulfill({json:stress(cases[p.state.name],{trend:x?.trend?.pass??true,credit:x?.credit?.pass??false})});
   }
   const x=await get(u.pathname+u.search,mode);
   return r.fulfill({status:x.status,headers:Object.fromEntries(x.headers),body:Buffer.from(await x.arrayBuffer())});
  });
  return p;
 };
 const wait=async p=>{await p.waitForLoadState("networkidle");await p.waitForTimeout(250);};
 const go=async(p,hash)=>{await p.evaluate(h=>{location.hash=h;},hash);await p.waitForTimeout(300);};
 try{
  {
   const p=await open("client");
   await p.goto("https://hq.test/?mode=client");await p.locator(".gd-answer").first().waitFor();await wait(p);
   assert.equal(await p.locator("[data-sb]").count(),0);assert.equal(p.state.requests,0);
   console.log("PASS Guide has no board and asks for no signals");await p.close();
  }
  const p=await open("quant"),home=p.locator('[data-sb="home"]'),board=p.locator('[data-sb="page"]'),tile=id=>board.locator('[data-sb-id="'+id+'"]');
  const facts=()=>board.locator("[data-sb-id]").evaluateAll(xs=>Object.fromEntries(xs.map(x=>[x.dataset.sbId,x.dataset.sbState])));
  const load=async name=>{p.state.name=name;await p.goto("about:blank");await p.goto("https://hq.test/?mode=quant&today=home");await p.waitForFunction(()=>document.documentElement.dataset.radar);await wait(p);};
  const expected={
   calm:[/All off/,/Closest to turning on/],slide:[/^Signal board\s*11 on/,/and 9 more/],washout:[/10 on/,/more/],recent:[/All off/,/18 turned on recently/],partial:[/1 on/,/Flight to safety/],older:[/1 on/,/Gold surge/],noedition:[/1 on/,/Air pocket/],otherday:[/No readings yet/,/wait for a verified close/]};
  let places;
  for(const name of Object.keys(cases)){
   await load(name);
   const text=await home.innerText();
   for(const find of expected[name])assert.match(text,find,name+" "+text);
   assert.equal(await home.locator("[data-mini] [data-sb-state]").count(),23);
   if(shots){await home.scrollIntoViewIfNeeded();await p.screenshot({path:shots+"/phone-"+name+".png"});}
   if(shots)await home.screenshot({path:shots+"/home-"+name+".png"});
   await home.locator("a").first().click();await board.waitFor();await p.waitForTimeout(300);
   if(shots)await p.screenshot({path:shots+"/full-"+name+".png"});
   const now=await facts();
   assert.equal(Object.keys(now).length,23);
   if(!["noedition","otherday"].includes(name))config.signal_families.forEach((f,i)=>assert.equal(now[f.id],
     cases[name].wait?.includes(i)||cases[name].old&&(i>13||undefinedNow.has(f.id))?"none":cases[name].on.includes(i)?"on":cases[name].recent?.includes(i)?"recent":"off",name+" "+f.id));
   if(name==="otherday")assert(Object.values(now).every(x=>x==="none"),"another day never lights the board");
   if(name==="noedition"){assert.equal(now.w1_core_green_air_pocket,"on");assert.equal(now.w4_flight_to_safety_shock,"none");assert.doesNotMatch(await board.innerText(),/All off/);}
   if(name==="slide"){assert.equal(now.macro,"on");assert.equal(now.sequence,"recent");assert.equal(now.hedge,"on");assert.match(await board.innerText(),/not 11 separate warnings/);}
   // The header never says plain "Verified" while a live signal is waiting.
   const head=await p.innerText("#closeSummary"),words=await board.innerText();
   if(name==="partial"){assert.match(head,/^Core verified/);assert.match(words,/Radar: 14 of 23 ready\. 9 waiting/);assert.match(await p.textContent("#closeReasons"),/Radar: 14 of 23 ready/);}
   else if(name==="noedition")assert.match(head,/^Core verified/);
   else if(name==="older"){assert.match(head,/^Verified/,"a signal nobody calculates yet does not hold the header");assert.match(words,/6 signals are not live yet/);}
   else if(name!=="otherday")assert.match(head,/^Verified/);
   if(name==="calm"){assert.match(words,/1 of 2 met/);assert.match(words,/Backdrop[\s\S]*Bond hedge\s*Working[\s\S]*Volatility\s*Calm/);}
   if(name==="slide")assert.match(words,/Bond hedge\s*Failing[\s\S]*Volatility\s*High/);
   if(name==="older")assert.doesNotMatch(words,/Backdrop/);
   // A place belongs to a signal, whatever the market does.
   const at=await board.locator("[data-sb-id]").evaluateAll(xs=>xs.map(x=>x.dataset.sbId+x.getAttribute("style")).sort().join());
   places??=at;assert.equal(at,places,"squares never move");
   for(const width of [320,390,768,1280]){
    await p.setViewportSize({width,height:844});
    const wrong=await board.evaluate(el=>{
     const out=[],xs=[...el.querySelectorAll("[data-sb-id]")],r=xs.map(x=>x.getBoundingClientRect());
     if(document.documentElement.scrollWidth>innerWidth+1)out.push("scrolls sideways");
     const close=document.querySelector("#closeSummary").getBoundingClientRect(),mode=document.querySelector(".view-picker").getBoundingClientRect();
     if(close.right>innerWidth||Math.min(mode.right,close.right)-Math.max(mode.left,close.left)>0&&Math.min(mode.bottom,close.bottom)-Math.max(mode.top,close.top)>0)out.push("the header is crowded");
     xs.forEach((x,i)=>{
      const a=r[i],b=x.querySelector("b");
      const [num,when]=["strong","small"].map(k=>x.querySelector(k)).map(e=>{if(!e||getComputedStyle(e).display==="none"||!e.textContent)return null;const q=document.createRange();q.selectNodeContents(e);return q.getBoundingClientRect();});
      if(num&&when&&Math.min(num.right,when.right)>Math.max(num.left,when.left)&&Math.min(num.bottom,when.bottom)-Math.max(num.top,when.top)>1)out.push("the number covers the date on "+x.dataset.sbId);
      if(a.width<44||a.height<44)out.push("small "+x.dataset.sbId+" "+Math.round(a.width)+"x"+Math.round(a.height));
      if(x.scrollHeight>x.clientHeight+1||b.scrollWidth>b.clientWidth+1||x.scrollWidth>x.clientWidth+1||b.getBoundingClientRect().right>a.right-3)out.push("clipped "+x.dataset.sbId+" "+[x.scrollWidth-x.clientWidth,x.scrollHeight-x.clientHeight,b.scrollWidth-b.clientWidth,x.innerText,Math.round(a.width),Math.round(a.height)]);
      // No word is ever cut in two.
      const t=b.firstChild,cut=document.createRange();
      for(const w of t.data.matchAll(/[^\s-]+/g)){cut.setStart(t,w.index);cut.setEnd(t,w.index+w[0].length);if(cut.getClientRects().length>1)out.push("splits "+w[0]);}
      for(let j=i+1;j<r.length;j++)if(Math.min(a.right,r[j].right)-Math.max(a.left,r[j].left)>1&&Math.min(a.bottom,r[j].bottom)-Math.max(a.top,r[j].top)>1)out.push("overlap "+x.dataset.sbId+" "+xs[j].dataset.sbId);
     });
     return out;
    });
    assert.deepEqual(wrong,[],name+" "+width);
    if(shots&&[390,1280].includes(width))await p.screenshot({path:shots+"/board-"+name+"-"+width+".png",fullPage:true});
   }
   await p.setViewportSize({width:390,height:844});
   for(const theme of themes){
    await p.evaluate(v=>document.documentElement.dataset.theme=v,theme);await p.waitForTimeout(60);
    assert.deepEqual(await p.evaluate(audit),[],name+" / "+theme);
    if(shots&&name==="slide")await p.screenshot({path:shots+"/theme-"+theme+".png"});
   }
   await p.evaluate(()=>document.documentElement.dataset.theme="original");
   console.log("PASS",name);
  }
  for(const name of ["close","closeWrongDate"]){
   cases[name]={missing:true,hold:true};
   await load(name);await home.locator("a").first().click();await board.waitFor();await p.waitForTimeout(300);
   const states=await facts();
   if(name==="close"){
    assert.equal(states.w1_real_yield_dollar_shock,"on");
    assert.equal(states.w2_persistent_bear_credit_move,"none");
    assert.match(await board.innerText(),/Yahoo cross-check delayed/);
    await tile("w2_persistent_bear_credit_move").click();await p.locator("#sheet").waitFor();
    assert.match(await p.innerText("#sheet"),/MOVE history/);await p.keyboard.press("Escape");
   }else assert(Object.values(states).every(x=>x==="none"));
   console.log("PASS",name);
  }
  // Opening a light explains it and changes nothing.
  await load("slide");await go(p,"signals/matrix");const before=await facts();
  await tile("w4_flight_to_safety_shock").focus();await p.keyboard.press("Enter");await p.locator("#sheet").waitFor();
  const sheet=await p.locator("#sheet").innerText();
  assert.match(sheet,/On since Dec 16\.[\s\S]*In 11 of 14 past cases, stocks fell 10% or more within 3 months[\s\S]*about 3 in 14[\s\S]*Desk note[\s\S]*No say in the target/);
  assert.equal(await p.locator("#sheet [data-sb-dots]").first().locator("i[data-hit]").count(),11);
  assert.equal(await p.locator("#sheet [data-sr-formula]").textContent(),config.signal_families[2].trigger_expression);
  if(shots)await p.screenshot({path:shots+"/sheet.png"});
  await p.keyboard.press("Escape");
  assert.deepEqual(await facts(),before);
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.sbId),"w4_flight_to_safety_shock","focus returns to the square");
  for(const id of ["macro","sequence","w4_four_pillar_stress_zscore","w5_high_altitude_vol_churn","w7_flagship_vol_storm","w7_gold_real_yield_bull"]){await tile(id).click();await p.locator("#sheet").waitFor();assert.deepEqual(await p.evaluate(audit),[]);if(shots)await p.screenshot({path:shots+"/sheet-"+id+".png"});await p.keyboard.press("Escape");}
  await p.close();
  console.log("PASS open, close, keyboard");
  // A light is steady, whatever the motion setting.
  const m=await open("quant","no-preference");m.state.name="slide";
  await m.goto("https://hq.test/?mode=quant&today=home#signals/matrix");await wait(m);
  assert(await m.locator("[data-sb-id]").evaluateAll(xs=>xs.length===23&&xs.every(x=>getComputedStyle(x).animationName==="none")));
  await m.close();
  assert.deepEqual(faults,[]);
  console.log("PASS signal board");
 }finally{await browser.close();db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
