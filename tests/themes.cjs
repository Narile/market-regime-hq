// Run after npm run build with node tests/themes.cjs.
const { JSDOM } = require("jsdom");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const source = readFileSync("dist/server/index.js", "utf8");
const files = JSON.parse(
  source.slice("const publicFiles=".length, source.indexOf(",spec=")),
);
const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
const url = "https://dashboard.test/";
const key = "hq_ui_theme";
async function load(path, saved, blocked = false, view = null) {
  const requests = [];
  const html = files[new URL(url + path).pathname][1];
  const dom = new JSDOM(html, {
    url: url + path,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(w) {
      if (blocked)
        Object.defineProperty(w, "localStorage", {
          get() {
            throw new Error("unavailable");
          },
        });
      else if (saved) w.localStorage.setItem(key, saved);
      if (view && !blocked) w.localStorage.setItem("hq_view_mode", view);
      w.fetch = (path) => {
        requests.push(path);
        return new Promise(() => {});
      };
      w.AbortSignal = AbortSignal;
    },
  });
  const { window: w } = dom;
  const doc = w.document;
  const current = () => doc.documentElement.dataset.theme;
  const initial = current();
  await new Promise((resolve) =>
    w.addEventListener("load", resolve, { once: true }),
  );
  assert.equal(current(), initial, "no theme flash during boot");
  return { w, doc, current, requests };
}
(async () => {
  for (const path of [
    "/",
    "/history",
    "/stress-test",
    "/files/",
    "/files/methodology/",
  ]) {
    const html = files[path][1];
    assert(
      html.includes('<meta name="application-version" content="v7.4.1-board">'),
      path,
    );
    assert(
      html.includes('<meta name="engine-version" content="v4.6.5">'),
      path,
    );
    if (path === "/files/methodology/") {
      assert(
        html.includes(
          "<title>Methodology &amp; Validation · Market Regime HQ · UI v7.4.1-board · Engine v4.6.5</title>",
        ),
      );
      assert(!html.includes("<script"));
    } else {
      assert(html.includes('<meta name="theme-color" content="#0c131a"'), path);
    }
  }
  const { w, doc, current, requests } = await load("");
  const toggle = doc.querySelector("#themeToggle");
  const menu = doc.querySelector("#themeMenu");
  const keyboard = (key) =>
    doc.activeElement.dispatchEvent(
      new w.KeyboardEvent("keydown", { key, bubbles: true }),
    );
  const select = (value) => doc.querySelector('[data-choice="' + value + '"]');
  assert.equal(current(), "original");
  assert.deepEqual(
    Array.from(menu.children, (b) => b.dataset.choice),
    themes,
  );
  assert.deepEqual(
    Array.from(menu.children, (b) => b.textContent.trim()),
    ["Original", "Daylight Brief", "Financial Paper", "Obsidian Gold"],
  );
  const startup = requests.slice();
  toggle.click();
  assert.equal(doc.activeElement, select("original"));
  keyboard("ArrowUp");
  assert.equal(doc.activeElement, select("obsidian-gold"));
  keyboard("Home");
  keyboard("ArrowDown");
  assert.equal(doc.activeElement, select("daylight"));
  keyboard("Escape");
  assert.equal(doc.activeElement, toggle);
  assert(menu.hidden);
  toggle.click();
  doc.body.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
  assert(menu.hidden);
  for (const theme of themes) {
    toggle.click();
    select(theme).click();
    assert.equal(current(), theme);
    assert.equal(w.localStorage.getItem(key), theme);
    assert.equal(menu.querySelectorAll("[aria-checked=true]").length, 1);
    assert.equal(select(theme).getAttribute("aria-checked"), "true");
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    assert.equal(w.location.href, url);
    for (const id of ["replayLink", "stressLink"]) {
      const target = new URL(doc.getElementById(id).href);
      assert.equal(target.searchParams.get("theme"), theme);
      assert.equal(target.searchParams.get("mode"), "quant");
    }
    assert.deepEqual(requests, startup);
  }
  w.close();
  for (const [old, theme] of [
    ["cockpit", "obsidian-gold"],
    ["private-wealth", "ft-paper"],
    ["kyoto-jade", "ft-paper"],
    ["ultraviolet", "obsidian-gold"],
  ]) {
    for (const path of ["", "history", "stress-test"]) {
      const saved = await load(path, old);
      assert.equal(saved.current(), theme);
      assert.equal(saved.w.localStorage.getItem(key), theme);
      saved.w.close();
      const link = await load(
        path + "?mode=quant&theme=" + old + "#example",
        "daylight",
      );
      assert.equal(link.current(), theme);
      assert.equal(link.w.localStorage.getItem(key), "daylight");
      assert.equal(link.w.location.search, "?mode=quant&theme=" + theme);
      assert.equal(link.w.location.hash, "#example");
      link.w.close();
    }
  }
  for (const value of themes) {
    for (const path of ["", "files/"]) {
      const a = await load(path, value);
      assert.equal(a.current(), value);
      const tint = ["#0c131a", "#f7f8f6", "#f7efe4", "#050506"][
        themes.indexOf(value)
      ];
      assert.equal(
        a.doc.querySelector('meta[name="theme-color"]').content,
        tint,
      );
      const link = a.doc.getElementById(path ? "auditHome" : "auditFiles");
      assert.equal(new URL(link.href).searchParams.get("theme"), value);
      a.w.close();
    }
    const link = await load(
      "?view=latest&theme=" + value + "#test",
      "ft-paper",
    );
    assert.equal(link.current(), value);
    assert.equal(link.w.localStorage.getItem(key), "ft-paper");
    link.doc.querySelector("#themeToggle").click();
    link.doc.querySelector("[data-choice=daylight]").click();
    assert.equal(
      link.w.location.href,
      url + "?view=latest&theme=daylight#test",
    );
    assert.equal(link.w.localStorage.getItem(key), "daylight");
    link.w.close();
  }
  for (const [path, saved, blocked, expected] of [
    ["?theme=invalid", "daylight", false, "daylight"],
    ["?theme=untrusted", "not-a-theme", false, "original"],
    ["?theme=private-wealth", null, true, "ft-paper"],
    ["", null, true, "original"],
  ]) {
    const a = await load(path, saved, blocked);
    assert.equal(a.current(), expected);
    a.doc.querySelector("#themeToggle").click();
    a.doc.querySelector("[data-choice=ft-paper]").click();
    assert.equal(a.current(), "ft-paper");
    a.w.close();
  }
  for (const [path, stored, blocked, expected] of [
    ["", null, false, "quant"],
    ["", "client", false, "client"],
    ["?mode=invalid", "quant", false, "quant"],
    ["?mode=quant", "client", false, "quant"],
    ["?mode=client", "quant", false, "client"],
    ["?mode=client", null, true, "client"],
    ["", null, true, "quant"],
  ]) {
    const a = await load(
      path + (path ? "&" : "?") + "theme=ft-paper#home",
      null,
      blocked,
      stored,
    );
    assert.equal(a.doc.documentElement.dataset.viewMode, expected);
    assert.equal(
      a.doc.getElementById("simToggle") === null,
      expected === "client",
    );
    if (!blocked)
      assert.equal(a.w.localStorage.getItem("hq_view_mode"), stored);
    const calls = a.requests.slice();
    const next = expected === "client" ? "quant" : "client";
    a.doc.querySelector('[data-view="' + next + '"]').click();
    assert.equal(a.doc.documentElement.dataset.viewMode, next);
    assert.equal(a.current(), "ft-paper");
    assert.equal(a.w.location.hash, "#home");
    assert.equal(new URL(a.w.location.href).searchParams.get("mode"), next);
    assert.deepEqual(a.requests, calls);
    a.w.close();
  }
  console.log(
    "View modes, theme menu, keyboard, saved choices, links, reference pages, privacy fallback and no extra requests passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
