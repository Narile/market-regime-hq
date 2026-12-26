const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const wait = () => new Promise((done) => setTimeout(done, 45));
(async () => {
  Date.now = () => Date.parse("2026-12-25T19:00Z");
  const { api, setup } = await import("./helpers.mjs");
  const { env, ctx, req, db } = setup();
  const capture = require("../evidence/sectors.json");
  const series = Object.fromEntries(
    capture.sectors.map((s) => [
      s.symbol,
      new Map(capture.dates.map((d, i) => [d, { close: s.values[i] }])),
    ]),
  );
  const sampleBreadth = {
    ...api.sectorResult(capture.dates.at(-1), series),
    source: "Yahoo Finance",
  };
  db.prepare("INSERT INTO breadth_cache VALUES(1,?,?,?)").run(
    sampleBreadth.day,
    Date.now() / 1000,
    JSON.stringify(sampleBreadth),
  );
  const handler = (await import("../dist/server/index.js")).default;
  const get = async (path, v) => handler.fetch(req(path, v), env, ctx);
  const html = await (await get("/")).text();
  const errors = [];
  const log = new VirtualConsole();
  log.on("jsdomError", (e) => {
    errors.push(e.message);
    console.error(e.message.slice(0, 230));
  });
  for (const width of [390, 768, 1200]) {
    let clip = "";
    const dom = new JSDOM(html, {
      url: "https://hq.example.org/",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: log,
      beforeParse(w) {
        w.scrollTo = () => {};
        w.innerWidth = width;
        w.fetch = (p, o) => get(p, o?.body ? JSON.parse(o.body) : null);
        w.AbortSignal = AbortSignal;
        w.navigator.clipboard = { writeText: async (t) => (clip = t) };
        w.Date.now = () => Date.parse("2026-12-25T19:00Z");
        w.HTMLElement.prototype.scrollIntoView = function () {};
        w.HTMLDialogElement.prototype.showModal = function () {
          this.open = true;
        };
        w.HTMLDialogElement.prototype.close = function () {
          this.open = false;
        };
      },
    });
    const win = dom.window,
      d = win.document,
      $ = (id) => d.getElementById(id),
      text = (k) => $(k).textContent;
    const click = async (id) => {
      $(id).click();
      await wait();
    };
    await wait();
    assert.equal($("hero").hidden, false);
    assert.match(text("sifValue"), /^0% Equity/);
    assert.equal(text("sifDecided"), "2026-11-30");
    assert.equal(text("sifNext"), "2026-12-31");
    assert($("sifValue").compareDocumentPosition($("projSummary")) & 4);
    assert.equal(text("scoreVal"), "59");
    await click("btnEP");
    assert.match(text("sifValue"), /^50% Equity/);
    await click("copy");
    assert.match(
      clip,
      /^Reading date .*Extra-Patient \(ME\).*\nShare in Force · 50%/,
    );
    await click("btnBase");
    await click("qa");
    assert.match(text("qaResult"), /^10\/10/, text("qaResult"));
    const ban =
      /\b(OPEN|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Full Risk-On|Constructive|Macro Overlay|T63|T74|T02|Vol-Target Washout|Volatility washout|Momentum thrust|Previous T74 state|Max RV|SPY 28d)\b/i;
    assert.equal(d.querySelectorAll("#radar button").length, 3);
    assert.match(text("breadth"), /C06 · Sector Breadth/);
    assert.match(text("breadth"), /3 \/ 9 > 50-DMA/);
    assert.match(text("breadth"), /NORMAL/);
    assert.match(text("breadth"), /0 pts/);
    assert.ok(
      text("breadth").includes(
        "Informational cue for waiting/new cash only (up to 25% tranche, 63d) — never overrides Core.",
      ),
    );
    await click("breadth");
    assert.equal(d.querySelectorAll(".sector-table tbody tr").length, 9);
    assert.match(text("dialogBody"), /XLI/);
    assert.match(text("dialogBody"), /166\.3814/);
    await click("dismiss");
    assert.match(text("move"), /QUIET/);
    assert.match(text("move"), /14\.82 vs\. 17\.74/);
    assert.match(text("move"), /82\.73 vs\. 90\.95/);
    assert.match(text("move"), /2 MOVE gaps/);
    assert.match(text("cohort"), /100% FDRXX/);
    assert.match(text("yearFlag"), /OFF \(Arms Jan 1, 2027\)/);
    assert.match(text("sepFlag"), /OFF/);
    assert.match(text("fill"), /T\+1 close, 3:45–3:55 PM ET/);
    assert.equal(d.title.endsWith("v4.6.1"), true);
    const credit = text("credit");
    await click("edit");
    assert.equal($("in_spy").value, "740.23");
    assert.equal($("in_vixMA").value, "17.74");
    assert.equal($("in_moveMA").value, "90.95");
    assert.equal($("in_credit_sma200").value, "0.7301");
    assert.equal(credit, text("credit"));
    assert.equal($("basis").selectedOptions[0].textContent, "Adjusted returns");
    $("in_spy").value = "720.11805";
    $("in_spy").dispatchEvent(new win.Event("input", { bubbles: true }));
    $("in_spy").dispatchEvent(new win.Event("focusout", { bubbles: true }));
    assert.equal($("in_spy").value, "720.12");
    await click("exitSim");
    assert.match(text("gate"), /12:59:00 ET/);
    assert.match(text("presets"), /Red Core \+ Rate Stress \(T65 >80%\)/);
    assert.doesNotMatch(text("fields"), ban);
    for (const name of [
      "alerts",
      "settings",
      "trend",
      "credit",
      "move",
      "audit",
      "gate",
    ]) {
      await click(name);
      assert($("sheet").open);
      assert.match(text("dialogContext"), /Share in Force · 0%/);
      assert.doesNotMatch(text("dialogBody"), ban);
      if ($("plot")) assert.match(text("plot"), /252 NYSE dates/);
      if (name === "settings")
        assert($("dialogBody").querySelector('a[href="/api/ledger.csv"]'));
      if (["audit", "move", "credit"].includes(name)) {
        d.dispatchEvent(
          new win.KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
      } else await click("dismiss");
      assert(!$("sheet").open);
    }
    let n = 0;
    for (const button of d.querySelectorAll("[data-preset]")) {
      button.click();
      await wait();
      assert.equal(Number(text("scoreVal")), [59, 64, 100, 78, 67, 11][n++]);
      assert.match(text("breadth"), /Observed · 2026-12-24/);
      assert.match(text("breadth"), /3 \/ 9 > 50-DMA/);
      if (n === 2) {
        assert.match(text("yearFlag"), /ACTIVE/);
        assert.match(text("calStatus"), /15\/15/);
      }
      if (n === 5) {
        assert.match(text("sepFlag"), /VETO/);
        assert.match(text("yearFlag"), /OFF/);
      }
      assert.match(text("warnings"), /SIMULATOR — INVENTED INPUTS/);
      assert.doesNotMatch(d.querySelector("main").textContent, ban);
      await click("copy");
      assert.doesNotMatch(clip, ban);
      assert.match(clip, /^SIMULATOR/);
    }
    await click("moveTest");
    assert.match(text("move"), /MOVE MISSING/);
    await click("staleTest");
    await click("copy");
    assert.match(clip, /^STALE FEED.*\nSIMULATOR — INVENTED INPUTS\n/);
    assert.match(clip, /WITHDRAWN/);
    await click("exitSim");
    assert.equal(text("scoreVal"), "59");
    assert.equal(db.prepare("SELECT COUNT(*) n FROM book45").get().n, 2);
    const sample = { trend_diff: 0.08, credit_spread: -0.2, epPct: 60 };
    db.prepare(
      "INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)",
    ).run(
      "2026-12-31",
      Date.now() / 1000,
      JSON.stringify({
        primary: sample,
        secondary: { ...sample, trend_diff: -0.03 },
      }),
    );
    await click("sync");
    assert.match(
      text("warnings"),
      /VENDOR DISCREPANCY — MANUAL VERIFICATION REQUIRED/,
    );
    assert.match(text("sifValue"), /Withdrawn/);
    await click("copy");
    assert.match(clip, /^STALE FEED.*\nVENDOR DISCREPANCY/);
    await click("settings");
    assert.match(text("dialogBody"), /Yahoo · SPY gap/);
    assert.equal($("reviewPrices"), null);
    db.exec("DELETE FROM discrepancies46");
    dom.window.close();
    console.log(
      "DOM",
      width,
      "· modes, dates, 10/10 checks, 8 dialogs, C06 details, Escape, calendar pills, simulator precision, T11 averages, missing data, discrepancy warning and clipboard passed",
    );
  }
  assert.deepEqual(errors, []);
})().catch((e) => {
  console.error(e.stack?.slice(0, 600));
  process.exit(1);
});
