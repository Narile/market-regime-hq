// npm run test:design. Opens every page New Home can reach by following its
// links, so a new page is covered the day it is linked. Offline and isolated.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const verified = require("./verified-close.cjs")();
const midday = require("./intraday-fixture.cjs");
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
    // Two ordinary moments: after the verified close, and 1 PM on a trading day.
    for (const open of [false, true]) {
    const p = await browser.newPage({ serviceWorkers: "block", reducedMotion: "reduce" });
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(open ? midday.NOW : Date.now()));
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== "https://hq.test") return route.abort();
      if (u.pathname === "/api/eod-cross-check") return route.fulfill({ json: verified });
      if (open && u.pathname === "/api/market-context") return route.fulfill({ json: midday.studies });
      const res = await get(u.pathname + u.search, "quant");
      let body = Buffer.from(await res.arrayBuffer());
      if (open && u.pathname === "/api/regime-snapshot") return route.fulfill({ json: midday.preview(JSON.parse(body)) });
      if (open && u.pathname === "/") body = midday.page(body.toString());
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    const routes = ["today", "signals", "research", "more", "today/what-if", "today/calendar", "today/position", "signals/attention",
      // Older pages that only saved links open.
      "today/workbench", "signals/developments", "signals/backdrop", "signals/context", "signals/drivers", "signals/macro", "signals/board/detail", "signals/thresholds"];
    for (const theme of open ? themes.slice(0, 2) : themes) {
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
          for (const x of await p.evaluate(audit)) wrong.push((open ? "midday " : "") + theme + " " + width + " #" + routes[i] + " " + x);
        }
        await p.setViewportSize({ width: 390, height: 844 });
      }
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
    console.log("Checked", routes.length, "pages", open ? "during the trading day" : "after the verified close");
    await p.close();
    }
    assert.deepEqual(faults, []);
    assert.deepEqual(wrong, [], "These pages break docs/DESIGN.md");
    console.log("Design pages passed");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { await browser.close(); db?.close?.(); process.exit(); }
})();
