// Motion and the "since last time" line. Offline, isolated, no credentials.
// What is on screen at rest must be the same with and without motion.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const verified = require("./verified-close.cjs")();
const SEEN = { last: { day: "2026-12-21", share: 0, t: -0.62, c: -96.4 } };
(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  async function open({ seen = SEEN, motion = "no-preference", edit, check = verified, context, before } = {}) {
    context ??= await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: motion });
    const p = await context.newPage();
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(Date.now()));
    if (seen) await p.addInitScript((s) => localStorage.getItem("hq_home_seen") ?? localStorage.setItem("hq_home_seen", s), JSON.stringify(seen));
    if (before) await p.addInitScript(before);
    // Every text the two readings ever show, with the verdict beside it.
    await p.addInitScript(() => {
      window.frames0 = [];
      const look = () => {
        for (const el of document.querySelectorAll(".hm-test > span")) {
          const verdict = el.parentNode.querySelector("small[data-pass]");
          window.frames0.push([el.parentNode.dataset.key, el.textContent, getComputedStyle(verdict).opacity === "0"]);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== "https://hq.test") return route.abort();
      if (u.pathname === "/api/eod-cross-check") return route.fulfill({ json: check });
      const res = await get(u.pathname + u.search, "quant");
      let body = Buffer.from(await res.arrayBuffer());
      if (edit && u.pathname === "/api/regime-snapshot") { const b = JSON.parse(body); edit(b); body = JSON.stringify(b); }
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    await p.goto("https://hq.test/?mode=quant&today=home");
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(motion === "reduce" ? 200 : 1600);
    return p;
  }
  const rows = (p) => p.locator(".hm-test > span").allInnerTexts();
  try {
    let p = await open({ seen: null, motion: "reduce" });
    const rest = await rows(p), line = await p.locator("#homeChart .hm-line.over").getAttribute("d");
    assert.equal(await p.locator('[data-fold="since"]').count(), 0, "No line on a first visit");
    assert.equal(await p.locator("#closeDetails").isVisible(), false, "Reasons stay folded after a verified close");
    await p.context().close();

    p = await open();
    assert.deepEqual(await rows(p), rest, "Motion ends on the exact reading");
    assert.equal(await p.locator("#homeChart .hm-line.over").getAttribute("d"), line);
    assert.match(await p.locator('[data-fold="since"] summary').innerText(), /Since Dec 21[\s\S]*Still 0%[\s\S]*Trend now passes, credit improved/);
    const shown = await p.evaluate(() => window.frames0);
    for (const k of ["t", "c"]) {
      const mine = shown.filter((x) => x[0] === k), last = mine.at(-1)[1];
      assert(new Set(mine.map((x) => x[1])).size > 4, "The reading counts");
      for (const [, text, hidden] of mine) assert(text === last || hidden, k + " showed " + text + " beside its verdict");
      const first = mine.findIndex((x) => x[1] === last);
      assert(mine.slice(first).every((x) => x[1] === last), "The count never restarts or flashes its end");
    }
    for (const key of ["1Y", "1W", "3M", "1M"]) await p.click('[data-hm="span"][data-key="' + key + '"]');
    await p.waitForTimeout(600);
    assert.equal(await p.locator("#homeChart .hm-line.over").getAttribute("d"), line, "Fast taps settle on the right range");
    assert.equal(await p.locator("#homeChart[data-moving]").count(), 0);
    await p.click('[data-fold="since"] summary');
    await p.waitForTimeout(400);
    assert.match(await p.locator('[data-fold="since"]').innerText(), /0%, unchanged[\s\S]*−0\.62% to \+0\.43%[\s\S]*−96\.40 bps to −54\.18 bps/);
    // Same close, next visit: the line stays, the count does not repeat.
    const again = await open({ context: p.context() });
    assert.equal(await again.locator('[data-fold="since"]').count(), 1);
    assert.equal(new Set((await again.evaluate(() => window.frames0)).filter((x) => x[0] === "c").map((x) => x[1])).size, 1, "Counts once per close");
    await p.context().close();

    p = await open({ motion: "reduce" });
    assert.equal(new Set((await p.evaluate(() => window.frames0)).filter((x) => x[0] === "c").map((x) => x[1])).size, 1, "No counting under reduced motion");
    await p.context().close();

    for (const seen of [{ last: { day: "2026-12-29", share: 0, t: 1, c: 1 } }, { last: { day: "2026-12-21", share: 30, t: 1, c: 1 } }, { last: "x" }, 7]) {
      p = await open({ seen, motion: "reduce" });
      assert.equal(await p.locator('[data-fold="since"]').count(), 0, "Ignores a later or damaged record");
      assert.deepEqual(await rows(p), rest);
      await p.context().close();
    }
    // A browser that once saw a halt opens the reasons only while it lasts.
    p = await open({ motion: "reduce", before: () => localStorage.setItem("hq_core_recheck", "required") });
    assert.match(await p.locator("#closeSummary").innerText(), /^(Core v|V)erified/);
    assert.equal(await p.locator("#closeDetails").isVisible(), false, "Reasons fold away once the halt clears");
    await p.click("#closeSummary");
    assert.equal(await p.locator("#closeDetails").isVisible(), true);
    await p.context().close();

    // A close that is not verified never counts as seen and never compares.
    p = await open({ motion: "reduce", check: { state: "single", day: "2026-12-24" } });
    assert.equal(await p.locator('[data-fold="since"]').count(), 0);
    assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem("hq_home_seen"))).last.day, "2026-12-21");
    await p.context().close();
    assert.deepEqual(faults, []);
    console.log("PASS motion settles exactly, runs once per close, respects reduced motion and never compares an unverified close");
  } finally { await browser.close(); db.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
