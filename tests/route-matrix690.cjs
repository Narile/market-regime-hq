// Viewport, role and reachability matrix for the new landmarks.
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const host = "https://hq.example.org";
(async () => {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const b = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
  });
  const results = { views: 0, paths: [], widths: [], warnings: [], status: [] };
  fs.mkdirSync(".tmp/navigation", { recursive: true });
  try {
    for (const mode of ["quant", "client"]) {
      const p = await b.newPage({
        viewport: { width: 390, height: 844 },
        offline: true,
        hasTouch: true,
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(12000);
      await p.clock.setFixedTime(new Date(Date.now()));
      p.on("pageerror", (e) => faults.push(e.message));
      let condition = "single";
      await p.route("**/*", async (r) => {
        const u = new URL(r.request().url());
        assert.equal(u.origin, host);
        assert.equal(r.request().method(), "GET");
        if (u.pathname === "/api/regime-snapshot" && condition === "cold")
          return r.fulfill({ status: 503, json: {} });
        if (u.pathname === "/api/eod-cross-check" && condition === "verified")
          return r.fulfill({ json: require("./verified-close.cjs")() });
        const res = await get(u.pathname + u.search, mode);
        await r.fulfill({
          status: res.status,
          headers: Object.fromEntries(res.headers),
          body: Buffer.from(await res.arrayBuffer()),
        });
      });
      const main = [
        "today",
        "signals",
        "history",
        ...(mode === "quant" ? ["research"] : []),
        "more",
      ];
      const loc = (s) => p.locator(s);
      const nav = async (v) => {
        await loc('[data-page="' + v + '"]').tap();
        await loc('[aria-current][data-page="' + v + '"]').waitFor();
        await loc("#reader h2").waitFor();
      };
      await p.goto(host + "/?mode=" + mode + (mode === "client" ? "&today=a" : ""));
      await loc("#reader .brief-today").waitFor();
      for (const a of main)
        for (const z of main)
          if (a !== z) {
            if (!(await loc('[data-page="' + a + '"][aria-current]').count()))
              await nav(a);
            await nav(z);
            results.paths.push(mode + " " + a + "-" + z);
          }
      console.log(mode, results.paths.length, "ordered tab transitions");
      for (const [t, want] of [
        ["signals", "Correlations"],
        ...(mode === "quant"
          ? [
              ["research", "Stress Test"],
              ["more", "Audit & Files"],
            ]
          : []),
      ]) {
        await nav("today");
        await nav(t);
        const item = loc("#reader a").filter({ hasText: want }).first();
        assert(
          await item.evaluate(
            (el) =>
              el.getBoundingClientRect().bottom <=
              document.querySelector("#destinations").getBoundingClientRect()
                .top,
          ),
          want,
        );
        await item.tap();
        await loc(
          want === "Correlations"
            ? ".nav-graph"
            : want === "Stress Test"
              ? "#results"
              : "#runAudit",
        ).waitFor();
        if (want === "Audit & Files") {
          await loc("#runAudit").tap();
          await loc("#exportAudit").waitFor();
        }
        await nav("today");
      }
      await p.waitForLoadState("networkidle");
      for (const theme of [
        "original",
        "daylight",
        "ft-paper",
        "obsidian-gold",
      ]) {
        await p.goto(host + "/?mode=" + mode + (mode === "client" ? "&today=a" : "") + "&theme=" + theme);
        await p.waitForLoadState("networkidle");
        for (const width of [375, 390, 430, 820, 1440]) {
          await p.setViewportSize({ width, height: width < 768 ? 844 : 960 });
          for (const size of [100, 125]) {
            await p.evaluate(
              (n) => (document.documentElement.style.fontSize = n + "%"),
              size,
            );
            for (const path of [
              "today",
              "signals",
              "signals/group/hedge",
              "signals/compare",
              "signals/attention",
              "signals/context",
              "signals/macro",
              "today/position",
              "more",
              "more/appearance",
              ...(mode === "quant"
                ? [
                    "research",
                    "research/simulator",
                    "signals/board",
                    "signals/board/2",
                    "signals/board/detail",
                    "today/workbench",
                  ]
                : []),
            ]) {
              const info = await p.evaluate(async (path) => {
                if (location.hash !== "#" + path) {
                  history.pushState(null, "", "#" + path);
                  dispatchEvent(new Event("hashchange"));
                }
                await new Promise((r) => requestAnimationFrame(r));
                const nav = document.getElementById("destinations");
                const surfaces = document.querySelectorAll(
                  "#reader a,#reader button,#reader select,#destinations a,.mast .view-picker button",
                );
                const tooSmall = [...surfaces]
                  .filter(
                    (n) =>
                      n.offsetWidth &&
                      (n.offsetHeight < 44 || n.offsetWidth < 44),
                  )
                  .map((n) => [
                    n.textContent.slice(0, 23),
                    n.offsetWidth,
                    n.offsetHeight,
                  ]);
                const top = document.querySelector("#reader h2")?.textContent;
                const overflow =
                  document.documentElement.scrollWidth - innerWidth;
                const reachable =
                  innerWidth >= 768 ||
                  document.body.getBoundingClientRect().bottom -
                    document.getElementById("reader").getBoundingClientRect()
                      .bottom >=
                    nav.offsetHeight;
                return {
                  overflow,
                  tooSmall,
                  top,
                  reachable,
                  nav: nav.querySelectorAll("a").length,
                };
              }, path);
              const row = [mode, theme, width, size, path];
              if (
                !info.top ||
                info.overflow > 1 ||
                info.tooSmall.length ||
                info.nav !== main.length ||
                !info.reachable
              )
                results.warnings.push([...row, info]);
              results.views++;
            }
          }
          results.widths.push([mode, theme, width]);
        }
        console.log(
          mode,
          theme,
          results.views,
          "warnings",
          results.warnings.length,
        );
      }
      await p.setViewportSize({ width: 390, height: 844 });
      for (const cond of ["verified", "cold"]) {
        condition = cond;
        await p.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
        await p.goto(host + "/?mode=" + mode + (mode === "client" ? "&today=a" : ""));
        await p.waitForLoadState("networkidle");
        if (cond === "cold") {
          assert(await loc("#continuity").isVisible());
          assert.doesNotMatch(
            await loc("#reader").innerText(),
            /\d+% (equity|stocks)/i,
          );
          await nav("signals");
          assert(await loc("#continuity").isVisible());
          await nav("history");
          await loc(".nav-position").waitFor();
        } else {
          await loc("#reader .brief-today").waitFor();assert.match(await loc("#reader").innerText(),/Verified close/i);
          if (mode === "quant") {
            await nav("research");
            await loc('a[href="#research/sandbox"]').tap();
            await loc("#sandboxBanner").waitFor();
            await nav("today");
            assert(await loc("#sandboxBanner").isHidden());
            await nav("signals");
            await loc('a[href="#signals/domains"]').tap();
            const domain = loc(".ov-domain[data-key=credit]");
            await domain.locator("summary").tap();
            await nav("more");
            await nav("signals");
            assert(await domain.evaluate((n) => n.open));
          }
        }
        results.status.push([mode, cond]);
      }
      await p.close();
    }
    assert.deepEqual(faults, []);
    assert.equal(results.paths.length, 32);
    assert.equal(
      results.warnings.length,
      0,
      JSON.stringify(results.warnings.slice(0, 3)),
    );
  } finally {
    fs.writeFileSync(".tmp/navigation/routes.json", JSON.stringify(results));
    await b.close();
    db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
