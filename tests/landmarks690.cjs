// Inspect the rendered navigation's accessible names in the offline release.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const host = "https://landmarks.example.org";

(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({ executablePath: process.env.HQ_TEST_CHROMIUM });
  const records = [];
  try {
    for (const role of ["client", "quant"]) {
      const p = await browser.newPage({ offline: true, serviceWorkers: "block" });
      p.on("pageerror", e => faults.push(e.message));
      p.setDefaultTimeout(20000);
      await p.clock.setFixedTime(new Date(Date.now()));
      await p.route("**/*", async r => {
        const u = new URL(r.request().url());
        assert.equal(u.origin, host);
        assert.equal(r.request().method(), "GET");
        const res = await get(u.pathname + u.search, role);
        await r.fulfill({ status:res.status, headers:Object.fromEntries(res.headers),
          body:Buffer.from(await res.arrayBuffer()) });
      });
      const pages = ["Today", "Signals", "History", ...(role === "quant" ? ["Research"] : []), "More"];
      for (const width of [390, 1440]) {
        await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await p.goto(host + "/?mode=" + role + (role === "client" ? "&today=a" : "") + "#today");
        const nav = p.getByRole("navigation", { name:"Market Regime HQ destinations" });
        for (const name of [...pages.slice(1), "Today"]) {
          const link = nav.getByRole("link", { name, exact:true });
          await link.focus();
          assert(await link.evaluate(el => el === document.activeElement));
          await p.keyboard.press("Enter");
          await nav.locator('[data-page="' + name.toLowerCase() + '"][aria-current=page]').waitFor();
          await p.locator("#reader h2").waitFor();
          assert.equal(await nav.getByRole("link").count(), pages.length);
          assert.equal(await nav.locator("[aria-current]").count(), 1);
          const tree = await nav.ariaSnapshot();
          for (const label of pages) assert(tree.includes('link "' + label + '"'), tree);
          if (role === "client") assert(!tree.includes('link "Research"'));
          records.push({ role, name, width, tree });
        }
      }
      await p.close();
    }
    assert.deepEqual(faults, []);
    assert.equal(records.length, 18);
    fs.mkdirSync(".tmp/navigation", { recursive:true });
    fs.writeFileSync(".tmp/navigation/landmarks.json", JSON.stringify(records));
    console.log(records.length,"accessible destination name, keyboard and active-state checks passed");
  } finally {
    await browser.close();
    db.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
