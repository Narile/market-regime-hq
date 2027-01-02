const checkDrivers = require("./client-drivers.cjs");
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
      new Map(capture.dates.map((d, i) => [d, { close: s.values[i], adj: s.values[i] }])),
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
  let ownerSession = false;
  const get = async (path, v) =>
    handler.fetch(
      req(
        path,
        v,
        ownerSession
          ? { "oai-authenticated-user-email": "owner@example.org" }
          : {},
      ),
      env,
      ctx,
    );
  const html = await (await get("/")).text();
  const errors = [];
  const log = new VirtualConsole();
  log.on("jsdomError", (e) => {
    errors.push(e.message);
    console.error(e.message.slice(0, 230));
  });
  for (const width of [390, 768, 1200, 1280, 1440]) {
    let networkCalls = 0;
    let shortHistory = false;
    let clip = "",
      mockEod,
      mockLive,
      mockReceipt,
      mockTriangle,
      mockSlope,
      mockCurve,
      mockGrowth,
      mockSector;
    // Assert numerical parity inside the isolated fixture without rendering the retired composite.
    const dom = new JSDOM(html.replace("function deskSummary() {","window.testScore=()=>current.result.score; function deskSummary() {"), {
      url: "https://hq.example.org/?today=a", // Guide has its own suite: tests/guide.cjs
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: log,
      beforeParse(w) {
        w.scrollTo = () => {};
        w.innerWidth = width;
        w.innerHeight = width === 390 ? 844 : 800;
        w.fetch = (p, o) => {
          networkCalls++;
          if (mockSlope && p === "/api/yield-curve") return Response.json(mockSlope);
          if (mockCurve && p === "/api/vix-curve-radar") return Response.json(mockCurve);
          if (mockTriangle && p === "/api/corr-triangle") return Response.json(mockTriangle);
          if (mockGrowth && p === "/api/growth-dollar") return Response.json(mockGrowth);
          return shortHistory && p.startsWith("/api/chart/CORE_TREND")
            ? Response.json({
                recent: require("../seed/charts.json").CORE_TREND.slice(-200),
              })
            : mockReceipt && p === "/api/ledger/verify"
              ? Response.json(mockReceipt)
              : mockLive && p === "/api/regime-snapshot"
                ? Response.json(mockLive)
                : mockSector && p === "/api/sector-breadth"
                  ? Response.json(mockSector)
                  : mockEod && p === "/api/eod-cross-check"
                    ? Response.json(mockEod)
                    : get(p, o?.body ? JSON.parse(o.body) : null);
        };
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
      for (let i = 0; i < 70; i++) {
        await wait();
        if (id === "qa" && text("qaResult").startsWith("Checking")) continue;
        if (id === "sync" && $("sync").disabled) continue;
        if (id === "alerts" && !$("alertWatch")) continue;
        if (id === "savePolicy" && $("sheet").open) continue;
        break;
      }
    };
    for (let i = 0; i < 30 && $("hero").hidden; i++) await wait();
    assert.equal($("hero").hidden, false);
    if (width === 390) {
      ownerSession = true;
      await click("sync");
      await click("settings");
      assert.equal($("savePolicy"), null);
      assert.equal(text("basePolicy"), "Governing Policy");
      assert.equal(text("epPolicy"), "Comparison Only");
      assert.equal(text("sifValue"), "0%");
      await click("dismiss");
      ownerSession = false;
      await click("sync");
      await click("settings");
      assert.equal($("savePolicy"), null);
      await click("dismiss");
    }
    assert.match(text("sifValue"), /^0%$/);
    assert.equal(text("sifDecided"), "Nov 30");
    assert.equal(text("decisionEra"), "Reconstructed Backtest");
    assert.match(text("move"), /Active Hold \(Day 11 of 63\) · Started 2026-12-10/);
    assert.equal($("audit"),null);
    assert.doesNotMatch(d.body.innerText || text("dashboard"),/Context score|Overall Market Mood/i);
    assert.equal(text("sifNext"), "Dec 31");
    assert.equal($("sifDecided").dateTime, "2026-11-30");
    assert.equal($("sifNext").dateTime, "2026-12-31");
    assert.equal(d.querySelector("header h1").textContent, "Market Regime HQ");
    assert.equal(d.querySelectorAll("#modes small").length, 2);
    assert.equal($("ageBadge"), null);
    assert.equal($("transitionLine"), null);
    assert.equal(text("btnBase"), "Month-EndGoverning Policy");
    assert.equal(text("btnEP"), "Low-TurnoverComparison Only");
    assert($("modes").closest("header"));
    for (const id of [
      "themeToggle",
      "alerts",
      "settings",
      "copy",
      "simToggle",
      "sync",
    ])
      assert($(id).closest("footer"));
    assert.equal(
      d.querySelector(".release").textContent,
      "UI v7.4.1-boardEngine v4.6.5",
    );
    assert.equal(
      [...d.querySelectorAll("button")].filter(
        (b) => b.textContent.trim() === "×",
      ).length,
      0,
    );
    assert($("sim").hidden);
    assert.equal($("simToggle").getAttribute("aria-expanded"), "false");
    assert($("sifValue").compareDocumentPosition($("projSummary")) & 4);
    assert.equal(String(win.testScore()), "59");
    assert.equal($("copy").nextElementSibling, $("committee"));
    assert($("simToggle").querySelector("svg.dock-icon + svg"));
    for (const label of ["Exit print view", "Print view"]) {
      await click("brief");
      assert.equal(text("brief"), label);
      assert($("brief").querySelector("svg.dock-icon"));
    }
    await click("btnEP");
    assert.equal(text("sifModeLabel"), "Comparison Only");
    assert.equal(text("posture"), "NON-BINDING");
    assert.equal(text("cashLabel"), "50%");
    assert.equal(
      $("allocationBar").style.getPropertyValue("--confirmed-equity"),
      "50%",
    );
    assert.equal(text("projectionNote"), "No projected change.");
    assert(!text("projectionNote").startsWith("Effective"));
    await click("hero");
    assert.match(text("dialogBody"), /Low-Turnover Model/);
    await click("dismiss");
    assert.match(text("sifValue"), /^50%$/);
    await click("copy");
    assert.match(
      clip,
      /Comparison Only · Low-Turnover Model.*\nComparison Only · 50%/,
    );
    await click("btnBase");
    await click("simToggle");
    assert(!$("sim").hidden);
    assert.equal($("simToggle").getAttribute("aria-expanded"), "true");
    await click("qa");
    assert.match(text("qaResult"), /^10\/10/, text("qaResult"));
    if (width === 390) {
      mockReceipt = await (await get("/api/ledger/verify")).json();
      const engine = mockReceipt.latest.version;
      mockReceipt.latest.version = "4.7.2";
      await click("qa");
      assert.match(text("qaResult"), /^9\/10/);
      mockReceipt.latest.version = engine;
      mockReceipt.head_sha256 = "0".repeat(64);
      await click("qa");
      assert.match(text("qaResult"), /^9\/10/);
      mockReceipt = null;
      await click("qa");
      assert.match(text("qaResult"), /^10\/10/);
      shortHistory = true;
      await click("trend");
      assert.equal($("plot").dataset.sessions, "126");
      assert.equal(
        d.querySelectorAll(".timeframes button:disabled[title]").length,
        4,
      );
      await click("dismiss");
      shortHistory = false;
    }
    const ban =
      /\b(OPEN(?! Full Source PDF)|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Full Risk-On|Constructive|Macro Overlay|T63|T74|T02|Vol-Target Washout|Volatility washout|Momentum thrust|Previous T74 state|Max RV|SPY 28d)\b/i;
    assert.equal(d.querySelectorAll("#radar button").length, 8);
    assert.match(text("breadth"), /Sector Breadth/);
    assert.match(text("breadth"), /3 of 9 sectors > 50-day adjusted avg/);
    assert.match(text("breadth"), /NORMAL/);
    assert.match(text("qaResult"), /✓ Ledger CSV/);
    assert.match(text("qaResult"), /volatility hold after calm VIX/);
    assert.equal(text("sifModeLabel"), "Confirmed model target");
    assert.equal(text("posture"), "IN FORCE");
    assert.equal(text("projectedCash"), "50%");
    assert.equal(
      $("allocationBar").style.getPropertyValue("--confirmed-equity"),
      "0%",
    );
    assert.deepEqual(
      [...d.querySelectorAll(".asset-label")].map((x) => x.textContent),
      ["Equities", "T-Bills"],
    );
    assert.doesNotMatch(clip, /FDRXX/);
    assert.match(clip, /Short-Term Treasury Bills/);
    assert.equal(text("sifValue"), "0%");
    assert.equal(text("cashLabel"), "100%");
    assert.equal(
      text("projectionNote"),
      "If the signals hold at the review close.",
    );
    const labCodes = /\b(?:T11|T65|C06|ME|Extra-Patient)\b/i;
    function checkLabTags() {
      assert.equal(d.querySelectorAll(".lab-tag").length, 0);
      assert.doesNotMatch(d.querySelector("main").textContent, labCodes);
      assert.doesNotMatch(text("hero") + text("dashboard"), /FDRXX|\bR65\b/);
      for (const el of d.querySelectorAll("#dashboard .pill, #hero .pill"))
        assert.doesNotMatch(el.textContent, /\bET\b/);
    }
    checkLabTags();
    assert.equal(d.querySelectorAll(".boundary > span:last-child").length, 2);
    assert(
      [...d.querySelectorAll(".boundary > span:last-child")].every(
        (x) => x.textContent === "50% weight",
      ),
    );
    assert.equal(text("modelWeight"), "Two signals · 50% each");
    assert.match(
      $("context-title").parentNode.textContent,
      /Zero Allocation Authority/,
    );
    assert.match(text("gate"), /10-Year Rate Stress/);
    assert.match(text("move"), /Volatility Divergence/);
    assert.match(text("calendar"), /Calendar Seasonality.*Cycle year 2/);
    assert.equal(text("projectionTitle"), "Month-end projection");
    assert.equal(text("projectedPct"), "50%");
    assert.equal(text("signalCount"), "1 of 2 pass");
    assert.match(
      text("trend"),
      /Equity TrendPASS\+0\.43%SPY.*SPY ≥ 200-day average · Closes without dividends50% weight/,
    );
    assert.match(
      text("credit"),
      /Credit SpreadFAIL−54\.18 bpsHYG.*Spread > 0 bps50% weight/,
    );
    assert.equal($("move").querySelector(".pill").textContent, "ACTIVE · 53d");
    assert.match(text("move"), /VIX 14\.8 \/ MOVE 82\.7/);
    assert.match(text("gate"), /5\.032% · 41\.1% of range/);
    for (const card of d.querySelectorAll(".tile")) {
      assert.equal(card.children.length, card.closest(".core-lights") ? 6 : 3);
      assert(card.querySelector(".signal-head .pill,.driver-header .pill"));
      assert.doesNotMatch(
        card.textContent,
        /\b0% wt\b|104\/126|Reference ID|ⓘ/,
      );
    }
    assert.doesNotMatch(
      text("hero") + text("dashboard"),
      /T\+1 close|tax drag|Volatility-Sensitive|^0 pts|Shadow-Tracked Radar|crash alarm|MOVE gaps|This reading is not an order|Fidelity Government/,
    );
    assert.equal(d.querySelectorAll(".tile .weight").length, 0);
    const cards = Array.from(d.querySelectorAll("button[data-inspect]"));
    assert.equal(cards.length, 12);
    assert.equal(d.querySelectorAll(".context-zone .tile").length, 9);
    assert.match(text("growth"),/Growth vs. DollarQ4.*−10\.42%.*\+5\.33%.*Q4 · 2026-11-30.*2026-12-24/);
    for (const button of cards) {
      if (button.id !== "simHelp")
        assert.equal(button.querySelector(".inspect-icon"), null);
      assert.equal(button.getAttribute("aria-haspopup"), "dialog");
      await click(button.id);
      assert($("sheet").open);
      assert.doesNotMatch(text("sheet"), /FDRXX/);
      if(button.id==="slope") {
        assert.match(text("slope"),/Yield-Curve RegimeBull Flattener.*T10Y2Y \+0\.19%.*−0\.17 pp.*5\.032%.*−0\.152 pp.*T10Y3M \+0\.58%.*POSITIVE.*2026-12-24.*0% Live Weight · Observational/);
        assert.equal($("slope").querySelectorAll(".slope-map circle").length,1);
        assert(!$("researchPanel").hidden);
        assert.equal($("researchPanel").querySelectorAll(".slope-matrix .study-kpi").length,4);
        assert.match($("researchPanel").querySelector("[aria-current]").textContent,/Bull Flattener.*Rates Steady/);
        assert.match(text("researchPanel"),/0\.847.*0\.823/s);
        await click("overviewTab");
        assert.match(text("overviewPanel"),/POSITIVE \(UN-INVERTED\).*T10Y2Y · 2026-12-24.*2026-09-25/s);
        assert.equal($("overviewPanel").querySelectorAll(".slope-map g[stroke] path").length,62);
        await click("dismiss");
        continue;
      }
      if(button.id==="curve") {
        assert.match(text("curve"),/Fast-Crash RadarCalm Contango0\.795d Δ −0\.13Daily Close: 2026-12-24/);
        assert($("curve").querySelector(".needle .shock-tick"));
        assert(!$("researchPanel").hidden);
        const research=$("researchPanel");
        assert.equal(research.querySelectorAll(".curve-history circle").length,30);
        assert.equal(research.querySelectorAll(".curve-matrix .study-kpi").length,4);
        assert.match(research.querySelector("[aria-current]").textContent,/Slow-grind signature/);
        assert.match(research.textContent,/0\.7921.*−0\.13.*medium-term volatility.*10\.74%.*0\.929.*−19\.5%.*−0\.2%.*24\.7%.*−16\.2%.*0\.829/s);
        await click("overviewTab");
        assert.match(text("overviewPanel"),/14\.82.*18\.71.*2026-11-30Normal Slope/);
        await click("dismiss");
        continue;
      }
      if(button.id === "triangle") {
        assert.match(text("triangle"),/Stocks, Bonds & GoldBonds opposite stocks.*−0\.41.*\+0\.49.*2026-11-30.*2026-12-24/);
        assert.equal($("triangle").querySelectorAll(".rho-track").length,3);
        assert(!$("researchPanel").hidden);
        assert.equal($("researchPanel").querySelectorAll(".rho-months button").length,12);
        assert.equal($("researchPanel").querySelectorAll(":scope > .study-comparison tbody tr").length,3);
        assert.match(text("researchPanel"), /−0\.88.*\+0\.20.*stock, bond and gold.*0\.800.*1\.000/s);
        const first=$("researchPanel").querySelector(".rho-months button");
        first.click();
        assert.equal(text("rhoCaption"),first.title);
        $("researchPanel").querySelector('time[datetime="2026-02"]').click();
        assert.match(text("rhoCaption"), /Near Zero \/ Weak Link.*−0\.058.*\+0\.114.*IEF–GLD/);
        assert.doesNotMatch(text("rhoCaption"),/Cushion/);
        assert.match(text("researchPanel"), /33\.3% \(2\/6\).*16\.7% \(1\/6\)/s);
        await click("overviewTab");
        assert.match(text("overviewPanel"),/Opposite.*Together.*Tiingo.*64 aligned/s);
        await click("dismiss");
        continue;
      }
      if (button.id === "growth") {
        assert(!$("researchPanel").hidden);
        assert.equal($("researchPanel").querySelectorAll(".quad-months time").length,12);
        assert.equal($("researchPanel").querySelectorAll(".quad-grid .study-kpi").length,4);
        assert.equal($("researchPanel").querySelectorAll(".study-comparison tbody tr").length,2);
        assert.match(text("researchPanel"), /10\.44%.*8\.42%.*0\.361.*2027/s);
        await click("overviewTab");
        assert.match(text("overviewPanel"),/Utilities Leading.*Tightening.*Tiingo.*2\.94%/s);
        await click("dismiss");
        continue;
      }
      if (button.id === "simHelp") {
        assert.deepEqual(
          [...d.querySelectorAll(".inspect-section h3")].map(
            (x) => x.textContent,
          ),
          [
            "What It Measures",
            "How It's Calculated",
            "Authority & Weight",
            "How to Run It & Disclosures",
          ],
        );
      } else {
        await click("overviewTab");
        $("dialogBody").scrollTop = 330;
        await click("researchTab");
        assert.equal($("dialogBody").scrollTop, 0);
        assert(!$("researchPanel").hidden && $("overviewPanel").hidden);
        assert.equal($("researchTab").getAttribute("aria-selected"), "true");
        const panel = $("researchPanel");
        assert.equal(panel.querySelectorAll(".study-kpi").length, 4);
        assert.equal(
          panel.querySelector(".study-kpi dd").textContent,
          button.id === "hero"
            ? "100%"
            : ["trend", "credit"].includes(button.id)
              ? "50%"
              : "0%",
        );
        const count = panel.querySelectorAll(
          ".study-comparison tbody tr",
        ).length;
        assert(count >= 3 && count <= 4);
        assert.equal(
          panel.querySelector(".study-verdict a").getAttribute("href"),
          "/files/",
        );
        const facts = {
          hero: [
            "11.4%",
            "-19.0%",
            "3.25×",
            "-36.1%",
            "-33.7%",
            "-20.56%",
            "37.1%",
            "27.5%",
          ],
          trend: ["Flat", "-19.0%", "-24.8%", "-55.2%", "-26.7%"],
          credit: [
            "0 dividend-drop errors",
            "40 false flips",
            "27/233",
            "11.6%",
          ],
          move: ["+2.97 pp", "+3.5 to +5.8 pp", "95% CI > 0", "-0.037"],
          gate: ["Causal RV20", "None"],
          breadth: ["3 of 9", "Observational"],
          calendar: ["10 / 15", "Concentrated"],
        };
        for (const fact of facts[button.id])
          assert(
            panel.querySelector(".tear-sheet").textContent.includes(fact),
            fact,
          );
      }
      assert.match(text("dialogBody"), /This reading is not an order/);
      assert.match(
        text("modelScope"),
        /Standalone market-regime research tool.*Users decide/,
      );
      assert.match(text("fill"), /T\+1 close, 3:45–3:55 PM ET/);
      assert.match(
        text("dialogBody"),
        /1\.2%–2\.4%\/yr .*taxes add under 1\.0%\/yr/,
      );
      assert.doesNotMatch(text("sheet"), /\b(?:T11|T65|R65|C06|T74)\b/);
      if (button.id !== "simHelp") {
        const quick = $("researchPanel").querySelector(".quick-view");
        assert(quick && !quick.open);
        const count = networkCalls;
        quick.querySelector("summary").click();
        assert(quick.open);
        assert.equal(quick.querySelectorAll(".ref-kpis dt").length, 4);
        assert(quick.querySelectorAll(".ref-table tbody tr").length >= 2);
        assert(quick.querySelector(".ref-verdict"));
        assert.equal(networkCalls, count);
        quick.querySelector("summary").click();
      }
      if (button.id === "hero")
        assert(
          text("dialogBody").includes(
            "The two primary signals rank near-term downside risk, not expected return.",
          ),
        );
      if (button.id === "move") {
        assert.match(
          text("dialogBody"),
          /53 sessions left \(started 2026-12-10 · last re-triggered 2026-12-16\) · Rates clear · conditional tailwind/,
        );
        assert.match(text("dialogBody"), /14\.82 vs\. 17\.74/);
        assert.match(text("dialogBody"), /82\.73 vs\. 90\.95/);
        assert.match(text("dialogBody"), /2 VIX\/MOVE gaps/);
        assert.match(
          text("dialogBody"),
          /Shadow-Tracked Radar · 0% Live Weight/,
        );
      }
      if (button.id === "gate")
        assert.match(
          text("dialogBody"),
          /Non-binding context · 0% weight. Not an operational crash alarm/,
        );
      if (button.id === "calendar")
        assert.match(
          text("dialogBody"),
          /OFF \(Arms Jan 1, 2027\).*SeptemberOFF/,
        );
      if (button.id === "breadth") {
        assert.match(text("dialogBody"), /9 legacy SPDRs/);
        assert.match(text("dialogBody"), /0 pts/);
        assert.ok(
          text("dialogBody").includes(
            "Informational cue for waiting/new cash only (up to 25% tranche, 63d) — never overrides Core.",
          ),
        );
        assert.equal(d.querySelectorAll(".sector-table tbody tr").length, 9);
        assert.match(text("dialogBody"), /XLI/);
        assert.match(text("dialogBody"), /166\.3814/);
      }
      if (button.id === "hero")
        $("sheet").dispatchEvent(
          new win.MouseEvent("click", {
            bubbles: true,
            clientX: 1,
            clientY: 1,
          }),
        );
      else await click("dismiss");
      assert(!$("sheet").open);
    }
    const toggleView = async (view) => {
      const before = networkCalls;
      await click(view === "client" ? "viewClient" : "viewQuant");
      assert.equal(networkCalls, before);
      assert.equal(d.documentElement.dataset.viewMode, view);
      assert.equal(win.localStorage.hq_view_mode, view);
      assert.equal(!!$("stressLink"), view === "quant");
      assert(d.cookie.includes("hq_view_mode=" + view));
      assert.equal(new URL(win.location.href).searchParams.get("mode"), view);
    };
    assert.equal(d.documentElement.dataset.viewMode, "quant");
    const beforeMode = ["sifValue", "projectedPct"].map(text);
    const advisorTrend = $("trend").innerHTML;
    await click("trend");
    assert.equal($("researchPanel").hidden, false);
    assert.ok(text("researchPanel").includes("30-Yr (1996–2026)"));
    assert.ok(text("researchPanel").includes("Live ETFs: 2007–2026"));
    await click("overviewTab");
    await click("dismiss");
    await click("credit");
    assert.equal($("researchPanel").hidden, false);
    await click("dismiss");
    await toggleView("client");
    assert.equal(
      d.querySelector("footer .release").textContent,
      "UI v7.4.1-boardEngine v4.6.5",
    );
    checkDrivers(d, true, false);
    assert.deepEqual(
      ["sifValue", "projectedPct"].map(text),
      beforeMode,
    );
    assert.ok(
      text("credit").includes(
        "Riskier company bonds compared with safer ones over three months",
      ),
    );
    assert.ok(text("credit").includes("Doesn’t support stocks"));
    assert.doesNotMatch(
      text("dashboard"),
      /HYG|LQD|\b(?:pp|bp|bps)\b|Record #|Tier |of range|VIX 14|MOVE 82/,
    );
    assert.match(text("move"), /Active Hold \(Day 11 of 63\) · Started 2026-12-10/);
    assert.match(text("growth"), /Cooling Growth · Tighter Dollar/);
    assert.doesNotMatch(text("growth"), /CA266|XLI|XLU|UUP|Q[1-4]|Sharpe/);
    assert.equal($("audit"),null);
    assert.doesNotMatch(d.body.innerText || text("dashboard"),/Context score|Overall Market Mood/i);
    assert.match(text("gate"), /10-year interest rate/);
    assert.equal($("traceSeal"), null);
    assert.doesNotMatch(d.querySelector("main").textContent, labCodes);
    for (const k of ["sim", "simToggle", "alerts", "settings", "copy", "committee", "qa"])
      assert.equal($(k), null);
    for (const btn of cards.filter((b) => b.id !== "simHelp")) {
      await click(btn.id);
      assert.equal($("drawerTabs").hidden,true);
      assert.equal($("researchTab"),null);
      if(btn.id==="slope") {
        assert.match(text("slope"),/Interest-Rate WeatherRates Steady to Lower · Calm/);
        assert.match(text("dialogBody"),/Balanced backdrop for both stocks and bonds/);
        assert.doesNotMatch(text("slope")+text("dialogBody"),/T10Y|CA127|2SC|TNX|\d\.\d|Δ|Flattener|Sharpe/);
        assert.equal($("slope").querySelector(".slope-map"),null);
        await click("dismiss");
        continue;
      }
      if(btn.id==="curve") {
        assert.match(text("curve"),/Fast-Crash RadarCalmDaily close/);
        assert.match(text("dialogBody"),/sudden short-term shock/);
        assert.doesNotMatch(text("curve")+text("dialogBody"),/VIX|CA151|2SC|\d\.\d|Δ|Contango|inversion/i);
        assert.equal($("curve").querySelector(".needle"),null);
        await click("dismiss");
        continue;
      }
      if(btn.id==="triangle"){
        assert.match(text("triangle"),/Bonds opposite stocks/);
        assert.match(text("dialogBody"),/Informational only and does not change the model signal/);
        assert.doesNotMatch(text("triangle")+text("dialogBody"),/\b(SPY|IEF|GLD)\b|CB\+CA117|−?0\.\d|BOND_HEDGE|GOLD_HEDGE|CO_MOVE/);
        assert.equal($("triangle").querySelector(".rho-track"),null);
        await click("dismiss");
        continue;
      }
      const numbers=$("dialogBody").querySelector("details");
      assert(numbers&&!numbers.open);
      numbers.querySelector("summary").click();
      assert(numbers.open);
      assert.doesNotMatch(text("sheet"),/\b(bp|bps|DMA|HYG|LQD|VIX|MOVE|T11|T65|C06)\b/);
      assert.doesNotMatch(text("sheet"), labCodes);
      assert.doesNotMatch(text("sheet"), /FDRXX/);
      assert.match(text("sheet"), /How this works.*See the underlying numbers/s);
      if(btn.id==="growth")assert.doesNotMatch(text("sheet"),/XLI|XLU|UUP|p=|Sharpe|correlation|CA266|IWD|GLD|Q[1-4]/);
      await click("dismiss");
    }
    await toggleView("quant");
    assert.equal($("trend").innerHTML, advisorTrend);
    checkLabTags();
    assert.deepEqual(
      ["sifValue", "projectedPct"].map(text),
      beforeMode,
    );
    assert.ok(text("credit").includes("HYG − 0.42 × LQD · 63 sessions"));
    assert.ok(text("move").includes("VIX 14.8 / MOVE 82.7"));
    await click("hero");
    assert.equal($("researchPanel").hidden, false);
    await click("researchTab");
    assert.match(text("researchPanel"), /23 defensive trips.*\$337,663/);
    assert.equal(
      $("researchPanel").querySelector(".audit-link").getAttribute("href"),
      "/files/",
    );
    await click("dismiss");
    await click("simToggle");
    assert.equal(d.title.endsWith("v7.4.1-board"), true);
    assert.equal(
      $("eodStatus").dataset.sourceLabel,
      "Tiingo key not configured — single-feed mode",
    );
    const verified = require("./verified-close.cjs")();
    mockEod = verified;
    const key = "regime:630:verified",
      saved = win.localStorage.getItem(key);
    assert(saved);
    for (const comparison_status of ["discrepancy","unavailable"]) {
      mockLive = JSON.parse(saved);
      mockLive.diagnostics.cross_check.comparison_status = comparison_status;
      await click("sync");
      assert.equal(text("sifValue"),"0%");
      assert.equal(text("projectedPct"),"50%");
      assert.equal(text("eodStatus"),"Feeds Healthy");
      assert.equal($("btnEP").disabled,true);
      assert.match(text("clockNote"), /Low-Turnover unavailable/);
    }
    mockLive = null;
    await click("sync");
    assert.equal($("btnEP").disabled,false);
    for (const [mutate, expected] of [
      [(b) => (b.activeEquityPct = 150), "activeEquityPct"],
      [
        (b) => (b.diagnostics.price_dates.HYG = "2026-12-23"),
        "HYG · last 2026-12-23 · expected 2026-12-24",
      ],
      [(b) => delete b.inputs.spy, "SPY close"],
    ]) {
      mockLive = JSON.parse(saved);
      mutate(mockLive);
      await click("sync");
      assert(
        text("decisionLine").includes("Decision held due to"),
      );
      assert(text("decisionLine").includes(expected));
      assert.doesNotMatch(text("eodStatus"), /Verified|Feeds Healthy/);
      assert.equal(text("sifModeLabel"), "Last verified target");
      assert.equal(text("sifValue"), "0%");
      assert.doesNotMatch(text("hero"), /Confirmed|150%/i);
      assert.equal(win.localStorage.getItem(key), saved);
      await click("eodStatus");
      assert(text("verificationFeeds").includes(expected));
      await click("dismiss");
    }
    mockLive = null;
    await click("sync");
    await click("alerts");
    assert.equal($("alertVolatility").dataset.state, $("move").dataset.state);
    assert.match(text("alertVolatility"),/53d.*Observational only/);
    assert.doesNotMatch(text("alertWatch"), /63d|T62|Extra-Patient/);
    assert.equal($("move").dataset.state, JSON.parse(saved).result.move_status);
    await click("dismiss");
    assert.equal(text("cashLabel"), "100%");
    for (const mutate of [
      (b) => (b.decisions.extra_patient_me.share_in_force_pct = 75),
      (b) => (b.projections.base_me = 150),
      (b) => (b.result.credit = true),
      (b) => (b.daily.results.base_me.trend = false),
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
      assert.match(text("decisionLine"), /Decision held due to .+/);
      assert.doesNotMatch(text("decisionLine"), /\b(?:base_me|extra_patient_me)\b/);
      assert.equal($("overviewAlert").dataset.priority,"0");
      assert.match(text("overviewAlert"),/New decisions suspended/);
      assert.match(text("overview"),/Last verified/);
      assert.match(text("sifValue"), /^0%$/);
      assert(!text("projectionNote").startsWith("Effective"));
      assert.match(text("decisionLine"), /holding 0% stock target/i);
      assert.equal(win.localStorage.getItem(key), saved);
      assert.doesNotMatch(text("eodStatus"), /Verified|Feeds Healthy/);
    }
    for(const [mutate, panel] of [
      [b=>b.inputs.move=null, "move"],
      [b=>b.inputs.vix=null, "move"],
      [b=>b.inputs.y10=0, "gate"],
      [b=>b.inputs.epPassCount=-1, "btnEP"],
      [b=>b.daily.results.extra_patient_me.trend=false, "btnEP"],
      [b=>b.score_secondary++, "audit"],
    ]){
      mockLive=JSON.parse(saved);
      mutate(mockLive);
      await click("sync");
      assert.match(text("decisionLine"),/No change pending/,panel+" "+text("decisionLine"));
      assert.equal(text("sifValue"),"0%");
      if(panel==="audit")assert.equal(win.testScore(),null);
      else if(panel==="btnEP")assert($(panel).disabled);
      else assert.match(text(panel),/unavailable/i,panel);
      assert.equal(win.localStorage.getItem(key),saved);
    }
    mockLive=JSON.parse(saved);
    mockLive.engineVersion="v0";
    await click("sync");
    assert.match(text("decisionLine"),/App updated on server — reload this page/);
    mockLive = null;
    mockTriangle=structuredClone(require("../seed/triangle.json"));
    Object.assign(mockTriangle.corr_triangle,{as_of_live:"2026-12-22",stale:true,stale_days:2,status:"stale"});
    await click("sync");
    assert.match(text("triangle"), /STALE.*Bonds opposite stocks · 2 sessions behind/);
    assert.match(text("decisionLine"), /No change pending/);
    assert.equal(text("eodStatus"),"Feeds Healthy");
    assert.equal(text("sifValue"),"0%");
    assert.equal(text("projectedPct"),"50%");
    assert.doesNotMatch(text("growth"),/STALE/);
    mockTriangle.corr_triangle.status="error";
    mockTriangle.corr_triangle.metrics.corr_spy_ief_63d=null;
    await click("sync");
    assert.match(text("triangle"),/Unavailable/);
    assert.doesNotMatch(text("triangle"),/NaN|null/);
    assert.match(text("decisionLine"),/No change pending/);
    mockTriangle=structuredClone(require("../seed/triangle.json"));
    const triangle=mockTriangle.corr_triangle;
    triangle.metrics.corr_spy_ief_63d=0.15;
    triangle.metrics.corr_spy_gld_63d=0.15;
    triangle.live_state="CO_MOVE";
    await click("sync");
    assert.match(text("triangle"),/Moving together/);
    assert($("triangle").querySelector(".pill.sky"));
    triangle.metrics.corr_spy_gld_63d=0.14999;
    triangle.live_state="WEAK_LINK";
    await click("sync");
    assert.match(text("triangle"),/Near Zero \/ Weak Link/);
    assert($("triangle").querySelector(".pill.sky"));
    triangle.metrics.corr_spy_ief_63d=-0.3;
    triangle.metrics.corr_spy_gld_63d=-0.2;
    triangle.live_state="BOTH_INVERSE";
    await click("sync");
    assert.match(text("triangle"),/Bonds & gold opposite/);
    triangle.allocation_authority_pct=50;
    await click("sync");
    assert.match(text("triangle"),/Unavailable/);
    assert.equal(text("sifValue"),"0%");
    mockTriangle=null;
    const example = () => {
      const m = structuredClone(require("../seed/curve.json"));
      Object.assign(m.vix_curve_radar,{core_lights:null,cross_read_key:null});
      return m;
    };
    mockCurve=example();
    Object.assign(mockCurve.vix_curve_radar,{stale_days:2,stale:true,status:"stale"});
    await click("sync");
    assert.match(text("curve"),/STALECalm Contango · 2 sessions behind/);
    assert.match(text("decisionLine"),/No change pending/);
    assert.equal(text("sifValue"),"0%");
    assert.equal(text("projectedPct"),"50%");
    assert.equal(text("eodStatus"),"Feeds Healthy");
    assert.doesNotMatch(text("triangle"),/STALE/);
    for (const x of [0,-1,null]){
      mockCurve=example();
      mockCurve.vix_curve_radar.metrics.vix3m_close=x;
      await click("sync");
      assert.match(text("curve"),/Unavailable/);
      assert.doesNotMatch(text("curve"),/NaN|Infinity|null/);
      assert.equal(text("sifValue"),"0%");
    }
    for(const [ratio,state,tone] of [[0.9,"NORMAL","inactive"],[1,"MILD_INVERSION","amber"],[1.08,"PANIC_BACKWARDATION","red"]]) {
      mockCurve=example();
      const g=mockCurve.vix_curve_radar;
      g.live_state=state;
      Object.assign(g.metrics,{vix_close:ratio*100,vix3m_close:100,vix_ratio:ratio,delta_5d:ratio-g.trailing_30d.at(-6).ratio});
      g.trailing_30d.at(-1).ratio=ratio;
      await click("sync");
      assert($("curve").querySelector(".pill."+tone));
      assert.match(text("decisionLine"),/No change pending/);
    }
    mockCurve=example();
    const nearCutoff=mockCurve.vix_curve_radar;
    nearCutoff.live_state="MILD_INVERSION";
    Object.assign(nearCutoff.metrics,{vix_close:107.99,vix3m_close:100,vix_ratio:1.0799,delta_5d:1.0799-nearCutoff.trailing_30d.at(-6).ratio});
    nearCutoff.trailing_30d.at(-1).ratio=1.0799;
    await click("sync");
    assert.match(text("curve"),/Inverted · Caution1\.0799/);
    mockCurve=null;
    const validSlope=require("../seed/slope.json").reading;
    for (const change of [
      {status:"stale",stale:true,reason:"T10Y3M"},
      {allocation_authority_pct:50}, {TNX:{date:"2026-12-24",value:null}},
      {dc:0}, {quadrant:"BEAR_STEEPENER"}, {tail:[]},
      {T10Y2Y:{date:"2026-12-28",value:0.19}},
      {T10Y3M:{date:"2026-12-18",value:0.58}}
    ]) {
      mockSlope={yield_curve:{...validSlope,...change}};
      await click("sync");
      assert.match(text("slope"), /DATA STALE — VERIFYBull Flattener · Held/);
      assert($("slope").querySelector(".pill.inactive"));
      assert.match(text("decisionLine"),/No change pending/);
      assert.equal(text("sifValue"),"0%");
      assert.equal(text("projectedPct"),"50%");
      assert.equal(text("eodStatus"),"Feeds Healthy");
    }
    mockSlope=null;
    await click("sync");
    assert.doesNotMatch(text("slope"), /STALE/);
    mockGrowth = structuredClone(require("../seed/growth-dollar.json"));
    Object.assign(mockGrowth.growth_dollar_quad, {
      as_of_live: "2026-12-22", stale: true, stale_days: 2, status: "stale",
    });
    await click("sync");
    assert.match(text("growth"), /STALE.*Q4 · 2 sessions behind.*2026-12-22/);
    assert.match(text("decisionLine"), /No change pending/);
    assert.equal(text("sifValue"), "0%");
    assert.equal(text("projectedPct"), "50%");
    assert.equal(text("eodStatus"), "Feeds Healthy");
    mockGrowth.growth_dollar_quad.allocation_authority_pct = 50;
    await click("sync");
    assert.match(text("growth"), /Unavailable/);
    assert.match(text("decisionLine"), /No change pending/);
    mockGrowth = null;
    mockSector = structuredClone(sampleBreadth);
    mockSector.state = "WASHOUT";
    mockSector.count = 0;
    await click("sync");
    assert.match(text("breadth"), /NORMAL/);
    mockCurve=example();
    const inverted=mockCurve.vix_curve_radar;
    Object.assign(inverted,{live_state:"MILD_INVERSION",core_lights:1,cross_read_key:"FAST_CRASH"});
    Object.assign(inverted.metrics,{vix_close:26.15,vix3m_close:26.1,vix_ratio:2615/2610,delta_5d:2615/2610-inverted.trailing_30d.at(-6).ratio});
    inverted.trailing_30d.at(-1).ratio=2615/2610;
    mockSector.sectors.forEach((s,j)=>{s.close = j ? s.sma50 * 0.99 : s.sma50 * 1.01});
    await click("sync");
    assert.equal(text("observationConflict"),"Breadth + volatility · see outlook");
    assert.equal(text("projectedPct"),"50%");
    mockSector.sectors[3].day = "2026-12-23";
    await click("sync");
    assert.match(text("breadth"), /UNAVAILABLE/);
    assert($("observationConflict").hidden);
    assert.match(text("decisionLine"), /No change pending/);
    mockCurve = null;
    mockSector = null;
    mockEod = structuredClone(verified);
    mockEod.checks.at(-1).tiingoDate = "2026-12-23";
    await click("sync");
    assert.match(text("decisionLine"), /No change pending/);
    assert.match(text("breadth"), /UNAVAILABLE/);
    assert.doesNotMatch(text("eodStatus"), /Verified|Feeds Healthy/);
    mockEod = verified;
    await click("sync");
    assert.match(
      $("eodStatus").dataset.sourceLabel,
      /Dual-Feed Verified \(Yahoo \+ Tiingo\) · max 3\.14500 bps/,
    );
    assert.equal(text("eodStatus"), "Feeds Healthy");
    assert.match($("eodStatus").getAttribute("aria-label"), /Yahoo \+ Tiingo.*3\.145/);
    await click("eodStatus");
    for (let i = 0; i < 10 && !$("receipt").querySelector("code"); i++)
      await wait();
    assert.match(
      text("verificationFeeds"),
      /Maximum difference · SPY, HYG, LQD3\.14500 bps/,
    );
    assert.match(text("receipt"), /SHA-256 verified/);
    assert.match(
      $("receipt").querySelector("code").textContent,
      /^[a-f0-9]{64}$/,
    );
    await click("dismiss");
    mockReceipt = {
      verified: true,
      chain_valid: true,
      rows_verified: 8,
      head_sha256: "b".repeat(64),
      latest: { reading_date_et: "2026-12-24", row_sha256: "a".repeat(64) },
    };
    await click("eodStatus");
    assert.match(text("receipt"), /Ledger verification unavailable/);
    assert.equal($("receipt").querySelector("code"), null);
    await click("dismiss");
    mockReceipt = null;
    await click("credit");
    assert.match(text("feedLine"), /^Yahoo \+ Tiingo · Adjusted closes/);
    await click("dismiss");
    await click("qa");
    assert.match(text("qaResult"), /9\/10.*differs/); // injected verified badge versus a single-feed CSV
    await click("settings");
    assert.match(text("dialogBody"), /LQD3\.14500 bps/);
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
    assert.match(text("sifValue"), /^0%$/);
    assert.equal(String(win.testScore()), "59");
    mockEod = { day: verified.day, state: "single" };
    await click("sync");
    assert.equal(text("eodStatus"), "Unverified");
    await click("credit");
    assert.match(text("feedLine"), /^Yahoo Finance · Free feed/);
    await click("dismiss");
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
      assert.doesNotMatch(text("warnings"), /SIMULATOR/);
      assert.equal($("ageBadge"), null);
      assert.equal(text("credit"), credit);
    };
    live();
    await click("copy");
    assert.match(clip, /^Market Regime HQ/);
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
    assert.match(text("move"), /ACTIVE · 53d/);
    assert.doesNotMatch(text("move"), /Shadow-Tracked Radar · 0% Live Weight/);
    const rate = $("in_t65_pct").value;
    fill("in_t65_pct", "80.01");
    assert.match(text("move"), /NEUTRALIZED BY RATES.*Offset by rising rates/);
    fill("in_t65_pct", "80");
    await click("move");
    assert.match(text("dialogBody"), /Rates clear/);
    await click("dismiss");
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
    await click("gate");
    assert.match(text("dialogBody"), /12:59:00 ET/);
    await click("dismiss");
    assert.equal(
      win.getComputedStyle(d.querySelector('[data-preset="5"]')).whiteSpace,
      "nowrap",
    );
    assert.match(text("presets"), /V6 · Fail \+ Rate Stress/);
    assert.doesNotMatch(text("fields"), ban);
    for (const name of [
      "alerts",
      "settings",
      "trend",
      "credit",
      "move",
      "gate",
    ]) {
      await click(name);
      assert($("sheet").open);
      assert.match(text("dialogContext"), /Share in Force · 0%/);
      assert.doesNotMatch(text("dialogBody"), ban);
      assert.doesNotMatch(text("sheet"), /FDRXX/);
      if ($("plot")) {
        assert.match(text("plot"), /252 NYSE dates/);
        assert.equal(d.querySelectorAll(".timeframes button").length, 5);
        for (const n of [126, 252, 504, 756, 1260]) {
          const b = d.querySelector('[data-window="' + n + '"]');
          assert(!b.disabled);
          b.click();
          assert.equal(b.getAttribute("aria-pressed"), "true");
          assert.equal($("plot").dataset.sessions, String(n));
          assert(d.querySelector(".trace.t0") && d.querySelector(".trace.t1"));
          assert.equal(
            d.querySelector(".date-axis time").dateTime,
            require("../seed/charts.json").CORE_TREND.at(-n)[0],
          );
        }
      }
      if (name === "settings")
        assert($("dialogBody").querySelector('a[href="/api/ledger.csv"]'));
      if (["move", "credit"].includes(name)) {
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
      assert.equal(Number(String(win.testScore())), [59, 64, 100, 78, 67, 11][n++]);
      assert.match(text("breadth"), /Observed · 3 of 9/);
      assert.match(text("breadth"), /3 of 9 sectors > 50-day adjusted avg/);
      if (n === 2) {
        assert.match(text("calendar"), /YEAR 3/);
        assert.match(text("calendar"), /Cycle year 3/);
        await click("calendar");
        assert.match(text("dialogBody"), /15\/15/);
        await click("dismiss");
      }
      if (n === 5) {
        assert.match(text("calendar"), /SEPTEMBER/);
        await click("calendar");
        assert.match(text("dialogBody"), /Year 3OFF.*SeptemberVETO/);
        await click("dismiss");
      }
      assert.match(text("warnings"), /SIMULATOR — INVENTED INPUTS/);
      assert.equal($("scoreVal"),null);
      assert.doesNotMatch(text("dashboard"),/Context score|Overall Market Mood/i);
      assert.doesNotMatch(d.querySelector("main").textContent, ban);
      checkLabTags();
      assert(!text("projectionNote").startsWith("Effective"));
      await click("copy");
      assert.doesNotMatch(clip, ban);
      assert.match(clip, /^SIMULATION/);
    }
    const scenarioBefore = String(win.testScore());
    await click("simToggle");
    assert($("sim").hidden);
    assert.match(text("warnings"), /SIMULATOR/);
    await click("simToggle");
    assert.equal(String(win.testScore()), scenarioBefore);
    $("qa").dispatchEvent(
      new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    assert($("sim").hidden);
    assert.equal(d.activeElement, $("simToggle"));
    await click("simToggle");
    await click("moveTest");
    assert.match(text("move"), /MOVE MISSING/);
    await click("staleTest");
    await click("copy");
    assert.match(
      clip,
      /STALE — NEW LOCKS SUSPENDED.*\nSIMULATOR — INVENTED INPUTS\n/,
    );
    assert.match(clip, /Prior model target · 0%/);
    await click("exitSim");
    assert.equal(String(win.testScore()), "59");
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
      text("decisionLine"),
      /Decision held due to a price disagreement/,
    );
    assert.match(text("sifValue"), /^0%$/);
    await click("copy");
    assert(clip.includes(text("decisionLine")));
    assert.match(clip,/Disputed/);
    assert.doesNotMatch(clip,/projected.*Equities/i);
    await click("settings");
    assert.match(text("dialogBody"), /Yahoo · SPY gap/);
    assert.equal($("reviewPrices"), null);
    db.exec("DELETE FROM discrepancies46");
    await click("dismiss");
    // Monday follows the locked Thursday half-day and Christmas.
    win.Date.now = () => Date.parse("2026-12-28T21:03:00Z");
    function monday(){
      const b=JSON.parse(saved);
      b.serverTime=new Date(win.Date.now()).toISOString();
      b.daily=api.dailyState(b.inputs,"2026-12-28");
      return api.expose(b,"base_me",win.Date.now()/1000);
    }
    mockLive=monday();
    mockEod = verified;
    await click("sync");
    assert.match(text("decisionLine"),/Waiting for the 4:15 PM ET lock/);
    assert.equal(text("sifValue"), "0%");
    assert(!text("projectionNote").startsWith("Effective"));
    assert.doesNotMatch(text("eodStatus"), /Verified|Feeds Healthy/);
    await click("staleTest");
    assert.match(text("warnings"), /STALE — NEW LOCKS SUSPENDED/);
    await click("exitSim");
    win.Date.now = () => Date.parse("2026-12-28T21:31:00Z");
    mockLive=monday();
    mockEod={day:"2026-12-28",state:"waiting"};
    await click("sync");
    assert.match(text("decisionLine"), /The lock is late/);
    if(width===390||width===1440){
      const { ts } = await import("./helpers.mjs");
      const { stage } = await import("./settled-fixture.mjs");
      const h = await stage();
      const isolated=h.env;
      await h.settle();
      for(const [stamp,expected,share] of [
        ["2027-01-01T01:16Z",/Shift for Jan 4, 2027/,"0%"],
        ["2027-01-04T20:46Z",/Shift for Jan 4, 2027.*3:45–3:55/,"0%"],
        ["2027-01-04T21:05Z",/New target in force since today/,"50%"],
      ]){
        const clock=ts(stamp);
        // Prepare the new snapshot before moving the browser clock. A timer
        // tick during readBundle would see Dec 24 prices at Dec 31 and
        // correctly latch a four-session hold, a different test scenario.
        mockLive=api.expose(await api.readBundle(isolated,clock,false),"base_me",clock);
        mockEod={state:"waiting",day:"2026-12-31"};
        win.Date.now=()=>clock*1000;
        await click("sync");
        assert.match(text("decisionLine"),expected);
        assert.equal(text("sifValue"),share);
        assert.equal($("sifNext").dateTime,"2027-01-29");
        if(share==="50%")assert.match(text("sifModeLabel"),/New target in force/);
        await click("copy");
        assert(clip.includes(text("decisionLine")));
      }
    }
    dom.window.close();
    console.log(
      "DOM",
      width,
      "· modes, dates, 10/10 checks, both views, twelve two-tab drawers, simulator help, tool dialogs, C06 details, Escape, calendar pills, Tiingo status and warnings, edit and undo, V6, simulator precision, T11 rolling hold and averages, missing data, discrepancy warning and clipboard passed",
    );
  }
  assert.deepEqual(errors, []);
})().catch((e) => {
  console.error(e.stack?.slice(0, 600));
  process.exit(1);
});
