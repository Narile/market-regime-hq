// Headless component regression suite. All resources come from the test
// fixture. No preview server, shared browser, user profile, or external traffic.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { mkdirSync, existsSync } = require("node:fs");
const fixture = require("./ui-fixture.cjs");

test("Rendered dock, memo, view boundaries and print layout", async (t) => {
  const { themes, viewports, screens, buildIdentity } =
    await import("../scripts/release-policy.mjs");
  const { get, faults, db, spec } = await fixture();
  t.after(() => db.close());
  const output = ".tmp/layout/" + buildIdentity().artifact;
  mkdirSync(output, { recursive: true });
  const binary =
    process.env.HQ_TEST_CHROMIUM ||
    (!existsSync(chromium.executablePath()) && existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined);
  const browser = await chromium.launch({
    executablePath: binary,
    headless: true,
  });
  t.after(() => browser.close());
  const origin = "https://dashboard.test";
  for (const [width, height] of viewports) {
    for (const theme of themes) {
      if (process.env.HQ_TEST_THEME && theme !== process.env.HQ_TEST_THEME) continue;
      const context = await browser.newContext({
        viewport: { width, height },
        serviceWorkers: "block",
        offline: true,
        reducedMotion: "reduce",
        hasTouch: width === 390,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8500);
      await page.clock.setFixedTime(new Date(Date.now()));
      page.on("pageerror", (e) => faults.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error" || m.type() === "assert")
          faults.push(m.text());
      });
      let mode, verified;
      const visit = async route => {
        await page.evaluate(value=>location.hash=value,route);
        await page.waitForFunction(v=>location.hash==="#"+v,route);
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      };
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin || request.method() !== "GET") {
          faults.push("Unexpected request " + url.pathname);
          return route.abort();
        }
        const res =
          verified && url.pathname === "/api/eod-cross-check"
            ? Response.json(require("./verified-close.cjs")())
            : await get(url.pathname + url.search, mode);
        return route.fulfill({
          status: res.status,
          headers: Object.fromEntries(res.headers),
          body: Buffer.from(await res.arrayBuffer()),
        });
      });
      for (const [path, view] of screens) {
        mode = view;
        verified = false;
        const label = [width, theme, path.slice(1) || "home", view].join("-");
        const dest = output + "/" + label;
        await page.goto(origin + path + "?mode=" + mode + "&today=a" + "&theme=" + theme);
        await page
          .locator(path === "/stress-test" ? "#results" : "#reader h2")
          .waitFor();
        await page.evaluate(() => document.fonts.ready);
        if(path==="/") {
          await page.locator("#growth .signal-data b").first().waitFor({state:"attached"});
          assert.equal(await page.locator(".context-zone .tile").count(),9);
          assert.equal(await page.locator("[data-inspect=score]").count(),0);
          assert.match(await page.locator("#growth").innerText(),view==="quant"?/Q4/:/Cooling Growth · Tighter Dollar/i);
        }
        if(path!=="/stress-test")await page.locator("#intelligence .intel-badge").waitFor({state:"attached"});
        const dock = page.locator("#destinations");
        await page.screenshot({
          path: dest + ".png",
          fullPage: true,
          animations: "disabled",
        });
        await dock.screenshot({
          path: dest + "-dock.png",
          animations: "disabled",
        });
        const layout = await page.evaluate(() => {
          const visible = (el) => el.getBoundingClientRect().height > 0;
          const controls = [
            ...document.querySelectorAll(
              "#destinations a",
            ),
          ].filter(visible);
          const clipped = controls.filter((el, i) => {
            const r = el.getBoundingClientRect();
            return (
              r.left < -0.5 ||
              r.right > innerWidth + 0.5 ||
              el.scrollWidth > el.clientWidth + 1 ||
              controls.slice(i + 1).some((other) => {
                const b = other.getBoundingClientRect();
                return (
                  Math.min(b.right, r.right) - Math.max(b.left, r.left) > 1 &&
                  Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > 1
                );
              })
            );
          });
          return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            clipped: clipped.map((el) => el.innerText),
            misaligned: controls
              .filter((el) => el.id !== "themeToggle")
              .flatMap((el) => {
                const icon = el.querySelector("svg");
                const a = icon?.getBoundingClientRect(),
                  b = el.getBoundingClientRect();
                return Number.parseFloat(getComputedStyle(icon).strokeWidth)>0 &&
                  a?.width === 23 &&
                  a.height === 23 &&
                  b.width>=44 && b.height>=44 && (innerWidth>=1140?Math.abs(a.y+a.height/2-(b.y+b.height/2))<=1:Math.abs(a.x+a.width/2-(b.x+b.width/2))<=1)
                  ? []
                  : [
                      [
                        el.innerText,
                        a?.width,
                        a?.height,
                        a?.y + 7,
                        b.y + b.height / 2,
                      ],
                    ];
              }),
            theme: document.documentElement.dataset.theme,
          };
        });
        assert.deepEqual(layout.clipped, [], label);
        assert(
          layout.overflow <= 1 &&
            layout.misaligned.length === 0 &&
            layout.theme === theme,
          label + " " + JSON.stringify(layout),
        );
        assert.equal(await dock.locator("a").count(),view==="quant"?5:4);
        assert.equal(await dock.locator("[aria-current]").count(),1);
        assert.match(await page.locator(".release").textContent(), /UI v7\.4\.1-board\s*Engine v4\.6\.5/);
        assert.equal(await page.locator("#living #committee").count(), 0);
        if (view === "client") {
          assert.equal(
            await page.locator("[data-quant-only], #committee").count(),
            0,
          );
        } else if (path !== "/stress-test") {
          if(path==="/")await visit("more");
          const btn = page.locator('#reader [data-tool="committee"]');
          await btn.focus();
          await page.keyboard.press("Enter");
          const memo = page.locator(".committee-sheet");
          await memo.waitFor();
          assert(
            (await memo.locator("pre").innerText()).includes(
              spec.engineVersion,
            ),
          );
          assert(
            await memo.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          );
          await page.keyboard.press("Escape");
          assert(await btn.evaluate((el) => document.activeElement === el));
        }
        if (path !== "/stress-test") {
          await visit("signals/macro");
          const macro=page.locator("#macroForecasts");
          assert.equal(await macro.locator(".macro-card").count(),4);
          assert.match(await macro.innerText(),/Real Yield Pressure.*Alert.*0\.88%.*Physical Inflation Shock.*Watch/is);
          assert(await macro.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if(view==="client")assert.doesNotMatch(await macro.innerText(),/DFII10|GLD|DBC|CA367|CA477/);
          const names = /\b(?:T11|T65|C06|CA127|CA151|CA222|CA242|CA266|CA542|CA117|2SC|FDRXX|bp|(?:200|50)-DMA|Protocol v2\.\d+)\b/i;
          const plain = view === "client";
          assert.doesNotMatch(await page.locator("#workspace").innerText(), names);
          await visit("signals/context");
          assert.match(await page.locator("#smallcap").innerText(), /0\.85%.*Month-end/is);
          await visit("signals/macro");
          assert.match(await page.locator("#macro12").innerText(), /5\.325%.*11\.165%/s);
          assert.equal(await page.locator("#macro12 [aria-current]").count(), 1);
          assert.equal(await page.locator("#macro13 .sample67").innerText(),"11.7y history (2015–2026)");
          if (path === "/") assert.match(await page.locator("#macro13").innerText(),/28\.71%/);
          const timing = page.locator("#macro13 .btc-timing");
          assert.match(await timing.innerText(),/Bar · 2026-12-\d\d UTC.*Usable · 2026-12-\d\d 00:00:00 UTC/s);
          if(path==="/")assert.match(await timing.innerText(),/2026-12-25.*2026-12-26/s);
          const geometry = await page.evaluate(() => {
            const cards = [...document.querySelectorAll("#macroForecasts .macro-card")];
            const bounds = cards.map(card => card.getBoundingClientRect());
            return [new Set(bounds.map(r=>r.left)).size, new Set(bounds.map(r=>r.top)).size,
              bounds.every(r=>r.width>0 && r.height>0)];
          });
          assert.deepEqual(geometry, width === 390 ? [1,4,true] : [2,2,true], label);
          await macro.screenshot({path:dest+"-macro.png",animations:"disabled"});
          for (const [id, code, phrase] of [
            ["smallcap", "CA242", "4.5% vs. 2.1%"],
            ["macro12", "CA222", "6.6%"],
            ["macro13", "CA542", "8.3% vs. 2.1%"],
          ]) {
            await visit(id==="smallcap"?"signals/context":"signals/macro");
            const card = page.locator("#"+id);
            assert(await card.evaluate(e => e.scrollWidth<=e.clientWidth+1));
            await card.click();
            const body = page.locator("#dialogBody");
            assert((await body.innerText()).includes(phrase));
            assert((await body.innerText()).includes("63-session ending drop >=10%"));
            if (id==="macro12")assert.match(await body.innerText(),/Physical Inflation Shock.*GLD/);
            assert.doesNotMatch(await page.locator("#sheet").innerText(), names, code);
            assert(await body.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
            if(theme==="original")await page.locator("#sheet").screenshot({path:dest+"-"+id+".png"});
            await page.keyboard.press("Escape");
          }
          if(!plain) {
            await page.locator("#macroMatrix").click();
            assert.match(await page.locator("#dialogBody").innerText(),/Read-only diagnostics.*0% weight.*Dollar x Gold.*Global Liquidity/s);
            await page.keyboard.press("Escape");
          }
          for(const k of [10,11]){
            await page.locator("#macro"+k).click();
            const report=page.locator("#dialogBody");
            assert.match(await report.innerText(),k===10?/0\.0050.*−15\.0%/s:/0\.0160/);
            assert(await report.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(theme==="original")await page.locator("#sheet").screenshot({path:dest+"-forecast"+k+".png"});
            await page.keyboard.press("Escape");
          }
          await visit("signals/attention");
          const box=page.locator("#intelligence");
          assert(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          assert.doesNotMatch(await box.innerText(),/INCOMPLETE EVIDENCE|VB2/i);
          assert.equal(await page.locator("#volRate").count(),0);
          await visit("signals/backdrop");
          const backdrop=page.locator("#dashboard > section:has(#core-title) + #marketBackdrop");
          assert.equal(await backdrop.locator("#backdropState").innerText(),"Mixed");
          assert.equal(await backdrop.locator("dd").count(),4);
          assert(await backdrop.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if(view==="quant")assert.equal(await page.locator("#marketBackdrop + section.changes#workbench").count(),1);
          for(const id of ["smallcap","macro12"])assert.equal(await page.locator("#"+id+" .sample67").innerText(),"17.5y history (2009–2026)");
          await visit("signals/context");
          const layout671=await page.evaluate(()=>{
            const tiles=[...document.querySelectorAll("#radar .tile")].map(e=>e.getBoundingClientRect());
            return [tiles.length,new Set(tiles.map(r=>r.left)).size,new Set(tiles.map(r=>r.top)).size];
          });
          assert.deepEqual(layout671,width===390?[8,1,8]:[8,4,2]);
          if(path==="/"){
            for(const id of ["growth","macro12"])assert.match(await page.locator("#"+id).innerText(),/239\.01/);
          }
          await visit("signals");
          for(const id of ["backdrop","context","macro","attention","drivers"])await page.locator('#reader a[href="#signals/'+id+'"]').waitFor();
          await visit("signals/attention");
          if (view==="client"){
            assert.equal(await box.locator(".intel-client p").count(),3);
            assert.doesNotMatch(await box.innerText(),/\b(VIX|SPY|IEF|IWM|GLD|DFII10|T65|C06|Evidence)\b/);
            assert.match(await box.innerText(),/portfolio rules remain unchanged/);
            assert.equal(await box.locator("button,details").count(),0);
          } else {
            assert.equal(await box.locator(".intel-brief dd").count(),7);
            assert.match(await box.innerText(),/0% allocation weight/);
            const toggle=box.locator("#intelFactors>summary");
            // Why elevated opens the four groups immediately. Check the default and both toggle directions.
            assert(await box.locator("#intelFactors[open]").count()===1);
            await toggle.click();
            assert.equal(await box.locator("#intelFactors[open]").count(),0);
            await toggle.click();
            const content=await box.innerText();
            assert.match(content,/10Y−3M/);
            assert.match(content,/Same source as Stocks, Bonds & Gold/);
            assert.equal(await box.locator('#intelFactors a[href="#triangle"]').count(),1);
            assert.doesNotMatch(content,/VIX gap|IEF worst-day|CA396|CA14\b/);
            assert.equal(await box.locator(".intel-cluster").count(),4);
            for(const [ix,re] of [[0,/VIX gap/],[3,/IEF worst-day/]]){
              const group=box.locator(".intel-cluster").nth(ix);
              await group.locator("summary").click();
              assert.match(await group.innerText(),re);
            }
            assert(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(theme==="original")await box.screenshot({path:dest+"-intel.png"});
            await toggle.click();
            await box.locator("#intelEvidence").click();
            const panel=page.locator(".intel-evidence");
            assert.match(await panel.innerText(),/Insufficient Historical Evidence — Suppressed/);
            assert.doesNotMatch(await panel.locator(".conditional-study").innerText(),/\d\s*%/);
            assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            await page.keyboard.press("Escape");
          }
        }
        if (path === "/") {
          await visit("signals/context");
          const slope=page.locator("#slope");
          assert.match(await slope.innerText(),view==="quant"?/Bull Flattener/i:/Rates Steady to Lower/i);
          assert.equal(await slope.locator(".slope-map circle").count(),view==="quant"?1:0);
          if (view==="quant")
            assert(await slope.locator(".slope-map").evaluate(el=>el.clientHeight>=30 && el.clientWidth>=50));
          await slope.click();
          const rateBody=page.locator("#dialogBody");
          if(view==="quant"){
            assert.match(await rateBody.innerText(),/0\.847.*0\.823/s);
            await page.locator("#sheet").screenshot({path:dest+"-slope-study.png",animations:"disabled"});
            await page.locator("#overviewTab").click();
            assert(await rateBody.locator(".slope-map").isVisible());
            assert.equal(await rateBody.locator(".slope-map g[stroke] path").count(),62);
            assert.match(await rateBody.innerText(),/POSITIVE \(UN-INVERTED\)/);
          }else{
            assert.match(await rateBody.innerText(),/Balanced backdrop for both stocks and bonds/);
            assert.doesNotMatch(await rateBody.innerText()+await slope.innerText(),/CA127|TNX|T10Y|Δ|Flattener|Sharpe/i);
          }
          assert(await rateBody.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          await page.locator("#sheet").screenshot({path:dest+"-slope.png",animations:"disabled"});
          await page.locator("#sheet [data-home]").click();
          await page.locator(view==="quant"?"#home-target":".gd").first().waitFor();
          await page.goto(origin + "/?mode=" + mode + "&today=a&theme=" + theme);
          await page.locator("#brief-position").waitFor();await visit("signals/context");
          await page.locator("#slope .pill.sky").waitFor();
          assert.equal(new URL(page.url()).searchParams.get("theme"),theme);
          assert.equal(new URL(page.url()).searchParams.get("mode"),view);
          const curve=page.locator("#curve");
          await curve.locator(".pill.green").waitFor();
          assert.match(await curve.innerText(),view==="quant"?/Calm Contango/i:/Calm/i);
          assert.equal(await curve.locator(".curve-gauge .shock-tick").count(),view==="quant"?1:0);
          assert(await page.locator(".context-zone .tile").evaluateAll(list=>list.every(n=>n.scrollWidth<=n.clientWidth+1)));
          await curve.click();
          const curveSheet=page.locator("#dialogBody");
          if(view==="quant"){
            assert.equal(await curveSheet.locator(".curve-matrix .study-kpi").count(),4);
            assert.match(await curveSheet.locator(".curve-matrix [aria-current]").innerText(),/Slow-grind signature/i);
            assert.equal(await curveSheet.locator(".curve-history circle").count(),30);
            // A horizontal SVG line has zero bounding-box height. Inspect its painted stroke.
            assert(await curveSheet.locator(".curve-history svg").isVisible());
            // Independent evidence can repaint the sheet between layout
            // and scroll. Reacquire once only for that detached node.
            const chart = curveSheet.locator(".curve-history svg");
            try { await chart.scrollIntoViewIfNeeded(); }
            catch (err) {
              if (!err.message.includes("not attached to the DOM")) throw err;
              await chart.scrollIntoViewIfNeeded();
            }
            await page.waitForFunction(()=>{
              const el=document.querySelector("#dialogBody .curve-history line[stroke-dasharray]");
              if(!el?.isConnected || !el.ownerSVGElement?.checkVisibility())return false;
              try{
                return el.getTotalLength()>300 && getComputedStyle(el).stroke!=="none" &&
                   el.y1.baseVal.value===el.y2.baseVal.value && el.y1.baseVal.value>0 && el.y1.baseVal.value<96;
              }catch(e){if(e.name!=="InvalidStateError")throw e;return false}
            });
            assert.match(await curveSheet.innerText(),/medium-term volatility/);
          }else{
            assert.match(await curveSheet.innerText(),/sudden short-term shock/);
            assert.doesNotMatch(await curveSheet.innerText()+await curve.innerText(),/VIX|CA151|2SC|0\.\d|1\.0|Δ|Contango/i);
          }
          assert(await curveSheet.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
          await page.locator("#sheet").screenshot({path:dest+"-curve.png",animations:"disabled"});
          if(view==="quant"){
            await curveSheet.locator(".curve-matrix").evaluate(el=>el.scrollIntoView({block:"center"}));
            await page.locator("#sheet").screenshot({path:dest+"-curve-matrix.png",animations:"disabled"});
            await page.locator("#overviewTab").click();
            assert.match(await curveSheet.innerText(),/14\.82.*18\.71/s);
            await page.locator("#sheet").screenshot({path:dest+"-curve-detail.png",animations:"disabled"});
          }
          await page.locator("#sheet [data-home]").click();
          await page.locator(view==="quant"?"#home-target":".gd").first().waitFor();
          await page.goto(origin + "/?mode=" + mode + "&today=a&theme=" + theme);
          await page.locator("#brief-position").waitFor();await visit("signals/context");
          await page.locator("#curve .pill.green").waitFor();
          assert.equal(new URL(page.url()).searchParams.get("theme"),theme);
          assert.equal(new URL(page.url()).searchParams.get("mode"),view);
          // The home link just navigated. Let the asynchronous panels settle before measuring.
          await page.waitForLoadState("networkidle");
          await page.evaluate(() => document.fonts.ready);
          const triangle=page.locator("#triangle");
          assert.match(await triangle.innerText(),view==="quant"?/Bonds opposite stocks/i:/Bonds opposite stocks/i);
          assert.equal(await triangle.locator(".rho-track").count(),view==="quant"?3:0);
          assert(await triangle.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
          if (view === "quant") {
            // Query and measure the same DOM in one task. A fresh render can detach
            // Playwright's handles between locator resolution and style lookup.
            const values = await page.evaluate(() =>
              Array.from(document.querySelectorAll("#triangle .rho-line b"), n=>({
                scroll:n.scrollWidth, width:n.clientWidth, height:n.offsetHeight,
                line:parseFloat(getComputedStyle(n).lineHeight)
              })));
            assert(values.length===3 && values.every(v => v.width>0 && v.height>0 &&
              v.scroll<=v.width+1 && v.height<1.5*v.line), label+" "+JSON.stringify(values));
          }
          await triangle.click();
          const body=page.locator("#dialogBody");
          if(view==="quant"){
            const chips=body.locator(".rho-months button");
            assert.equal(await chips.count(),12);
            assert.match(await body.innerText(),/stock, bond and gold/);
            await chips.first().click();
            assert.equal(await body.locator("#rhoCaption").innerText(),await chips.first().getAttribute("title"));
            await body.evaluate(n=>n.scrollTop=n.scrollHeight);
            await page.locator("#sheet").screenshot({path:dest+"-months.png",animations:"disabled"});
            await body.evaluate(n=>n.scrollTop=0);
          }else{
            assert.doesNotMatch(await body.innerText(),/\b(SPY|IEF|GLD)\b|CB\+CA117|0\.\d/);
          }
          assert(await body.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
          await page.locator("#sheet").screenshot({path:dest+"-triangle.png",animations:"disabled"});
          await page.locator("#sheet [data-home]").click();
          await page.locator(view==="quant"?"#home-target":".gd").first().waitFor();
          await page.goto(origin + "/?mode=" + mode + "&today=a&theme=" + theme);
          await page.locator("#brief-position").waitFor();await visit("signals/context");
          await page.locator("#growth .signal-data b").first().waitFor({state:"attached"});
          assert.equal(new URL(page.url()).searchParams.get("theme"),theme);
          assert.equal(new URL(page.url()).searchParams.get("mode"),view);
          await page.locator("#growth").click();
          const drawer=page.locator("#dialogBody");
          if(view==="quant"){
            assert.equal(await drawer.locator("#researchPanel .quad-months time").count(),12);
            assert.match(await drawer.innerText(),/research threshold/);
          }else{
            await drawer.locator("summary").click();
            assert.doesNotMatch(await drawer.innerText(),/CA266|UUP|XLI|XLU|Sharpe|p=|Q[1-4]/);
          }
          assert(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          await page.locator("#sheet").screenshot({path:dest+"-growth.png",animations:"disabled"});
          const reset = page.locator("#sheet [data-home]");
          assert.match(await reset.innerText(), /Market Regime HQ/);
          await reset.click();
          await page.locator("#growth .signal-data b").first().waitFor({state:"attached"});
          const home = new URL(page.url());
          assert.equal(home.pathname, "/");
          assert.equal(home.searchParams.get("mode"), view);
          assert.equal(home.searchParams.get("theme"), theme);
          assert.equal(await page.locator("dialog[open]").count(),0);
          await page.locator(view==="quant"?"#home-target":".gd").first().waitFor();
          await page.goto(origin + "/?mode=" + mode + "&today=a&theme=" + theme);
          const overview=page.locator("#overview");
          await page.locator("#reader #brief-position").waitFor();
          assert.equal(await page.locator(".brief-today details").count(),5);
          assert.deepEqual(await overview.locator("h3").allTextContents(),[
            "Current Position","Market State","Material Developments","Decision Thresholds"
          ]);
          assert.equal(await overview.locator(".ov-amount strong").innerText(),"0%");
          assert.match(await overview.locator("[data-state=pending]").innerText(),/None/);
          assert.match(await overview.locator("[data-state=projection]").innerText(),/50%/);
          assert.equal(await page.locator(".ov-domain").count(),7);
          assert.equal(await page.locator("#positionRecord[open]").count(),0);
          assert.match(await page.locator("#overviewAlert").innerText(),/Provisional/);
          await page.locator("#brief-position").click();
          // The position view mounts after the hash-change frame. Only
          // focus its control once that route is actually visible.
          await page.locator("#hero").waitFor({state:"visible"});
          await page.waitForFunction(()=>location.hash==="#today/position");
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          await page.locator("#hero").focus();
          assert.equal(await page.evaluate(()=>document.activeElement.id),"hero");
          await page.keyboard.press("Enter");
          await page.locator("#sheet[open]").waitFor();
          await page.keyboard.press("Escape");
          await visit("today/position");
          assert.equal(await page.locator("#sifValue").innerText(), "0%");
          assert.equal(await page.locator("#projectedPct").innerText(), "50%");
          assert.match(await page.locator("#sifNext").innerText(), /Dec 31/);
          if (view === "client") {
            await visit("more");await page.locator('#reader [data-tool="brief"]').click();
            assert(await page.locator("#printPage").isVisible());
            assert.doesNotMatch(
              await page.locator("body").innerText(),
              /Committee briefing|Stress Test|Sandbox|hypothetical replay/i,
            );
            await page.locator("#brief").click();
          } else {
            await visit("signals/drivers");await page.locator("#credit").click();
            await page.locator("#overviewTab").click();
            const close = page.locator("#plot .series figcaption");
            await close.waitFor();
            assert.match(await close.innerText(), /−54\.18 bps/);
            await page.keyboard.press("Escape");
            await visit("today");await page.locator("#brief-trust").click();await page.locator("#brief-prices").click();
            await page.locator("#receipt code").first().waitFor();
            assert.match(
              await page.locator("#receipt").innerText(),
              /SHA-256 verified/,
            );
            await page.keyboard.press("Escape");
            await visit("research/simulator");
            await page.locator("#qa").click();
            await page
              .locator("#qaResult")
              .filter({ hasText: "10/10" })
              .waitFor();
            // The seeded ledger is single-source. Only exercise Sandbox after
            // loading the separate, synthetic dual-source test case.
            verified = true;
            await visit("today");await page.reload();
            await page.locator("#levels[data-attention=Elevated]").waitFor({state:"attached"});
            assert(await page.locator("#overviewAlert").isHidden());
            const end = await page.locator("#brief-position").evaluate(n=>n.getBoundingClientRect().bottom+scrollY);
            assert(end <= height, label+" overview ends at "+end+"px");
            if(theme==="original") await page.evaluate(()=>location.hash="sim");
            else await visit("research/sandbox");
            await page.locator("#sandboxBanner").waitFor();
            await page.screenshot({ path: dest + "-sandbox.png" });
            await page.locator("#exitSandbox").click();
            assert.equal(await overview.locator(".ov-amount strong").innerText(),"0%");
            assert.equal(await page.locator("#sifValue").textContent(), "0%");
            assert(await page.locator("#sandboxBanner").isHidden());
          }
        }
        if (path === "/history") {
          await visit("history");
          const cards = ["growth","triangle","curve","slope"];
          const privateTerms=/\b(SPY|XLU|XLI|UUP|GLD|IEF|VIX|VIX3M|TNX|CA266|CA127|CA151|2SC|T10Y2Y|T10Y3M)\b/;
          await page.locator("#browseDate").click();
          const keyDate=async day=>{
            await page.locator("#asOfDate").fill(day);
            await page.waitForFunction(d=>document.title.includes(d),day);
            assert(!await page.locator("#workspace").evaluate(el=>el.hidden));
          };
          await keyDate("2026-11-30");
          await page.locator("#browseDate").click();
          assert(await page.locator(".stamp .read-only").isVisible());
          const last = await page.locator(".nav-position").evaluate(n=>n.getBoundingClientRect().bottom+scrollY);
          assert(last<=height, label+" November overview ends at "+last);
          await page.locator("#browseDate").click();
          assert.match(await page.locator(".ov-main").innerText(),/50%/);
          assert.match(await page.locator(".ov-entry[data-state=pending]").innerText(),/0%.*Dec 1/s);
          assert.match(await page.locator(".ov-foot").innerText(),/Dec 31, 2026/);
          await keyDate("2026-12-01");
          assert.match(await page.locator(".ov-main").innerText(),/0%/);
          assert.match(await page.locator(".ov-position header").innerText(),/Change effective/);
          assert.match(await page.locator(".ov-entry[data-state=pending]").innerText(),/None/);
          await visit("today/position");
          if(view==="quant"){
            await visit("signals/macro");await keyDate("2025-03-31");
            assert.match(await page.locator("#macro10").innerText(),/Bond Tantrum Confirmed/);
            assert.doesNotMatch(await page.locator("#macro11").innerText(),/Bond Tantrum Confirmed/);
            await page.locator("#macro11").click();
            assert.doesNotMatch(await page.locator("#dialogBody").innerText(),/Bond Tantrum Confirmed/);
            await page.keyboard.press("Escape");
            await page.locator("#macroMatrix").click();
            const votes=await page.locator("#dialogBody").innerText();
            assert.match(votes,/Bond Tantrum Confirmed/);
            assert.equal(votes.match(/1 vote/g)?.length,2);
            await page.keyboard.press("Escape");
            await visit("signals/attention");await keyDate("2026-12-03");
            assert.match(await page.locator("#intelligence").innerText(),/credit.*1\.70%/is);
            await keyDate("2026-03-23");
            assert.equal(await page.locator(".intel-conflict").count(),1);
            assert.equal(await page.locator(".intel-conflict a").count(),2);
            assert.match(await page.locator(".intel-conflict").innerText(),/Conflicting signals/);
            assert.doesNotMatch(await page.locator("#intelligence").innerText(),/bounce|contrarian/i);
            await keyDate("2026-12-18");
            assert.match(await page.locator("#intelligence").innerText(),/Critical.*Bear-trap.*1\/9/s);
            await page.locator("#intelEvidence").click();
            assert.match(await page.locator(".intel-evidence").innerText(),/58.*30\.4%/s);
            await page.keyboard.press("Escape");
          }
          for(const day of ["2006-06-30","2008-10-15","2020-03-23","2022-06-30","2026-12-24"]){
            await visit("signals/context");await keyDate(day);
            assert.equal(await page.locator(".context-zone .tile:visible").count(),day.startsWith("2006")?4:9);
            await visit("today/position");
            for (const selector of ["#hero",".projection","#living"])
              assert.equal(await page.locator(selector).isVisible(),!day.startsWith("2006"),selector+" "+day);
            if (day.startsWith("2006")) assert.equal(await page.locator("#projectedPct").textContent(),"");
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
            await visit("signals/context");
            for(const key of cards){
              const card=page.locator("#"+key);
              const content=await card.innerText();
              assert.doesNotMatch(content,/STALE|NaN|undefined|Checking/);
              if(view==="client")assert.doesNotMatch(content,privateTerms);
              assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+2),key+day+" overflows");
              if(day==="2006-06-30")assert.equal(/unavailable/i.test(content),["growth","curve"].includes(key));
              else assert.doesNotMatch(content,/unavailable/i);
            }
            if(day==="2006-06-30" && theme==="original")await page.screenshot({path:dest+"-early.png",fullPage:true});
          }
          for(const key of cards){
            await page.locator("#"+key).click();
            const sheet=page.locator("#sheet"),body=page.locator("#dialogBody");
            await sheet.waitFor();
            if(view==="client"){
              assert.doesNotMatch(await sheet.textContent(),privateTerms);
              assert(await page.locator("#drawerTabs").isHidden());
            }else{
              await page.locator("#researchTab").click();
              assert(await page.locator("#researchPanel").isVisible());
              if(key==="triangle")assert.equal(await body.locator(".rho-months button").count(),12);
              if(key==="growth")assert.equal(await body.locator(".quad-months time").count(),12);
              if(key==="curve")assert.equal(await body.locator(".curve-history circle").count(),30);
            }
            assert(await body.evaluate(el=>el.scrollWidth<=el.clientWidth+1),key+" drawer width");
            if(theme==="original")await sheet.screenshot({path:dest+"-"+key+".png"});
            await page.keyboard.press("Escape");
          }
          await visit("signals/drivers");await page.locator("#credit").click();
          if (view === "client") {
            const detail = page.locator("#sheet .everyday");
            await detail.waitFor();
            await detail.locator("summary").click();
            await detail.locator("details[open] p").waitFor();
            assert.doesNotMatch(await detail.innerText(), /\b(?:DMA|VIX|MOVE|HYG|LQD|bp)\b/);
            await detail.screenshot({ path: dest + "-explanation.png" });
          } else {
            const table = page.locator(".cursor-output table");
            await table.waitFor();
            assert.match(await table.innerText(), /−54\.18 bps/);
            assert.match(await table.innerText(), /Δ/);
            assert.match(
              await table
                .locator("tbody tr:first-child td:last-child")
                .innerText(),
              / bps$/,
            );
            await table.screenshot({ path: dest + "-delta.png" });
          }
          await page.keyboard.press("Escape");
          await page.locator("#prevDay").click();
          await page.waitForFunction(() =>
            document.title.includes("2026-12-23"),
          );
          assert.match(await page.title(), /Market Regime HQ · v7\.4\.1-board$/);
          await page.locator("#returnLive").click();
          await page.locator("#reader h2").waitFor();
          assert.equal(new URL(page.url()).pathname, "/");
        }
        if (path === "/stress-test") {
          assert.match(
            await page.locator("#windowLabel").innerText(),
            /Aug 1, 2007 .*4,882 sessions/,
          );
          assert.equal(await page.locator("#behindRate").innerText(), "70.4%");
          const studies = page.locator("#benchmarks");
          await studies.locator('[aria-controls="steadyMix"]').click();
          await studies.locator("#steadyMix").waitFor();
          await studies.locator("#scheduleAverage").waitFor();
          assert(await studies.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          await studies.screenshot({ path: dest + "-benchmarks.png" });
          const analysis = page.locator("#disagreements");
          assert.equal(await analysis.locator("#eventTable th").count(), 17);
          assert.equal(await analysis.locator("#eventTable a").count(), 38);
          await analysis.locator('[data-set="cluster"][data-value="false"]').click();
          assert.equal(await analysis.locator("#eventTable th").count(), 38);
          await analysis.locator('[data-set="cluster"][data-value="true"]').click();
          assert.equal(await analysis.locator("#eventTable th").count(), 17);
          await analysis.locator('[data-set="horizon"][data-value="3"]').click();
          assert.match(await analysis.locator("#eventTotal").innerText(), /3M summary/);
          await analysis.locator('[data-set="cluster"][data-value="false"]').click();
          await analysis.locator('[data-set="horizon"][data-value="1"]').click();
          await page.locator("#baseOn").check();
          await page.locator("#shadowOn").check();
          const stats = await page.locator("#stats").innerText();
          for (const value of ["0.806", "0.552", "0.870"])
            assert(stats.includes(value));
          if (width === 1280)
            await page.pdf({
              path: dest + ".pdf",
              preferCSSPageSize: true,
              printBackground: true,
            });
          // Exercise the exact dates with a pointer, including years with
          // several trading days per pixel. Resolve the nearest pixel by key.
          const inspectDay = async (start, target) => {
            const payload = await (
              await get(
                "/api/stress-test?start=" + start + "&include_shadow=true",
                mode,
              )
            ).json();
            const days = payload.series.dates;
            const i = days.indexOf(target);
            const growth = page.locator("#growth");
            const plots = page.locator("#plots");
            await plots.focus();
            await growth.scrollIntoViewIfNeeded();
            const rect = await growth.boundingBox();
            const left = rect.width < 560 ? 56 : 66;
            const x = left + (i * (rect.width - 9 - left)) / (days.length - 1);
            await page.mouse.move(rect.x + x, rect.y + 30);
            const note = page.locator("#cursorNote");
            await note.waitFor();
            const show = (date) =>
              new Date(date).toLocaleDateString("en-US", {
                timeZone: "UTC",
                month: "short",
                day: "numeric",
                year: "numeric",
              });
            const text = await note.innerText();
            const actual = days.findIndex((day) => text.startsWith(show(day)));
            assert(actual >= 0 && Math.abs(actual - i) < 22, text);
            for (let j = 0; j < Math.abs(actual - i); j++)
              await page.keyboard.press(
                actual > i ? "ArrowLeft" : "ArrowRight",
              );
            assert((await note.innerText()).startsWith(show(target)));
            assert(
              await note.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
              label + " tooltip overflow",
            );
            return note;
          };
          await page.locator("#fromDay").fill("2007-07-11");
          await page.locator("#runWindow").click();
          await page.locator("#windowLabel").filter({ hasText: "4,897 sessions" }).waitFor();
          const archivedStats = await page.locator("#stats").innerText();
          for (const value of ["0.796", "0.540", "0.860"])
            assert(archivedStats.includes(value));
          const dust = await inspectDay("2007-07-11", "2012-02-13");
          assert.equal(
            await dust.locator("tr[data-key=base] td:last-child").innerText(),
            "0.00%",
          );
          await page.locator("#fromDay").fill("2022-10-12");
          assert(await page.locator("#results").isVisible());
          await page.locator("#runWindow").click();
          await page
            .locator("#windowLabel")
            .filter({ hasText: "Oct 12, 2022" })
            .waitFor();
          const note = await inspectDay("2022-10-12", "2024-12-31");
          assert.deepEqual(await note.locator("thead th").allTextContents(), [
            "Series",
            "Value",
            "Return",
            "From peak",
          ]);
          for (const [key, value, ret] of [
            ["base", "$143,324", "+43.32%"],
            ["spy", "$169,785", "+69.79%"],
            ["shadow", "$157,430", "+57.43%"],
          ])
            assert.deepEqual(
              await note
                .locator("tr[data-key=" + key + "] td")
                .allTextContents(),
              [value, ret, "-3.25%"],
            );
          await note.screenshot({ path: dest + "-tooltip.png" });
          await page.locator("#periods button").first().click();
          await page
            .locator("#windowLabel")
            .filter({ hasText: "356 sessions" })
            .waitFor();
          await page.locator("#studyAll").click();
          await page
            .locator("#windowLabel")
            .filter({ hasText: "4,882 sessions" })
            .waitFor();
        }
        await page.addStyleTag({
          content: "html { font-size: 125% !important; }",
        });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          label + " at 125%",
        );
        assert.deepEqual(faults, [], label);
        console.log(label, "OK");
      }
      await context.close();
    }
  }
});
