const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const getCopy = Function(
  require("node:fs").readFileSync("app/client-trend.js", "utf8") +
    "\nreturn getClientTrendCopy;",
)();
for (const distance of [0, 0.15, 2]) {
  assert.deepEqual(getCopy(true, distance), {
    headline: "Uptrend",
    subtitle: "Holding just above its long-term average",
  });
}
assert.equal(
  getCopy(true, 2.00001).subtitle,
  "Comfortably above its long-term average",
);
assert.deepEqual(getCopy(false, -0.0001), {
  headline: "Downtrend",
  subtitle: "Below its long-term average",
});
const file = "/data/history_daily_v465.json.gz";
const pause = () => new Promise((r) => setTimeout(r, 20));
async function run() {
  const { setup } = await import("./helpers.mjs");
  const { env, ctx, req } = setup();
  const { default: handler } = await import("../dist/server/index.js");
  const read = (p) => handler.fetch(req(p), env, ctx);
  const html = await (await read("/history")).text();
  const archive = await (await read(file)).arrayBuffer();
  for (const [width, mode] of [
    [390, "client"],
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
          fetch: (p) => {
            calls.push(p);
            return Promise.resolve(new Response(archive));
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
    assert.equal($("asOfDate").min, "2007-07-11");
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
    jump("2007-07-11");
    assert.equal(text("sifValue"), "—");
    assert($("prevDay").disabled && $("prevMonth").disabled);
    click("trend");
    assert.equal($("plot").dataset.sessions, "1");
    click("dismiss");
    jump("2010-10-11");
    assert(
      text("gate").includes("Data unavailable") &&
        text("audit").includes("Data unavailable"),
    );
    jump("2026-11-11");
    assert(text("move").includes("Data unavailable"));
    jump("2026-12-24");
    assert.equal(text("sifValue"), "0%");
    assert.equal(text("projectedPct"), "50%");
    assert(text("audit").includes("59 AMBER"));
    assert(text("move").includes("53d"));
    assert(text("gate").includes("5.032%"));
    assert(text("breadth").includes("3 of 9"));
    assert($("nextMonth").disabled && $("nextDay").disabled);
    click("viewQuant");
    click("btnEP");
    assert.equal(text("sifValue"), "50%");
    assert(text("trend").includes("104 / 126"));
    click("btnBase");
    click("viewClient");
    assert(text("credit").includes("Cautious"));
    const wording = (headline, subtitle) => {
      const card = $("trend");
      assert.equal(card.querySelectorAll(".pill").length, 1);
      assert.equal(card.querySelector(".pill").textContent, headline);
      assert.equal(card.dataset.tone, headline === "Uptrend" ? "green" : "red");
      assert.equal(card.querySelector(".trend-copy").textContent, subtitle);
      assert.doesNotMatch(text("trend"), /%|200[- ]|DMA|PASS|FAIL|Near-Tie|\$/);
    };
    wording("Uptrend", "Holding just above its long-term average");
    jump("2026-11-04");
    wording("Uptrend", "Comfortably above its long-term average");
    jump("2020-03-23");
    wording("Downtrend", "Below its long-term average");
    click("btnEP");
    wording(
      "Uptrend",
      "Below its long-term average, but the longer trend still holds",
    );
    jump("2023-02-17");
    wording(
      "Downtrend",
      "Back to its average or higher, but the longer trend is still down",
    );
    click("btnBase");
    jump("2026-12-24");
    click("viewQuant");
    assert.match(
      text("trend"),
      /PASS\+0\.43%SPY \$740\.23 \/ 200-day avg \$737\.04/,
    );
    assert(text("credit").includes("−54.18 bp"));
    jump("2020-03-23");
    assert(text("move").includes("DANGER"));
    click("copyDate");
    await pause();
    assert.equal(copied, "https://hq.local/history?date=2020-03-23&mode=quant");
    for (const theme of ["daylight", "cockpit", "private-wealth", "original"]) {
      click("themeToggle");
      d.querySelector('[data-choice="' + theme + '"]').click();
      assert.equal(d.documentElement.dataset.theme, theme);
    }
    for (const id of [
      "trend",
      "credit",
      "audit",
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
      "· navigation, date snap, allocation, gaps, all 8 drawers × 5 ranges, shared link, four themes and a single file fetch passed",
    );
    await pause();
    dom.window.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
