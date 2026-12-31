const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs");
(async()=>{
  const {get,db,faults}=await require("./ui-fixture.cjs")();
  const check=await (await get("/api/provider-health","quant")).json();
  const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
  fs.mkdirSync(".tmp/feeds",{recursive:true});
  try {
    for(const [width,height] of [[390,844],[1280,800]]){
      const p=await browser.newPage({viewport:{width,height},offline:true,serviceWorkers:"block"});
      p.on("pageerror",e=>faults.push(e.message));p.on("console",m=>{if(m.type()==="error")faults.push(m.text())});
      await p.route("**/*",async r=>{
        const u=new URL(r.request().url());
        if(u.origin!=="https://dashboard.test"||u.pathname!=="/feed-health")return r.abort();
        const res=await get("/feed-health","quant");
        return r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
      });
      for(const state of ["empty","complete"]){
        if(state==="complete"&&width===390){
          for(const {symbol} of check.etfs)db.prepare("INSERT INTO hq_feed_windows VALUES(?,?,?,?,?)").run(symbol,check.day,check.day+"T23:00:00Z","Tiingo EOD","[]");
          for(const {symbol} of check.economy)db.prepare("INSERT INTO hq_observation_cache VALUES(?,?,?,?)").run(symbol,check.day,check.day+"T22:00:00Z","observation_date,"+symbol+"\n"+check.day+",1.00");
          db.prepare("INSERT INTO hq_feed_checks VALUES(?,?,?,?)").run(check.day,1,Math.floor(Date.now()/1000),JSON.stringify(Object.fromEntries(check.indices.map(({symbol})=>[symbol,{source:symbol==="^MOVE"?"Yahoo Finance":"Cboe",through:check.day}]))));
        }
        await p.goto("https://dashboard.test/feed-health");
        await p.locator(".hm-row").first().waitFor();
        assert.equal(await p.locator(".hm-row").count(),33);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
        assert.equal(await p.locator(".hm-row").evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)),true);
        if(state==="complete") {
          assert.match(await p.locator(".hm-big").innerText(),/18 of 18/);
          await p.screenshot({path:".tmp/feeds/"+width+".png",fullPage:true});
        }
      }
      console.log(width,"px provider view OK");
    }
    assert.deepEqual(faults,[]);
  }finally{await browser.close();db.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
