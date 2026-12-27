const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const wait = () => new Promise((resolve) => setTimeout(resolve, 15));
async function check() {
  const { setup } = await import("./helpers.mjs");
  const { env, ctx, req } = setup();
  const { default: server } = await import("../dist/server/index.js");
  const get = (path) => server.fetch(req(path), env, ctx);
  const html = await (await get("/stress-test")).text();
  async function open(width, client = false) {
    const log = new VirtualConsole(),
      issues = [],
      requests = [];
    log.on("jsdomError", (e) => {
      if (!e.message.includes("Not implemented: navigation"))
        issues.push(e.message.slice(0, 140));
    });
    const dom = new JSDOM(html, {
      url: "https://hq.local/stress-test",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: log,
      beforeParse(w) {
        if (client) w.localStorage.setItem("hq_view_mode", "client");
        w.innerWidth = width;
        w.fetch = (p) => {
          requests.push(p);
          return get(p);
        };
      },
    });
    await wait();
    const w = dom.window,
      d = w.document,
      $ = (id) => d.getElementById(id);
    assert.deepEqual(issues, []);
    if (client) {
      assert.equal(requests.length, 0);
      assert($("lab").hidden);
      w.close();
      return;
    }
    assert.equal($("windowError").hidden, true);
    assert(!$("results").hidden);
    assert.equal(requests.length, 1);
    assert.match($("windowLabel").textContent, /356 sessions/);
    assert.equal($("fromDay").min, "2007-07-11");
    assert.equal($("toDay").max, "2026-12-24");
    assert.equal($("periods").children.length, 7);
    assert.equal($("stats").rows.length, 8);
    assert.equal($("stats").rows[0].cells.length, 3);
    assert.equal($("switchLog").open, false);
    assert.equal($("growth").querySelectorAll(".curve").length, 2);
    assert($("growth").querySelector(".shade"));
    // CSSOM in jsdom does not paint pseudo-elements. Check the compiled
    // declarations too, so a shared ID cannot silently hide the checkmark.
    const css = d.querySelector("style").textContent;
    assert.doesNotMatch(css, /:is\([^)]*(?:input|select)[^)]*#basis/);
    const rules = Array.from(d.styleSheets[0].cssRules);
    const seriesRule = (suffix) =>
      rules.find(
        (rule) =>
          rule.selectorText ===
          ':root[data-theme] .series-select input[type="checkbox"]' + suffix,
      ).style;
    assert.equal(
      seriesRule("").getPropertyValue("background-color"),
      "transparent",
    );
    assert.equal(seriesRule("").getPropertyValue("-webkit-appearance"), "none");
    assert.equal(
      seriesRule(":checked").getPropertyValue("background-color"),
      "var(--curve)",
    );
    assert.match(
      seriesRule(":checked::after").getPropertyValue("border"),
      /var\(--on-selected/,
    );
    const base = d.querySelector('[data-key="base"] input');
    assert(base.checked && base.disabled);
    assert.match(base.parentElement.textContent, /Locked/);
    assert($("spyOn").checked && !$("shadowOn").checked);
    const verifyLinks = () => {
      for (const id of ["returnLive", "timeMachine"]) {
        const target = new URL($(id).href);
        assert.equal(
          target.searchParams.get("theme"),
          d.documentElement.dataset.theme,
        );
        assert.equal(target.searchParams.get("mode"), "quant");
      }
    };
    verifyLinks();
    const normalFetch = w.fetch,
      firstChart = $("growth").innerHTML;
    let finish;
    w.fetch = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const firstLabel = $("windowLabel").textContent;
    $("shadowOn").click();
    assert.equal($("shadowBalance").textContent, "Loading…");
    assert(!$("results").hidden);
    assert.equal($("windowLabel").textContent, firstLabel);
    assert.equal($("growth").innerHTML, firstChart);
    // Cancel a slow request, then deliver the response late.
    $("shadowOn").click();
    finish(new Response("{}", { status: 503 }));
    await wait();
    assert.equal($("shadowBalance").textContent, "");
    assert(!$("results").hidden);
    // A failure during an in-place upgrade must preserve the original window.
    $("shadowOn").click();
    finish(new Response("{}", { status: 503 }));
    await wait();
    assert.equal($("shadowBalance").textContent, "Unavailable");
    assert(!$("shadowOn").checked && !$("results").hidden);
    assert.equal($("growth").innerHTML, firstChart);
    w.fetch = normalFetch;
    $("scales").lastElementChild.click();
    $("shadowOn").click();
    assert.equal($("shadowBalance").textContent, "Loading…");
    assert(!$("results").hidden);
    await wait();
    assert.equal(
      $("scales").lastElementChild.getAttribute("aria-pressed"),
      "true",
    );
    $("scales").firstElementChild.click();
    assert.equal($("stats").rows[0].cells.length, 4);
    assert($("shadowBalance").textContent.startsWith("$"));
    assert.match($("changes").textContent, /Shadow Only/);
    const keyboard = (key) =>
      $("plots").dispatchEvent(new w.KeyboardEvent("keydown", { key }));
    keyboard("Home");
    assert.match($("cursorNote").textContent, /Oct 9, 2007/);
    assert.equal(
      d.querySelectorAll('g[visibility="visible"] circle').length,
      6,
    );
    keyboard("ArrowRight");
    assert.match($("cursorNote").textContent, /Oct 10, 2007/);
    keyboard("End");
    assert.match($("cursorNote").textContent, /Mar 9, 2009/);
    keyboard("Escape");
    assert($("cursorNote").hidden);
    for (const id of ["growth", "underwater"]) {
      const grid = $(id).querySelector(".gridline").getAttribute("d");
      assert(grid.startsWith(width < 560 ? "M56 18H" : "M66 12H"), grid);
    }
    const touch = (node, type = "pointerdown") => {
      const e = new w.MouseEvent(type, { bubbles: true, clientX: 102 });
      Object.defineProperty(e, "pointerType", { value: "touch" });
      node.dispatchEvent(e);
    };
    touch($("growth"));
    touch($("plots"), "pointerleave");
    assert(!$("cursorNote").hidden);
    touch($("windowLabel"));
    assert($("cursorNote").hidden);
    assert.equal(d.querySelectorAll('g[visibility="visible"]').length, 0);
    const before = requests.length;
    for (const name of ["daylight", "kyoto-jade", "ultraviolet", "original"]) {
      $("themeToggle").click();
      d.querySelector('[data-choice="' + name + '"]').click();
      assert.equal(d.documentElement.dataset.theme, name);
      verifyLinks();
      assert.equal(w.getComputedStyle(base).width, "18px");
      assert.equal(w.getComputedStyle(base).getPropertyValue("opacity"), "1");
      assert(base.checked && base.disabled);
      const path = () => $("growth").querySelector(".curve").getAttribute("d");
      const linear = path();
      $("scales").lastElementChild.click();
      assert.notEqual(path(), linear);
      $("scales").firstElementChild.click();
      assert.equal(path(), linear);
      $("spyOn").click();
      assert.equal($("stats").rows[0].cells.length, 3);
      $("spyOn").click();
    }
    assert.equal(requests.length, before);
    for (const [i, n] of [356, 24, 253, 196, null, null, 4897].entries()) {
      $("periods").children[i].click();
      await wait();
      assert(!$("results").hidden);
      if (n)
        assert(
          $("windowLabel").textContent.includes(
            n.toLocaleString("en-US") + " sessions",
          ),
        );
      if (i === 1) {
        assert.equal($("stats").rows[2].cells[1].textContent, "N/A");
        assert.equal($("stats").rows[5].cells[1].textContent, "N/A");
        assert.equal($("stats").rows[3].cells[1].textContent, "-6.36%");
      }
      for (const id of ["growth", "underwater"]) {
        assert.equal($(id).querySelectorAll(".curve").length, 3);
        assert(!/NaN|Infinity/.test($(id).innerHTML));
      }
    }
    assert(!$("inception").hidden);
    $("shadowOn").click();
    assert(!/Shadow Only/.test($("changes").textContent));
    async function custom(a, b) {
      $("fromDay").value = a;
      $("toDay").value = b;
      $("runWindow").click();
      await wait();
    }
    await custom("2020-02-15", "2020-03-29");
    assert.equal($("fromDay").value, "2020-02-18");
    assert.equal($("toDay").value, "2020-03-27");
    assert.match($("windowLabel").textContent, /Snapped/);
    await custom("2020-03-01", "2020-03-09");
    assert.match($("windowError").textContent, /21 trading/);
    assert($("results").hidden);
    $("periods").children[1].click();
    $("periods").children[3].click();
    await wait();
    assert.match($("windowLabel").textContent, /196 sessions/);
    assert(requests.every((p) => p.startsWith("/api/stress-test?")));
    $("viewClient").click();
    assert($("lab").hidden);
    assert(w.document.cookie.includes("hq_view_mode=client"));
    assert.deepEqual(issues, []);
    console.log(
      width,
      "px DOM, themes, windows, quotes, synchronized inspection, switch log, Client guard passed",
    );
    w.close();
  }
  await open(390, true);
  for (const width of [390, 1440]) await open(width);
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
