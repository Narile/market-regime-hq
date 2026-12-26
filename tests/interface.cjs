const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const wait = () => new Promise((done) => setTimeout(done, 45));
(async () => {
  Date.now = () => Date.parse("2026-12-25T19:00Z");
  const { setup } = await import("./helpers.mjs");
  const { env, ctx, req, db } = setup();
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
    assert.equal(d.querySelectorAll("#radar button").length, 2);
    assert.match(text("move"), /0\.048/);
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
      await click("dismiss");
    }
    let n = 0;
    for (const button of d.querySelectorAll("[data-preset]")) {
      button.click();
      await wait();
      assert.equal(Number(text("scoreVal")), [59, 64, 100, 78, 67, 11][n++]);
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
      "· modes, dates, 10/10 checks, 7 dialogs, simulator, missing data, discrepancy warning and clipboard passed",
    );
  }
  assert.deepEqual(errors, []);
})().catch((e) => {
  console.error(e.stack?.slice(0, 600));
  process.exit(1);
});
