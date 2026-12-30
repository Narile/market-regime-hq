// I5 / I6: isolate failed market context from the verified model and target.
const { JSDOM, VirtualConsole } = require("jsdom"),
  assert = require("node:assert/strict");
(async () => {
  const fixture = await require("./ui-fixture.cjs")(),
    { get, db, faults } = fixture;
  const { intelligenceSnapshot } = await import("../worker/intelligence.js");
  const last = require("../seed/intelligence-65.json").rows.at(-1),
    table = require("../seed/cond_probs_v215.json");
  const html = await (await get("/", "quant")).text();
  const { readFileSync } = require("node:fs");
  const dates = ["2026-12-23", "2026-12-24", "2026-12-28"];
  const closedDay = Function(
    "dates",
    "indexByDay",
    readFileSync("app/intelligence-live.js", "utf8") +
      ";return intelligenceClose;",
  )(dates, new Map(dates.map((day, i) => [day, i])));
  const preview = { day: dates[2], lastLocked: dates[1], locked: false };
  assert.equal(closedDay(preview), dates[1]);
  assert.equal(closedDay({ ...preview, lastLocked: dates[0] }), null);
  assert.equal(closedDay({ ...preview, locked: true }), dates[2]);
  for (const fault of ["batch-quant", "batch-client", "iwm", "real", "all", "bad-data", "suppression"]) {
    const errors = [],
      vc = new VirtualConsole();
    vc.on("jsdomError", (e) => errors.push(e.message.slice(0, 80)));
    const dom = new JSDOM(html, {
      url: fault==="batch-client"?"https://hq.test/?mode=client":"https://hq.test/",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      beforeParse(w) {
        w.Date.now = Date.now;
        w.HTMLElement.prototype.scrollIntoView = w.scrollTo = () => {};
        w.HTMLDialogElement.prototype.showModal = function () {
          this.open = true;
        };
        w.HTMLDialogElement.prototype.close = function () {
          this.open = false;
        };
        w.fetch = async (p) => {
          if (p === "/api/eod-cross-check")
            return Response.json(require("./verified-close.cjs")());
          if (p !== "/api/intelligence-snapshot") return get(p, "quant");
          if (fault === "all")
            return Response.json({ error: "offline" }, { status: 503 });
          const r = structuredClone(last);
          // Supply the same dated row the production build joins to the old tape.
          r.macro = structuredClone(require("../seed/macro-66.json").rows.at(-1));
          if(fault.startsWith("batch-")){
            r.inputs.vix_ratio=null;
            r.macro[1][1]=8;
            r.macro[3][1]="2026-12-11";
          }
          if (fault === "real") {
            for (const k of [0,1,3]) r.macro[k][0]=null;
            r.macro[6]=null;
          }
          if (fault === "real")
            Object.assign(r.inputs, {
              real_yield: null,
              real_date: null,
              real_lag: null,
            });
          if (fault === "iwm")
            Object.assign(r.inputs, {
              iwm_status: "unavailable",
              iwm_spy: null,
            });
          const parsed = intelligenceSnapshot(r, table);
          if (fault === "bad-data") parsed.allocation_authority_pct = 50;
          if (fault === "suppression")
            parsed.matched_config = {
              id: "LOW_N",
              n_ep: 14,
              suppressed: false,
              ret5: 22.77,
            };
          return Response.json(parsed);
        };
      },
    });
    try {
      const d = dom.window.document,
        $ = (id) => d.getElementById(id),
        txt = (id) => $(id).textContent;
      for (
        let i = 0;
        i < 60 &&
        (!txt("intelligence") || txt("eodStatus") !== "Feeds Healthy");
        i++
      )
        await new Promise((r) => setTimeout(r, 32));
      assert.deepEqual(errors, []);
      assert.deepEqual(faults, []);
      if(fault.startsWith("batch-")){
        for (const contextual of [/INCOMPLETE EVIDENCE/,/attention level too low/,/Three-month volatility missing/,/Term premium · 2026-12-11 · 8 sessions/]) assert.match(txt("intelligence"),contextual);
        assert.doesNotMatch(txt("intelligence"), /options\.vix3m|THREEFYTP10/);
        assert.match(txt("overview"),/Missing data may understate risk/);
        assert.equal($("overviewAlert").hidden,true);
        assert.match(d.querySelector('.ov-domain[data-key="vol"]').textContent,/Reading incomplete/);
        // Only the qualifier aged out. The combined forecast must still be
        // excluded, but do not label a current real-yield print as stale.
        assert.match(txt("macro10"),/Real yield current · Premium unavailable/);
        assert.match(txt("macro10"),/INCOMPLETE EVIDENCE · Forecast excluded/);
        assert.doesNotMatch(txt("macro10"),/STALE — HALTED/);
        assert.match(txt("macro10"),/Term Prem.*0.88%.*Dec 11/);
        assert.match(txt("macro11"),/Watch/);
        continue;
      }
      assert.equal(txt("eodStatus"), "Feeds Healthy");
      assert.equal(txt("sifValue"), "0%");
      assert.equal(txt("projectedPct"), "50%");
      if (fault === "iwm" || fault === "real") {
        assert.match(txt("intelligence"), /Dec 24 close · Day 2/);
        assert.equal(d.querySelectorAll(".intel-caution").length, 1);
        assert.match(txt("macro11"), /Watch/);
        assert.match(txt("macro10"), fault==="real"?/STALE — HALTED/:/Alert/);
        if (fault === "real") assert.match(txt("macro10"), /Real yield unavailable/);
        assert.match(
          d.querySelector(".intel-caution").textContent,
          fault === "iwm" ? /Small-company check unavailable/ : /Real yield unavailable/,
        );
      } else if (fault === "suppression") {
        $("intelEvidence").click();
        assert.match(
          txt("dialogBody"),
          /Insufficient Historical Evidence — Suppressed/,
        );
        assert.doesNotMatch(d.querySelector(".conditional-study").textContent, /\d%|22.77/);
      } else assert.match(txt("intelligence"), /Market outlook unavailable/);
      console.log(
        fault,
        txt("eodStatus"),
        txt("sifValue"),
        txt("projectedPct"),
        "pass",
      );
    } finally {
      dom.window.close();
    }
  }
  db.close();
})().catch((e) => {
  console.error(e.message.slice(0, 150));
  process.exitCode = 1;
});
