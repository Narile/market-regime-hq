// Run after node build.mjs. Offline, isolated database, no credentials.
// The evidence pages must show the native board's exact readings, keep every
// hold, keep opened rows open, and leave the other layouts alone.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const verified = require("./verified-close.cjs")();
const passed = [], done = (name) => { passed.push(name); console.log("ok", name); };

(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  async function open(hash, { query = "mode=quant&today=home", close = verified, width = 390 } = {}) {
    const p = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(Date.now()));
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== "https://hq.test") return route.abort();
      if (u.pathname === "/api/eod-cross-check") return route.fulfill({ json: close });
      const res = await get(u.pathname + u.search, "quant");
      let body = Buffer.from(await res.arrayBuffer());
      if (u.pathname === "/") body = body.toString().replace("  const warning = (b) =>", "  window.testBoard = () => now;\n  const warning = (b) =>")
        .replace(": lastBoard;\n    let path", ": window.testHold && lastBoard ? (lastBoard = { ...lastBoard, s: { ...lastBoard.s, blocked: true } }) : lastBoard;\n    let path");
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    await p.goto("https://hq.test/?theme=daylight&" + query + "#" + hash);
    await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
    return p;
  }
  const go = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(250); };
  const text = (p, q = "#reader") => p.$eval(q, (e) => e.innerText.replace(/\s+/g, " "));
  try {
    // 1. All readings: every native row, same value, filters agree.
    let p = await open("signals/board");
    const rows = await p.evaluate(() => testBoard().rows.map(({ key, current, risk, flip }) => ({ key, current, risk, flip })));
    assert.equal(await p.locator("#reader .hm-row").count(), rows.length);
    for (const [filter, n] of [["risk", rows.filter((r) => r.risk).length], ["changed", rows.filter((r) => r.flip).length], ["missing", rows.filter((r) => r.current == null).length], ["credit", 1]]) {
      await go(p, "signals/board/1/" + filter);
      assert.equal(await p.locator("#reader .hm-row").count(), n, filter);
    }
    await go(p, "signals/board/detail");
    assert.match(await text(p), /Credit −54\.18 bps Pass above 0 bps Not passing/);
    await p.click('#reader .hm-row[data-key], #reader a.hm-row[href="#signals/reading/small"]');
    await p.waitForSelector("#sheet[open]");
    done("all readings match the board, with working filters and limits");

    // 2. One reading's record keeps each fact of the native one.
    await p.click("#dismiss"); await p.waitForSelector("#sheet:not([open])", { state: "attached" }); await p.waitForTimeout(300);
    await go(p, "signals/reading/credit"); await p.waitForSelector(".sb-observation");
    const record = await text(p, ".sb-observation");
    for (const part of ["−54.18 bps", "−82.37 bps", "+28.20 bps", "Pass above 0 bps", "Not passing", "HYG / LQD, 63 sessions", "Verified", "50%"]) assert(record.includes(part), part + " in " + record);
    await p.close();
    done("a reading keeps its value, limit, source and dates");

    // 3. Attention: level, no say, group detail and the method.
    p = await open("signals/attention");
    let page = await text(p);
    assert.match(page, /Market attention Elevated Day 2 at this level\. 2 more lower closes would ease it\./);
    assert.match(page, /no say in the target/);
    await p.click('.hm-fold[data-fold="B_credit_breadth"] summary');
    assert.match(await text(p, '.hm-fold[data-fold="B_credit_breadth"]'), /Stressed.*Credit −0\.54%.*3 of 9 sectors/);
    await p.click('[data-tool="intelEvidence"]');
    assert.match(await text(p, "#sheet"), /How attention changes/);
    await p.click("#dismiss");
    done("attention shows its level, reasons and method");

    // 4. Groups, shared inputs and the position record.
    for (const id of ["trend", "credit", "breadth", "vol", "rates", "liquidity", "hedge"]) {
      await go(p, "signals/group/" + id);
      assert.equal(await p.locator('#reader .hm[data-view="group"]').count(), 1, id);
      assert.match(await text(p), id === "trend" || id === "credit" ? /Half of the model’s target/ : /No say in the target/);
    }
    await go(p, "signals/domains");
    await p.click('.hm-fold[data-fold="SPY"] summary');
    assert.equal(await p.locator('.hm-fold[data-fold="SPY"] .hm-row').count() - 1, await p.evaluate(() => testBoard().rows.filter((r) => r.sharedInputs.includes("SPY")).length));
    await go(p, "today/position"); page = await text(p);
    assert.match(page, /Model equity target 0% 100% in T-bills\./);
    assert.match(page, /Decided Nov 30, 2026.*Next decision Thu, Dec 31, 2026.*Change pending None/);
    assert.match(page, /does not confirm/);
    done("groups, shared inputs and the position record");

    // 4b. Threshold Radar: the same rows and distances, in the shared parts.
    await go(p, "signals/thresholds");
    const bars = await p.$$eval(".hm-gauge", (x) => x.map((e) => [e.dataset.key, e.dataset.score, e.querySelector("i")?.style.width]));
    assert(bars.length >= 31, "all standing thresholds");
    for (const [key, score, width] of bars) assert(score === "" ? !width : Math.abs(parseFloat(width) - (100 * score) / 1.5) < 0.01, key);
    assert.match(await text(p, '.hm-gauge[data-key="credit"]'), /Credit −54\.18 bps Half the target Not passing/);
    await p.click('[data-sort82="near"]');
    const order = await p.$$eval(".hm-gauge", (x) => x.filter((e) => e.dataset.score).map((e) => Math.abs(1 - e.dataset.score)));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    await p.click('.hm-gauge[data-key="cyclicals"]'); await p.waitForSelector("#sheet[open]");
    assert.match(await text(p, "#dialogBody"), /Past the line.*Say in the target None/);
    await p.click("#dismiss"); await p.waitForTimeout(300);
    done("Threshold Radar keeps every row, distance and order");

    // 5. The comparison model never reads as the governing one.
    await go(p, "research/comparison"); page = await text(p);
    assert.match(page, /For comparison only.*Its equity target 50%.*sets the target, holds 0%/);
    await go(p, "signals/group/credit");
    assert.match(await text(p), /comparison only and never sets the target/);
    await go(p, "today");
    assert.match(await text(p), /Model equity target 0%/);
    await p.close();
    done("the comparison model is labeled everywhere");

    // 6. A failed price check: the native hold replaces every page. A held close
    // that still has values never shows a verdict.
    for (const hash of ["today/position", "signals/board", "signals/attention", "signals/group/trend"]) {
      p = await open(hash, { close: { state: "verified", day: "2026-12-24" } });
      assert.equal(await p.locator("#reader .hm").count(), 0, hash);
      assert.match(await text(p), /Decision on hold/, hash);
      await p.close();
    }
    p = await open("signals/board");
    await p.evaluate(() => { window.testHold = true; });
    for (const hash of ["signals/group/trend", "signals/board/1", "signals/board/detail", "signals/attention"]) {
      await go(p, hash); page = await text(p);
      assert.match(page, /New decisions are on hold/, hash);
      assert(!/\b(Passing|Not passing)\b/.test(page), hash + " shows a verdict");
    }
    await p.close();
    done("a hold withholds every verdict");

    // 6b. New data redraws the page. Opened rows stay open.
    p = await open("signals/attention");
    await p.click('.hm-fold[data-fold="rest"] summary');
    await p.evaluate(() => { const r = document.getElementById("reader"); r._prior = ""; r.querySelector(".hm").id = "old"; document.documentElement.dataset.theme = "ft-paper"; });
    await p.waitForFunction(() => !document.getElementById("old"));
    assert.equal(await p.locator('.hm-fold[data-fold="rest"][open]').count(), 1);
    await p.close();
    done("opened rows survive a refresh");

    // 7. The other layouts keep their own pages.
    for (const [query, hash] of [["mode=quant", "signals/board"], ["mode=quant", "signals/attention"], ["mode=quant", "signals/group/vol"], ["mode=quant", "signals/thresholds"], ["mode=guide", "today"]]) {
      p = await open(hash, { query });
      assert.equal(await p.locator("#reader .hm").count(), 0, query + " " + hash);
      await p.close();
    }
    done("Option A and Guide are unchanged");
    assert.deepEqual(faults, []);
    console.log("PASS", passed.length, "evidence page groups");
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { await browser.close(); db?.close?.(); process.exit(); }
})();
