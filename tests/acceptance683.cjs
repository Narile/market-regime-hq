// Offline, intercepted requests to the packaged Worker. No production HTTP.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const origin = "https://hq.example.org",
  { chromium } = require("playwright");
const before = process.argv[2],
  target = before || process.cwd(),
  output = ".tmp/proof683";
const results = [],
  errors = [];
async function check() {
  fs.mkdirSync(output, { recursive: true });
  const { get, db } = await require(target + "/tests/ui-fixture.cjs")();
  const browser = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
  });
  const day = "2026-12-24";
  if (!before)
    db.prepare(
      "INSERT INTO correction_delivery(market_date,claimed_at) VALUES(?,?)",
    ).run(day, "2026-12-25T01:15:00.000Z");
  try {
    for (const width of [1280, 390])
      for (const mode of ["quant", "client"]) {
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 850 },
          offline: true,
          hasTouch: width === 390,
          isMobile: width === 390,
          serviceWorkers: "block",
          reducedMotion: "reduce",
        });
        const prefix =
          (before ? "live" : "candidate") + "-" + width + "-" + mode;
        page.setDefaultTimeout(7000);
        await page.clock.setFixedTime(new Date(Date.now()));
        page.on("pageerror", (error) => errors.push(error.message));
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url()),
            z = url.pathname;
          if (url.origin !== origin || route.request().method() !== "GET")
            return route.abort();
          let response = await get(z + url.search, mode);
          if (z === "/api/eod-cross-check" && !before) {
            const r = await (await get("/api/receipts", mode)).json();
            response = Response.json({
              ...require("./verified-close.cjs")(),
              correction_notice: r.corrections[0].notice,
            });
          }
          await route.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
        });
        const save = async (node, id) => {
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
          );
          results.push([prefix, id, (await node.innerText()).slice(0, 1100)]);
          await node.screenshot({
            path: output + "/" + prefix + "-" + id + ".png",
          });
        };
        for (const date of [
          "2021-12-16",
          "2021-12-22",
          "2026-07-01",
          "2026-08-24",
          "2026-09-04",
          "2026-09-09",
        ]) {
          await page.goto(origin + "/history?mode=" + mode + "&date=" + date);
          if(!before)await page.evaluate(()=>location.hash="signals/domains");
          await page.waitForSelector(before?"#overview .ov-amount":".ov-domain");
          const liquidity = page.locator(
            '.ov-domain[data-key="liquidity"] summary',
          );
          const changes = page.locator(".ov-developments");
          if (date === "2026-08-24") {
            await save(liquidity, date + "-week");
            if (!before) {
              assert.match(await liquidity.innerText(), /No newer reading since 2026-08-21/i);
              assert.doesNotMatch(await liquidity.innerText(), /stable vs. last week/i);
            }
            continue;
          }
          if (date === "2026-07-01") {
            const rates=page.locator('.ov-domain[data-key="rates"] summary');
            await save(rates, date + "-rates");
            if (!before) assert.match(await rates.innerText(),/Core rate tests clear.*Real-yield pressure increased/is);
            continue;
          }
          if (date === "2026-09-09") {
            if (mode === "quant") {
              if(before)await page.click("#boardToggle");else await page.evaluate(()=>location.hash="signals/board/detail");
              const row = page.locator('.sb-row[data-metric="premium"]');
              await save(row, date);
              assert.match(
                await row.innerText(),
                before ? /35\.0 bps/ : /34\.99 bps/,
              );
            }
            continue;
          }
          await save(liquidity, date + "-group");
          if (date === "2026-09-04") {
            if (!before) {
              assert.match(
                await liquidity.innerText(),
                /stress cleared.*stable vs. last week/is,
              );
              assert.match(await changes.textContent(), /stress cleared/i);
            }
          } else {
            if(!before)await page.evaluate(()=>location.hash="signals/developments");
            await save(changes, date + "-changes");
            if (!before) {
              assert.match(await liquidity.innerText(), /Mixed/);
              assert.equal(
                (await changes.textContent()).match(/Bitcoin/g)?.length,
                1,
              );
              const item = changes
                .locator(".ov-risk")
                .filter({ hasText: "Dollar and gold stress began" });
              assert.equal(await item.count(), 1);
              if (!(await item.isVisible()))
                await changes.locator(".ov-more summary").click();
              await item.click();
              await page.waitForSelector("dialog[open]");
              assert.match(await page.innerText("dialog[open]"), /gold/i);
              await page.keyboard.press("Escape");
            }
          }
        }
        if (!before && mode === "quant") {
          await page.goto(origin + "/?mode=quant", {
            waitUntil: "networkidle",
          });
          await page.click('[data-page="more"]');await page.click('[data-tool="committee"]');
          const report = page.locator(".committee-sheet pre");
          assert.match(
            await report.innerText(),
            /Unresolved correction.*No durable result.*Open \d+ min/,
          );
          await save(report, "committee");
          await page.keyboard.press("Escape");
          await page.click('[data-tool="alerts"]');
          await page.waitForSelector("#alertWatch");
          const message = page
            .locator("#dialogBody .detail")
            .filter({ hasText: "Unresolved correction" })
            .first();
          await save(message, "alert");
          await page.goto(origin + "/files/");
          const log = page
            .getByText(/Unresolved correction.*No durable result/)
            .first();
          await save(log, "audit");
        }
        console.log(prefix, results.length);
        await page.close();
      }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    db.close();
    fs.writeFileSync(
      output + "/" + (before ? "live" : "candidate") + ".json",
      JSON.stringify({ results, errors }, null, 2),
    );
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
