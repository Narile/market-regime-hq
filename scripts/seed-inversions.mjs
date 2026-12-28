// Yahoo ^VIX3M daily chart paired only with the frozen VIX on that session.
// Rebuild with the 20y daily chart JSON in .tmp/curve/term-history.json.
import {readFileSync, writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const json = path => JSON.parse(readFileSync(path, "utf8"));
const {days, vix} = json("seed/history_daily_v465.json");
const data = json(".tmp/curve/term-history.json").chart.result[0];
assert.equal(data.meta.symbol, "^VIX3M");
const term = new Map();
data.timestamp.forEach((t,i) => {
  const date = new Date(t * 1000).toISOString().slice(0,10);
  const value = data.indicators.quote[0].close[i];
  if (Number.isFinite(value) && value > 0) term.set(date, Math.round(100 * value));
});
const inverted = {};
days.forEach((day,i) => {
  const spot = Math.round(100 * vix[i]), threeMonth = term.get(day);
  if (spot > 0 && threeMonth > 0 && spot >= threeMonth)
    inverted[day] = spot / threeMonth;
});
assert.equal(inverted["2026-03-23"].toFixed(3), "1.002");
console.log(Object.keys(inverted).length, "inversions from paired Yahoo closes");
writeFileSync("seed/options-inversions.json", JSON.stringify(inverted, null, 2)+"\n");
