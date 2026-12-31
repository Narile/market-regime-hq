// Focused synthetic browser test for the expanded evidence, including the
// rare inconsistent-vector case that a verified-close fixture cannot cover.
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
const {audit}=require('./design.cjs');
const day='2026-12-24';
const raw=[.3,.31,.2,.1,.12],constrained=[.3,.31,.16,.1,.16];
const order_review=Object.fromEntries(['candidate','benchmark','smoothed_rate','trend_distance','continuous'].map(name=>
  [name,{raw,constrained,count:1,checked:['17/126 >= 18/126','18/126 >= 20/126','17/126 >= 20/126','20/252 >= 20/126'],violations:['20/252 < 20/126']}]));
const summary={tested:1,groups:1,unique_events:0,pending:1,support:'INSUFFICIENT_SUPPORT',
  scores:Object.fromEntries(Object.keys(order_review).map(name=>[name,{predicted:.3,observed:0,brier:.09,logLoss:.3567}]))};
const data={day,status:'RECORDED',schema_version:'hq-ew-v1.0.0',changes_the_share:false,allocation_authority_pct:0,engine_contract:{overlay_live_weight:0},
  telemetry:{record_meta:{as_of_close_date:day,status:'FORECAST',verification_passed:true},
    context_state:{scheduled_equity_pct:100,trend_light:'GREEN',credit_light:'GREEN'},
    channel_1_escalation_prob:{candidate_prob:.3,benchmark_prob_lights_sma200_vix:.3,ci_95:[.01,.9],n_effective_positive_episodes:2}},
  comparison:{status:'ISSUED',order:true,forward:true,order_review,observation:{day,issued:true,share:100,raw:Object.fromEntries(Object.keys(order_review).map(m=>[m,raw])),abstentions:[]},evaluation:{raw:[summary],constrained:[summary]}}};
(async()=>{
  const {get,db,faults}=await require('./ui-fixture.cjs')();
  const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
  try{
    const page=await browser.newPage({serviceWorkers:'block',reducedMotion:'reduce'});
    page.on('pageerror',e=>faults.push(e.message));
    await page.clock.setFixedTime(new Date(Date.now()));
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!=='https://hq.test')return route.abort();
      if(u.pathname==='/api/research/early-warning')return route.fulfill({json:data});
      if(u.pathname==='/api/eod-cross-check')return route.fulfill({json:require('./verified-close.cjs')()});
      const res=await get(u.pathname+u.search,'quant');
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    for(const theme of ['daylight','original','ft-paper','obsidian-gold']){
      await page.goto('https://hq.test/?mode=quant&today=home&theme='+theme);
      await page.waitForLoadState('networkidle');
      await page.evaluate(()=>location.hash='research/early-warning');
      await page.getByText('Forecast comparison',{exact:true}).waitFor({timeout:8000}).catch(async e=>{
        console.error(page.url(),(await page.locator('body').innerText()).slice(0,1200),faults);
        throw e;
      });
      await page.locator('[data-fold="ew-controls"] summary').first().click();
      await page.locator('[data-fold="ew-order-candidate"] summary').first().click();
      const text=await page.locator('#reader').innerText();
      assert(text.includes('ordering conflicts')&&text.includes('20/252')===false);
      assert(text.includes('20% in 252 sessions below 20% in 126 sessions'));
      assert(text.includes('original · 16.0% constrained'));
      await page.evaluate(()=>document.querySelectorAll('[data-fold^="ew-summary-"]').forEach(d=>d.open=true));
      for(const width of [320,390,1280]){
        await page.setViewportSize({width,height:844});
        for(const fault of await page.evaluate(audit))faults.push([theme,width,fault].join(' '));
      }
    }
    assert.deepEqual(faults,[]);
    console.log('Forecast comparison · 4 themes × 3 widths · order conflict, untouched original, constrained copy and separate score rows.');
  }finally{await browser.close();db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
