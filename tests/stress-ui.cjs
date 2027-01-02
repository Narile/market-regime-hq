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
        w.innerHeight = width === 390 ? 844 : 800;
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
      assert.equal(d.querySelectorAll("[data-quant-only]").length, 0);
      w.close();
      return;
    }
    assert.equal($("windowError").hidden, true);
    assert(!$("results").hidden);
    assert.equal(requests.length, 1);
    const comparisons = $("benchmarks");
    assert(comparisons.hasAttribute("data-quant-only"));
    assert.match(comparisons.textContent, /Month-end is 1 of 21 possible decision days/);
    assert.match(comparisons.textContent, /Aug 2007 – Dec 2026 · After costs, before tax/);
    assert.match(comparisons.textContent, /\$6\.67M.*\+19\.8%/);
    assert.match($("scheduleAverage").textContent, /−0\.6% in 2020/);
    assert.match($("steadyMix").textContent, /74% SPY and 26% T-Bills/);
    const seriesBefore = $("growth").innerHTML;
    for (const [id, firstOn, figures] of [
      ["scheduleAverage", true, ["9.2%", "−26%", "$5.50M"]],
      ["steadyMix", false, ["8.5%", "−44%", "$4.89M"]],
    ]) {
      const button = comparisons.querySelector('[aria-controls="' + id + '"]');
      assert.equal($(id).hidden, !firstOn);
      assert.deepEqual(Array.from($(id).querySelectorAll("dd"), (n) => n.textContent), figures);
      for (const enabled of [!firstOn, firstOn]) {
        button.click();
        assert.equal(button.getAttribute("aria-pressed"), String(enabled));
        assert.equal($(id).hidden, !enabled);
      }
    }
    comparisons.querySelector('[aria-controls="steadyMix"]').click();
    assert(!$("steadyMix").hidden && !$("scheduleAverage").hidden);
    assert.equal($("growth").innerHTML, seriesBefore);
    assert.equal(requests.length, 1);
    assert.match($("disagreements").textContent, /38 of 233.*16\.3% of month-ends/);
    assert.match($("disagreements").textContent, /sole governing model through 2027/);
    const events=()=>d.querySelectorAll("#eventTable tr:not(.members) th").length;
    const set=(group,value)=>d.querySelector('[data-set="'+group+'"][data-value="'+value+'"]').click();
    assert.equal(events(),17);
    assert.match($("disagreements").textContent,/50\.0%/);
    set("cluster",false);
    assert.equal(events(),38);
    assert.match($("eventTable").querySelector("a").href,/history\?date=\d{4}-\d\d-\d\d&mode=quant/);
    set("cluster",true);
    assert.equal(events(),17);
    assert.equal($("eventTable").querySelectorAll("a").length,38);
    set("cluster",false);
    set("filter","base");
    assert.equal(events(),3);
    set("filter","shadow");
    assert.equal(events(),35);
    set("filter","bw");const won=events();
    set("filter","sw");assert(won && events() && events()+won<=38);
    set("filter","all");
    for (const k of [1, 3, 6]) {
      set("horizon",k);
      assert($("eventTotal").textContent.includes(k+"M summary"));
      assert.match($("eventCards").textContent, /37 complete · 1 pending/);
    }
    set("horizon",1);
    assert.equal(requests.length,1);
    const first = new URL(requests[0], w.location.origin).searchParams;
    assert.equal(first.get("start"), "2007-08-01");
    const growth = $("growth");
    assert.match(growth.textContent, /Aug '07/);
    const ys = Array.from(growth.querySelectorAll("path.curve")).flatMap((curve) =>
      Array.from(curve.getAttribute("d").matchAll(/[ML][\d.]+ ([\d.]+)/g), (m) => +m[1]),
    );
    const height = +growth.getAttribute("height");
    const upper = Math.min(...ys) - (height === 225 ? 18 : 12);
    const lower = height - 28 - Math.max(...ys);
    assert(upper > 0 && Math.abs(upper - lower) < 0.02, "log padding is symmetric");
    assert.equal(first.has("end"), false, "server resolves the latest date");
    assert.match(
      $("windowLabel").textContent,
      /^Aug 1, 2007 .*4,882 sessions$/,
    );
    assert.equal(
      $("periods").lastElementChild.getAttribute("aria-pressed"),
      "true",
    );
    assert.equal($("toDay").value, "2026-12-24");
    assert.equal($("behindRate").textContent, "70.4%");
    assert($("studyAll").hidden);
    assert.equal($("auditFiles").pathname, "/files/");
    $("periods").firstElementChild.click();
    await wait();
    assert.equal(requests.length, 2);
    assert.match($("windowLabel").textContent, /356 sessions/);
    assert(!$("steadyMix").hidden && !$("scheduleAverage").hidden);
    assert.match(comparisons.textContent, /Aug 2007 – Dec 2026/);
    assert.equal($("fromDay").min, "2007-07-11");
    assert.equal($("toDay").max, "2026-12-24");
    assert.equal($("periods").children.length, 7);
    assert.equal($("stats").rows.length, 8);
    assert.equal($("switchLog").open, false);
    assert.deepEqual(
      Array.from(
        d.querySelectorAll("footer .release > span"),
        (el) => el.textContent,
      ),
      ["UI v7.4.1-board", "Engine v4.6.5"],
    );
    // CSSOM in jsdom does not paint pseudo-elements. Check the compiled
    // declarations too, so a shared ID cannot silently hide the checkmark.
    const css = d.querySelector("style").textContent;
    assert.doesNotMatch(css, /:is\([^)]*(?:input|select)[^)]*#basis/);
    const rules = Array.from(d.styleSheets[0].cssRules);
    const disclosure = rules.find(
      (r) => r.selectorText === "#lab #studyDisclosure",
    ).style;
    assert.equal(disclosure.getPropertyValue("color"), "var(--text-muted)");
    assert.equal(disclosure.getPropertyValue("font-size"), "0.78rem");
    const printRules = rules
      .filter((r) => r.conditionText === "print")
      .flatMap((r) => Array.from(r.cssRules));
    const styleOf = (node, prop) =>
      printRules
        .filter(
          (r) =>
            r.selectorText &&
            r.style.getPropertyValue(prop) &&
            node.matches(r.selectorText),
        )
        .at(-1)
        ?.style.getPropertyValue(prop);
    assert.notEqual(styleOf($("protection"), "display"), "none");
    assert.equal(styleOf($("protection"), "break-inside"), "avoid");
    assert.equal(styleOf($("growth"), "display"), "block");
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
    const base = $("baseOn");
    const inputs = Array.from(d.querySelectorAll(".series-select input"));
    assert.deepEqual(
      inputs.map((x) => x.id),
      ["spyOn", "baseOn", "shadowOn"],
    );
    assert.deepEqual(
      inputs.map((x) => x.checked),
      [true, false, false],
    );
    assert(inputs.every((x) => !x.disabled));
    assert(!d.querySelector(".series-select").textContent.includes("Locked"));
    const verifyLinks = () => {
      for (const id of ["returnLive", "timeMachine", "auditFiles"]) {
        const target = new URL($(id).href);
        assert.equal(
          target.searchParams.get("theme"),
          d.documentElement.dataset.theme,
        );
        assert.equal(target.searchParams.get("mode"), "quant");
      }
    };
    verifyLinks();
    const keyboard = (key) =>
      $("plots").dispatchEvent(new w.KeyboardEvent("keydown", { key }));
    const dataKeys = (selector) =>
      Array.from(d.querySelectorAll(selector), (el) => el.dataset.key);
    const gfcBands = {
      base: ["fully", "defensive", "half", "defensive", "half"],
      shadow: ["fully", "half", "defensive", "half"],
    };
    const verifySelection = (expected, shade) => {
      assert.equal(
        requests.length,
        2,
        "overlays must reuse the selected replay",
      );
      assert(!$("results").hidden && $("windowError").hidden);
      assert.deepEqual(dataKeys("#stats th[data-key]"), expected);
      assert($("benchmarkFlag").hidden);
      for (const k of ["base", "spy", "shadow"]) {
        assert.equal($(k + "On").checked, expected.includes(k));
        assert.equal(
          $(k + "Balance").textContent.startsWith("$"),
          expected.includes(k),
        );
      }
      for (const id of ["growth", "underwater"]) {
        assert.deepEqual(
          dataKeys("#" + id + " .curve").sort(),
          expected.slice().sort(),
        );
        assert(!/Infinity|NaN/.test($(id).innerHTML));
        assert.deepEqual(
          Array.from($(id).querySelectorAll(".shade"), (el) => el.classList[1]),
          gfcBands[shade] || [],
        );
      }
      const title =
        shade === "base" ? "Month-End" : shade === "shadow" ? "Low-Turnover" : null;
      assert.equal($("regimeKey").hidden, !title);
      assert.equal(
        $("regimeLabel").textContent,
        title ? title + " allocation" : "",
      );
      const changes =
        (expected.includes("base") ? 4 : 0) +
        (expected.includes("shadow") ? 3 : 0);
      assert.equal($("logCount").textContent, String(changes));
      assert.equal($("changes").querySelectorAll("tbody tr").length, changes);
      if (!title)
        assert.equal(
          $("changes").textContent,
          "Buy & Hold has no regime switches. Check Month-End or Low-Turnover above to inspect allocation changes.",
        );
      // On Feb 1, 2008 the two closing weights differ. Test actual displayed weights.
      keyboard("Home");
      for (let i = 0; i < 79; i++) keyboard("ArrowRight");
      assert.match($("cursorNote").textContent, /Feb 1, 2008/);
      assert.deepEqual(dataKeys("#cursorNote tbody tr"), expected);
      const line = $("cursorNote").querySelector("small");
      assert.equal(
        line?.textContent,
        title
          ? title + " equity at close · " + (shade === "base" ? "0%" : "50%")
          : undefined,
      );
      keyboard("Escape");
      if (expected.length === 1) {
        const remaining = $(expected[0] + "On");
        const content = $("growth").innerHTML;
        remaining.click();
        assert(remaining.checked);
        assert.equal($("growth").innerHTML, content);
        assert.equal($("stats").rows[0].cells.length, 2);
      }
    };
    verifySelection(["spy"], null);
    $("scales").lastElementChild.click();
    base.click();
    verifySelection(["base", "spy"], "base");
    $("spyOn").click();
    verifySelection(["base"], "base");
    $("shadowOn").click();
    verifySelection(["base", "shadow"], "base");
    base.click();
    verifySelection(["shadow"], "shadow");
    $("spyOn").click();
    verifySelection(["spy", "shadow"], "shadow");
    base.click();
    verifySelection(["base", "spy", "shadow"], "base");
    assert.equal(
      $("scales").lastElementChild.getAttribute("aria-pressed"),
      "true",
    );
    $("scales").firstElementChild.click();
    assert.match($("changes").textContent, /Comparison only/);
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
    assert.match($("windowCount").textContent, /104 rolling windows/);
    assert(!$("studyAll").hidden);
    assert.match(
      $("studyDisclosure").textContent,
      /overlap and do not establish future odds/,
    );
    assert.match(
      $("studyDisclosure").textContent,
      /gross of taxes, trading costs and slippage/,
    );
    for (const name of ["daylight", "ft-paper", "obsidian-gold", "original"]) {
      $("themeToggle").click();
      d.querySelector('[data-choice="' + name + '"]').click();
      assert.equal(d.documentElement.dataset.theme, name);
      verifyLinks();
      assert.equal($("spyPeakLoss").textContent, "-55.19%");
      assert.equal(
        w.getComputedStyle($("protection")).fontVariantNumeric,
        "tabular-nums",
      );
      assert.equal(w.getComputedStyle(base).width, "18px");
      assert.equal(w.getComputedStyle(base).getPropertyValue("opacity"), "1");
      assert(base.checked && !base.disabled);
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
    for (const [i, n] of [356, 24, 253, 196, null, null, 4882].entries()) {
      if (i === 6) $("studyAll").click();
      else $("periods").children[i].click();
      await wait();
      assert(!$("results").hidden);
      if (n)
        assert(
          $("windowLabel").textContent.includes(
            n.toLocaleString("en-US") + " sessions",
          ),
        );
      if (i === 2)
        assert.match($("windowCount").textContent, /1 rolling window ·/);
      if (i === 1) {
        assert($("hitRate").hidden && $("extremes").hidden);
        assert(!$("shortStudy").hidden);
        assert.equal($("stats").rows[2].cells[1].textContent, "N/A");
        assert.equal($("stats").rows[5].cells[1].textContent, "N/A");
        assert.equal($("stats").rows[3].cells[1].textContent, "-6.36%");
      }
      for (const id of ["growth", "underwater"]) {
        assert.equal($(id).querySelectorAll(".curve").length, 3);
        assert(!/NaN|Infinity/.test($(id).innerHTML));
      }
    }
    assert($("inception").hidden && $("benchmarkFlag").hidden);
    assert($("studyAll").hidden);
    assert.equal(d.activeElement, $("protection"));
    assert.match($("windowCount").textContent, /4,630 rolling windows/);
    assert.equal($("stats").rows[5].cells[1].textContent, "0.806");
    assert.equal($("stats").rows[5].cells[3].textContent, "0.870");
    // Retain the full pre-decision archive and its July opening weight.
    await custom("2007-07-11", "2026-12-24");
    assert.match($("windowLabel").textContent, /4,897 sessions/);
    assert(!$("inception").hidden && !$("benchmarkFlag").hidden);
    const sharpe = $("stats").rows[5].cells;
    assert.equal(sharpe[1].textContent, "0.796");
    assert.equal(sharpe[3].textContent, "0.860");
    assert(
      $("rules").textContent.includes(
        "Excess Sharpe was " +
          sharpe[1].textContent +
          " and " +
          sharpe[3].textContent,
      ),
    );
    const fullRequests = requests.length;
    assert(!$("studyAll").hidden && !$("hitRate").hidden && !$("extremes").hidden);
    assert.match($("windowCount").textContent, /4,645 rolling windows/);
    for (const [id, value] of Object.entries({
      behindCount: "3,258",
      aheadCount: "1,092",
      tiedCount: "295",
      behindRate: "70.1%",
      aheadRate: "23.5%",
      tiedRate: "6.4%",
      basePeakLoss: "-18.23%",
      spyPeakLoss: "-55.19%",
      missedGap: "49.19 pp",
      avoidedGap: "44.88 pp",
    }))
      assert.equal($(id).textContent, value);
    $("lagDetails").querySelector("summary").click();
    assert($("lagDetails").open);
    assert.equal($("lagRows").rows.length, 56);
    assert.match($("lagCounts").textContent, /51 caught up · 5 still behind/);
    assert.equal($("lagRows").rows[0].cells[3].dataset.field, "Caught up");
    assert.doesNotMatch($("protection").textContent, /NaN|undefined|Infinity/);
    base.click();
    assert(!$("benchmarkFlag").hidden);
    $("shadowOn").click();
    assert($("inception").hidden && $("benchmarkFlag").hidden);
    assert($("regimeKey").hidden);
    assert.equal($("growth").querySelector(".shade"), null);
    base.click();
    assert(!$("inception").hidden && !$("benchmarkFlag").hidden);
    assert.equal(requests.length, fullRequests);
    assert(!/Comparison only/.test($("changes").textContent));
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
    assert(
      requests.every(
        (p) =>
          p.startsWith("/api/stress-test?") &&
          new URL(p, w.location.origin).searchParams.get("include_shadow") ===
            "true",
      ),
    );
    const fetchWindow = w.fetch;
    w.fetch = async (url) => {
      const payload = await (await fetchWindow(url)).json();
      payload.meta.engine_version = "99.0.0";
      return Response.json(payload);
    };
    $("periods").children[1].click();
    await wait();
    assert(
      $("results").hidden && !$("windowError").hidden,
      "reject an unexpected engine",
    );
    assert.match($("windowError").textContent, /Engine version mismatch/);
    w.fetch = async () => { throw Error("offline"); };
    $("periods").children[1].click();
    await wait();
    assert.match($("windowError").textContent, /Network error/);
    w.fetch = async (url) => {
      const payload = await (await fetchWindow(url)).json();
      delete payload.series.shadow_weight;
      return Response.json(payload);
    };
    $("periods").children[1].click();
    await wait();
    assert($("results").hidden && !$("windowError").hidden);
    w.fetch = fetchWindow;
    $("periods").children[1].click();
    await wait();
    assert(!$("results").hidden && $("windowError").hidden);
    $("viewClient").click();
    assert($("lab").hidden);
    assert(w.document.cookie.includes("hq_view_mode=client"));
    assert.equal(d.querySelectorAll("[data-quant-only]").length, 0);
    assert.deepEqual(issues, []);
    console.log(
      width,
      "px DOM, 7 overlays, 3 last-series guards, no refetch, shading, tooltip weights, metrics, switches, 4 themes and Client guard passed",
    );
    w.close();
  }
  // A future, matching engine must work with only metadata and API changes.
  for (const tag of ['<meta name="engine-version" content="v99.0.0">', ""]) {
    const dom = new JSDOM(
      html.replace(/<meta name="engine-version"[^>]+>/, tag),
      {
        url: "https://hq.local/stress-test",
        runScripts: "dangerously",
        beforeParse(w) {
          w.fetch = async (url) => {
            const payload = await (await get(url)).json();
            payload.meta.engine_version = "99.0.0";
            return Response.json(payload);
          };
        },
      },
    );
    await wait();
    assert.equal(dom.window.document.querySelector("#results").hidden, !tag);
    assert.equal(
      dom.window.document.querySelector("#windowError").hidden,
      Boolean(tag),
    );
    dom.window.close();
  }
  await open(390, true);
  for (const width of [390, 1280, 1440]) await open(width);
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
