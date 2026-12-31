// Run after node build.mjs. Offline, isolated database, no credentials.
// The opt-in Home layout must agree with the engine, the archive and the
// existing Sandbox, keep every hold, and leave the default page unchanged.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const kit = require("./fixtures/today-a.json");
const verified = require("./verified-close.cjs")();
const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
const num = (v) => (v == null ? null : +v.replace("−", "-"));
const value = (text) => +text.replace("−", "-").replace(/[^\d.+-]/g, "");
const passed = [];
const done = (name) => { passed.push(name); console.log("ok", name); };

// The same synthetic decisions as the Option A acceptance test.
async function samples() {
  const { sample } = await import("./today694.mjs");
  return Object.fromEntries(Object.entries(kit).map(([id, d]) => {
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
}

(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  const log = [];
  async function open(path, { mode = "quant", width = 390, height = 844, check = verified, patch, seed } = {}) {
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
      if (u.pathname === "/") body = body.toString().replace("  function mount(root, b) {", "  function mount(root, b) { window.homeBundle = b; window.homeShow = (t, z) => { root.innerHTML = panel({ ...b, ...z, s: { ...b.s, ...z.s }, today: t }); }; window.homeFacts = todayFacts; window.homeNumber = number;");
      if (patch) body = patch(u, body) ?? body;
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    });
    await p.goto("https://hq.test/?mode=" + mode + "&theme=daylight" + path);
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(150);
    return p;
  }
  const go = async (p, name) => { await p.click('#destinations a:has-text("' + name + '")'); await p.waitForTimeout(80); };
  try {
    // 1. Both root and explicit Home use the designer navigation.
    let p = await open("");
    assert.equal(await p.locator(".crossing-today").count(),0);
    assert.equal(await p.locator('.hm[data-view="home"]').count(),1);
    assert.deepEqual(await p.locator("#destinations a").allTextContents(), ["Home", "Factors", "What if", "History", "More"]);
    await p.close();
    done("New Home is the default");
    p=await open("&today=a");
    assert(await p.locator(".crossing-today").count());
    assert.equal(await p.locator(".hm").count(),0);
    assert.deepEqual(await p.locator("#destinations a").allTextContents(), ["Today","Signals","History","Research","More"]);
    await p.close();

    // 2. The plain view opens Guide on a Home link, never the Quant layout.
    p = await open("&today=home", { mode: "client" });
    assert(await p.locator('.gd[data-view="today"]').count());
    assert.equal(await p.locator(".hm").count(), 0);
    assert.deepEqual(await p.locator("#destinations a").allTextContents(), ["Today", "Why", "Past"]);
    await p.close();
    done("a Home link in the plain view opens Guide");

    // 3. Home agrees with the engine and archive.
    p = await open("&today=home");
    const s = await p.evaluate(() => ({ t: homeBundle.s.r.trend_diff, c: homeBundle.s.r.credit_bps, share: homeBundle.s.share }));
    assert.equal(await p.textContent(".hm-hero strong"), s.share + "%");
    // The open test shows today's number once, in its row. A past day shows under it.
    const live = () => p.textContent('.hm-test[aria-expanded="true"] > span'), past = () => p.locator(".hm-read strong");
    const onChart = async () => (await past().count()) ? past().textContent() : live();
    const passing = async () => p.getAttribute((await past().count()) ? ".hm-read b[data-pass]" : '.hm-test[aria-expanded="true"] small[data-pass]', "data-pass");
    assert(Math.abs(value(await live()) - s.c) < 0.006);
    assert.equal(await p.locator(".hm-chart").count(), 1);
    assert.equal(await p.locator('.hm-test[aria-expanded="true"] + .hm-chart').count(), 1, "the chart sits under the open test");
    const archive = async (key) => (await (await get("/api/chart/" + key + "?sessions=22", "quant")).json()).recent;
    const [trend, credit] = [await archive("CORE_TREND"), await archive("CORE_CREDIT")];
    const chart = p.locator("#homeChart");
    for (const [test, rows, scale] of [["c", credit, 100], ["t", trend, 1]]) {
      await p.click('[data-hm="test"][data-key="' + test + '"]');
      await chart.focus();
      await p.keyboard.press("Home");
      for (const row of rows) {
        assert(Math.abs(value(await onChart()) - row[1] * scale) < 0.006, row[0]);
        const ok = test === "t" ? row[1] >= 0 : row[1] > 0;
        assert.equal(await passing(), String(ok), row[0]);
        await p.keyboard.press("ArrowRight");
      }
      await p.keyboard.press("Tab");
    }
    done("22 archived closes match for both tests, by keyboard");

    // 4. The practice tool equals the existing Sandbox at the same inputs.
    const direct = {};
    for (const [spy, shift] of [[0, 0], [1, 0], [-2, 0], [0, 10], [3.5, -40]]) {
      await go(p, "What if");
      for (const [id, v] of [["homeSpy", spy], ["homeCredit", shift]])
        await p.$eval("#" + id, (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, String(v));
      direct[spy + "/" + shift] = [await p.textContent("#homeShare"), value(await p.textContent("#homeTrend")), value(await p.textContent("#homeCreditTest"))];
    }
    await p.click('.hm-more a[href="#research/sandbox"]');
    await p.locator("#rolloff table").waitFor();
    const sandboxInputs = async () => Promise.all(["spyMove","creditMove"].map(k => p.inputValue("#" + k)));
    assert.deepEqual(await sandboxInputs(), ["3.5", "-40"]);
    assert.equal(await p.textContent(".roll-title strong"), direct["3.5/-40"][0] + " equity");
    await p.click("#resetCase");
    assert.deepEqual(await sandboxInputs(), ["0", "0"]);
    assert.equal(await p.textContent(".roll-title strong"), direct["0/0"][0] + " equity");
    for (const [key, [share, t, c]] of Object.entries(direct)) {
      const [spy, shift] = key.split("/");
      for (const [id, v] of [["spyMove", spy], ["creditMove", shift]])
        await p.$eval("#" + id, (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, v);
      await p.waitForTimeout(120);
      const cells = await p.locator("#rolloff tbody tr").last().locator("td").allTextContents();
      assert.equal(await p.textContent(".roll-title strong"), share + " equity", key);
      assert(Math.abs(value(cells[0]) - t) < 0.006 && Math.abs(value(cells[1]) - c) < 0.006, key + " " + cells);
    }
    done("What if equals the Scenario Sandbox at five inputs");
    await p.close();

    // 5. Evidence returns to its origin. Plans and stars stay in the browser.
    p = await open("&today=home#signals");
    await p.click('[data-hm="factor"][data-key="small"]');
    await p.click('#sheet [data-hm="evidence"]');
    await p.waitForTimeout(150);
    assert(await p.$eval("#sheet", (d) => d.open));
    await p.click("#dismiss");
    await p.waitForTimeout(150);
    assert.equal(new URL(p.url()).hash, "#signals");
    await p.click('[data-hm="star"][data-key="dollar"]');
    await go(p, "Home");
    assert(await p.locator('.hm-watch [data-key="dollar"]').count());
    assert.equal(await p.locator(".hm-watch .hm-row").count(), 5);
    await p.click('[data-hm="plan"]');
    await p.click('[data-hm="choose"][data-key="near"][data-pick="3"]');
    await p.keyboard.press("Escape");
    assert.match(await p.textContent(".hm-plan .hm-main"), /1 of 4/);
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.hq_home_plan)), { "2026-12-31": { near: 3 } });
    await p.close();
    done("evidence returns home, stars and plan persist locally");

    // 5b. Factor sets: switch, create, order, rename, delete, survive bad data.
    p = await open("&today=home");
    const rows = () => p.$$eval(".hm-watch .hm-row", (x) => x.map((e) => e.dataset.key));
    const chips = () => p.locator(".hm-sets button").allTextContents();
    const before = await rows();
    await p.click('[data-hm="set"][data-key="rates"]');
    assert.deepEqual(await rows(), ["yieldRange", "slope", "real", "premium", "bondVol"]);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.key), "rates", "focus stays on the chip");
    await go(p, "Factors"); await go(p, "Home");
    assert.equal((await rows())[0], "yieldRange", "the chosen set is remembered");
    await p.click("#homeEditSet");
    assert.match(await p.textContent(".hm-note"), /Real yields and term premium/);
    await p.keyboard.press("Escape");
    assert.equal(await p.evaluate(() => document.activeElement.id), "homeEditSet");
    await p.click("#homeNewSet");
    await p.fill("#homeSetName", '<b>Q1 & "tilt"');
    for (const k of ["gold", "btc", "rv"]) await p.click('#homeSet [data-hm="add"][data-key="' + k + '"]');
    assert.equal(await p.evaluate(() => document.activeElement.dataset.hm), "drop");
    await p.click('[data-hm="lift"][data-key="btc"]');
    await p.click('[data-hm="drop"][data-key="rv"]');
    await p.keyboard.press("Escape");
    assert.deepEqual(await rows(), ["btc", "gold"]);
    assert.equal((await chips()).at(-1), '<b>Q1 & "tilt"');
    assert.equal(await p.locator(".hm-sets b").count(), 0, "names are text");
    assert.equal(await p.evaluate(() => document.activeElement.id), "homeNewSet");
    await p.click("#homeEditSet");
    await p.click('[data-hm="delete-set"]');
    assert.equal((await chips()).length, 7, "one tap does not delete");
    await p.click('[data-hm="delete-set"]');
    assert.equal((await chips()).length, 6);
    assert.deepEqual(await rows(), before);
    await p.click("#homeEditSet");
    assert.equal(await p.locator('[data-hm="delete-set"], #homeSetName').count(), 0, "Favorites is permanent");
    await p.close();
    for (const bad of ["{", "[]", '"x"', '{"list":[null,{"id":1}],"active":"x"}', '{"list":[{"id":"a","name":"A","keys":["nope","gold","gold"]}],"active":"a"}']) {
      p = await open("&today=home", { seed: "try { localStorage.hq_home_sets = " + JSON.stringify(bad) + "; } catch {}" });
      assert((await chips()).includes("Favorites"), bad);
      if (bad.includes("nope")) assert.deepEqual(await rows(), ["gold"]);
      await p.close();
    }
    done("factor sets switch, edit, reorder, delete and recover");

    // 6. After the close the plan cannot be edited.
    p = await open("&today=home", { seed: () => { localStorage.hq_home_plan = JSON.stringify({ "2026-12-31": { one: 1 } }); },
      patch: (u, body) => u.pathname === "/" ? body.replace("const at = Date.parse(bundle?.serverTime) || Date.now();", 'const at = Date.parse("2026-12-31T21:00:00Z");') : null });
    await p.click('[data-hm="plan"]');
    assert.equal(await p.locator(".hm-choice:disabled").count(), 4);
    await p.$eval('[data-hm="choose"][data-key="one"][data-pick="2"]', (el) => { el.closest("fieldset").disabled = false; el.click(); });
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.hq_home_plan)), { "2026-12-31": { one: 1 } });
    await p.close();
    done("plan locks at the month-end close");

    // 7. Unverified and invalid closes.
    p = await open("&today=home", { check: null });
    assert.equal(await p.getAttribute(".hm-status", "data-ok"), "false");
    assert.equal(await p.locator(".hm-path").count(), 0, "no path before verification");
    await go(p, "What if");
    assert.equal(await p.locator("#homeSpy").count(), 0, "practice tool locked");
    await p.close();
    p = await open("&today=home", { check: { state: "verified", day: "2026-12-24" } });
    assert.equal(await p.locator('.hm:not([data-view="unavailable"])').count(), 0, "invalid evidence shows no reading");
    assert.match(await p.textContent("#reader"), /aren’t confirmed right now.*Model targetNot confirmed/);
    await p.close();
    done("unverified and invalid closes stay guarded");

    // 8. Chart failure must not take down the reading.
    p = await open("&today=home", { patch: (u) => (u.pathname.startsWith("/api/chart/") ? "{}" : null) });
    assert.match(await p.textContent("#homeChart"), /unavailable/);
    assert.equal(await p.textContent(".hm-hero strong"), "0%");
    await p.close();
    done("chart failure is isolated");

    // 9. Every accepted decision state, theme, width and doubled text.
    const input = await samples();
    p = await open("&today=home");
    const seen = await p.evaluate(({ input, kit, themes }) => {
      const out = [];
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        for (const [id, z] of Object.entries(input)) {
          const { s, f, ctx } = z, d = kit[id];
          s.i = ctx.source.inputs; s.r = ctx.source.daily.results.base_me; ctx.plain = false;
          const t = homeFacts(s, f, undefined, ctx);
          homeShow(t, { s, f });
          const text = document.querySelector("#reader").innerText;
          out.push({ id, theme, invalid: t.invalid, blocked: t.blocked, hold: !!d.hold, unknown: !!d.unknown, active: d.active || 0,
            hero: document.querySelector(".hm-hero").innerText, chart: !!document.querySelector("#homeChart"), alert: !!document.querySelector('.hm-stop[role="alert"] [data-tool="eodStatus"]'), text });
        }
      }
      return out;
    }, { input, kit, themes });
    for (const x of seen) {
      const name = x.id + " " + x.theme;
      assert(!x.invalid, name);
      assert.equal(x.blocked, x.hold, name);
      if (x.hold) assert(x.alert && !x.chart && /Last verified/.test(x.hero), name);
      if (x.unknown) assert(x.hero.includes("Unknown") && !/\d%/.test(x.hero), name);
      else assert(x.hero.includes(x.active + "%"), name);
      if (x.id === "pending") assert(x.hero.includes("50% confirmed for Jan 4 close") && x.hero.includes("0%"), name);
      assert(!/\b(buy|sell)\b|undefined|NaN|null/i.test(x.text), name + " copy");
    }
    done(seen.length + " state and theme combinations");
    assert.deepEqual(await p.evaluate(() => [homeNumber(-0.004), homeNumber(0.00004), homeNumber(0), homeNumber(null), homeNumber(-23.82)]), ["−0.004", "+0.00004", "0.00", "No data", "−23.82"]);
    done("rounding never reaches the line");
    await p.close();

    for (const width of [320, 360, 390, 768, 900, 1440]) {
      p = await open("&today=home", { width });
      for (const size of ["16px", "32px"]) {
        await p.evaluate((n) => document.documentElement.style.setProperty("font-size", n, "important"), size);
        for (const name of ["Home", "Factors", "What if", "History"]) {
          await go(p, name);
          const [over, small] = await p.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth,
            Array.from(document.querySelectorAll(".hm button, .hm a, .hm input")).filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map((e) => e.outerHTML.slice(0, 90))]);
          assert(over <= 0, [width, size, name, "overflow", over].join(" "));
          assert.deepEqual(small, [], [width, size, name].join(" "));
        }
        await go(p, "Home");
        await p.click('[data-hm="set"][data-key="volatility"]');
        await p.click("#homeEditSet");
        assert.deepEqual(await p.evaluate(() => { const b = document.getElementById("dialogBody"); return [b.scrollWidth - b.clientWidth, Array.from(b.querySelectorAll("button, input")).filter((e) => e.getBoundingClientRect().height < 43.5).length]; }), [0, 0], width + " " + size + " editor");
        await p.keyboard.press("Escape");
      }
      await p.close();
    }
    done("no overflow or small targets, 320 to 1440 px and doubled text");

    // 10. Text contrast in each theme.
    p = await open("&today=home");
    for (const theme of themes) {
      const low = await p.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const over = (color, base) => { ctx.fillStyle = "rgb(" + base + ")"; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3); };
        const lum = (c) => c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
        const bad = [];
        for (const el of document.querySelectorAll(".hm *")) {
          if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.data.trim()) || !el.getClientRects().length || el.closest("svg")) continue;
          const chain = []; for (let n = el; n; n = n.parentElement) chain.unshift(getComputedStyle(n).backgroundColor);
          const bg = chain.reduce((b, c) => over(c, b), [255, 255, 255]), fg = over(getComputedStyle(el).color, bg);
          const [a, b] = [lum(bg), lum(fg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
          if (ratio < 4.5) bad.push(el.className + " " + el.textContent.slice(0, 24) + " " + ratio.toFixed(2));
        }
        return bad;
      }, theme);
      assert.deepEqual(low, [], theme);
    }
    await p.close();
    done("text contrast is at least 4.5 to 1 in all four themes");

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
