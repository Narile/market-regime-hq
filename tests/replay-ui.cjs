const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const checkDrivers = require("./client-drivers.cjs");
const file = "/data/history_daily_v465.json.gz";
const pause = () => new Promise((r) => setTimeout(r, 20));
async function run() {
  const { setup, api, ts } = await import("./helpers.mjs");
  const { env, ctx, req } = setup();
  const { default: handler } = await import("../dist/server/index.js");
  const read = (p) => handler.fetch(req(p), env, ctx);
  const html = await (await read("/history")).text();
  const empty = await read(file);
  assert.deepEqual(JSON.parse(empty.headers.get("X-HQ-Authorized")), []);
  await api.seedClose(env.DB,ts("2026-12-26T19:00Z"));
  const response = await read(file);
  assert.deepEqual(JSON.parse(response.headers.get("X-HQ-Authorized")),[["2026-11-30",0,50]]);
  assert.notEqual(response.headers.get("etag"), empty.headers.get("etag"));
  const archive = await response.arrayBuffer();
  for (const [width, mode] of [
    [390, "client"],
    [1280, "quant"],
    [1440, "quant"],
  ]) {
    const errors = [],
      calls = [],
      log = new VirtualConsole();
    log.on("jsdomError", (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 130));
    });
    let copied = "";
    const dom = new JSDOM(html, {
      url: "https://hq.local/history?date=2026-11-20&mode=" + mode,
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: log,
      beforeParse(w) {
        Object.assign(w, {
          Response,
          DecompressionStream,
          innerWidth: width,
          innerHeight: width === 390 ? 844 : 800,
          fetch: (p) => {
            calls.push(p);
            return Promise.resolve(new Response(archive,{headers:response.headers}));
          },
        });
        w.navigator.clipboard = {
          writeText: async (t) => {
            copied = t;
          },
        };
        w.HTMLDialogElement.prototype.showModal = function () {
          this.open = true;
        };
        w.HTMLDialogElement.prototype.close = function () {
          this.open = false;
        };
      },
    });
    const w = dom.window,
      d = w.document,
      $ = (id) => d.getElementById(id),
      click = (id) => $(id).click(),
      text = (id) => $(id).textContent;
    for (let i = 0; i < 100 && $("workspace").hidden && !errors.length; i++)
      await pause();
    assert.deepEqual(errors, []);
    assert(!$("workspace").hidden, text("notice"));
    assert(text("asOf").includes("Nov 20, 2026"));
    assert.equal(text("sifValue"), "50%");
    assert.equal(text("projectedPct"), "0%");
    assert.equal(d.querySelectorAll("[data-proof]").length, 4);
    assert(!d.querySelector("#caseTab"));
    for (const theme of ["original", "ft-paper", "obsidian-gold", "daylight"]) {
      d.documentElement.dataset.theme = theme;
      for (const button of d.querySelectorAll("[data-proof]")) {
        button.click();
        const panel = d.querySelector(".proof-sheet");
        assert.match(panel.textContent, mode==="client"?/Historical close · Nov 20, 2026/:/REPLAY\/2026-11-20/);
        assert.match(panel.textContent, /v4\.6\.5/);
        panel.dispatchEvent(
          new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
        assert.equal(d.activeElement, button);
      }
    }
    d.documentElement.dataset.theme = "original";
    assert.equal($("asOfDate").min, "2005-01-03");
    assert.equal($("asOfDate").max, "2026-12-24");
    assert($("returnLive").href.includes("mode=" + mode));
    const jump = (day) => {
      $("asOfDate").value = day;
      $("asOfDate").dispatchEvent(new w.Event("change"));
    };
    click("nextMonth");
    assert.equal($("asOfDate").value, "2026-11-30");
    assert(text("sifDecided").includes("Oct 30"));
    assert.equal(text("sifValue"), "50%");
    assert.equal(text("projectedPct"), "0%");
    click("nextDay");
    assert.equal(
      d.title,
      "Historical Snapshot · " +
        $("asOfDate").value +
        " · Market Regime HQ · v7.4.1-board",
    );
    assert.equal(text("sifValue"), "0%");
    assert.equal(text("projectedPct"), "50%");
    assert(text("targetCaveat").includes("Dec 1"));
    click("prevMonth");
    click("prevMonth");
    assert.equal($("asOfDate").value, "2026-10-30");
    for (const [day, actual] of [
      ["2026-11-21", "2026-11-20"],
      ["2026-11-26", "2026-11-25"],
    ]) {
      jump(day);
      assert.equal($("asOfDate").value, actual);
      assert(!$("dateNote").hidden && text("dateNote").includes("prior close"));
      assert.equal(new URL(w.location).searchParams.get("date"), actual);
      const warning = text("dateNote");
      for (const button of ["btnEP", "btnBase", "viewClient", "viewQuant",
        mode === "client" ? "viewClient" : "viewQuant"]) {
        click(button);
        assert(!$("dateNote").hidden);
        assert.equal(text("dateNote"), warning);
        assert.equal($("asOfDate").value, actual);
      }
    }
    for (const b of d.querySelectorAll("[data-date]")) {
      b.click();
      assert.equal($("asOfDate").value, b.dataset.date);
      assert(!$("workspace").hidden);
      for (const selector of ["#credit .spark svg", "#trend .spark svg"])
        assert(
          d
            .querySelector(selector)
            .getAttribute("aria-label")
            .endsWith(b.dataset.date),
        );
    }
    jump("2005-01-03");
    assert($("prevDay").disabled && $("prevMonth").disabled);
    assert.equal(d.querySelectorAll("#radar .inactive").length>=3,true);
    jump("2006-06-30");
    assert(d.body.classList.contains("context-only"));
    assert(d.querySelector(".projection").hidden && $("hero").hidden);
    assert.equal(text("projectedPct"),"");
    assert.match(text("notice"),/Allocation history begins/);
    for(const id of ["growth","triangle","curve","slope"]){
      click(id);
      assert($("sheet").open);
      assert.doesNotMatch(text("sheet"),/2026|NaN|undefined|DATA STALE/);
      click("dismiss");
    }
    jump("2007-12-04");
    if(mode==="quant")assert.match(text("curve"),/5d Δ —/);
    jump("2007-07-11");
    assert(!d.body.classList.contains("context-only"));
    assert.equal(text("sifValue"), "—");
    assert(!$("prevDay").disabled && !$("prevMonth").disabled);
    click("trend");
    if(mode==="client")assert.match(text("sheet"),/See the underlying numbers/);else assert.equal($("plot").dataset.sessions, "1");
    click("dismiss");
    click("viewQuant");
    jump("2010-10-11");
    assert(
      text("gate").includes("Data unavailable") &&
        !$("audit"),
    );
    jump("2026-11-11");
    assert.equal($("move").dataset.state, "UNAVAILABLE");
    assert(text("move").includes("Data unavailable"));
    jump("2026-12-24");
    assert.equal(text("sifValue"), "0%");
    assert.equal(text("projectedPct"), "50%");
    assert(!$("audit"));
    assert.doesNotMatch(text("dashboard"), /Context score|Overall Market Mood/i);
    assert(text("move").includes("53d"));
    assert(text("gate").includes("5.032%"));
    assert(text("breadth").includes("3 of 9"));
    assert($("nextMonth").disabled && $("nextDay").disabled);
    click("viewQuant");
    assert.equal($("stressLink").pathname, "/stress-test");
    assert($("workbench").isConnected && text("diff").length > 0);
    click("btnEP");
    assert.equal(text("sifValue"), "50%");
    assert(text("trend").includes("104 / 126"));
    click("btnBase");
    click("viewClient");
    assert.equal($("stressLink"), null);
    assert.equal($("auditFiles"), null);
    assert.equal($("committee"), null);
    assert.equal(d.querySelector("[data-quant-only]"), null);
    assert(d.cookie.includes("hq_view_mode=client"));
    assert.deepEqual(
      Array.from(
        d.querySelectorAll("footer .release > span"),
        (el) => el.textContent,
      ),
      ["UI v7.4.1-board", "Engine v4.6.5"],
    );
    checkDrivers(d, true, false);
    jump("2026-11-04");
    checkDrivers(d, true, false); // Above 2% uses exactly the same copy.
    jump("2026-10-06");
    checkDrivers(d, true, true);
    jump("2020-03-23");
    checkDrivers(d, false, false);
    click("btnEP");
    checkDrivers(d, false, false); // The governing policy remains active for Client readers.
    jump("2023-02-17");
    checkDrivers(d, true, true);
    click("btnBase");
    jump("2026-12-24");
    click("viewQuant");
    assert.equal($("stressLink").pathname, "/stress-test");
    assert($("workbench").isConnected && text("diff").length > 0);
    assert.match(
      text("trend"),
      /PASS\+0\.43%SPY \$740\.23 \/ 200-day avg \$737\.04/,
    );
    assert(text("credit").includes("−54.18 bps"));
    assert($("observationConflict").hidden);
    jump("2026-03-23");
    assert.equal(text("decisionEra"),"Reconstructed Backtest");
    assert.equal(text("observationConflict"),"Breadth + volatility · see outlook");
    click("btnEP");
    assert(!$("observationConflict").hidden);
    click("btnBase");
    jump("2020-03-23");
    assert(text("move").includes("DANGER"));
    click("btnEP");
    assert.match(text("trend"), /PASS110 \/ 126/);
    assert.equal(d.querySelector("#diff [data-inspect=trend] b").textContent, "−1 d");
    click("btnBase");
    assert($("committee").closest("footer"));
    click("committee");
    const memo = d.querySelector(".committee-sheet");
    assert.match(memo.querySelector("pre").textContent, /REPLAY\/2020-03-23/);
    memo.querySelector("header button").click();
    assert.equal(d.activeElement, $("committee"));
    click("copyDate");
    await pause();
    assert.equal(copied, "https://hq.local/history?date=2020-03-23&mode=quant");
    for (const theme of ["daylight", "ft-paper", "obsidian-gold", "original"]) {
      click("themeToggle");
      d.querySelector('[data-choice="' + theme + '"]').click();
      assert.equal(d.documentElement.dataset.theme, theme);
      for (const id of ["returnLive", "labLive", "stressLink", "auditFiles"]) {
        assert.equal(new URL($(id).href).searchParams.get("theme"), theme);
      }
    }
    for(const id of ["growth","triangle","curve","slope"]){
      click(id);
      click("researchTab");
      assert(!$("researchPanel").hidden);
      assert.doesNotMatch(text("sheet"),/2026|2022|NaN|undefined|DATA STALE/);
      assert([...text("sheet").matchAll(/\d{4}-\d\d-\d\d/g)].every(([d])=>d<="2020-03-23"));
      click("dismiss");
    }
    for (const id of [
      "trend",
      "credit",
      "calendar",
      "gate",
      "move",
      "breadth",
      "hero",
    ]) {
      click(id);
      assert($("sheet").open, id);
      assert.equal($("plot").dataset.sessions, "252");
      for (const n of [126, 252, 504, 756, 1260]) {
        d.querySelector('[data-window="' + n + '"]').click();
        assert.equal($("plot").dataset.sessions, String(n));
        assert.equal(
          d.querySelector("#historyGraph time:last-child").dateTime,
          "2020-03-23",
        );
        assert.equal(
          d.querySelector(".coord input").getAttribute("aria-valuetext"),
          "2020-03-23",
        );
      }
      click("dismiss");
    }
    assert.deepEqual(calls, [file]);
    assert.deepEqual(errors, []);
    console.log(
      width,
      mode,
      "· navigation, date snap, allocation, gaps, 7 charts × 5 ranges and 4 observational drawers, shared link, four themes and a single file fetch passed",
    );
    await pause();
    dom.window.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
