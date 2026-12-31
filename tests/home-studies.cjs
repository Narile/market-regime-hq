// Run after node build.mjs. Offline, isolated database, no credentials.
// The dated studies must look and behave like every other factor on New Home,
// keep their exact readings, and never appear when they don't apply.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const verified = require("./verified-close.cjs")();
const DAY = "2026-12-24", zero = { allocation_authority_pct: 0 };
// The live Dec 29 values, dated to the fixture's close.
const clear = { day: DAY, ...zero, changes_the_share: false, gold_pct: -12,
  joint: { state: "Clear", vix: 15.51, move: 89.15, vix_p80: 19.92, move_p80: 105.86, ...zero },
  dispersion: { state: "Clear", disp21: 0.00889, disp_p90: 0.01295, ...zero },
  tightening: { state: "Clear", real_bps: -3, breakeven_bps: -17, real_base: "2026-09-22", real_date: "2026-12-22", ...zero } };
const active = { ...clear, joint: { ...clear.joint, state: "Stress", vix: 31.2, move: 140 }, dispersion: { ...clear.dispersion, state: "High Dispersion", disp21: 0.021 },
  tightening: { ...clear.tightening, state: "Tightening", real_bps: 22, breakeven_bps: -14 }, escalation: { state: "Active", result: "flagged", asOf: DAY, spentOn: DAY, anchorDay: "2026-10-05", crossing: true, skipped: false, curve_bps: -4, curve_as_of: "2026-12-22",
    curve_dates: ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"], prior_dispersion: { day: "2026-12-23", state: "High Dispersion", disp21: 0.021, disp_p90: 0.01295, ...zero }, ...zero } };
const partial = { ...clear, escalation: { state: "Unavailable", result: "abstained", asOf: DAY, spentOn: DAY, crossing: true, ...zero } };
const near = { ...clear, dispersion: { ...clear.dispersion, day: DAY }, escalation: { state: "Idle", result: "outside", asOf: DAY, anchorDay: "2026-10-05", crossing: false, armed: true, high: 100, spy: 92, preview_bps: -4,
  preview_dates: ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"], ...zero } };
const missing = { ...clear, joint: { state: "Unavailable", reason: "Awaiting same-session VIX and MOVE closes", ...zero } };
const passed = [], done = (name) => { passed.push(name); console.log("ok", name); };

(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  async function open(hash, { report = clear, width = 390, theme = "daylight", query = "mode=quant&today=home", seed, applies = true } = {}) {
    const p = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(Date.now()));
    if (seed) await p.addInitScript(seed);
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== "https://hq.test" || route.request().method() !== "GET") { faults.push("unexpected request " + u); return route.abort(); }
      if (u.pathname === "/api/eod-cross-check") return route.fulfill({ json: verified });
      if (u.pathname === "/api/market-context") return report ? route.fulfill({ json: report }) : route.fulfill({ status: 503, json: {} });
      const res = await get(u.pathname + u.search, query.includes("client") ? "client" : "quant");
      let body = Buffer.from(await res.arrayBuffer());
      // The fixture ends on the bundled day. Move the studies' start by one close.
      if (u.pathname === "/" && applies) body = body.toString().replace("s.day > spec.baseline_snapshot_date", "s.day >= spec.baseline_snapshot_date").replace("day<=spec.baseline_snapshot_date", "day<spec.baseline_snapshot_date");
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    await p.goto("https://hq.test/?theme=" + theme + "&" + query + hash);
    await p.waitForLoadState("networkidle");
    await require("./reader-ready.cjs")(p);
    return p;
  }
  const row = (p, key) => p.$eval('.hm-row[data-key="' + key + '"]', (e) => e.innerText.replace(/\s+/g, " "));
  const shot = async (p, name, full = true) => { if (process.env.HQ_SHOTS) await p.screenshot({ path: process.env.HQ_SHOTS + "/" + name + ".png", fullPage: full }); };
  try {
    // 1. Factors: same rows, stars, exact values.
    let p = await open("#signals");
    assert.equal(await p.locator(".hm .context-tile").count(), 0, "no second card style on New Home");
    assert.equal(await row(p, "joint"), "Stock and bond volatility Clear VIX and MOVE both high VIX 15.5, MOVE 89.2");
    assert.equal(await row(p, "dispersion"), "Sector dispersion Clear Gap between sectors 0.89%, limit " + (100 * 0.01295).toFixed(2) + "%");
    assert.equal(await row(p, "tightening"), "Real yield tightening Clear Real yields, then inflation −3, −17 bps");
    assert.equal(await p.locator('[data-hm="star"]').count(), 23);
    assert.deepEqual(await p.$$eval(".hm-star .hm-row", (x) => x.map((e) => e.dataset.key)).then((x) => x.slice(0, 3).concat(x.slice(-13, -8))),
      ["sectors", "small", "cyclicals", "volatilityCurve", "rv", "percentile", "joint", "dispersion"], "existing order first, studies last in their group");
    await shot(p, "factors");
    await p.click('[data-hm="factor"][data-key="joint"]');
    const sheet = await p.$eval(".hm-sheet", (e) => e.innerText.replace(/\s+/g, " "));
    for (const x of ["15.51", "19.92", "89.15", "105.86", "previous 756 closes", "Sets the target? No"]) assert(sheet.includes(x), x + " in " + sheet);
    await shot(p, "sheet", false);
    await p.click('#sheet [data-hm="evidence"]');
    await p.waitForTimeout(250);
    if (await p.$eval("#sheet", (d) => d.open)) await p.click("#dismiss");
    assert.equal(await p.locator('.context-tile[data-study="joint"]').count(), 1, "evidence page keeps the study");
    await shot(p, "group");
    await p.goBack(); await p.waitForTimeout(200);
    await p.click('[data-hm="star"][data-key="dispersion"]');
    await p.click('#destinations a:has-text("Home")'); await p.waitForTimeout(150);
    assert(await p.locator('.hm-watch [data-key="dispersion"]').count(), "a study can be a favorite");
    await p.click('[data-hm="set"][data-key="volatility"]');
    assert.deepEqual(await p.$$eval(".hm-watch .hm-row", (x) => x.map((e) => e.dataset.key)), ["volatilityCurve", "equityVol", "bondVol", "rv", "joint", "dispersion"]);
    await shot(p, "volatility");
    await p.click("#homeEditSet");
    await p.click('[data-hm="drop"][data-key="joint"]');
    await p.keyboard.press("Escape");
    await p.reload(); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
    assert.equal(await p.locator('.hm-watch [data-key="joint"]').count(), 0, "a removed study stays removed");
    await p.close();
    done("studies are ordinary factors: rows, stars, sets and one detail sheet");

    // 1b. A background refresh redraws the page. The control in use keeps focus.
    for (const [query, pick] of [["mode=quant&today=home", '[data-hm="set"][data-key="rates"]'], ["mode=client#today/past", '[data-gd="month"][data-key="2026-11"]']]) {
      p = await open("", { query });
      await p.click(pick);
      await p.evaluate(() => { const r = document.getElementById("reader"); r._prior = ""; document.documentElement.dataset.theme = "ft-paper"; });
      await p.waitForTimeout(250);
      assert.equal(await p.evaluate((q) => document.activeElement.matches(q), pick), true, query + " keeps focus");
      await p.close();
    }
    done("a background refresh keeps focus");

    // 2. Sets saved by v6.10.0 gain the studies once. Other choices are kept.
    p = await open("", { seed: () => { if (!localStorage.hq_home_sets) localStorage.hq_home_sets = JSON.stringify({ list: [{ id: "favorites", name: "Favorites", keys: ["gold"] }, { id: "rates", name: "My rates", keys: ["slope"] }, { id: "s1", name: "Mine", keys: ["btc"] }], active: "rates" }); } });
    assert.deepEqual(await p.$$eval(".hm-watch .hm-row", (x) => x.map((e) => e.dataset.key)), ["slope", "tightening"]);
    assert.deepEqual(await p.locator(".hm-sets button").allTextContents(), ["Favorites", "My rates", "Mine"]);
    await p.close();
    done("saved sets are kept and gain the studies once");

    // 3. Active, missing, failed and not applicable.
    p = await open("", { report: active });
    assert.match(await p.textContent(".hm"), /Stocks fell 10% from their high, with both warning signs present\..*4 bps below the Fed funds rate\. It has no say in the target\./);
    assert.equal(await p.textContent(".hm-hero strong"), "0%", "a warning never moves the target");
    assert(await p.evaluate(() => document.querySelector(".hm-hero").getBoundingClientRect().bottom <= document.querySelector('.hm-tip[role="note"]').getBoundingClientRect().top), "the target comes first");
    assert(await p.evaluate(() => document.querySelector('.hm-tip[role="note"]').getBoundingClientRect().bottom <= document.querySelector(".hm-watch").getBoundingClientRect().top), "the warning sits above the factors");
    await shot(p, "active");
    await p.click('#destinations a:has-text("Factors")'); await p.waitForTimeout(150);
    assert.match(await row(p, "joint"), /Stress/); assert.match(await row(p, "dispersion"), /High Gap/); assert.match(await row(p, "tightening"), /Tightening Real yields.*\+22, −14 bps/);
    assert.equal(await p.locator('.hm-row > span[data-active="true"]').count(), 3);
    await p.close();
    p = await open("#signals", { report: missing });
    assert.match(await row(p, "joint"), /No data .*Awaiting same-session VIX and MOVE closes/);
    assert.match(await p.textContent(".hm"), /Stock and bond volatility has no recent data\./);
    await p.close();
    p = await open("#signals/group/vol", { report: active });
    assert.match(await p.textContent(".hm"), /High before the declineOct 5, 2026.*Sector dispersion, Dec 232\.10%.*−4\.00 bps/);
    await p.close();
    p = await open("", { report: partial });
    assert.match(await p.textContent(".hm"), /The comparison with sectors and yields was incomplete/);
    await p.close();
    p = await open("", { report: near });
    assert.match(await p.textContent(".hm"), /Stocks are close to a 10% drop from their high\.2\.00 points to go\. Sectors far apart: not present\. 10-year yield at or below Fed funds: present\./);
    assert.equal(await p.locator('.hm-tip[data-pulse="APPROACHING"]').count(), 1);
    await p.close();
    p = await open("#signals", { report: null });
    for (const k of ["joint", "dispersion", "tightening"]) assert.match(await row(p, k), /No data/);
    await p.close();
    p = await open("#signals", { applies: false });
    assert.equal(await p.locator('.hm-row[data-key="joint"]').count(), 0, "hidden when it does not apply");
    await p.close();
    done("active, missing, failed and not applicable");

    // 4. Guide stays free of the studies and their warning.
    p = await open("", { report: active, query: "mode=client" });
    assert(await p.locator(".gd").count());
    assert.equal(await p.locator(".context-tile, .context-crossing").count(), 0);
    assert.doesNotMatch(await p.textContent("#reader"), /\bVIX\b|\bMOVE\b|[Dd]ispersion|Fed funds/);
    assert.match(await p.textContent("#reader"), /Stocks fell 10% from their high\. That doesn’t change the answer\./);
    await p.close();
    done("Guide shows no study and says a decline changes nothing");

    // 5. The price note steps aside only when it is routine.
    p = await open("");
    await p.click("#closeSummary");
    await p.locator("#closeDetails").waitFor();
    const visible = () => p.$eval("#closeDetails #continuity", (e) => getComputedStyle(e).display !== "none" && !e.hidden);
    await p.evaluate(() => { const c = document.getElementById("continuity"); c.hidden = false; c.textContent = "Data availability"; c.dataset.routine = "true"; });
    assert.equal(await visible(), false);
    await p.evaluate(() => { document.getElementById("continuity").dataset.routine = "false"; });
    assert.equal(await visible(), true, "a real gap still shows");
    await p.click("#closeSummary");
    await p.click('#destinations a:has-text("More")'); await p.waitForTimeout(150);
    assert.equal(await p.$eval("#reader .nav-label", (e) => getComputedStyle(e).textTransform), "none", "More uses the New Home headings");
    await shot(p, "more");
    await p.close();
    done("routine price notes are quiet and real gaps still show");

    // 6. Fit and contrast.
    for (const theme of ["original", "daylight", "ft-paper", "obsidian-gold"]) for (const width of [320, 390, 1280]) {
      p = await open("#signals", { report: active, theme, width });
      for (const path of ["#signals", "#today", "#signals/group/vol", "#more"]) for (const size of width === 320 ? ["16px", "32px"] : ["16px"]) {
        await p.evaluate(([h, n]) => { location.hash = h; document.documentElement.style.setProperty("font-size", n, "important"); }, [path, size]);
        await p.waitForTimeout(150);
        const low = await p.evaluate(() => {
          const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
          const over = (color, base) => { ctx.fillStyle = "rgb(" + base + ")"; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3); };
          const lum = (c) => c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
          const bad = [];
          for (const el of document.querySelectorAll(".context-tile *, .context-crossing *, .hm-tip *, .hm-row *")) {
            if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.data.trim()) || !el.getClientRects().length) continue;
            const chain = []; for (let n = el; n; n = n.parentElement) chain.unshift(getComputedStyle(n).backgroundColor);
            const bg = chain.reduce((b, c) => over(c, b), [255, 255, 255]), fg = over(getComputedStyle(el).color, bg), [a, b] = [lum(bg), lum(fg)].sort((x, y) => y - x);
            if ((a + 0.05) / (b + 0.05) < 4.5) bad.push(el.textContent.slice(0, 30) + " " + ((a + 0.05) / (b + 0.05)).toFixed(2));
          }
          return [document.documentElement.scrollWidth - document.documentElement.clientWidth, bad];
        });
        assert(low[0] <= 0, [theme, width, path, size, "overflow", low[0]].join(" "));
        assert.deepEqual(low[1], [], [theme, width, path].join(" "));
      }
      await p.close();
    }
    done("fits 320 to 1280 px with readable contrast in all four themes");
    assert.deepEqual(faults, []);
    console.log(passed.length + " groups passed");
  } finally { await browser.close(); db.close(); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
