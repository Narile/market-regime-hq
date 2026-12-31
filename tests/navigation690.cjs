// End-to-end routes on the actual release bundle. Network disabled.
// Pass an optional prior checkout for same-close component comparisons.
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  { chromium } = require("playwright");
const origin = "https://dashboard.test",
  out = ".tmp/navigation";
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
  });
  const log = [];
  try {
    for (const [dir, name] of [
      [process.argv[2], "before"],
      [process.cwd(), "after"],
    ]) {
      if (!dir) continue;
      const { get, faults, db } = await require(
        dir + "/tests/ui-fixture.cjs",
      )();
      try {
        const now = name === "after";
        for (const width of [390, 1440])
          for (const role of ["quant", "client"]) {
            const desk = role === "quant",
              height = width === 390 ? 844 : 900,
              tag = name + "-" + width + "-" + role;
            const p = await browser.newPage({
              viewport: { width, height },
              offline: true,
              hasTouch: width === 390,
              serviceWorkers: "block",
              reducedMotion: "reduce",
            });
            p.setDefaultTimeout(25000);
            await p.clock.setFixedTime(new Date(Date.now()));
            p.on("pageerror", (e) => faults.push(e.message));
            p.on("console", (e) => {
              if (["error", "assert"].includes(e.type())) faults.push(e.text());
            });
            const requests = [];
            await p.route("**/*", async (r) => {
              let u = new URL(r.request().url());
              if (u.origin !== origin || r.request().method() !== "GET") {
                faults.push(u.pathname);
                return r.abort();
              }
              requests.push(u.pathname);
              const res = await get(u.pathname + u.search, role);
              await r.fulfill({
                status: res.status,
                headers: Object.fromEntries(res.headers),
                body: Buffer.from(await res.arrayBuffer()),
              });
            });
            const loc = (s) => p.locator(s),
              click = (s) => loc(s).first().click();
            const wait = async () => {
              await loc("#intelligence .intel-badge").waitFor({
                state: "attached",
              });
              await p.evaluate(() => document.fonts.ready);
              await p.waitForLoadState("networkidle");
            };
            const visit = async (path) => {
              await p.goto(origin + path);
              await wait();
            };
            const shot = async (label) =>
              p.screenshot({ path: out + "/" + tag + "-" + label + ".png" });
            const tab = async (id) => {
              await click("[data-page=" + id + "]");
              const primary = id === "history" ? (desk ? "calendar" : "past") : id;
              await loc("[aria-current][data-page=" + primary + "]").waitFor();
            };
            const hash = async (h) => {
              await p.evaluate((x) => (location.hash = x), h);
              await p.waitForFunction((x) => location.hash === "#" + x, h);
              await p.evaluate(
                () =>
                  new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                  ),
              );
            };
            const close = async () => {
              await p.keyboard.press("Escape");
              await loc("#sheet").waitFor({ state: "hidden" });
              await p.waitForFunction(
                () => !location.hash.includes("/reading/"),
              );
            };
            const rec = { tag };
            log.push(rec);
            console.log("Checking", tag);
            await visit("/?mode=" + role + "&today=brief");
            await loc("#brief-position").waitFor();
            await shot("home");
            rec.height = await p.evaluate(
              () => document.documentElement.scrollHeight,
            );
            rec.actions = await p.evaluate(
              () =>
                [...document.querySelectorAll("a,button,summary")].filter(
                  (e) => e.offsetHeight,
                ).length,
            );
            rec.signalBottom = await p.evaluate(() =>
              Math.round(
                document
                  .querySelectorAll("#reader .nav-driver")[1]
                  ?.getBoundingClientRect().bottom ||
                  document.querySelector("#credit").getBoundingClientRect()
                    .bottom,
              ),
            );
            rec.numbers = await p.evaluate(() =>
              [
                "sifValue",
                "cashLabel",
                "projectedPct",
                "projectedCash",
                "sifNext",
                "trend",
                "credit",
                "calendar",
                "audit",
                "growth",
                "move",
                "gate",
                "breadth",
                "triangle",
                "curve",
                "slope",
                "smallcap",
                "macro10",
                "macro11",
                "macro12",
                "macro13",
                "backdropState",
              ].map((id) => [id, document.getElementById(id)?.textContent]),
            );
            if (desk) {
              if (now) {
                await click("#brief-context");
                await click('#reader a[href="#signals/board"]');
                await click('#reader a[href="#signals/board/detail"]');
              } else await click("#boardToggle");
              await loc(".sb-row").first().waitFor();
              rec.rows = await loc(".sb-row").evaluateAll((a) =>
                a.map((e) => [e.dataset.metric, e.textContent]),
              );
              assert.equal(rec.rows.length, 25);
              rec.fullHeight = await p.evaluate(
                () => document.documentElement.scrollHeight,
              );
            }
            if (now && process.argv[2]) {
              const reference = log.find(
                (r) => r.tag === tag.replace("after", "before"),
              );
              assert.deepEqual(rec.numbers, reference.numbers);
              assert.deepEqual(rec.rows, reference.rows);
            }
            if (!now) {
              await p.close();
              continue;
            }
            if (desk) {
              for (const [key] of rec.rows) {
                await click('.sb-row[data-metric="' + key + '"]');
                await loc("#sheet[open] .sb-observation").waitFor();
                assert(p.url().endsWith("/reading/" + key));
                await close();
              }
              console.log(tag, "25 reading links passed");
              await loc("#navFilter").selectOption("rates");
              assert.equal(await loc(".sb-row:visible").count(), 7);
              const key = '.sb-row[data-metric="commodities"]';
              await loc(key).scrollIntoViewIfNeeded();
              await loc(key).focus();
              const y = await p.evaluate(() => scrollY);
              await p.keyboard.press("Enter");
              await loc("#sheet[open]").waitFor();
              const deep = p.url();
              await p.goBack();
              await loc("#sheet").waitFor({ state: "hidden" });
              const focus = () =>
                p.waitForFunction(
                  () => document.activeElement.dataset.metric === "commodities",
                );
              await focus();
              assert(
                Math.abs((await p.evaluate(() => scrollY)) - y) < 3,
                "scroll restored",
              );
              await tab("more");
              await tab("research");
              await tab("signals");
              await focus();
              assert.equal(await loc("#navFilter").inputValue(), "rates");
              await p.reload();
              await wait();
              assert.equal(await loc("#navFilter").inputValue(), "rates");
              await p.goto(deep);
              await wait();
              await loc("#sheet[open] .sb-observation").waitFor();
              assert.match(await p.innerText("#sheet"), /Broad commodities/);
              await close();
              await tab("signals");
              await tab("signals");
              rec.deepLinks =
                "25 live, filter, Back, two tabs, focus, reload, direct link";
            }
            await tab("today");
            const calls = requests.length;
            await tab("signals");
            if (!(await loc(".nav-group").count())) await tab("signals");
            await shot("signals");
            assert.equal(await loc(".nav-group").count(), 7);
            const groups = await loc(".nav-group").evaluateAll((a) =>
              a.map((e) => e.hash),
            );
            for (const g of groups) {
              await click('#reader [href="' + g + '"]');
              assert((await loc(".nav-table a").count()) > 0, g);
              if (g.endsWith("hedge")) await shot("correlations");
              await click(".nav-back");
            }
            assert.equal(
              requests.length,
              calls,
              "changing main views and groups never refetches",
            );
            for (const [route, sel] of Object.entries({
              domains: "#domainList",
              attention: "#intelligence",
              developments: ".ov-developments",
              backdrop: "#marketBackdrop",
              context: "#radar",
              macro: "#macro10",
              drivers: "#trend",
            })) {
              await click('#reader a[href="#signals/' + route + '"]');
              await loc(sel).waitFor();
              await click(".nav-back");
            }
            await tab("today");
            await click("#brief-position");
            await loc("#hero").waitFor();
            await click("#hero");
            await loc("#sheet[open]").waitFor();
            await close();
            await tab("today");
            await click("#brief-trust");
            await click("#brief-prices");
            await loc("#sheet[open]").waitFor();
            await close();
            if (desk) {
              await tab("research");
              await shot("research");
              for (const id of ["macroMatrix", "intelEvidence"]) {
                await click('[data-tool="' + id + '"]');
                await loc("#sheet[open]").waitFor();
                await close();
              }
              await click('#reader [href="#research/sandbox"]');
              assert(await loc("#caseTab").isDisabled());
              await click(".nav-back");
              await click('[href="#research/comparison"]');
              await loc(".nav-position").waitFor();
              assert.match(
                await p.innerText(".nav-position"),
                /Comparison only/i,
              );
              await tab("today");
              await p.waitForFunction(
                () =>
                  document
                    .querySelector("#btnBase")
                    .getAttribute("aria-pressed") === "true",
              );
              await tab("research");
              await tab("research");
              await click('[href="#research/simulator"]');
              await click("#presets button");
              await loc("#simFrame").waitFor();
              await tab("today");
              await loc("#brief-position").waitFor();
              assert(await loc("#simFrame").isHidden());
            }
            await tab("more");
            await shot("more");
            await click('[href="#more/appearance"]');
            await click('[data-tool="theme-daylight"]');
            assert.equal(
              await loc("html").getAttribute("data-theme"),
              "daylight",
            );
            await click('[data-tool="theme-original"]');
            await click(".nav-back");
            if (desk)
              for (const id of ["alerts", "settings", "committee"]) {
                await click('[data-tool="' + id + '"]');
                await loc("dialog[open]").waitFor();
                await p.keyboard.press("Escape");
                await loc("dialog[open]").waitFor({ state: "hidden" });
              }
            await click('[data-tool="brief"]');
            await loc("#printPage").waitFor();
            await p.emulateMedia({ media: "print" });
            assert(await loc("#destinations").isHidden());
            assert(await loc("#reader").isHidden());
            assert((await p.pdf()).length > 5000);
            await p.emulateMedia({ media: "screen" });
            await click("#brief");
            await tab("history");
            await wait();
            await click("#browseDate");
            await loc("#asOfDate").fill("2026-09-09");
            await click("#browseDate");
            await p.waitForFunction(() =>
              document.title.includes("2026-09-09"),
            );
            await click('#reader [href="#history/compare"]');
            await loc(".nav-table").waitFor();
            await click(".nav-back");
            await click('#reader [href="#signals"]');
            assert.equal(await loc(".nav-group").count(), 7);
            if (desk) {
              await hash("signals/board/detail");
              for (const [key] of rec.rows) {
                await click('.sb-row[data-metric="' + key + '"]');
                await loc("#sheet[open] .sb-observation").waitFor();
                assert.match(await p.innerText("#sheet"), /2026-09-09/);
                await close();
              }
              rec.replay = 25;
            }
            await tab("today");
            await wait();
            assert(!p.url().includes("date="));
            await loc(desk ? "#home-target" : "#reader .gd").waitFor();
            assert.match(await p.innerText("#closeSummary"), /Dec 24/);
            // The modern History tab opens the calendar. Time Machine is a
            // dedicated document and keeps its last selected close.
            await visit("/?mode=" + role + "&today=brief#today");
            await tab("history");
            await wait();
            assert.match(p.url(), /date=2026-09-09/);
            await p.close();
            assert.deepEqual(faults, []);
            rec.pass = true;
            console.log("PASS", tag);
          }
      } finally {
        db.close();
      }
    }
  } finally {
    fs.writeFileSync(out + "/comparison.json", JSON.stringify(log));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
