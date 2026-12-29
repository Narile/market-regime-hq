// Touch navigation checks on a local, isolated release build.
const { chromium } = require("playwright");
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const host = "https://audit.example.org";
(async () => {
  const { get, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
  });
  const output = [];
  const stamp = (...fields) => {
    console.log(...fields);
    output.push(fields);
  };
  try {
    for (const width of [375, 1440]) {
      const p = await browser.newPage({
        viewport: { width, height: width === 375 ? 667 : 900 },
        offline: true,
        hasTouch: true,
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      const at = (sel) => p.locator(sel),
        tap = (sel) => at(sel).first().tap(),
        read = (sel) => at(sel).first().innerText(),
        wait = (sel) => at(sel).first().waitFor(),
        nav = (id) => tap("#destinations [data-page=" + id + "]"),
        path = (hash) => '#reader a[href="#' + hash + '"]';
      const stable = () =>
        p.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              ),
            ),
        );
      p.setDefaultTimeout(12500);
      p.on("pageerror", (e) => faults.push(e.message));
      await p.clock.setFixedTime(new Date(Date.now()));
      await p.route("**/*", async (r) => {
        const u = new URL(r.request().url());
        assert.equal(u.origin, host);
        assert.equal(r.request().method(), "GET");
        const res = await get(u.pathname + u.search, "quant");
        return r.fulfill({
          status: res.status,
          body: Buffer.from(await res.arrayBuffer()),
          headers: Object.fromEntries(res.headers),
        });
      });
      await p.goto(host + "/?mode=quant");
      await wait(".brief-today");
      await p.waitForLoadState("networkidle");
      for (const repeat of [false, true]) {
        for (const [id, target, result] of [
          ["signals", "Correlations", ".nav-table"],
          ["research", "Stress Test", "#results"],
          ["more", "Audit & Files", "#runAudit"],
        ]) {
          if (repeat) {
            await nav(id);
            await tap(
              path(
                id === "signals"
                  ? "signals/group/rates"
                  : id === "research"
                    ? "research/macro"
                    : "more/appearance",
              ),
            );
            await stable();
            await nav("today");
            await wait(".brief-today");
          }
          await nav(id);
          const item = at("#reader a").filter({ hasText: target }).first();
          await item.waitFor();
          assert(
            await item.evaluate((e) => {
              const box = e.getBoundingClientRect();
              return (
                box.top >= 0 &&
                box.bottom <=
                  (innerWidth < 768
                    ? document
                        .querySelector("#destinations")
                        .getBoundingClientRect().top
                    : innerHeight) +
                    1
              );
            }),
            "2 tap destination above fold " + target,
          );
          if (id === "research")
            assert.match(
              await read(path("research/sandbox")),
              /Locked until the close is verified/i,
            );
          await item.tap();
          await wait(result);
          stamp(width, repeat ? "return" : "cold", target, 2);
          await nav("today");
          await wait(".brief-today");
        }
      }
      await tap("#brief-changes");await tap("#brief-compare");
      assert.match(await read("#reader"), /Back to Today/);
      await tap(".nav-back");
      await wait(".brief-today");
      await tap("#brief-context");await tap("#brief-attention");
      await wait("#intelFactors[open]");
      assert.match(await read("#reader"), /independent evidence/);
      await nav("today");
      await tap("#brief-why");await tap("#brief-credit");
      await wait(".sb-observation");
      const credit = await read(".sb-observation");
      await p.keyboard.press("Escape");
      await wait(".brief-today");
      await nav("signals");
      for (const key of [
        "trend",
        "credit",
        "rates",
        "liquidity",
        "breadth",
        "hedge",
        "vol",
      ]) {
        await tap(path("signals/group/" + key));
        if (key === "credit") {
          await tap(path("signals/reading/credit"));
          await wait(".sb-observation");
          assert.equal(await read(".sb-observation"), credit);
          await p.keyboard.press("Escape");
          await wait(".nav-table");
        }
        await tap(path("signals/domains/" + key));
        await wait("#domainList details[data-key=" + key + "][open]");
        await stable();
        assert.equal(
          await p.evaluate(
            () => document.activeElement.closest("details")?.dataset.key,
          ),
          key,
        );
        await tap(".nav-back");
        await wait(".nav-table");
        await tap(".nav-back");
        await wait(".nav-group");
      }
      stamp(
        width,
        "7 shared input links, identical Credit, attention, direct return",
      );
      for (const replay of [false, true]) {
        if (replay) {
          await nav("history");
          await wait(".nav-position");
          await tap("#browseDate");
          await at("#asOfDate").fill("2026-09-09");
          await tap("#browseDate");
          await p.waitForFunction(() => document.title.includes("2026-09-09"));
          await tap(path("signals"));
        }
        await tap(path("signals/board"));
        await wait(".nav-mini");
        assert.match(await read(".nav-page"), /11 of 25 readings\s*Next 14/);
        await tap(".nav-page a");
        await wait('.nav-mini a[href="#signals/group/hedge"]');
        assert.match(
          await read(".nav-page"),
          /14 of 25 readings\s*Previous 11/,
        );
        for (const filter of [
          "all",
          "rates",
          "hedge",
          "missing",
          "risk",
          "changed",
        ]) {
          if (filter !== "all") await at("#navFilter").selectOption(filter);
          await stable();
          const rows = await at(".nav-mini a.nav-metric").evaluateAll((els) =>
            els.map((e) => e.hash.split("/").pop()),
          );
          const n = rows.length;
          assert.match(
            await read(".nav-page"),
            new RegExp(n + " of " + (filter === "all" ? 25 : n) + " reading"),
          );
          const select = at(".nav-mini a.nav-metric").last();
          const focused = n ? await select.getAttribute("href") : null;
          if (n)
            await select.evaluate((e) => {
              e.scrollIntoView({ block: "center", behavior: "instant" });
              e.focus({ preventScroll: true });
            });
          await stable();
          const y = await p.evaluate(() => scrollY);
          await tap("[data-board-switch]");
          await wait(".nav-tools");
          await stable();
          const detailed = await at(".sb-row:visible").evaluateAll((els) =>
            els.map((e) => e.dataset.metric),
          );
          assert.equal(detailed.length, filter === "all" ? 25 : n);
          assert(rows.every((k) => detailed.includes(k)));
          await tap("[data-board-switch]");
          await stable();
          assert.equal(await at("#navFilter").inputValue(), filter);
          assert.deepEqual(
            await at(".nav-mini a.nav-metric").evaluateAll((els) =>
              els.map((e) => e.hash.split("/").pop()),
            ),
            rows,
          );
          if (n)
            assert.equal(
              await p.evaluate(() =>
                document.activeElement.getAttribute("href"),
              ),
              focused,
              "row focus " + filter,
            );
          const end = await p.evaluate(() => scrollY);
          assert(
            Math.abs(end - y) <= 2,
            "scroll " + filter + " " + y + " to " + end,
          );
          if (replay) assert.match(p.url(), /date=2026-09-09/);
          stamp(
            width,
            replay ? "2026-09-09" : "live",
            filter,
            n,
            focused,
            y,
            end,
          );
        }
        if (!replay) await nav("signals");
      }
      await nav("today");
      await wait(".brief-today");
      assert.match(await read("#reader"), /Dec 24, 2026/);
      assert(!p.url().includes("date="));
      stamp(width, "Today restored live");
      await p.close();
    }
    assert.deepEqual(faults, []);
    fs.mkdirSync(".tmp/navigation", { recursive: true });
    fs.writeFileSync(
      ".tmp/navigation/town.json",
      JSON.stringify(output, null, 2),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
