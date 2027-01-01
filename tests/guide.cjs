// Run after node build.mjs. Offline, isolated database, no credentials.
// Guide must repeat the governing answer, keep every hold, show no projection
// or Quant tool, and tell the reader exactly how much to move and when. Its
// weather is HQ's own regime, and every past result matches the archive.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const kit = require("./fixtures/today-a.json");
const verified = require("./verified-close.cjs")();
const midday = require("./intraday-fixture.cjs");
const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
const num = (v) => (v == null ? null : +v.replace("−", "-"));
const passed = [];
const done = (name) => { passed.push(name); console.log("ok", name); };

async function builder() {
  const { sample } = await import("./today694.mjs");
  const samples = Object.fromEntries(Object.entries(kit).map(([id, d]) => {
    const day = new Date((d.day || "Dec 29, 2026") + " 12:00 UTC").toISOString().slice(0, 10);
    const phase = d.phase.includes("preview") ? "preview" : id === "quiet" ? "verified" : "provisional";
    const kind = { pending: "shift", effective: "effective", initial: "waiting" }[id] || "normal";
    const z = sample({ kind, phase, share: d.active || 0, decided: d.active ? "2026-12-31" : "2026-11-30", review: d.review ? "2027-01-29" : "2026-12-31",
      trend: num(d.t?.[1]) ?? 1, credit: num(d.c?.[1]) ?? -5, day, priorProjection: d.old });
    if (d.hold) { z.ctx.status.held = z.s.blocked = true; z.ctx.problem = d.warning || "Final closing confirmation missing"; }
    if (d.unknown) z.s.share = z.ctx.source.activeEquityPct = null;
    if (d.t?.[0] != null) Object.assign(z.s.prev, { trend: num(d.t[0]), credit: num(d.c[0]) });
    return [id, z];
  }));
  return { sample, samples };
}

(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  const log = [];
  async function open(path, { width = 390, height = 844, check = verified, patch, seed, mode = "client", trading = false } = {}) {
    const p = await browser.newPage({ viewport: { width, height }, serviceWorkers: "block", reducedMotion: "reduce" });
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(trading ? midday.NOW : Date.now()));
    if (seed) await p.addInitScript(seed);
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      log.push(route.request().method() + " " + u.pathname);
      if (u.origin !== "https://hq.test" || route.request().method() !== "GET") { faults.push("unexpected request " + u); return route.abort(); }
      if (u.pathname === "/api/eod-cross-check" && check) return route.fulfill({ json: check });
      if (trading && u.pathname === "/api/market-context") return route.fulfill({ json: midday.studies });
      const res = await get(u.pathname + u.search, mode);
      let body = Buffer.from(await res.arrayBuffer());
      if (trading && u.pathname === "/api/regime-snapshot") return route.fulfill({ json: midday.preview(JSON.parse(body)) });
      if (trading && u.pathname === "/") body = Buffer.from(midday.page(body.toString()));
      if (u.pathname === "/") body = body.toString().replace("  const view = { panel, why: whyPage, past: pastPage, mount, open: () => {} };",
        "$&\n  window.guide = { book, changed: (b, days) => { recent = days ? new Map(days) : null; return changed(b, state(b)); }, results: (b, n, k) => results(b, n, k), bundle: () => now, facts: todayFacts, months, use: (rows) => { ledger = rows; }, show: (t, z, page) => { const b = { ...now, ...z, s: { ...now.s, ...z.s }, today: t }; shell.innerHTML = view[page || 'panel'](b); return b; } };");
      if (patch) body = patch(u, body) ?? body;
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    await p.goto("https://hq.test/?theme=daylight" + path);
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(150);
    return p;
  }
  const go = async (p, name) => { await p.click('#destinations a:has-text("' + name + '")'); await p.waitForTimeout(100); };
  const text = (p, q) => p.$eval(q, (e) => e.innerText.replace(/\s+/g, " ").trim());
  try {
    // 1. Guide replaces the plain view. Saved links to the earlier page still work.
    let p = await open("&mode=guide");
    assert.equal(new URL(p.url()).searchParams.get("mode"), "client");
    assert.deepEqual(await p.locator("#destinations a").allTextContents(), ["Today", "Why", "Past"]);
    assert.equal((await text(p, "#viewClient")).toLowerCase(), "guide");
    assert.equal(await text(p, ".gd-answer"), "Stay in Treasury bills");
    assert.match(await text(p, ".gd-step"), /Nothing to do today The next answer comes after the market closes on Thursday, Dec 31\./);
    for (const today of ["a", "brief", "classic"]) {
      const q = await open("&mode=client&today=" + today);
      assert.equal(await q.locator(".gd").count(), 0, today);
      assert.deepEqual(await q.locator("#destinations a").allTextContents(), ["Today", "Signals", "History", "More"]);
      await q.close();
    }
    done("Guide is the plain view and earlier links still open the earlier page");

    // 2. Readings match the governing bundle on both pages.
    const s = await p.evaluate(() => { const { s } = guide.bundle(); return { share: s.share, ...s.i, trend: s.r.trend, credit: s.r.credit }; });
    assert.equal(await text(p, ".gd-split"), "Stocks $0 0% Treasury bills $10,000 100%");
    await p.click('[data-gd-open="why"] > summary');
    await p.click('[data-gd-open="f-confidence"] > summary');
    await p.click('[data-gd="check"][data-key="confidence"]');
    await p.waitForTimeout(200);
    assert.equal(new URL(p.url()).hash, "#today/why");
    assert.equal(await p.evaluate(() => document.activeElement.id), "guide-confidence");
    assert.deepEqual(await p.$$eval(".gd-check .gd-tag", (x) => x.map((e) => e.textContent)), [s.trend, s.credit].map((x) => (x ? "Passes" : "Not yet")));
    assert.deepEqual(await p.$$eval(".gd-meter", (x) => x.map((e) => e.ariaLabel)), [
      "Now $" + s.spy.toFixed(0) + ". Needs $" + s.sma.toFixed(0), "Now " + s.hyg.toFixed(2) + "%. Needs over " + (s.lqd * 0.42).toFixed(2) + "%"]);
    await p.goBack();
    await p.waitForTimeout(150);
    assert.equal(await text(p, ".gd-answer"), "Stay in Treasury bills");
    done("readings match the bundle and Back returns to Today");

    // 3. Amount pad: keys, keyboard, limits, focus, persistence, no network.
    const calls = log.length;
    await p.click("#guideAmount");
    for (const k of ["2", "5", "000"]) await p.click('[data-gd="digit"][data-key="' + k + '"]');
    assert.equal(await text(p, "#guideTyped"), "$25,000");
    await p.click('[data-gd="digit"][data-key="del"]');
    await p.keyboard.press("7");
    assert.equal(await text(p, "#guideTyped"), "$25,007");
    for (let i = 0; i < 9; i++) await p.keyboard.press("9");
    assert.equal(await text(p, "#guideTyped"), "$25,007,999");
    for (let i = 0; i < 9; i++) await p.keyboard.press("Backspace");
    assert.equal(await p.isDisabled("#guideDone"), true);
    await p.click('[data-gd="sum"][data-key="100000"]');
    await p.click("#guideDone");
    assert.equal(await p.evaluate(() => document.activeElement.id), "guideAmount");
    assert.match(await text(p, ".gd-split"), /\$100,000 100%/);
    await go(p, "Past"); await go(p, "Today");
    assert.match(await text(p, ".gd-split"), /\$100,000 100%/);
    await p.click("#guideAmount");
    await p.keyboard.press("5");
    await p.keyboard.press("Escape");
    assert.match(await text(p, ".gd-split"), /\$100,000 100%/, "Escape keeps the saved amount");
    assert(log.slice(calls).every((x) => x === "GET /api/decision-history"), "the amount is never sent");
    assert(!p.url().includes("100000"));
    await p.close();
    for (const bad of ["-5", "abc", "1e99", "0", "2.5", "{}"]) {
      p = await open("&mode=client", { seed: "try { localStorage.hq_guide_amount = " + JSON.stringify(bad) + "; } catch {}" });
      assert.match(await text(p, "#guideAmount"), /\$10,000/, bad);
      await p.close();
    }
    done("amount pad works by touch and keyboard and stays in the browser");

    // 4. Past answers equal the decision archive. Ledger months follow it.
    p = await open("&mode=client#today/past");
    const { decisions } = require("../seed/stress_daily_v465.json");
    const expected = decisions.slice(-12).map((d) => [d.exec_date.slice(0, 7), d.base * 100]);
    assert.deepEqual(await p.evaluate(() => guide.months(guide.bundle()).list), expected);
    assert.equal(await p.locator(".gd-year button").count(), 12);
    await p.click('[data-gd="month"][data-key="2026-11"]');
    assert.match(await text(p, ".gd-month"), /November 2026 Half and half\. With \$10,000, \$5,000 in stocks\./);
    assert.match(await text(p, "#guidePast"), /worked out later from past prices/);
    const later = await p.evaluate(() => {
      const row = (reading_date_et, share_in_force_pct, more) => ({ reading_date_et, share_in_force_pct, mode: "base_me", ...more });
      guide.use([row("2026-12-30", 100), row("2027-01-04", 0), row("2027-01-29", 50), row("2027-01-29", 100, { mode: "extra_patient_me" }), row("2027-02-26", 75), row("2027-02-26", 100, { entryType: "GENESIS_HANDOFF" }), row("2027-04-30", 100)]);
      const b = guide.bundle();
      return guide.months({ ...b, s: { ...b.s, day: "2027-03-15" } }).list.slice(-3);
    });
    assert.deepEqual(later, [["2026-12", 0], ["2027-01", 50], ["2027-03", 0]], "no gap is filled and no other model is used");
    await p.close();
    p = await open("&mode=client#today/past", { patch: (u) => (u.pathname === "/api/decision-history" ? "{}" : null) });
    assert.equal(await p.locator(".gd-year button").count(), 12);
    await p.close();
    done("past answers match the archive and the ledger, with gaps left open");

    // 5. Every accepted decision state in every theme.
    const { sample, samples } = await builder();
    p = await open("&mode=client");
    const seen = await p.evaluate(({ samples, kit, themes }) => {
      const out = [];
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        for (const [id, z] of Object.entries(samples)) for (const page of ["panel", "why", "past"]) {
          const { s, f, ctx } = z, d = kit[id];
          s.i = ctx.source.inputs; s.r = ctx.source.daily.results.base_me; ctx.plain = true;
          const t = guide.facts(s, f, undefined, ctx);
          guide.show(t, { s, f }, page);
          out.push({ id: id + " " + theme + " " + page, page, invalid: t.invalid, hold: !!d.hold, unknown: !!d.unknown, active: d.active || 0, pending: id === "pending", effective: id === "effective", waiting: id === "initial",
            text: document.querySelector(".gd").innerText.replace(/\s+/g, " "), rows: document.querySelectorAll('.gd-check, [data-gd-open="f-market"], [data-gd-open="f-confidence"]').length, alert: !!document.querySelector('.gd [role="alert"] [data-tool="eodStatus"]') });
        }
      }
      return out;
    }, { samples, kit, themes });
    const heads = { 0: "Stay in Treasury bills", 50: "Split it half and half", 100: "Be fully in stocks" };
    for (const x of seen) {
      assert(!x.invalid, x.id);
      assert(!/undefined|NaN|null|Infinity/.test(x.text), x.id + " " + x.text);
      assert(!/[?]/.test(x.text), x.id + " has a question mark");
      assert(!/\b(buy|sell|bps|basis points|projection|projected|equity|allocation|regime|T\+1|HYG|LQD|SMA|Low-Turnover)\b/i.test(x.text), x.id + " jargon: " + x.text);
      if (x.page === "past") continue;
      if (x.hold) { assert(x.alert && !x.rows && !/Conditions favor|Rainy|Cloudy|Sunny|months later/.test(x.text), x.id); if (x.page === "panel") assert(x.text.includes("Make no changes") && !/Move \$|Nothing to do/.test(x.text), x.id); }
      else assert.equal(x.rows, 2, x.id);
      if (x.page !== "panel") continue;
      if (x.unknown) assert(x.text.includes("There is no confirmed answer to show.") && !/\d%/.test(x.text), x.id);
      else if (!x.pending) assert(x.text.includes(heads[x.active]), x.id);
      if (x.pending) assert(x.text.includes("Move $5,000 into stocks on Monday, Jan 4") && x.text.includes("Do it between 3:45 PM and 3:55 PM Eastern.") && x.text.includes("Until then it stays at 0% stocks."), x.text);
      if (x.pending) assert(x.text.includes("This month’s plan has a step for you") && !/Conditions favor|Keeping what you have/.test(x.text), "one suggestion at a time: " + x.text);
      if (x.effective) assert(x.text.includes("The new split starts today"), x.text);
      if (x.waiting) assert(x.text.includes("Make no changes yet"), x.text);
    }
    done(seen.length + " state, page and theme combinations");

    // 6. Every possible change says the right amount and direction.
    for (const [from, to, says] of [[0, 50, "Move $5,000 into stocks"], [0, 100, "Move all $10,000 into stocks"], [50, 100, "Move $5,000 into stocks"], [50, 0, "Move $5,000 into Treasury bills"], [100, 50, "Move $5,000 into Treasury bills"], [100, 0, "Move all $10,000 into Treasury bills"]]) {
      const z = sample({ kind: "shift", share: from, pendingShare: to, day: "2026-12-31", review: "2027-01-29", trend: to ? 1 : -1, credit: to === 100 ? 40 : -40 });
      const got = await p.evaluate((z) => { const { s, f, ctx } = z; s.i = ctx.source.inputs; s.r = ctx.source.daily.results.base_me; ctx.plain = true; const t = guide.facts(s, f, undefined, ctx); if (t.invalid) return "invalid " + t.detail; guide.show(t, { s, f }); return document.querySelector(".gd").innerText.replace(/\s+/g, " "); }, z);
      assert(got.includes(says + " on Monday, Jan 4") && got.includes("Until then it stays at " + from + "% stocks."), from + " to " + to + ": " + got);
      const into = (10000 * to) / 100;
      assert(got.includes("Stocks $" + into.toLocaleString("en-US") + " " + to + "%"), got);
    }
    done("all six changes give the right amount, direction and window");

    // 7. Wording never contradicts the number beside it.
    for (const [trend, credit, a, b, sky] of [[0, 0, "Stocks are right at their usual level.", "Investors are more careful than usual.", "Cloudy"], [0.0001, 0.001, "Stocks are just above their usual level.", "Investors are willing to take risks.", "Sunny"],
      [-0.0001, -0.001, "Stocks are just below their usual level.", "Investors are more careful than usual.", "Rainy"], [3, 80, "Stocks are 3.0% above their usual level.", "Investors are willing to take risks.", "Sunny"], [-9, -300, "Stocks are 9.0% below their usual level.", "Investors are more careful than usual.", "Rainy"], [-2, 20, "Stocks are 2.0% below their usual level.", "Investors are willing to take risks.", "Cloudy"]]) {
      const z = sample({ trend, credit });
      const [rows, meters] = await p.evaluate((z) => { const { s, f, ctx } = z; s.i = ctx.source.inputs; s.r = ctx.source.daily.results.base_me; ctx.plain = true; const t = guide.facts(s, f, undefined, ctx); guide.show(t, { s, f }); document.querySelector('[data-gd-open="why"]').open = true; const rows = [document.querySelector(".gd-weather h2"), ...document.querySelectorAll('.gd-factor > summary')].map((e) => e.innerText.replace(/\s+/g, " ")); guide.show(t, { s, f }, "why"); return [rows, [...document.querySelectorAll(".gd-meter")].map((e) => { const line = e.querySelector(".need").getBoundingClientRect().left, dot = e.querySelector("em").getBoundingClientRect(); return [e.ariaLabel, Math.sign(Math.round(dot.left + dot.width / 2 - line - 1.5))]; })]; }, z);
      assert(rows[0].startsWith(sky), rows[0]);
      assert(rows[1].includes(a), rows[1]);
      assert(rows[2].includes(b), rows[2]);
      assert.equal(meters[0][1], Math.sign(trend), trend + " " + meters[0]);
      assert.equal(meters[1][1], Math.sign(credit), credit + " " + meters[1]);
      if (trend) { const [x, y] = meters[0][0].match(/[\d.]+\d/g); assert.notEqual(x, y, meters[0][0]); }
    }
    await p.close();
    done("words, numbers and markers agree around both limits");

    // 7b. The weather is HQ's own regime and every past result matches the
    // archive. Recomputed here from the seeds, without the builder's code.
    p = await open("&mode=client");
    const regimes = require("../seed/intelligence-65.json").rows, study = require("../seed/stress_daily_v465.json");
    const lit = regimes.map((r) => r.inputs.core_lights), all = regimes.map((r) => r.day);
    for (const d of study.decisions) { const at = all.indexOf(d.signal_date); assert.equal(lit[at] * 0.5, d.base, "the regime decides the month-end answer, " + d.signal_date); }
    const ret = (i, n) => { if (i + n >= all.length) return null; let x = 1; for (let k = i + 1; k <= i + n; k++) x *= 1 + study.spy[k]; return (x - 1) * 100; };
    const names = ["Rainy", "Cloudy", "Sunny"], spans = [21, 63, 126, 252], today = all.length - 1;
    for (const [n, name] of names.entries()) {
      const starts = []; let lastSeen = -99;
      lit.forEach((x, i) => { if (x !== n) return; if (i - lastSeen >= 21) starts.push([i, i]); starts.at(-1)[1] = lastSeen = i; });
      const over = starts.filter(([, end]) => today - end >= 21);
      const z = sample({ trend: n ? 1 : -1, credit: n === 2 ? 40 : -40 });
      await p.evaluate((z) => { const { s, f, ctx } = z; s.i = ctx.source.inputs; s.r = ctx.source.daily.results.base_me; ctx.plain = true; guide.show(guide.facts(s, f, undefined, ctx), { s: { ...s, day: "2026-12-24" }, f }); }, z);
      assert((await text(p, ".gd-weather h2")).startsWith(name));
      for (const [k, span] of spans.entries()) {
        const want = over.map(([i]) => [all[i], ret(i, span)]).filter((x) => x[1] !== null), up = want.filter((x) => x[1] > 0).length;
        const got = await p.evaluate(([n, k]) => { const b = guide.bundle(), r = guide.results({ ...b, s: { ...b.s, day: "2026-12-24" } }, n, k); return { total: r.total, up: r.up, rows: r.rows.map((x) => [x[0], x[3][k]]) }; }, [n, k]);
        assert.deepEqual([got.total, got.up], [want.length, up], name + " " + span);
        got.rows.forEach(([d, x], i) => { assert.equal(d, want[i][0]); assert(Math.abs(x - want[i][1]) < 0.0101, d + " " + x); });
        const usual = all.map((_, i) => ret(i, span)).filter((x) => x !== null);
        assert.equal(await p.evaluate((k) => guide.book.usual[k], k), Math.round((usual.filter((x) => x > 0).length / usual.length) * 100));
      }
    }
    await p.close();
    done("weather is HQ's regime and every past result matches the archive");

    // 7c. The screen: one tap for reasons, two for readings, links into Quant.
    p = await open("&mode=client");
    assert.match(await text(p, ".gd-weather"), /^Cloudy, with storms building Stocks are holding up, but investors are cautious\. Conditions favor holding steady\. Changed from Rainy today Why it’s cloudy$/);
    assert.match(await text(p, "#guideBefore"), /^The last 43 times it turned cloudy, stocks were higher 6 months later 35 times\..*This rests on 43 past periods\. The past doesn’t guarantee the future\. See each time$/);
    assert.match(await text(p, ".gd-means"), /What this could mean for you Conditions favor holding steady/);
    assert(await p.evaluate(() => { const [w, h, m, plan] = [".gd-weather", "#guideBefore", ".gd-means", ".gd-plan"].map((q) => document.querySelector(q)); return [[w, h], [h, m], [m, plan]].every(([a, b]) => a.compareDocumentPosition(b) & 4); }), "weather, history, takeaway, plan");
    assert(await p.evaluate(() => document.querySelector(".gd-weather .gd-lead").getBoundingClientRect().bottom < innerHeight * 0.45), "the answer is on the first screen");
    await p.click('[data-gd="span"][data-key="0"]');
    assert.match(await text(p, "#guideBefore"), /stocks were higher 1 month later 32 times/);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.key), "0");
    await p.click('[data-gd="word"][data-key="gain"]');
    assert.match(await text(p, "#dialogBody"), /the one in the middle/);
    await p.keyboard.press("Escape");
    await p.click('[data-gd-open="each"] > summary');
    assert.equal(await p.locator(".gd-times li").count(), 43);
    await p.click('[data-gd-open="why"] > summary');
    assert.equal(await p.locator(".gd-factor").count(), 4);
    for (const x of await p.$$eval(".gd-factor > summary .gd-move", (e) => e.map((n) => n.innerText.trim()))) assert.match(x, /^(Up|Down|Steady)$/);
    const quantLinks = [];
    for (const id of ["market", "confidence", "calm", "rising"]) { await p.click('[data-gd-open="f-' + id + '"] > summary'); quantLinks.push(await p.getAttribute('[data-gd-open="f-' + id + '"] a[href*="mode=quant"]', "href")); }
    assert.deepEqual(quantLinks.map((x) => x.split("/").pop()), ["trend", "credit", "equityVol", "sectors"]);
    await go(p, "Past"); await go(p, "Today");
    assert.equal(await p.locator(".gd details[open]").count(), 6, "opened drawers stay open");
    const opened = await text(p, ".gd");
    assert(!/[?]|undefined|NaN/.test(opened) && !/\b(regime|equity|bps|sessions|median|drawdown)\b/i.test(opened), opened);
    await p.close();
    for (const [i, link] of quantLinks.entries()) {
      p = await open("&mode=quant", { mode: "quant" });
      await p.goto("https://hq.test" + link); await p.waitForSelector("#sheet[open]");
      assert.equal(await text(p, "#dialogTitle"), ["Trend", "Credit", "Stock volatility", "Sectors in an uptrend"][i]);
      await p.close();
    }
    done("reasons, readings, past periods and Quant links open in steps");

    // 7d. After the archive ends, the date of change comes from HQ's daily
    // checks. A missing day leaves the line out. A trading day keeps old dates.
    p = await open("&mode=client", { trading: true });
    assert.match(await text(p, ".gd-status"), /Live, not final/);
    assert.match(await text(p, ".gd-weather"), /Changed from Rainy 4 days ago/);
    await p.click('[data-gd-open="why"] > summary');
    assert.match(await text(p, ".gd-weather"), /3 of 9 large industries are in good shape\. That was at the Dec 24 close\./);
    assert.equal(await p.locator("#continuity:visible").count(), 0, "no technical notice");
    const later2 = await p.evaluate(() => {
      const b = guide.bundle(), on = (day, days) => guide.changed({ ...b, s: { ...b.s, day } }, days);
      return [on("2026-12-30", [["2026-12-28", 1], ["2026-12-29", 1]]), on("2026-12-30", [["2026-12-28", 1], ["2026-12-29", 0]]), on("2026-12-30", [["2026-12-29", 1]]), on("2026-12-30", null)];
    });
    assert.deepEqual(later2, ["Changed from Rainy 6 days ago", "Changed from Rainy today", "", ""]);
    await p.close();
    done("the date of the last change is exact or left out");

    // 8. Unverified and invalid closes, and no Quant requests.
    p = await open("&mode=client", { check: null });
    assert.equal(await p.getAttribute(".gd-status", "data-ok"), "false");
    await p.close();
    p = await open("&mode=client", { check: { state: "verified", day: "2026-12-24" } });
    assert.equal(await p.locator(".gd").count(), 0, "invalid evidence keeps the native hold");
    assert.match(await p.textContent("#reader"), /Prices are still being checked.*Make no changes yet/);
    await p.close();
    assert(!log.some((x) => /projection-history|stress|simulate/.test(x)), "no Quant data is requested");
    done("unverified and invalid closes stay guarded and no Quant data loads");

    // 9. Guide and New Home are one tap apart in both directions.
    p = await open("&mode=client");
    await go(p, "Why");
    await p.click("#viewQuant");
    await p.waitForTimeout(250);
    assert(await p.locator('.hm[data-view="home"]').count());
    assert.equal(new URL(p.url()).searchParams.get("today"), "home");
    await go(p, "What if");
    await p.click("#viewClient");
    await p.waitForTimeout(250);
    assert(await p.locator('.gd[data-view="today"]').count());
    assert.deepEqual(await p.locator("#destinations a").allTextContents(), ["Today", "Why", "Past"]);
    await p.click('.gd-fine a[href="#more"]');
    await p.click('a[href="#more/appearance"]');
    assert.match(await text(p, "#reader"), /Guide Selected Quant/);
    await p.close();
    // Leaving the default Quant page for Guide must return to that same page,
    // returning to the new default, even after a reload.
    for (const reload of [false, true]) {
      p = await open("&mode=quant", { mode: "quant" });
      const before = await text(p, "#reader");
      await p.click("#viewClient");
      await p.waitForTimeout(200);
      assert(await p.locator(".gd").count());
      if (reload) {
        const start=log.length;
        await p.reload(); await p.waitForLoadState("networkidle");
        assert.deepEqual(log.slice(start).filter(x=>x.includes("/api/chart/")), [], "Guide never preloads Quant charts");
      }
      const calls = log.length;
      await p.click("#viewQuant");
      await p.waitForTimeout(250);
      assert.equal(new URL(p.url()).searchParams.has("today"), false);
      assert.equal(await p.locator('.hm[data-view="home"]').count(), 1);
      assert.equal(await text(p, "#reader"), before);
      // After a fresh Client document, only the first explicit Quant click
      // loads the two charts. In-page view toggles must reuse them.
      await p.waitForLoadState("networkidle");
      assert.deepEqual(log.slice(calls).filter((x) => x.includes("/api/chart/")).sort(),
        reload ? ["GET /api/chart/CORE_CREDIT", "GET /api/chart/CORE_TREND"] : [], "cold="+reload);
      await p.close();
    }
    done("Guide returns to the Quant page that was left, or New Home if there was none");

    // 10. Layout, targets and contrast.
    for (const width of [320, 360, 390, 768, 900, 1440]) {
      p = await open("&mode=client", { width });
      for (const size of ["16px", "32px"]) {
        await p.evaluate((n) => document.documentElement.style.setProperty("font-size", n, "important"), size);
        for (const name of ["Today", "Why", "Past"]) {
          await go(p, name);
          await p.evaluate(() => { for (const d of document.querySelectorAll(".gd details")) d.open = true; });
          const [over, small, clash] = await p.evaluate(() => {
            const box = (e) => e.getBoundingClientRect(), W = document.documentElement.clientWidth;
            return [document.documentElement.scrollWidth - W,
              [...document.querySelectorAll(".gd button, .gd a, .gd summary")].filter((e) => box(e).width && (box(e).height < 43.5 || (box(e).width < 43.5 && e.dataset.gd !== "month"))).map((e) => e.outerHTML.slice(0, 90)),
              [...document.querySelectorAll(".gd-meter span, .gd-ring strong, .gd-ring em")].filter((e) => box(e).left < 0 || box(e).right > W + 1).map((e) => e.innerText)];
          });
          assert(over <= 0, [width, size, name, "overflow", over].join(" "));
          assert.deepEqual([small, clash], [[], []], [width, size, name].join(" "));
        }
        await go(p, "Today");
        await p.click("#guideAmount");
        assert(await p.evaluate(() => { const b = document.getElementById("dialogBody"); return b.scrollWidth <= b.clientWidth; }), width + " " + size + " pad");
        await p.keyboard.press("Escape");
      }
      await p.close();
    }
    p = await open("&mode=client");
    for (const theme of themes) for (const name of ["Today", "Why", "Past"]) {
      await go(p, name);
      const low = await p.evaluate((theme) => {
        for (const d of document.querySelectorAll(".gd details")) d.open = true;
        document.documentElement.dataset.theme = theme;
        const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const over = (color, base) => { ctx.fillStyle = "rgb(" + base + ")"; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3); };
        const lum = (c) => c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
        const bad = [];
        for (const el of document.querySelectorAll(".gd *")) {
          if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.data.trim()) || !el.getClientRects().length) continue;
          const chain = []; for (let n = el; n; n = n.parentElement) chain.unshift(getComputedStyle(n).backgroundColor);
          const bg = chain.reduce((b, c) => over(c, b), [255, 255, 255]), fg = over(getComputedStyle(el).color, bg);
          const [a, b] = [lum(bg), lum(fg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
          if (ratio < 4.5) bad.push(el.className + " " + el.textContent.slice(0, 24) + " " + ratio.toFixed(2));
        }
        return bad;
      }, theme);
      assert.deepEqual(low, [], theme + " " + name);
    }
    await p.close();
    done("no overflow or small targets, 320 to 1440 px and doubled text, contrast at least 4.5 to 1");

    assert(log.every((x) => x.startsWith("GET ")), "read only");
    assert.deepEqual(faults, []);
    done("no writes, external requests or page errors");
    console.log(passed.length + " groups passed");
  } finally {
    await browser.close();
    db.close();
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
