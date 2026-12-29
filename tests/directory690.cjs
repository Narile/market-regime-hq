// Resolve the release directory from the packaged HTML and test the URLs it publishes.
const assert = require("node:assert/strict"),
  { chromium } = require("playwright"),
  fs = require("node:fs");
const host = "https://audit.example.org";
(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
  });
  const result = [];
  try {
    const p = await browser.newPage({
      offline: true,
      hasTouch: true,
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
    });
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => faults.push(e.message));
    await p.clock.setFixedTime(new Date(Date.now()));
    await p.route("**/*", async (r) => {
      const u = new URL(r.request().url());
      assert.equal(u.origin, host);
      assert.equal(r.request().method(), "GET");
      const response = await get(
        u.pathname + u.search,
        u.searchParams.get("mode") || "quant",
      );
      await r.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    await p.goto(host + "/files/?mode=quant#navigation");
    await p.waitForSelector("#navigation");
    await p.screenshot({ path: ".tmp/navigation/directory.png" });
    const links = await p
      .locator("#navigation dd a")
      .evaluateAll((nodes) => nodes.map((n) => [n.href, n.textContent]));
    assert.equal(links.length, 50);
    for (const [url, name] of links) {
      const u = new URL(url);
      await p.goto(url);
      if (u.pathname === "/stress-test") await p.waitForSelector("#results");
      else if (u.pathname === "/files/") await p.waitForSelector("#runAudit");
      else if (u.hash.startsWith("#signals/reading/")) {
        await p.waitForSelector("#sheet[open] .sb-observation");
        const reading = await p.innerText(".sb-observation strong");
        assert(
          !!reading && reading.includes(name.split(" → ").at(-1)),
          name + " / " + reading,
        );
        await p.keyboard.press("Escape");
        await p.waitForFunction(() => !location.hash.includes("reading/"));
      } else {
        await p.waitForSelector("#reader h2");
        if (u.hash === "#research/comparison")
          await p.waitForSelector(".nav-position");
      }
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        name,
      );
      result.push([u.pathname + u.hash, name]);
    }
    console.log("Verified", result.length, "directory entries");
    for (const [hash, sel] of Object.entries({
      levelNav: ".nav-position",
      overview: ".nav-position",
      domainList: ".nav-group",
      researchLinks: "[data-tool=macroMatrix]",
      radar: "#radar",
      "context-title": "#radar",
      "core-title": "#trend",
      hero: "#hero",
      continuity: "#sheet[open]",
      simToggle: "#presets button",
      macroMatrix: "#sheet[open]",
      intelEvidence: "#sheet[open]",
      domains: ".nav-group",
      research: "[data-tool=macroMatrix]",
      fullBoard: ".nav-mini",
      workbench: "#workbench",
      macroForecasts: "#macro10",
      intelligence: "#intelligence",
      marketBackdrop: "#marketBackdrop",
      contextMap: "#radar",
      positionRecord: "#hero",
      sim: "#workbench",
      audit: "#sheet[open]",
      macro13: "#sheet[open]",
    })) {
      await p.goto(host + "/?mode=quant#" + hash);
      await p.waitForSelector(sel);
      result.push([hash, sel]);
      if (await p.locator("dialog[open]").count()) {
        await p.keyboard.press("Escape");
        await p.waitForSelector("dialog[open]", { state: "hidden" });
      }
    }
    await p.goto(
      host + "/?mode=quant&model=low-turnover#signals/reading/count",
    );
    await p.waitForSelector("#sheet[open] .sb-observation");
    assert.match(await p.innerText(".sb-observation"), /126/);
    await p.keyboard.press("Escape");
    await p.click("[data-page=today]");
    await p.waitForSelector(".nav-position");
    assert(
      (await p.locator("#btnBase").getAttribute("aria-pressed")) === "true",
    );
    await p.goto(host + "/history?mode=quant&date=2026-09-09&evidence=macro12");
    await p.waitForSelector("#sheet[open]");
    assert.match(await p.innerText("#sheet"), /2026-09-09|Sep 9/);
    await p.keyboard.press("Escape");
    await p.click("#browseDate");
    await p.click("#prevDay");
    await p.waitForFunction(() => location.search.includes("2026-09-08"));
    await p.goBack();
    await p.waitForFunction(() => document.title.includes("2026-09-09"));
    await p.goto(host + "/?mode=client#signals/reading/rv");
    await p.waitForSelector("#sheet[open]");
    assert.match(await p.innerText("#sheet"), /Realized volatility/);
    assert.equal(new Set(result.slice(50).map(([hash]) => hash)).size, 24);
    assert.deepEqual(faults, []);
    console.log(
      "24 legacy hashes, comparison and replay link, historical browser Back and Client volatility passed",
    );
  } finally {
    fs.writeFileSync(".tmp/navigation/directory.json", JSON.stringify(result));
    await browser.close();
    db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
