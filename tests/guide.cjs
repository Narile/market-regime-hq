// Run after node build.mjs. Offline, isolated database, no credentials.
// Guide must repeat the governing answer, keep every hold, show no projection
// or Quant tool, and tell the reader exactly how much to move and when.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const kit = require("./fixtures/today-a.json");
const verified = require("./verified-close.cjs")();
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
  async function open(path, { width = 390, height = 844, check = verified, patch, seed, mode = "client" } = {}) {
    const p = await browser.newPage({ viewport: { width, height }, serviceWorkers: "block", reducedMotion: "reduce" });
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(Date.now()));
    if (seed) await p.addInitScript(seed);
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      log.push(route.request().method() + " " + u.pathname);
      if (u.origin !== "https://hq.test" || route.request().method() !== "GET") { faults.push("unexpected request " + u); return route.abort(); }
      if (u.pathname === "/api/eod-cross-check" && check) return route.fulfill({ json: check });
      const res = await get(u.pathname + u.search, mode);
      let body = Buffer.from(await res.arrayBuffer());
      if (u.pathname === "/") body = body.toString().replace("  const view = { panel, why: whyPage, past: pastPage, mount, open: () => {} };",
        "$&\n  window.guide = { bundle: () => now, facts: todayFacts, months, use: (rows) => { ledger = rows; }, show: (t, z, page) => { const b = { ...now, ...z, s: { ...now.s, ...z.s }, today: t }; shell.innerHTML = view[page || 'panel'](b); return b; } };");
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
    assert.equal(await text(p, ".gd h2"), "Stay in Treasury bills");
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
    assert.deepEqual(await p.$$eval(".gd-row .gd-tag", (x) => x.map((e) => e.textContent)), [s.trend, s.credit].map((x) => (x ? "Passes" : "Not yet")));
    await p.click('.gd-row[data-key="confidence"]');
    await p.waitForTimeout(200);
    assert.equal(new URL(p.url()).hash, "#today/why");
    assert.equal(await p.evaluate(() => document.activeElement.id), "guide-confidence");
    assert.deepEqual(await p.$$eval(".gd-meter", (x) => x.map((e) => e.ariaLabel)), [
      "Now $" + s.spy.toFixed(0) + ". Needs $" + s.sma.toFixed(0), "Now " + s.hyg.toFixed(2) + "%. Needs over " + (s.lqd * 0.42).toFixed(2) + "%"]);
    await p.goBack();
    await p.waitForTimeout(150);
    assert.equal(await text(p, ".gd h2"), "Stay in Treasury bills");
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
            text: document.querySelector(".gd").innerText.replace(/\s+/g, " "), rows: document.querySelectorAll(".gd-row, .gd-check").length, alert: !!document.querySelector('.gd [role="alert"] [data-tool="eodStatus"]') });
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
      if (x.hold) { assert(x.alert && !x.rows, x.id); if (x.page === "panel") assert(x.text.includes("Make no changes") && !/Move \$|Nothing to do/.test(x.text), x.id); }
      else assert.equal(x.rows, 2, x.id);
      if (x.page !== "panel") continue;
      if (x.unknown) assert(x.text.includes("There is no confirmed answer to show.") && !/\d%/.test(x.text), x.id);
      else if (!x.pending) assert(x.text.includes(heads[x.active]), x.id);
      if (x.pending) assert(x.text.includes("Move $5,000 into stocks on Monday, Jan 4") && x.text.includes("Do it between 3:45 PM and 3:55 PM Eastern.") && x.text.includes("Until then it stays at 0% stocks."), x.text);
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
    for (const [trend, credit, a, b] of [[0, 0, "Right at its usual level Passes", "Very close, but short Not yet"], [0.0001, 0.001, "Just above its usual level Passes", "Only just strong enough Passes"], [-0.0001, -0.001, "Just below its usual level Not yet", "Very close, but short Not yet"], [3, 80, "Above its usual level Passes", "Strong enough Passes"], [-9, -300, "Below its usual level Not yet", /(Not strong enough|Improving, but still short) Not yet/]]) {
      const z = sample({ trend, credit });
      const [rows, meters] = await p.evaluate((z) => { const { s, f, ctx } = z; s.i = ctx.source.inputs; s.r = ctx.source.daily.results.base_me; ctx.plain = true; const t = guide.facts(s, f, undefined, ctx); guide.show(t, { s, f }); const rows = [...document.querySelectorAll(".gd-row")].map((e) => e.innerText.replace(/\s+/g, " ")); guide.show(t, { s, f }, "why"); return [rows, [...document.querySelectorAll(".gd-meter")].map((e) => { const line = e.querySelector(".need").getBoundingClientRect().left, dot = e.querySelector("em").getBoundingClientRect(); return [e.ariaLabel, Math.sign(Math.round(dot.left + dot.width / 2 - line - 1.5))]; })]; }, z);
      assert(rows[0].toLowerCase().includes(a.toLowerCase()), rows[0]);
      assert(b instanceof RegExp ? b.test(rows[1]) : rows[1].includes(b), rows[1]);
      assert.equal(meters[0][1], Math.sign(trend), trend + " " + meters[0]);
      assert.equal(meters[1][1], Math.sign(credit), credit + " " + meters[1]);
      if (trend) { const [x, y] = meters[0][0].match(/[\d.]+\d/g); assert.notEqual(x, y, meters[0][0]); }
    }
    await p.close();
    done("words, numbers and markers agree around both limits");

    // 8. Unverified and invalid closes, and no Quant requests.
    p = await open("&mode=client", { check: null });
    assert.equal(await p.getAttribute(".gd-status", "data-ok"), "false");
    await p.close();
    p = await open("&mode=client", { check: { state: "verified", day: "2026-12-24" } });
    assert.equal(await p.locator(".gd").count(), 0, "invalid evidence keeps the native hold");
    assert.match(await p.textContent("#reader"), /Prices are still being checked.*Make no changes yet/);
    await p.close();
    assert(!log.some((x) => /projection-history|stress|simulate|chart/.test(x)), "no Quant data is requested");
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
          const [over, small, clash] = await p.evaluate(() => {
            const box = (e) => e.getBoundingClientRect(), W = document.documentElement.clientWidth;
            return [document.documentElement.scrollWidth - W,
              [...document.querySelectorAll(".gd button, .gd a")].filter((e) => box(e).width && (box(e).height < 43.5 || (box(e).width < 43.5 && e.dataset.gd !== "month"))).map((e) => e.outerHTML.slice(0, 90)),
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
