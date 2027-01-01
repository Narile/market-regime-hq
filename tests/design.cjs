// npm run test:design. Opens every page New Home can reach by following its
// links, so a new page is covered the day it is linked. Offline and isolated.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const verified = require("./verified-close.cjs")();
const midday = require("./intraday-fixture.cjs"), partial = require("./partial-fixture.cjs"), warning = require("./warning-fixture.cjs");
const themes = ["daylight", "original", "ft-paper", "obsidian-gold"];

// Runs in the page. Returns the rules this screen breaks.
function audit() {
  const out = [], doc = document.documentElement;
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[hidden]"); };
  const areas = [...document.querySelectorAll("#reader, .nav-visible")].filter(seen), name = (e) => '"' + (e.innerText || e.getAttribute("aria-label") || e.tagName).trim().replace(/\s+/g, " ").slice(0, 50) + '"';
  if (doc.scrollWidth > innerWidth + 1) out.push("scrolls sideways by " + (doc.scrollWidth - innerWidth) + "px");
  const titles = [...document.querySelectorAll("#reader h2")].filter(seen);
  if (!titles.length) out.push("has no title");
  for (const e of areas.flatMap((a) => [...a.querySelectorAll("h2, h3, .hm *")]).filter(seen))
    if (getComputedStyle(e).textTransform === "uppercase" && e.innerText.trim()) out.push("shouts " + name(e));
  const lum = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); const d = paint.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  for (const area of areas) {
    const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const e = walk.currentNode.parentElement, text = walk.currentNode.data.trim();
      if (!text || !seen(e) || e.closest("svg, [disabled], script, style")) continue;
      if (/\b[A-Z]{3,}_[A-Z]/.test(text)) out.push("shows a code, " + name(e));
      if (/\b\d{4}-\d\d-\d\d\b/.test(text)) out.push("shows a machine date, " + text.slice(0, 160));
      if (/(^|[\s(])-\d/.test(text)) out.push("uses a hyphen as a minus sign, " + name(e));
      if (!e.closest(".hm")) continue;
      let back = [0, 0, 0, 0]; for (let n = e; n && back[3] < 1; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); back = c.map((v, i) => (i < 3 ? (back[i] * back[3] + v * c[3] * (1 - back[3])) / (back[3] + c[3] * (1 - back[3]) || 1) : back[3] + c[3] * (1 - back[3]))); }
      const [a, b] = [lum(rgba(getComputedStyle(e).color).slice(0, 3)), lum(back.slice(0, 3))].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
      if (ratio < 4.45) out.push("is hard to read, " + ratio.toFixed(2) + " to 1, " + name(e));
    }
  }
  // A long note once squeezed a name to one letter per line.
  for (const e of [...document.querySelectorAll("#reader .hm :is(.hm-row, .hm-fold > summary) > b")].filter(seen)) {
    const r = e.getBoundingClientRect(), line = parseFloat(getComputedStyle(e).fontSize) * 1.2;
    if (r.height > line * 3.6 || (r.width < 60 && e.innerText.trim().length > r.width / 5)) out.push("squeezes a name, " + name(e));
  }
  // Labels in neighboring columns once ran together on a wide screen.
  const block = (e) => { while (e.parentElement && getComputedStyle(e).display === "inline") e = e.parentElement; return e; };
  const print = [...document.querySelectorAll("#reader .hm :is(.hm-row > *, h3), .nav-visible *")].filter((e) => seen(e) && e.innerText?.trim() && !e.closest("svg") && (e.closest(".hm") || !e.children.length))
    .map((e) => { const r = document.createRange(); r.selectNodeContents(e); return [e, r.getBoundingClientRect()]; });
  for (let i = 0; i < print.length; i++) for (let j = i + 1; j < print.length; j++) {
    const [a, x] = print[i], [b, y] = print[j];
    if (a.contains(b) || b.contains(a)) continue;
    if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > -2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 6 && block(a) !== block(b)) out.push("runs together, " + name(a) + " and " + name(b));
  }
  // Blank rows mean the last completed close was not used.
  const values = [...document.querySelectorAll("#reader .hm :is(.hm-row, .hm-fold > summary) > span")].filter(seen), blank = values.filter((e) => /^No data$/i.test(e.innerText.trim())).length;
  if (values.length > 7 && blank > values.length / 4) out.push("is mostly blank, " + blank + " of " + values.length + " readings");
  for (const a of areas) if (/\b\d+ missing\b/i.test(a.innerText)) out.push("lists missing inputs, " + name(a));
  for (const e of [...document.querySelectorAll("#reader .hm :is(a, button, summary)")].filter(seen))
    if (e.getBoundingClientRect().height < 43.5) out.push("has a small tap target, " + name(e));
  return [...new Set(out)];
}
module.exports = { audit };

if (require.main === module) (async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  const wrong = [];
  try {
    // Three ordinary moments: after the verified close, 1 PM on a trading day, and
    // the morning after a full price check that did not finish.
    for (const moment of ["verified", "midday", "partial"]) {
    const open = moment === "midday", unfinished = moment === "partial";
    const p = await browser.newPage({ serviceWorkers: "block", reducedMotion: "reduce" });
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(open ? midday.NOW : unfinished ? partial.NOW : Date.now()));
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== "https://hq.test") return route.abort();
      if (unfinished && ["/api/eod-cross-check", "/api/price-evidence"].includes(u.pathname)) return route.fulfill({ json: partial.evidence });
      if (u.pathname === "/api/eod-cross-check") return route.fulfill({ json: verified });
      if (open && u.pathname === "/api/market-context") return route.fulfill({ json: midday.studies });
      const res = await get(u.pathname + u.search, "quant");
      let body = Buffer.from(await res.arrayBuffer());
      if (open && u.pathname === "/api/regime-snapshot") return route.fulfill({ json: midday.preview(JSON.parse(body)) });
      if (unfinished && u.pathname === "/api/regime-snapshot") return route.fulfill({ json: partial.edition(JSON.parse(body)) });
      if ((open || unfinished) && u.pathname === "/") body = midday.page(body.toString());
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    const routes = ["today", "signals", "research", "more", "today/what-if", "today/calendar", "today/position", "signals/attention",
      // Older pages that only saved links open.
      "today/workbench", "signals/developments", "signals/backdrop", "signals/context", "signals/drivers", "signals/macro", "signals/board/detail", "signals/thresholds"];
    for (const theme of open || unfinished ? themes.slice(0, 2) : themes) {
      await p.setViewportSize({ width: 390, height: 844 });
      await p.goto("https://hq.test/?mode=quant&today=home&theme=" + theme);
      await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
      for (let i = 0; i < routes.length; i++) {
        await p.evaluate((h) => { location.hash = h; }, routes[i]); await p.waitForTimeout(120);
        if (theme === themes[0]) for (const h of await p.$$eval('#reader a[href^="#"]', (all) => all.map((a) => a.getAttribute("href").slice(1))))
          if (/^(today|signals|research|more)(\/|$)/.test(h) && !h.startsWith("signals/reading/") && !routes.includes(h)) routes.push(h);
        // A reading opens over its page. It is checked separately below.
        for (const width of theme === themes[0] ? [390, 320, 1280] : [390]) {
          await p.setViewportSize({ width, height: 844 });
          for (const x of await p.evaluate(audit)) wrong.push((moment === "verified" ? "" : moment + " ") + theme + " " + width + " #" + routes[i] + " " + x);
        }
        await p.setViewportSize({ width: 390, height: 844 });
      }
    }
    if (unfinished) {
      // The header explains it once, in words. No page repeats it.
      await p.goto("https://hq.test/?mode=quant&today=home"); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
      await p.click("#closeSummary");
      assert.match(await p.innerText("#closeDetails"), /three funds that set the target match[\s\S]*missing prices for 12 of 12 funds from Yahoo[\s\S]*No new decision/);
      assert.equal(await p.locator("#continuity").isVisible(), false, "the routine archive note stays out of the way");
      // Explore opens inside the app and comes back to Home.
      let loads = 0; p.on("request", (r) => { if (r.isNavigationRequest()) loads++; });
      for (const name of ["Threshold Radar", "Independence", "Capital cycle", "Macro forecasts", "Scenario Sandbox"]) {
        await p.click('#reader [data-secondary] .hm-row:has(b:text-is("' + name + '"))'); await p.waitForTimeout(150);
        assert.match(await p.innerText("#reader .nav-back"), /Home/, name + " returns to Home");
        await p.click("#reader .nav-back"); await p.locator("#home-target").waitFor();
      }
      assert.equal(loads, 0, "Explore never reloads the app");
    }
    if (open) assert(!/isn’t confirmed|aren’t confirmed/.test(await p.textContent("#reader")), "the midday preview is accepted");
    // Separate documents, opened from New Home.
    for (const page of ["history", "files/", "stress-test"]) for (const width of [390, 320, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await p.goto("https://hq.test/" + page + "?mode=quant&today=home"); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 1) wrong.push(page + " " + width + " scrolls sideways by " + over + "px");
      if (!await p.evaluate(() => [...document.styleSheets].some((x) => [...x.cssRules].some((r) => /--rc-tile/.test(r.cssText))))) wrong.push(page + " is missing app/records.css");
    }
    console.log("Checked", routes.length, "pages", { verified: "after the verified close", midday: "during the trading day", partial: "after an unfinished check" }[moment]);
    await p.close();
    }
    // The evening a check fails, the last official close stays readable. The
    // calendar once stopped with an error here.
    {
      const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
      p.on("pageerror", (e) => faults.push(e.message));
      await p.clock.setFixedTime(new Date(partial.HELD));
      await p.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== "https://hq.test") return route.abort();
        if (["/api/eod-cross-check", "/api/price-evidence"].includes(u.pathname)) return route.fulfill({ json: verified });
        const res = await get(u.pathname + u.search, "quant");
        let body = Buffer.from(await res.arrayBuffer());
        if (u.pathname === "/api/regime-snapshot") return route.fulfill({ json: partial.held(JSON.parse(body), verified) });
        if (u.pathname === "/") body = midday.page(body.toString());
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
      });
      await p.goto("https://hq.test/?mode=quant&today=home#today/calendar"); await p.waitForLoadState("networkidle"); await p.waitForTimeout(400);
      assert.match(await p.innerText("#homeDay"), /Thursday, December 24[\s\S]*Tests passing\s+1 of 2/);
      assert.match(await p.getAttribute("#closeSummary", "aria-label"), /New decisions paused/);
      for (const hash of ["today", "signals/macro", "signals/thresholds"]) {
        await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(150);
        for (const x of await p.evaluate(audit)) if (!/mostly blank/.test(x)) wrong.push("held 390 #" + hash + " " + x);
      }
      await p.close();
      console.log("Checked 4 pages on the evening a check failed");
    }
    // The signed-in owner's Home, and the evening of a close under the Tiingo rule.
    {
      const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
      p.on("pageerror", (e) => faults.push(e.message));
      let owner = true, latest = {}, study = warning.gap, swap = (html) => html;
      await p.clock.setFixedTime(new Date(midday.NOW));
      await p.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== "https://hq.test") return route.abort();
        if (u.pathname === "/api/market-tape") return route.fulfill({ json: midday.tape(u.search) });
        if (u.pathname === "/api/research/early-warning") return route.fulfill({ json: study });
        if (["/api/eod-cross-check", "/api/price-evidence"].includes(u.pathname)) return route.fulfill({ json: owner ? verified : partial.evidence });
        const res = await get(u.pathname + u.search, "quant");
        let body = Buffer.from(await res.arrayBuffer());
        if (u.pathname === "/api/regime-snapshot") return route.fulfill({ json: owner ? midday.preview(JSON.parse(body)) : partial.primary(JSON.parse(body), latest) });
        if (u.pathname === "/") body = swap(owner ? midday.signed(midday.page(body.toString())) : midday.page(body.toString()));
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
      });
      const home = async () => { await p.goto("about:blank"); await p.goto("https://hq.test/?mode=quant&today=home"); await p.waitForLoadState("networkidle"); await p.waitForTimeout(400); };
      const look = async (name) => { for (const x of await p.evaluate(audit)) wrong.push(name + " 390 " + x); };
      await home();
      assert.match(await p.innerText("#ownerQuotes summary"), /If prices hold[\s\S]*0% equity[\s\S]*not the decision/);
      assert.equal(await p.locator("#ownerQuotes .hm-row:visible").count(), 1, "live prices take one line until opened");
      const chart = await p.locator("#homeChart").boundingBox();
      assert(chart.y < 600, "the chart starts on the first screen, not at " + chart.y);
      await look("owner Home");
      await p.click("#ownerQuotes summary"); await p.waitForTimeout(100);
      assert.match(await p.innerText("#quoteBoard"), /Trend[\s\S]*Credit[\s\S]*SPY[\s\S]*Refresh prices/);
      await p.focus("#refreshQuotes"); await p.click("#refreshQuotes"); await p.waitForTimeout(400);
      assert.equal(await p.locator("#ownerQuotes details[open]").count(), 1, "a refresh leaves it open");
      await look("owner prices");
      for (const [name, item] of Object.entries(warning)) {
        study = item; await home();
        await p.evaluate(() => { location.hash = "research/early-warning"; }); await p.waitForTimeout(400);
        assert.match(await p.innerText("#reader .hm-big strong"), name === "forecast" ? /24\.1%/ : /No estimate/);
        assert.doesNotMatch(await p.innerText("#reader .hm"), /Unavailable|Not estimated|unknown/, "missing readings are left out");
        await look("early warning " + name);
      }
      owner = false; await p.clock.setFixedTime(new Date(partial.WAITING));
      const detail = async () => { await home(); await p.click("#closeSummary"); return (await p.innerText("#closeSummary")) + " " + (await p.innerText("#closeDetails")); };
      let text = await detail();
      assert.match(text, /^Pending[\s\S]*Dec 24 prices are in, but not final[\s\S]*hasn’t run yet[\s\S]*5:45 PM ET/);
      assert.match(await p.innerText("#reader [data-secondary]"), /Live prices\s+Sign in/, "signed out, live prices wait in Explore");
      latest = { run_at: "2026-12-24 20:20:11.000 ET", next: "Escalated" }; text = await detail();
      assert.match(text, /^On hold[\s\S]*needs a person to look[\s\S]*Yahoo is late for 12 of 12 funds\. That alone doesn’t hold the close/);
      assert.doesNotMatch(text, /HQ is showing|missing prices/, "Yahoo is not the reason");
      latest = { run_at: "2026-12-24 20:20:11.000 ET", next: "Escalated", yahoo_missing: [], conflict: ["HYG"] };
      assert.match(await detail(), /more than 15 bps apart on 1 of 12 funds/);
      // The deciding close itself, before its decision is recorded.
      swap = (html) => html.replace('if (s.day === s.review) return "after";', 'return "after";'); await home();
      assert.match(await p.innerText("#home-target"), /The Dec 31 close decides\. Its prices are being checked/);
      await p.close();
      console.log("Checked the owner's prices, the early-warning study and a close waiting for its check");
    }
    assert.deepEqual(faults, []);
    assert.deepEqual(wrong, [], "These pages break docs/DESIGN.md");
    console.log("Design pages passed");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { await browser.close(); db?.close?.(); process.exit(); }
})();
