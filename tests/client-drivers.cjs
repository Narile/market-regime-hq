const assert = require("node:assert/strict");

module.exports = function checkDrivers(document, trendOn, creditOn) {
  let trendStyle;
  for (const [id, title, pass, word, subtitle] of [
    [
      "trend",
      "Equity Trend",
      trendOn,
      trendOn ? "Uptrend" : "Downtrend",
      "S&P 500 vs. long-term average",
    ],
    [
      "credit",
      "Credit Spread",
      creditOn,
      creditOn ? "Healthy" : "Cautious",
      "High-yield vs. investment-grade credit (3-month)",
    ],
  ]) {
    const card = document.getElementById(id);
    const get = (selector) => card.querySelector(selector);
    const tone = pass ? "green" : "red";
    assert.deepEqual(
      Array.from(card.children, (el) => el.className),
      ["driver-header", "driver-metric", "market-label", "needle", "boundary"],
    );
    assert.equal(card.dataset.tone, tone);
    assert.equal(get(".driver-header strong").textContent, title);
    assert.equal(card.querySelectorAll(".pill").length, 1);
    assert.equal(
      get(".driver-header .pill." + tone).textContent,
      pass ? "PASS" : "FAIL",
    );
    const hero = get(".driver-metric b");
    assert.equal(hero.textContent, word);
    const css = document.defaultView.getComputedStyle(hero);
    assert.equal(css.whiteSpace, "nowrap");
    const type = [css.fontSize, css.fontWeight, css.lineHeight];
    if (id === "trend") trendStyle = type;
    else assert.deepEqual(type, trendStyle);
    assert.ok(get(".driver-metric b + .spark"));
    assert.equal(get(".market-label").textContent, subtitle);
    assert.equal(
      get(".boundary span:first-child").textContent,
      pass ? "Above threshold" : "Below threshold",
    );
    assert.equal(get(".boundary span:last-child").textContent, "50% weight");
    assert.doesNotMatch(
      card.textContent.replace("50% weight", ""),
      /%|200[- ]|DMA|Near-Tie|\$|Supportive/,
    );
    const pin = parseFloat(get(".needle").style.getPropertyValue("--pin"));
    assert.ok(pin >= 0 && pin <= 100);
  }
};
