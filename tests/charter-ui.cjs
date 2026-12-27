// These are DOM checks only. They cannot grant visual approval.
const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");

async function run() {
  const { setup, spec, api } = await import("./helpers.mjs");
  const { default: worker } = await import("../dist/server/index.js");
  const { themes, viewports, screens } =
    await import("../scripts/release-policy.mjs");
  const { req, env, ctx, db } = setup();
  // Use the archived close in an isolated database. No network or credentials.
  Date.now = () => Date.parse("2026-12-26T19:00:00Z");
  const faults = [];
  global.fetch = async () => {
    faults.push("Unexpected external request");
    throw Error("Network disabled");
  };
  const archive = require("../evidence/sectors.json");
  const series = Object.fromEntries(
    archive.sectors.map((s) => [
      s.symbol,
      new Map(archive.dates.map((date, i) => [date, { close: s.values[i] }])),
    ]),
  );
  for (const rows of Object.values(series)) rows.source = "Yahoo Finance";
  const sectors = {
    ...api.sectorResult(archive.dates.at(-1), series),
    source: "Yahoo Finance",
  };
  const get = (path, mode) => {
    if (path === "/api/sector-breadth") return Response.json(sectors);
    if (path === "/api/eod-cross-check")
      return Response.json({
        state: "single",
        day: spec.baseline_snapshot_date,
      });
    return worker.fetch(
      req(path, null, { Cookie: "hq_view_mode=" + mode }),
      env,
      ctx,
    );
  };
  for (const [width, height] of viewports)
    for (const theme of themes) {
      for (const [route, mode] of screens) {
        const path = route + "?mode=" + mode + "&theme=" + theme;
        const response = await get(path, mode);
        assert.equal(response.status, 200, path);
        const log = new VirtualConsole();
        for (const event of ["jsdomError", "error", "assert"])
          log.on(event, (e) =>
            faults.push(path + " " + event + " " + String(e).slice(0, 160)),
          );
        let pending = 0;
        const dom = new JSDOM(await response.text(), {
          url: "https://dashboard.test" + path,
          runScripts: "dangerously",
          pretendToBeVisual: true,
          virtualConsole: log,
          beforeParse(w) {
            Object.assign(w, {
              innerWidth: width,
              innerHeight: height,
              AbortSignal,
              Response,
              DecompressionStream,
              scrollTo() {},
            });
            w.Date.now = Date.now;
            w.HTMLElement.prototype.scrollIntoView = () => {};
            w.addEventListener("unhandledrejection", () =>
              faults.push(path + " unhandled rejection"),
            );
            w.fetch = async (url, options) => {
              if (
                !url.startsWith("/") ||
                url.startsWith("//") ||
                options?.body ||
                (options?.method || "GET") !== "GET"
              ) {
                faults.push(path + " attempted a write or external read");
                throw Error("Unexpected request");
              }
              pending++;
              try {
                return await get(url, mode);
              } finally {
                pending--;
              }
            };
          },
        });
        try {
          const doc = dom.window.document;
          const el = (id) => doc.getElementById(id);
          const ready = route === "/stress-test" ? "results" : "workspace";
          // The comparison request starts after the first render. Allow the
          // worker to finish before closing the document it will update.
          for (let n = 0; n < 120; n++) {
            await wait(20);
            if (!el(ready).hidden && pending === 0) break;
          }
          assert.equal(pending, 0, path + " outstanding fixture requests");
          assert.deepEqual(faults, []);
          assert.equal(el(ready).hidden, false, path);
          assert.equal(doc.documentElement.dataset.theme, theme);
          assert.equal(doc.documentElement.dataset.viewMode, mode);
          assert.deepEqual(
            Array.from(
              doc.querySelectorAll("footer .release span"),
              (s) => s.textContent,
            ),
            ["UI " + spec.uiVersion, "Engine v4.6.5"],
          );
          assert.equal(
            el("auditFiles")?.pathname,
            mode === "quant" ? "/files/" : undefined,
          );
          if (mode === "client")
            assert.deepEqual(
              Array.from(
                doc.querySelectorAll("[data-quant-only]"),
                (node) => node.id || node.className,
              ),
              [],
              path,
            );
          if (route === "/stress-test") {
            assert.match(
              doc.querySelector(".research-scope").textContent,
              /Advisor Research Only.*Hypothetical/,
            );
            assert.match(
              el("studyDisclosure").textContent,
              /do not establish future odds/,
            );
          } else {
            assert.equal(el("sifValue").textContent, "0%", path);
            assert.equal(el("projectedPct").textContent, "50%", path);
            if (route === "/history")
              assert.match(el("asOf").textContent, /Dec 24, 2026/i);
            else {
              assert.equal(doc.body.dataset.roleView, "governing");
              assert.match(el("sifNext").textContent, /Dec 31/);
              assert.equal(Boolean(el("workbench")), mode === "quant");
              assert.doesNotMatch(
                el("briefEvidence").textContent,
                /roll-off|cost of protection|rolling windows/i,
              );
            }
            if (mode === "client")
              assert.deepEqual(
                Array.from(
                  doc.querySelectorAll(
                    "#sim, #workbench:not([hidden]), #protection, #stressLink, #sandboxShortcut, #caseTab",
                  ),
                  (n) => [n.id, n.hidden],
                ),
                [],
                path,
              );
          }
        } finally {
          dom.window.close();
        }
      }
      console.log(width + "x" + height, theme, "· five DOM states passed");
    }
  db.close();
  assert.deepEqual(faults, []);
  console.log(
    "40 DOM states, no console or runtime errors observed. Rendered browser review is separate.",
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
