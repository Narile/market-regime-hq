// UI-only simulation: inject readings at the presentation boundary in a
// disposable copy of the document. Do not alter the worker or network state.
const assert=require("node:assert/strict"), {chromium}=require("playwright");
(async()=>{
  const {get,db,faults}=await require("./ui-fixture.cjs")();
  const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
  try {
    for (const [width,mode] of [[390,"quant"],[1280,"quant"],[390,"client"],[1280,"client"]]){
      const p=await browser.newPage({viewport:{width,height:844},offline:true,serviceWorkers:"block",reducedMotion:"reduce"});
      p.setDefaultTimeout(12000);
      await p.clock.setFixedTime(new Date(Date.now()));
      p.on('pageerror',e=>faults.push(e.message));
      await p.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!=="https://hq.test")throw Error("Unexpected request");
        if(url.pathname==="/api/eod-cross-check")return route.fulfill({json:require("./verified-close.cjs")()});
        const res=await get(url.pathname+url.search,mode);
        let body=Buffer.from(await res.arrayBuffer());
        if(url.pathname==="/"){
          const marker="const all = rows || thresholdRadar.snapshot(b);";
          const html=body.toString();
          assert(html.includes(marker));
          body=html.replace(marker,marker+`
            if(sessionStorage.getItem("crossingFixture")){
              const input=JSON.parse(sessionStorage.getItem("crossingFixture"));
              for (const z of all) if(Object.hasOwn(input,z.key)){
                const [v,then]=input[z.key];
                Object.assign(z,{proof:null,historical:null,m:{},provisional:false,values:[v],
                  reading:{...z.reading,previousDate:dates[idx-1],then}});
              }
            }
          `);
        }
        return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body});
      });
      const load=async()=>{
        await p.waitForLoadState("networkidle");
        await p.locator('#reader [href="#signals/crossings"]').last().waitFor();
        assert.deepEqual(faults,[]);
        assert.doesNotMatch(await p.innerText("body"),/context score|overall market mood/i);
        assert.equal(await p.locator('[title*="context score" i], [data-inspect="score"]').count(),0);
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      };
      await p.goto("https://hq.test/?mode="+mode+"&today=home");
      await load();
      const target=await p.locator(mode==="quant"?"#home-target":".gd h2").innerText();
      console.log(width,mode,(await p.innerText("#reader")).replace(/\s+/g," ").slice(0,214));
      if(mode==="quant"){
        const data={trend:[1,2],credit:[-1,66],bondVol:[11,6],premium:[30,30],commodities:[1,1],TOTCI:[0,0],DRTSCILM:[10,10]};
        await p.evaluate(v=>{localStorage.removeItem("hq_crossings_v1");sessionStorage.setItem("crossingFixture",JSON.stringify(v))},data);
        await p.reload();await load();
        const feed=p.locator('#home-target + details');
        assert.match(await feed.innerText(),/3 fresh crossings/);
        assert.equal(await p.innerText('#destinations [data-page=today] b'),"3");
        await feed.locator("summary").first().click();
        const group=feed.locator("details");
        assert.match(await group.innerText(),/Shared Shock: 3 readings crossed/);
        await group.locator("summary").click();
        assert.match(await group.innerText(),/0% weight/);
        assert.equal(await group.locator('[data-ack]').count(),3);
        if(process.env.HQ_ATTENTION_SCREENSHOTS)await p.screenshot({path:"../checks/shock-"+width+".png"});
        await group.locator('[aria-label="Acknowledge Equity trend"]').click();
        await p.reload();await load();
        assert.match(await feed.innerText(),/2 fresh crossings/);
        await feed.locator("summary").first().click();
        await feed.locator('[href="#signals/crossings/credit"]').click();
        await p.locator('[data-view="crossings"]').waitFor();
        assert.match(await p.innerText("#reader"),/Credit health.*50%/s);
        await p.click('[data-view="crossings"] a[href="#signals/crossings"]');
        await p.getByRole("heading",{name:"Attention feed",exact:true}).waitFor();
        await p.click('[aria-label="Acknowledge Credit health"]');
        await p.click('[aria-label="Acknowledge Bond volatility"]');
        assert.match(await p.innerText("#reader"),/All clear — 0 fresh crossings/);
        assert.match(await p.innerText("#reader"),/2 Active · 1 Near/);
        data.trend=[-0.02,2];
        await p.evaluate(v=>sessionStorage.setItem("crossingFixture",JSON.stringify(v)),data);
        await p.click('#destinations [data-page="today"]');
        await p.reload();await load();
        assert.match(await feed.innerText(),/1 fresh crossing/);
        assert.equal(await p.innerText('#home-target'),target);
        await p.evaluate(()=>location.hash="signals/thresholds");
        await p.locator('[data-view="thresholds"]').waitFor();
        assert.equal(await p.locator('[data-key="score"]').count(),0);
        assert.doesNotMatch(await p.innerText("body"),/context score|overall market mood/i);
      }
      await p.locator('#reader [href="#signals/crossings"]').last().click();
      await p.locator('[data-view="crossings"]').waitFor();
      const t=await p.innerText("#reader");
      assert.match(t,/of 3 active/);assert.match(t,/0% weight/);
      assert.doesNotMatch(t,/context score|overall market mood/i);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      console.log(width,mode,"crossings and navigation passed");
      await p.close();
    }
    assert.deepEqual(faults,[]);
  }finally{await browser.close();db.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
