// Resolve the compiled theme tokens used for text and controls by the
// briefing, proof sheet and workbench. Does not infer layout from JSDOM.
const { JSDOM } = require("jsdom");
const assert = require("node:assert/strict");
function luminance(css) {
  const hex =
    css === "white"
      ? "#ffffff"
      : css.length === 4
        ? "#" +
          css
            .slice(1)
            .split("")
            .map((x) => x + x)
            .join("")
        : css;
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((x) => Number.parseInt(x, 16) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const pair = [a, b].map(luminance);
  return (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
}
async function check() {
  const { setup } = await import("./helpers.mjs");
  const api = (await import("../dist/server/index.js")).default;
  const { req, env, ctx } = setup();
  const html = await (await api.fetch(req("/"), env, ctx)).text();
  const dom = new JSDOM(html);
  const d = dom.window.document;
  for (const name of ["original", "daylight", "ft-paper", "obsidian-gold"]) {
    d.documentElement.dataset.theme = name;
    const style = dom.window.getComputedStyle(d.documentElement);
    const token = (k) => style.getPropertyValue("--" + k).trim();
    const samples = [];
    const swatches = [token("bg-page"), token("sky"), token("accent-green")];
    assert.deepEqual(token("swatches").match(/#[0-9a-f]{6}/gi), swatches);
    const choice = d.querySelector('[data-choice="' + name + '"]');
    assert.equal(
      dom.window.getComputedStyle(choice).getPropertyValue("--swatches").trim(),
      token("swatches"),
    );
    for (const [bg, inks] of [
      ["bg-page", ["text-primary", "text-muted", "sky", "accent-green"]],
      [
        "bg-card",
        ["text-primary", "text-muted", "sky", "accent-amber", "accent-red"],
      ],
      [
        "tile",
        ["text-primary", "text-muted", "sky", "accent-green", "accent-amber"],
      ],
      ["sky", ["on-selected"]],
      ["benchmark", ["on-selected"]],
      ["accent-amber", ["on-selected"]],
    ])
      for (const fg of inks)
        samples.push([bg, fg, ratio(token(bg), token(fg))]);
    const banner = token("sandbox-fg");
    samples.push(["bg-card", "sandbox", ratio(token("bg-card"), banner)]);
    for (const [bg, fg, n] of samples)
      assert(n >= 4.5, name + " " + bg + "/" + fg + " " + n);
    console.log(
      name,
      samples.length +
        " pairs · minimum " +
        Math.min(...samples.map((r) => r[2])).toFixed(2) +
        ":1",
    );
  }
  dom.window.close();
}
check().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
