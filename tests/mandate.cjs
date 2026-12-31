// Section XV is a scenario matrix, not a file of market observations.
// Synthetic cases here exercise the shipping renderer with the real model.
// The test bridge only exists in JSDOM; it is never shipped with the app.
const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
const symbols = "SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ");
const date = "2026-12-24",
  time = Date.parse("2026-12-26T19:00Z") / 1000;
const dual = {
  day: date,
  slot: 1,
  checked_at: "2026-12-24T22:45:00.000Z",
  state: "verified",
  max_core_bps: 0.00036,
  pending: [],
  divergent: [],
  missing: [],
  checks: symbols.map((symbol) => ({
    symbol,
    day: date,
    yahooDate: date,
    tiingoDate: date,
    yahooSource: "Yahoo Finance",
    tiingoSource: "Tiingo EOD",
    status: 200,
    pending: [],
    divergent: false,
    bps: 0.00036,
  })),
};
const passed = new Set();
function done(n, title) {
  if (!passed.has(n)) console.log(String(n).padStart(2, "0"), title);
  passed.add(n);
}
async function run() {
  const { setup, api, spec } = await import("./helpers.mjs");
  const handler = (await import("../dist/server/index.js")).default;
  Date.now = () => time * 1000;
  const { db, req, env, ctx } = setup();
  const get = (path) => handler.fetch(req(path), env, ctx);
  const live = await (await get("/api/regime-snapshot")).json();
  const html = await (await get("/")).text();
  assert.equal(live.governingPolicy, "base_me");
  assert.equal(live.share_in_force_pct, 0);
  assert(!html.includes("window.__test"));
  const history = await (await get("/api/decision-history")).json();
  const lab = html.replace(
    "boot();",
    "window.__test={snapshotBrief,renderLiving,renderPilot,renderEod,scenarioResult,workbench,committeeText,get:()=>activeBrief, refresh, set:(v,b,q)=>{current=v;bundle=b;eod=q;activeBrief=snapshotBrief(v,b,q,instant(b.serverTime));renderEod(activeBrief);renderPilot(v)}};boot();",
  );
  const errors = [];
  const receipts = () =>
    db.prepare("SELECT COUNT(*) n FROM journal465").get().n;
  for (const width of [390, 1280, 1440]) {
    const log = new VirtualConsole();
    log.on("jsdomError", (e) => errors.push(e.message));
    let online = false,
      requests = 0,
      copied;
    const dom = new JSDOM(lab, {
      url: "https://hq.example.org/?mode=quant&today=brief",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: log,
      beforeParse(w) {
        w.innerWidth = width;
        w.innerHeight = width === 390 ? 844 : 800;
        w.AbortSignal = AbortSignal;
        w.Date.now = Date.now;
        w.HTMLElement.prototype.scrollIntoView = () => {};
        w.scrollTo = () => {};
        w.HTMLDialogElement.prototype.showModal = function () {
          this.open = true;
        };
        w.HTMLDialogElement.prototype.close = function () {
          this.open = false;
        };
        w.navigator.clipboard = {
          writeText: async (value) => {
            copied = value;
          },
        };
        w.fetch = async (path, opts) => {
          requests++;
          assert(!opts?.body);
          if (!online) throw Error("offline");
          if (path === "/api/ledger/verify") return get(path);
          if (path === "/api/decision-history") return Response.json(history);
          if (path === "/api/regime-snapshot") return Response.json(live);
          if (path === "/api/eod-cross-check") return Response.json(dual);
          throw Error("Optional context down");
        };
      },
    });
    try {
      const w = dom.window,
        d = w.document,
        bridge = w.__test;
      const $ = (k) => d.getElementById(k),
        txt = (k) => $(k).textContent;
      const press = (el, key, shiftKey = false) =>
        el.dispatchEvent(
          new w.KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
            shiftKey,
          }),
        );
      await sleep(50);
      assert.deepEqual(errors, []);
      // The research shell must be accessible even before a successful refresh.
      assert(!$("workspace").hidden);
      assert($("positionRecord").hidden && $("hero").hidden);
      assert($("sandboxShortcut").disabled);
      assert.match(txt("continuity"), /Read-only/);
      assert.match(txt("overview"), /Allocation unavailable/);
      assert.match(txt("warnings"), /Target unavailable/);
      assert.equal(txt("sifValue"), "");
      done(1, "No target on first failed read");
      online = true;
      await bridge.refresh();
      await sleep(30);
      assert.equal(txt("eodStatus"), "Feeds Healthy");
      assert.match(
        $("eodStatus").getAttribute("aria-label"),
        /Yahoo \+ Tiingo.*max 0\.00036 bps.*Inspect market data and ledger/,
      );
      for (const audience of ["Client", "Quant"]) {
        $("view" + audience).click();
        $("eodStatus").click();
        assert($("sheet").open);
        const proof = txt(audience === "Client" ? "clientFeeds" : "verificationFeeds");
        assert.match(proof, /Yahoo .*Tiingo/);
        assert.match(proof, audience==="Client"?/0\.0000036%/:/0\.00036 bps/);
        for (let i = 0; i < 20 && txt("receipt").startsWith("Checking"); i++)
          await sleep(10);
        if (audience === "Client") {
          assert(receipts() > 0);
          assert(txt("receipt").includes(receipts() + " of " + receipts() + " verified"));
        } else assert.match(txt("receipt"), /SHA-256 verified/);
        $("dismiss").click();
      }
      assert.equal(d.querySelectorAll("#diff tbody tr").length, 4);
      assert.match(txt("diff"), /Chart.*Dec 23/);
      assert.match(txt("breadth"), /UNAVAILABLE/);
      assert.equal(txt("sifValue"), "0%");
      done(10, "Missing breadth, healthy primary drivers");
      assert.match(txt("marketDay"), /1:00 PM ET/);
      assert.match(bridge.get().obs, /Early close/);
      done(13, "NYSE early close, holiday and DST calendar in backend suite");
      const before = receipts(),
        initialCalls = requests;
      for (const theme of themes) {
        d.documentElement.dataset.theme = theme;
        for (const audience of ["Client", "Quant"]) {
          $("view" + audience).click();
          const plain = audience === "Client";
          assert.equal(txt("eodStatus"), plain?"Prices checked":"Feeds Healthy");
          assert.match($("eodStatus").getAttribute("aria-label"), /Yahoo .*Tiingo/);
          assert.equal(!!$("workbench"), !plain);
          assert.equal(!!$("sandboxShortcut"), !plain);
          if (plain) {
            assert.equal($("rolloff"), null);
          } else {
            $("sandboxShortcut").click();
            assert.match(txt("forwardHead"), /Active target0% equityNext reviewDec 31, 2026/);
            assert.match(txt("forwardHead"), /Scenario projection only/);
            assert.deepEqual(Array.from($("rolloff").querySelectorAll("tbody tr"),row=>Array.from(row.cells,c=>c.textContent)),[
              ["Dec 24Observed","+0.43%","−54.18 bps","Outside band"],
              ["Dec 28","+0.38%","−43.66 bps","Outside band"],
              ["Dec 29","+0.33%","−22.79 bps","Outside band"],
              ["Dec 30","+0.28%","−12.89 bps","Near tie"],
              ["Dec 31Month-end","+0.23%","−4.89 bps","Near tie"]
            ]);
            assert.doesNotMatch(txt("briefEvidence"),/Forward month|Near tie|−4.89/);
            $("exitSandbox").click();
            assert.equal(txt("rolloff"), "");
          }
          if (plain) {assert.match(txt("livingText"),/0% stocks/);assert.doesNotMatch(txt("livingText"), /bp|DMA|T11|C06/);}
          const buttons = d.querySelectorAll("[data-proof]");
          assert.equal(buttons.length, 5);
          for (const btn of buttons) {
            btn.click();
            const dlg = d.querySelector(".proof-sheet");
            assert(dlg.open);
            assert.match(dlg.textContent, /v4\.6\.5/);
            assert.match(dlg.textContent, plain?/Yahoo Finance/:/Yahoo capture/);
            assert.match(dlg.textContent, /Tiingo check/);
            assert.match(
              dlg.querySelector("header strong").textContent,
              plain ? /0% stocks/ : /0%/,
            );
            press(d.activeElement, "Tab");
            assert(dlg.contains(d.activeElement));
            press(d.activeElement, "Escape");
            assert(!dlg.open);
            assert.equal(d.activeElement, btn);
          }
        }
      }
      const sample = (patch = {}, share = 50) => {
        const b = structuredClone(live);
        Object.assign(b.inputs, patch);
        b.daily = api.dailyState(b.inputs);
        b.decisions.base_me.share_in_force_pct = share;
        return [api.viewOf(b, "base_me", time), b];
      };
      const [v, b] = sample();
      const prior = {
        day: "2026-12-23",
        share: 50,
        projection: 50,
        trend: v.result.trend_diff,
        credit: v.result.credit_bps,
        rate: v.result.ratePts,
        cal: v.result.calPts,
        score: 59,
      };
      b.vintage.versions.base_me.prior = prior;
      bridge.set(v, b, dual);
      assert.equal(bridge.get().share, 50);
      assert.match(txt("livingText"), /50% equity/);
      assert($("marketNotice").hidden);
      assert.match(txt("targetCaveat"), /Verify any trades independently/);
      done(2, "Verified quiet close");
      const newYear = {
        ...v,
        result: api.model(v.inputs, "base_me", "2027-01-01"),
      };
      assert.equal(v.result.score, 59);
      assert.equal(newYear.result.score, 64);
      bridge.set(newYear, b, dual);
      assert.match(txt("marketNotice"), /Calendar change only.*50%/);
      assert.match(txt("diff"), /Calendar rollover/);
      done(3, "59 → 64 with fixed core");
      const [shock, bs] = sample({ spy: 620 });
      bs.vintage.versions.base_me.prior = prior;
      bridge.set(shock, bs, dual);
      assert.match(txt("marketNotice"), /updated to 0%.*remains 50%/);
      assert($("eodStatus").classList.contains("green"));
      assert.equal(txt("eodStatus"), "Feeds Healthy");
      assert.equal(
        $("eodStatus").getAttribute("aria-label"),
        "Feeds Healthy · Yahoo + Tiingo (0.0004 bps max Δ) · Inspect market data and ledger",
      );
      done(9, "Separate market shock and healthy feed");
      bridge.set(v, b, dual);
      assert($("marketNotice").hidden);
      assert.equal(receipts(), before);
      done(4, "Faded projection leaves history untouched");
      const due = Date.parse("2027-01-04T21:00Z") / 1000;
      const waiting = {
        ...v,
        decision: {
          ...v.decision,
          pending: { day: "2026-12-31", share: 100, at: due },
        },
      };
      const pending = bridge.snapshotBrief(waiting, b, dual, time);
      assert.match(
        pending.execution,
        /Pending T\+1 execution · Jan 4, 3:45–3:55 PM ET/,
      );
      assert.match(bridge.committeeText(pending), /Pending target · 100%/);
      done(5, "Confirmed change awaiting execution");
      const effective = bridge.snapshotBrief(
        {
          ...v,
          decision: {
            ...v.decision,
            decision_date_et: "2026-12-31",
            share_in_force_pct: 100,
          },
        },
        { ...b, daily: { ...b.daily, calendarDate: "2027-01-04" } },
        null,
        due,
      );
      assert.match(
        effective.execution,
        /Effective today · Execution not verified/,
      );
      done(6, "No broker fill inference");
      const [tiny, tb] = sample({ hyg: -0.0004, lqd: 0 });
      bridge.set(tiny, tb, dual);
      assert.match(txt("livingText"), /−0\.04 bps/);
      assert.equal(tiny.result.credit, false);
      done(7, "Negative sub-basis-point reading");
      const driver = (x) => ({ credit_spread: x, trend_diff: 0.4, epPct: 50 });
      assert.equal(api.thresholdDispute(driver(-0.02), driver(0.03)), null);
      const details = { primary: driver(-0.02), secondary: driver(0.031) };
      details.dispute = api.thresholdDispute(
        details.primary,
        details.secondary,
      );
      assert.equal(details.dispute.delta, 5.1);
      const hold = {
        ...b,
        hold: { details, day: date, message: "Vendor dispute" },
        vintage: { ...b.vintage, verified: "2026-12-23" },
      };
      bridge.set(api.viewOf(hold, "base_me", time), hold, { state: "single" });
      assert.match(txt("disputeNotice"), /verified credit close.*Dec 23.*5.10/);
      assert($("projSummary").hidden);
      assert(!bridge.get().agree);
      assert.equal(bridge.get().share, 50);
      done(8, "Signed dispute across zero, frozen allocation");
      bridge.set({ ...v, health: { ...v.health, stale: true } }, b, {
        state: "single",
      });
      assert.match(txt("disputeNotice"), /Delayed · \d+h.*2026-12-24/);
      done(11, "Delayed observation age");
      bridge.set(v, b, dual);
      $("committee").click();
      const dialog = d.querySelector(".proof-sheet"),
        content = dialog.querySelector("pre").textContent;
      const changed = structuredClone(bs);
      changed.vintage.versions.base_me = {
        revision: 2,
        previous: { ...prior, at: b.lockedAt },
        prior: null,
      };
      bridge.set(shock, changed, dual);
      dialog.querySelector(".proof-content button").click();
      await sleep(5);
      assert.equal(copied, content);
      assert.match(copied, /\/v1\//);
      for (const key of [
        "Snapshot ID",
        "Observation date & session",
        "Mode",
        "Engine v4.6.5",
        "Confirmed target",
        "Execution status",
        "Decisive drivers",
        "Observational context (Zero Authority)",
        "Warnings / caveats",
        "Next eligible review",
      ])
        assert(copied.includes(key));
      const era = " · Decided Nov 30, 2026 · Reconstructed Backtest";
      assert(copied.includes(era));
      assert.doesNotMatch(copied.replace(era,""), /@|account number|CAGR|backtest/i);
      press(dialog, "Escape");
      done(19, "Frozen export across refresh, full fields");
      d.querySelector('[data-proof="credit"]').click();
      const diff = d.querySelector(".proof-sheet details");
      assert.match(diff.textContent, /Compare v1 vs. v2/);
      assert.match(diff.textContent, /v2 .*0% equity/);
      press(diff, "Escape");
      done(12, "Expandable v1 and v2");
      assert.match(txt("diff"), /Engine v4\.6\.5/);
      assert.throws(() =>
        api.validateSnapshot({ ...live, engineVersion: "v4.6.4" }, time),
      );
      done(20, "Incompatible engine rejected");
      bridge.set(v, b, dual);
      $("sandboxShortcut").click();
      assert(!$("sandboxBanner").hidden);
      const move = (id, value) => {
        const el = $(id);
        el.value = String(value);
        el.dispatchEvent(new w.Event("input"));
        el.dispatchEvent(new w.Event("change"));
      };
      move("spyMove", -8);
      assert.equal(txt("hypoValue"), "0% equity");
      move("creditMove", 100);
      assert.equal(txt("hypoValue"), "50% equity");
      $("undoCase").click();
      assert.equal(txt("hypoValue"), "0% equity");
      bridge.set(shock, changed, dual);
      assert(!$("rebaseCase").hidden);
      assert.equal(txt("baseValue"), "50% projected");
      $("rebaseCase").click();
      assert.equal(txt("baseValue"), "0% projected");
      assert.equal($("spyMove").value, "-8");
      $("resetCase").click();
      assert.equal($("spyMove").value, "0");
      $("exitSandbox").click();
      assert($("sandboxBanner").hidden);
      assert.equal(requests, initialCalls);
      assert.equal(receipts(), before);
      done(
        14,
        "Pinned scenario, undo/reset/rebase, zero requests or journal writes",
      );
      online = false;
      await bridge.refresh();
      assert.match(txt("disputeNotice"), /Cached · \d+h/);
      online = true;
      await bridge.refresh();
      assert.equal(txt("eodStatus"), "Feeds Healthy");
      assert($("disputeNotice").hidden);
      done(17, "Offline age and verified recovery");
      assert.deepEqual(errors, []);
    } finally {
      await sleep(80);
      dom.window.close();
    }
  }
  const events = [1, 3, 2].map((id) => ({
    id,
    body: JSON.stringify({
      day: date,
      snapshot_id: "same",
      phase: "Close",
      stamp: "2026-12-24T18:0" + id + ":00Z",
      changes: [{ signal: "Credit" }],
    }),
  }));
  assert.deepEqual(
    api.orderedNotices(events, live).map((x) => x.id),
    [3],
  );
  done(16, "Duplicate and out-of-order notices");
  const replay = await (await get("/history")).text();
  assert.match(
    replay,
    /\.time-machine \.replay-strip\s*\{[^}]*position:\s*sticky/,
  );
  assert.match(replay, /As of /);
  done(15, "Pinned historical date, navigation tested by replay-ui");
  assert.match(html, /min-height:\s*44px/);
  assert.match(html, /max-width:\s*420px/);
  console.log(
    "18 Keyboard & CSS checks only. Device zoom and rendered overflow pending.",
  );
  assert.equal(passed.size, 19);
  const source = fs.readFileSync("worker/model.js");
  const hash = require("node:crypto")
    .createHash("sha256")
    .update(source)
    .digest("hex");
  assert.equal(
    hash,
    "cf26e6942359b2a53e52ef914aaa36a7d409efaf1273ea94261abebc539e5a00",
  );
  console.log("Frozen model", hash, spec.engineVersion);
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
