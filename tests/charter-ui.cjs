// These are DOM checks only. They cannot grant visual approval.
const { JSDOM, VirtualConsole } = require("jsdom");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");

async function run() {
  const { themes, viewports, screens } =
    await import("../scripts/release-policy.mjs");
  const { spec, get, faults, db } = await require("./ui-fixture.cjs")();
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
          const home=new URL(doc.querySelector("a.identity").href);
          assert.equal(home.pathname,"/");
          assert.equal(home.searchParams.get("mode"),mode);
          assert.equal(home.searchParams.get("theme"),theme);
          if(route==="/"){
            const memory=JSON.stringify(dom.window.localStorage);
            const slider=el("sleeve");
            assert.equal(slider.value,"20");
            for(let n=5;n<=100;n+=5){
              slider.value=n;
              slider.dispatchEvent(new dom.window.Event("input"));
              assert.equal(el("sleeveAmount").textContent,n+"%");
              if(mode==="client"){
                const bars=[...doc.querySelectorAll(".impact-key b")].map(b=>parseFloat(b.textContent));
                assert.equal(bars.length,3);
                assert.equal(bars[0]+bars[1],n);
                assert.equal(bars[2],100-n);
              }else{
                assert.equal(el("impactNumbers").querySelectorAll("tbody tr").length,3);
                assert.match(el("impactNumbers").textContent,new RegExp("±"+(n/2).toFixed(1)+" pp"));
              }
            }
            doc.querySelector('[data-weight="10"]').click();
            assert.equal(slider.value,"10");
            assert.equal(JSON.stringify(dom.window.localStorage),memory);
          }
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
          // Icons ship with each control even on the first render.
          const dock = doc.querySelector("footer.dock");
          assert(dock.querySelector("#themeToggle .palette"));
          for (const control of dock.querySelectorAll(
            ":scope > button, nav > a, nav > button",
          )) {
            const icon = control.querySelector("svg.dock-icon");
            assert(icon?.querySelector("path"), control.textContent + " " + path);
            assert.equal(icon.getAttribute("width"), "14");
            assert.equal(icon.getAttribute("height"), "14");
            assert.equal(icon.getAttribute("viewBox"), "0 0 16 16");
            assert.equal(icon.getAttribute("stroke"), "currentColor");
            assert.equal(icon.getAttribute("stroke-width"), "1.5");
            assert.equal(icon.getAttribute("aria-hidden"), "true");
            assert(control.textContent.trim());
          }
          assert.equal(doc.querySelector("#living #committee"), null);
          const memo = mode === "quant" && route !== "/stress-test";
          assert.equal(Boolean(dock.querySelector("#committee")), memo, path);
          if (!memo) assert.equal(el("committee"), null);
          if (mode === "client")
            assert.doesNotMatch(doc.querySelector("main").textContent, /committee briefing/i);
          if (route === "/stress-test") {
            assert.match(
              doc.querySelector(".research-scope").textContent,
              /Quant Research Only.*Hypothetical/,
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
