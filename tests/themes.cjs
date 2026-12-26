// Run after npm run build with node tests/themes.cjs.
const { JSDOM } = require("jsdom");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const source = readFileSync("dist/server/index.js", "utf8");
const files = JSON.parse(
  source.slice("const publicFiles=".length, source.indexOf(",spec=")),
);
const themes = ["original", "daylight", "cockpit", "private-wealth"];
const url = "https://dashboard.test/";
const key = "hq_ui_theme";
async function load(path, saved, blocked = false) {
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
  const startup = requests.slice();
  toggle.click();
  assert.equal(doc.activeElement, select("original"));
  keyboard("ArrowUp");
  assert.equal(doc.activeElement, select("private-wealth"));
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
    assert.deepEqual(requests, startup);
  }
  w.close();
  for (const value of themes) {
    for (const path of ["", "files/", "review/"]) {
      const a = await load(path, value);
      assert.equal(a.current(), value);
      a.w.close();
    }
    const link = await load("?view=latest&theme=" + value + "#test", "cockpit");
    assert.equal(link.current(), value);
    assert.equal(link.w.localStorage.getItem(key), "cockpit");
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
    ["?theme=private-wealth", null, true, "private-wealth"],
    ["", null, true, "original"],
  ]) {
    const a = await load(path, saved, blocked);
    assert.equal(a.current(), expected);
    a.doc.querySelector("#themeToggle").click();
    a.doc.querySelector("[data-choice=cockpit]").click();
    assert.equal(a.current(), "cockpit");
    a.w.close();
  }
  console.log(
    "Theme menu, keyboard, saved choices, links, reference pages, privacy fallback and no extra requests passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
