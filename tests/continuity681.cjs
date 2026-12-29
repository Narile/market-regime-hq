// Isolated, read-only fixtures. This is engineering coverage, not a user study.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const host = "https://dashboard.test";
const reports = [];
(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
    headless: true,
  });
  try {
    for (const width of [1280, 390])
      for (const mode of ["quant", "client"]) {
        const p = await browser.newPage({
          offline: true,
          reducedMotion: "reduce",
          serviceWorkers: "block",
          viewport: { width, height: width === 390 ? 844 : 800 },
        });
        p.setDefaultTimeout(4500);
        p.on("pageerror", (e) => {
          console.log("Runtime error", e.stack.slice(0, 290));
          faults.push(e.message);
        });
        await p.clock.setFixedTime(new Date(Date.now()));
        let failure = "cold";
        await p.route("**/*", async (r) => {
          const u = new URL(r.request().url()),
            path = u.pathname;
          if (u.origin !== host || r.request().method() !== "GET")
            return r.abort();
          if (
            (failure === "cold" && path === "/api/regime-snapshot") ||
            (failure === "intel" && path === "/api/intelligence-snapshot") ||
            (["cold", "comparison"].includes(failure) &&
              path === "/api/eod-cross-check")
          )
            return r.fulfill({ status: 503, json: { error: "unavailable" } });
          let response =
            path === "/api/eod-cross-check"
              ? Response.json(require("./verified-close.cjs")())
              : await get(path + u.search, mode);
          if (failure === "invalid" && path === "/api/regime-snapshot") {
            const body = await response.json();
            body.projections.base_me = 150;
            response = Response.json(body);
          }
          await r.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
        });
        const quant = mode === "quant",
          home = host + "/?mode=" + mode;
        const screen = async (name) => {
          assert.equal(
            await p.evaluate(() => document.documentElement.scrollWidth),
            width,
            "horizontal scroll " + name,
          );
          assert.equal(
            (await p.locator("body").innerText()).match(
              /undefined|\bNaN\b|\bInfinity\b|\bCA(?:127|151|222|242|266|542)\b|\b(?:T11|T65|C06|FDRXX)\b/,
            )?.[0],
            undefined,
          );
          assert.equal(await p.locator("#overview h3").count(), 4);
          assert.equal(await p.locator("#research").isVisible(), true);
          if (process.env.HQ_CAPTURE_DIR)
            await p.screenshot({
              path:
                process.env.HQ_CAPTURE_DIR +
                "/v681-" +
                width +
                "-" +
                mode +
                "-" +
                name +
                ".png",
              fullPage: true,
            });
          reports.push([width, mode, name]);
        };
        const restart = async (fault) => {
          failure = fault;
          await p.goto(home, { waitUntil: "networkidle" });
          await p.locator("#workspace").waitFor();
        };
        const refresh = async (fault) => {
          failure = fault;
          await p.locator("#sync").click();
          await p.waitForLoadState("networkidle");
          await p.waitForFunction(
            () => !document.getElementById("sync").disabled,
          );
          await p.waitForTimeout(220);
        };
        await restart("cold");
        await screen("cold");
        assert.match(
          await p.innerText("#continuity"),
          /verification service unavailable/,
        );
        assert.match(
          await p.innerText("#continuity"),
          /Last verified cross-check · unavailable/,
        );
        assert(await p.locator("#macro12").isVisible());
        assert(await p.locator("#intelligence").isVisible());
        for (const id of [
          "growth",
          "triangle",
          "slope",
          "curve",
          "smallcap",
          "breadth",
        ]) {
          await p.click("#" + id);
          await p.locator("#sheet[open]").waitFor();
          await p.keyboard.press("Escape");
        }
        if (quant) {
          await p.click("#macroMatrix");
          await p.locator("#sheet[open]").waitFor();
          await p.keyboard.press("Escape");
        }
        const archive = await p
          .locator('#continuity a[href*="evidence=triangle"]')
          .getAttribute("href");
        await refresh("");
        await screen("resumed");
        assert.match(
          await p.innerText("#eodStatus"),
          /Feeds Healthy|Prices checked/,
        );
        assert.match(await p.innerText('[data-state="projection"]'), /50%/);
        assert.equal(await p.locator("#boardToggle").isVisible(), quant);
        if (quant) {
          await p.focus("#boardToggle");
          await p.keyboard.press("Enter");
          await p.locator(".sb-section").first().waitFor();
          assert.equal(await p.locator(".sb-section").count(), 7);
          assert.equal(await p.locator(".sb-row").count(), 25);
          assert.equal(
            await p.locator('.sb-row:has-text("Governing")').count(),
            2,
          );
          await p.reload({ waitUntil: "networkidle" });
          assert(await p.locator("#fullBoard").isVisible());
          await screen("expanded");
          for (const row of await p.locator(".sb-row").all()) {
            const target = await row.getAttribute("data-open-reading");
            await row.click();
            await p.locator("#sheet[open]").waitFor();
            const title = await p.innerText("#dialogTitle");
            assert(!/unavailable/i.test(title), target + ": " + title);
            await p.keyboard.press("Escape");
          }
          await p.click("#boardToggle");
          await p.click("#sandboxShortcut");
          assert(await p.locator("#caseView").isVisible());
        }
        await refresh("invalid");
        await screen("hold");
        assert.match(
          await p.innerText("[data-state=projection]"),
          /unavailable|withheld/i,
        );
        assert.match(await p.innerText(".ov-amount"), /0%/);
        assert.match(
          await p.innerText("#continuity"),
          /Last verified cross-check · [^u]/,
        );
        assert.equal(await p.isVisible("#projSummary"), false);
        if (quant) {
          assert.match(
            await p.innerText("#diff"),
            /Projection\s+.*Unavailable/,
          );
          assert.doesNotMatch(await p.innerText("#diff"), /50%|Current/);
          assert(!(await p.isVisible("#caseView")));
          assert(await p.isDisabled("#sandboxShortcut"));
          assert(await p.isVisible("#intelEvidence"));
        }
        await refresh("intel");
        await screen("research-gap");
        assert(await p.isVisible("#macro12"));
        assert(await p.isVisible("#marketBackdrop"));
        assert.match(
          await p.innerText("#macroForecasts"),
          /lack a verified report/,
        );
        assert.match(await p.innerText("#overview"), /50%/);
        if (quant) {
          await p.click("#researchLinks [data-open-reading=macroMatrix]");
          assert.match(await p.innerText("#sheet"), /unavailable/);
          await p.keyboard.press("Escape");
        }
        await refresh("comparison");
        await screen("provider-gap");
        assert.match(await p.innerText("#continuity"), /Vendor status unknown/);
        assert.doesNotMatch(
          await p.innerText("#eodStatus"),
          /Feeds Healthy|Prices checked/,
        );
        await p.goto(host + archive, { waitUntil: "networkidle" });
        await p.locator("#sheet[open]").waitFor();
        assert.match(
          await p.innerText("#sheet"),
          /correlation|together|diversif|move|protect/i,
        );
        await p.keyboard.press("Escape");
        for (const date of [
          "2026-09-09",
          "2020-03-23",
          "2026-11-30",
          "2026-12-01",
          "2026-12-24",
          "2025-12-02",
        ]) {
          await p.goto(host + "/history?mode=" + mode + "&date=" + date, {
            waitUntil: "networkidle",
          });
          await screen(date);
          if (date === "2026-09-09") {
            assert.match(
              await p.innerText(".ov-developments"),
              /\+0\.08% → −1\.44%/,
            );
            assert.match(
              await p.innerText("[data-key=breadth] summary"),
              /Reversal/,
            );
            assert.equal(
              await p.locator(".ov-developments > .ov-risk").count(),
              3,
            );
            await p.click(".ov-more summary");
            assert(await p.isVisible(".ov-more .ov-risk"));
          }
        }
        console.log("OK", width, mode, reports.length);
        await p.close();
      }
    assert.deepEqual(faults, []);
    console.log(
      "No external requests or runtime errors.",
      reports.length,
      "states. No human timing measured.",
    );
  } finally {
    await browser.close();
    db.close();
  }
})().catch((e) => {
  console.error(e.stack.slice(0, 1100));
  process.exitCode = 1;
});
