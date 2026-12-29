// Run after node build.mjs. No external server, credentials or live writes.
// Exercise the real HTML, native navigation and frozen engine. The release
// switch and fixture adapter exist exclusively in the offline intercepted copy.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { chromium } = require("playwright");
const kit = require("./fixtures/today-a.json");
const output = ".tmp/today-a/",
  dir = output + "captures/";
fs.mkdirSync(dir, { recursive: true });
const write = (file, d) =>
  fs.writeFileSync(output + file, JSON.stringify(d, null, 2));
const frames = (p) =>
  p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
async function harness(work) {
  const { get, db, faults } = await require("./ui-fixture.cjs")();
  const browser = await chromium.launch({
    executablePath: process.env.HQ_TEST_CHROMIUM,
  });
  try {
    await work(async ({ mode, width, path }) => {
      const p = await browser.newPage({
        offline: true,
        serviceWorkers: "block",
        reducedMotion: "reduce",
        viewport: { width, height: 667 },
      });
      p.on("pageerror", (e) => faults.push(e.message));
      await p.clock.setFixedTime(new Date(Date.now()));
      const log = [];
      await p.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (
          u.origin !== "https://hq.test" ||
          route.request().method() !== "GET"
        ) {
          faults.push("unexpected request");
          return route.abort();
        }
        log.push(u.pathname);
        const res = await get(u.pathname + u.search, mode);
        if (u.pathname !== "/")
          return route.fulfill({
            status: res.status,
            headers: Object.fromEntries(res.headers),
            body: Buffer.from(await res.arrayBuffer()),
          });
        const html = (await res.text())
          .replace(
            "const TODAY_A_SIGNED_OFF = false;",
            "const TODAY_A_SIGNED_OFF = true;",
          )
          .replace(
            "function todayPanel(b) {",
            "function todayPanel(b) { window.todayFacts=todayFacts; window.testRender=(t,z)=>{shell.innerHTML=todayPanel({...b,...z,today:t,closed:z.ctx.closed});};",
          );
        return route.fulfill({ contentType: "text/html", body: html });
      });
      await p.goto("https://hq.test/?mode=" + mode + path);
      await p.waitForLoadState("networkidle");
      await p.locator(".crossing-today").waitFor();
      await frames(p);
      return {
        p,
        log,
        close: async () => {
          await p.close();
          assert.deepEqual(faults, []);
        },
      };
    });
  } finally {
    await browser.close();
    db.close();
  }
}

const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
const sizes = [
  [375, 667],
  [390, 844],
  [430, 932],
  [1440, 960],
];
const num = (v) => (v == null ? null : +v.replace("−", "-"));
async function samples() {
  const { sample } = await import("./today694.mjs");
  return Object.fromEntries(
    Object.entries(kit).map(([id, d]) => {
      const day = new Date((d.day || "Dec 29, 2026") + " 12:00 UTC")
        .toISOString()
        .slice(0, 10);
      const time =
        Date.parse(
          day +
            "T" +
            ({
              cross: "16:47",
              pending: "15:02",
              hold: "02:30",
              quiet: "01:24",
              gap: "21:16",
              initial: "01:20",
              effective: "21:00",
            }[id] || "16:47") +
            ":00Z",
        ) + (["initial", "hold", "quiet"].includes(id) ? 86400000 : 0);
      const phase = d.phase.includes("preview")
        ? "preview"
        : id === "quiet"
          ? "verified"
          : "provisional";
      const kind =
        { pending: "shift", effective: "effective", initial: "waiting" }[id] ||
        "normal";
      const z = sample({
        kind,
        phase,
        share: d.active || 0,
        decided: d.active ? "2026-12-31" : "2026-11-30",
        review: d.review ? "2027-01-29" : "2026-12-31",
        trend: num(d.t?.[1]) ?? 1,
        credit: num(d.c?.[1]) ?? -5,
        day,
        priorProjection: d.old,
      });
      const { s, f, ctx } = z;
      const stamp = (s.asOf = ctx.source.as_of = new Date(time).toISOString());
      ctx.time = time / 1000 + (id === "cross" ? 300 : 0);
      ctx.source.serverTime = new Date(ctx.time * 1000).toISOString();
      ctx.status.finalPending = id === "initial";
      if (d.hold) {
        ctx.status.held = s.blocked = true;
        ctx.problem =
          id === "hold" ? "Final closing confirmation missing" : d.warning;
      }
      if (d.unknown) s.share = ctx.source.activeEquityPct = null;
      if (d.t?.[0] != null)
        Object.assign(s.prev, { trend: num(d.t[0]), credit: num(d.c[0]) });
      else s.prev = null;
      if (id === "pending") ctx.comparisonCheck.state = "verified";
      if (id === "cross") {
        ctx.comparisonCheck.earlier_check = {
          checked_at: "2026-12-28T22:33:00Z",
        };
        ctx.notice = d.reason;
      }
      if (id === "initial") ctx.notice = d.reason;
      if (id === "corr") ctx.source.quality = { faults: ["Correlations"] };
      const attention = d.unknown
        ? null
        : {
            level: d.context,
            level_id: ["Routine", "Monitor", "Elevated", "Critical"].indexOf(
              d.context,
            ),
          };
      const obs =
        d.obs === null
          ? null
          : new Date((d.obs || "Dec 28") + ", 2026 12:00 UTC")
              .toISOString()
              .slice(0, 10);
      if (obs) ctx.closed = ctx.comparisonCheck.day = obs;
      f.a = attention;
      f.risks = d.incident
        ? [{ tone: "danger", text: d.incident, change: "Active" }]
        : [];
      z.item = {
        attention,
        as_of_et: obs,
        allocation_authority_pct: 0,
        attention_uncertain: !!d.gap,
        missing_inputs: id === "corr" ? ["correlations"] : [],
      };
      if (d.t) {
        assert.equal(s.r.trend, d.t[3] === "Pass", id);
        assert.equal(s.r.credit, d.c[3] === "Pass", id);
        assert.equal(s.projection, d.project, id);
      }
      return [id, z];
    }),
  );
}
const results = [];
harness(async (load) => {
  const input = await samples();
  for (const mode of ["quant", "client"]) {
    const { p, close, log } = await load({
      mode,
      path: "&today=a",
      width: 375,
    });
    const client = mode === "client";
    const n = log.length;
    const init = await p.evaluate(
      ({ kit, input, client }) => {
        window.data = { kit, input, client };
        window.testShow = (id) => {
          const { s, f, item, ctx } = data.input[id];
          s.i = ctx.source.inputs;
          s.r = ctx.source.daily.results.base_me;
          f.a = item.attention;
          ctx.plain = data.client;
          const t = todayFacts(s, f, item, ctx);
          if (t.invalid) throw new Error("invalid join " + id + " " + t.detail);
          window.testRender(t, { s, f, item, ctx });
          scrollTo(0, 0);
          return t;
        };
        return [
          !!window.testRender,
          typeof todayFacts,
          document.documentElement.dataset.viewMode,
        ];
      },
      { kit, input, client },
    );
    assert.deepEqual(init, [true, "function", mode]);
    for (const [w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h });
      for (const big of [false, true]) {
        await p.evaluate(
          (big) =>
            document.documentElement.style.setProperty(
              "font-size",
              big ? "32px" : "16px",
              "important",
            ),
          big,
        );
        await frames(p);
        const out = await p.evaluate(
          ({ themes, big }) => {
            let rec = [];
            const $ = (k) => document.querySelector(k),
              txt = (k) => $(k)?.innerText || "";
            const box = (k) => $(k)?.getBoundingClientRect();
            const expect = (list, test, why) => {
              if (!test) list.push(why);
            };
            const role = data.client ? "client" : "quant";
            for (const theme of themes) {
              document.documentElement.dataset.theme = theme;
              for (const [id, d] of Object.entries(data.kit)) {
                const t = testShow(id);
                const issues = [],
                  ok = (a, m) => expect(issues, a, m);
                const top = txt(".brief-overview"),
                  hero = txt("#brief-position");
                ok(
                  d.unknown
                    ? hero.includes("Unknown") && !hero.includes("%")
                    : hero.includes((d.active || 0) + "% equity") &&
                        hero.includes(100 - (d.active || 0) + "% T-bills") &&
                        hero.includes("Decided " + (d.decided || "Nov 30")),
                  "target",
                );
                ok(
                  (!d.time || top.includes(d.time + " ET")) &&
                    top.includes(d.day || "Dec 29, 2026") &&
                    top.includes("ET") &&
                    hero.includes(
                      (id === "initial"
                        ? "Jan 29, 2027"
                        : d.review || "Dec 31") + " projection",
                    ),
                  "dates",
                );
                if (d.hold)
                  ok(
                    !$(".ca-driver") &&
                      hero.includes("Withheld") &&
                      !!$("#brief-recheck") &&
                      top.startsWith("Decision on hold"),
                    "hold",
                  );
                else {
                  ok(
                    txt(".ca-project").includes(d.project + "%"),
                    "projection",
                  );
                  for (const [key, v] of [
                    ["trend", d.t],
                    ["credit", d.c],
                  ]) {
                    const val = txt("#ca-" + key),
                      name = $("#ca-" + key)?.ariaLabel || "";
                    ok(
                      val.includes(v[1]) &&
                        val.includes(v[3]) &&
                        name.includes(v[3]) &&
                        name.includes(
                          key === "trend" ? "percent" : "basis points",
                        ),
                      key + " verdict " + val,
                    );
                  }
                  if (id !== "gap")
                    ok(top.includes(d.previous || "Dec 28"), "previous");
                }
                if (id === "pending")
                  ok(
                    hero.includes("50% confirmed for Jan 4 close") &&
                      hero.includes("Jan 29 projection") &&
                      hero.includes("0% equity now"),
                    "pending",
                  );
                if (id === "initial")
                  ok(hero.includes("Final check pending"), "awaiting");
                if (id === "cross")
                  ok(
                    top.includes("Dec 28 recheck unresolved") &&
                      top.includes("27.07 bps") &&
                      top.includes("was 50%") &&
                      top.includes("+0.16%") &&
                      top.includes("−49.19 bps"),
                    "reference",
                  );
                if (id === "quiet")
                  ok(
                    ["−0.60%", "−0.54%", "+0.06 pp", "Dec 24", "Dec 28"].every(
                      (q) => txt(".ca-numbers").includes(q),
                    ),
                    "overflow",
                  );
                if (id === "tiny")
                  ok(
                    document.querySelectorAll(".ca-plot").length === 2 &&
                      top.match(/off scale/g)?.length === 2,
                    "clamped",
                  );
                if (id === "gap")
                  ok(
                    !$(".ca-study") &&
                      top.includes("Prior close missing. No comparison.") &&
                      txt("#brief-changes").includes(
                        "Prior close missing. No comparison.",
                      ),
                    "gap",
                  );
                if (d.gap)
                  ok(
                    txt("#ca-coverage").includes("Partial coverage") &&
                      $("#brief-alert").getAttribute("aria-describedby") ===
                        "ca-coverage",
                    "coverage",
                  );
                if (id === "hold")
                  ok(
                    [
                      "Critical",
                      d.incident,
                      "Dec 31",
                      "0% allocation weight",
                      "coverage",
                    ].every((x) => txt("#brief-alert").includes(x)),
                    "critical",
                  );
                ok(
                  !!$("#brief-workbench") !== data.client &&
                    !!$("#brief-research") !== data.client &&
                    !!$("#brief-checks") !== data.client,
                  "role",
                );
                const dock = box("#destinations"),
                  edge =
                    dock.top > 0 &&
                    dock.height < innerHeight / 2 &&
                    dock.bottom >= innerHeight - 3
                      ? dock.top
                      : innerHeight;
                const bottom = box(".ca-verdicts")?.bottom;
                if (!big && !d.hold)
                  ok(bottom <= edge, "under dock " + bottom + " " + edge);
                for (const details of document.querySelectorAll(
                  ".brief-today details",
                ))
                  details.open = true;
                ok(
                  txt(".brief-questions").includes("strictly positive") &&
                    txt(".brief-questions").includes("either alone 50%"),
                  "rules",
                );
                const outside = [
                  ...document.querySelectorAll(
                    ".brief-today *,#destinations *",
                  ),
                ].filter((e) => {
                  const b = e.getBoundingClientRect();
                  return (
                    b.width > 0 &&
                    (b.left < -1 ||
                      b.right > innerWidth + 1 ||
                      (e.clientWidth > 0 &&
                        e.scrollWidth > e.clientWidth + 2 &&
                        getComputedStyle(e).overflowX === "hidden"))
                  );
                });
                ok(
                  document.documentElement.scrollWidth <= innerWidth &&
                    outside.length === 0,
                  "overflow " +
                    outside
                      .map((e) => e.tagName + "." + e.className)
                      .slice(0, 4),
                );
                const links = [
                  ...document.querySelectorAll(
                    ".brief-today :is(a,button,summary)",
                  ),
                ];
                ok(
                  links.every(
                    (el) =>
                      (el.ariaLabel || el.innerText).trim() &&
                      el.getBoundingClientRect().height >= 43.9,
                  ),
                  "unnamed or small control",
                );
                const last = links.at(-1);
                last.focus({ preventScroll: true });
                last.scrollIntoView({ behavior: "instant", block: "end" });
                ok(
                  last.getBoundingClientRect().bottom <= edge + 1,
                  "last unreachable",
                );
                scrollTo({ top: 0, behavior: "instant" });
                rec.push({
                  id,
                  role,
                  width: innerWidth,
                  height: innerHeight,
                  theme,
                  scale: big ? 200 : 100,
                  issues,
                  verdictBottom: bottom,
                  dock: edge,
                });
              }
            }
            return rec;
          },
          { themes, big },
        );
        results.push(...out);
        console.log(
          mode,
          w,
          big ? "200%" : "100%",
          out.length,
          "states",
          out.filter((r) => r.issues.length).length,
          "failures",
        );
        write("matrix.json", results);
        const shots = big
          ? w === 375
            ? ["cross", "hold"]
            : []
          : w === 375
            ? [
                "cross",
                "pending",
                "initial",
                "tiny",
                "gap",
                "unknown",
                "hold",
                "equal",
                "effective",
              ]
            : w === 390
              ? ["quiet", "cross", "corr"]
              : w === 430
                ? ["swap", "thin"]
                : ["cross", "quiet", "hold"];
        for (const id of shots) {
          const theme = big
            ? "daylight"
            : id === "quiet"
              ? "ft-paper"
              : w === 430
                ? "obsidian-gold"
                : mode === "client"
                  ? "daylight"
                  : "original";
          await p.evaluate(
            ({ theme, id }) => {
              document.documentElement.dataset.theme = theme;
              testShow(id);
              scrollTo({ top: 0, behavior: "instant" });
            },
            { theme, id },
          );
          await frames(p);
          const file = dir + [id, mode, theme, w, big ? 200 : 100].join("-");
          await p.screenshot({ path: file + ".png" });
          fs.writeFileSync(
            file + ".txt",
            await p.locator("#reader").ariaSnapshot(),
          );
        }
      }
    }
    assert.equal(log.length, n);
    await close();
  }
  assert.equal(results.length, 832);
  assert.equal(results.filter((r) => r.issues.length).length, 0);
  console.log("832 Option A checks passed");
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
