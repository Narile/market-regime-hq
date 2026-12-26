const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const wait = () => new Promise((done) => setTimeout(done, 45));
(async () => {
  Date.now = () => Date.parse("2026-12-26T19:00Z");
  const { api, setup } = await import("./helpers.mjs");
  const { env, ctx, req, db } = setup();
  const capture = require("../evidence/sectors.json");
  const series = Object.fromEntries(
    capture.sectors.map((s) => [
      s.symbol,
      new Map(capture.dates.map((d, i) => [d, { close: s.values[i] }])),
    ]),
  );
  for (const s of Object.values(series)) s.source = "Yahoo Finance";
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
    let clip = "",
      mockEod,
      mockLive,
      mockSector;
    const dom = new JSDOM(html, {
      url: "https://hq.example.org/",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: log,
      beforeParse(w) {
        w.scrollTo = () => {};
        w.innerWidth = width;
        w.fetch = (p, o) =>
          mockLive && p === "/api/regime-snapshot"
            ? Response.json(mockLive)
            : mockSector && p === "/api/sector-breadth"
              ? Response.json(mockSector)
              : mockEod && p === "/api/eod-cross-check"
                ? Response.json(mockEod)
                : get(p, o?.body ? JSON.parse(o.body) : null);
        w.AbortSignal = AbortSignal;
        w.navigator.clipboard = { writeText: async (t) => (clip = t) };
        w.Date.now = () => Date.parse("2026-12-26T19:00Z");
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
    for (let i = 0; i < 30 && $("hero").hidden; i++) await wait();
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
    assert.match(
      text("breadth"),
      /9 legacy SPDRs .*excludes post-2015 XLRE and post-2018 XLC/,
    );
    assert.match(text("qaResult"), /✓ Ledger CSV/);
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
    assert.match(text("qaResult"), /T11 hold after calm VIX/);
    assert.equal($("move").querySelector(".pill").textContent, "ACTIVE (63d)");
    assert.ok(
      text("move").includes(
        "53 sessions left (started 2026-12-10 · last re-triggered 2026-12-16) · T65 clear · conditional tailwind",
      ),
    );
    assert.match(text("move"), /14\.82 vs\. 17\.74/);
    assert.match(text("move"), /82\.73 vs\. 90\.95/);
    assert.match(text("move"), /2 MOVE gaps/);
    assert.match(text("cohort"), /100% FDRXX/);
    assert.match(text("yearFlag"), /OFF \(Arms Jan 1, 2027\)/);
    assert.match(text("sepFlag"), /OFF/);
    assert.match(text("fill"), /T\+1 close, 3:45–3:55 PM ET/);
    assert.equal(d.title.endsWith("v4.6.5"), true);
    assert.equal(
      text("eodStatus"),
      "Tiingo key not configured — single-feed mode",
    );
    const verified = {
      state: "verified",
      day: "2026-12-24",
      checked_at: "2026-12-24T22:31:00.000Z",
      pending: [],
      missing: [],
      divergent: [],
      max_core_bps: 3.145,
      checks: "SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY"
        .split(" ")
        .map((symbol, i) => ({
          symbol,
          day: "2026-12-24",
          yahooDate: "2026-12-24",
          tiingoDate: "2026-12-24",
          yahooSource: "Yahoo Finance",
          tiingoSource: "Tiingo EOD",
          status: 200,
          bps: i === 2 ? 3.145 : 0,
          pending: [],
          divergent: false,
        })),
    };
    mockEod = verified;
    const key = "regime:465:verified",
      saved = win.localStorage.getItem(key);
    assert(saved);
    assert.match(
      text("sifValue"),
      /100% FDRXX \(Fidelity Government Cash Reserves\)/,
    );
    for (const mutate of [
      (b) => (b.decisions.extra_patient_me.share_in_force_pct = 75),
      (b) => (b.projections.base_me = 150),
      (b) => (b.inputs.epPassCount = -1),
      (b) => (b.inputs.y10 = 0),
      (b) => (b.diagnostics.credit.HYG.start_adj = -3),
      (b) =>
        (b.decisions.base_me.pending = {
          day: "2026-12-31",
          share: 100,
          at: 0,
          lockedAt: b.lockedAt,
        }),
    ]) {
      mockLive = JSON.parse(saved);
      mutate(mockLive);
      await click("sync");
      assert.match(text("warnings"), /DATA QUARANTINED — INVALID PAYLOAD · .+/);
      assert.match(text("sifValue"), /^0% Equity/);
      assert.match(text("fill"), /locks suspended/i);
      assert.equal(win.localStorage.getItem(key), saved);
      assert.doesNotMatch(text("eodStatus"), /Verified/);
    }
    mockLive = null;
    mockSector = structuredClone(sampleBreadth);
    mockSector.state = "WASHOUT";
    mockSector.count = 0;
    await click("sync");
    assert.match(text("breadth"), /NORMAL/);
    mockSector.sectors[3].day = "2026-12-23";
    await click("sync");
    assert.match(text("breadth"), /UNAVAILABLE/);
    assert.match(text("warnings"), /C06 XLI/);
    mockSector = null;
    mockEod = structuredClone(verified);
    mockEod.checks.at(-1).tiingoDate = "2026-12-23";
    await click("sync");
    assert.match(text("warnings"), /XLY ETF/);
    assert.match(text("breadth"), /UNAVAILABLE/);
    assert.doesNotMatch(text("eodStatus"), /Verified/);
    mockEod = verified;
    await click("sync");
    assert.match(
      text("eodStatus"),
      /Dual-Feed Verified \(Yahoo \+ Tiingo\) · max 3.15 bps/,
    );
    assert.match(text("feedLine"), /^Yahoo \+ Tiingo · Adjusted closes/);
    await click("qa");
    assert.match(text("qaResult"), /9\/10.*differs/); // injected verified badge versus a single-feed CSV
    await click("settings");
    assert.match(text("dialogBody"), /LQD3.145 bps/);
    await click("dismiss");
    mockEod = {
      ...verified,
      checks: verified.checks.map((q) => ({
        ...q,
        bps: ["SPY", "XLB"].includes(q.symbol) ? 30 : 0,
        divergent: ["SPY", "XLB"].includes(q.symbol),
        pending: q.symbol === "HYG" ? [verified.day] : [],
      })),
      max_core_bps: 30,
      state: "warning",
      pending: ["HYG"],
      divergent: ["XLB", "SPY"],
    };
    await click("sync");
    assert.match(
      text("warnings"),
      /DATA DIVERGENCE — VERIFY BEFORE T\+1 · XLB, SPY/,
    );
    assert.match(text("warnings"), /EX-DIV SYNC PENDING · HYG/);
    await click("copy");
    assert.match(clip, /EX-DIV SYNC PENDING/);
    assert.match(text("sifValue"), /^0% Equity/);
    assert.equal(text("scoreVal"), "59");
    mockEod = { day: verified.day, state: "single" };
    await click("sync");
    assert.equal(text("eodStatus"), "1-Feed (Yahoo only)");
    assert.match(text("feedLine"), /^Yahoo Finance · Free feed/);
    assert.equal(text("warnings"), "");
    mockEod = null;
    const credit = text("credit");
    await click("edit");
    const fill = (id, value) => {
      const input = $(id);
      input.value = value;
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      input.dispatchEvent(new win.Event("focusout", { bubbles: true }));
    };
    const live = () => {
      assert.equal($("exitSim"), null);
      assert.doesNotMatch(text("warnings") + text("feedLine"), /SIMULATOR/);
      assert.match(text("ageBadge"), /Reading .*Locked close/);
      assert.equal(text("credit"), credit);
    };
    live();
    await click("copy");
    assert.match(clip, /^Reading date/);
    await click("sync");
    live();
    for (const id of [
      "in_spy",
      "in_spy_sma200",
      "in_epPct",
      "in_hyg",
      "in_lqd",
      "in_t65_pct",
      "in_move",
      "in_vix",
      "in_moveMA",
      "in_vixMA",
      "in_date",
      "basis",
    ]) {
      const original = $(id).value;
      fill(
        id,
        id === "basis" ? "ratio" : id === "in_date" ? "2027-01-01" : "45.01",
      );
      assert.match(text("warnings"), /SIMULATOR — INVENTED INPUTS/);
      fill(id, original);
      live();
    }
    fill("in_spy", "740.23001");
    assert.match(text("move"), /ACTIVE \(63d\).*53 sessions left/);
    assert.match(text("move"), /Shadow-Tracked Radar · 0% Live Weight/);
    const rate = $("in_t65_pct").value;
    fill("in_t65_pct", "80.01");
    assert.match(text("move"), /NEUTRALIZED BY T65/);
    fill("in_t65_pct", "80");
    assert.match(text("move"), /T65 clear/);
    fill("in_t65_pct", rate);
    fill("in_move", "");
    fill("in_spy", "740.23");
    assert.match(text("warnings"), /SIMULATOR/);
    fill("in_move", "82.73");
    live();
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
    assert.equal(
      win.getComputedStyle(d.querySelector('[data-preset="5"]')).whiteSpace,
      "nowrap",
    );
    assert.match(text("presets"), /Red Core \+ T65 >80%/);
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
    assert.match(
      clip,
      /^STALE — NEW LOCKS SUSPENDED.*\nSIMULATOR — INVENTED INPUTS\n/,
    );
    assert.match(clip, /Share in Force · 0%/);
    await click("exitSim");
    assert.equal(text("scoreVal"), "59");
    assert.equal(db.prepare("SELECT COUNT(*) n FROM book45").get().n, 2);
    const sample = { trend_diff: 0.08, credit_spread: -0.2, epPct: 60 };
    db.prepare(
      "INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)",
    ).run(
      "2026-12-24",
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
    assert.match(text("sifValue"), /^0% Equity/);
    await click("copy");
    assert.match(clip, /^STALE — NEW LOCKS SUSPENDED.*\nVENDOR DISCREPANCY/);
    await click("settings");
    assert.match(text("dialogBody"), /Yahoo · SPY gap/);
    assert.equal($("reviewPrices"), null);
    db.exec("DELETE FROM discrepancies46");
    dom.window.close();
    console.log(
      "DOM",
      width,
      "· modes, dates, 10/10 checks, 8 dialogs, C06 details, Escape, calendar pills, Tiingo status and warnings, edit and undo, V6, simulator precision, T11 rolling hold and averages, missing data, discrepancy warning and clipboard passed",
    );
  }
  assert.deepEqual(errors, []);
})().catch((e) => {
  console.error(e.stack?.slice(0, 600));
  process.exit(1);
});
