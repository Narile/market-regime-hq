import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const read = (f) => readFileSync(f, "utf8"),
  json = (f) => JSON.parse(read(f));
const { coinSeries, completeCoinBars, visibleLiquidity } = Function(
  read("worker/observational-rules.js") +
    ";return {coinSeries,completeCoinBars,visibleLiquidity}",
)();
const { dates, growth } = json("seed/time-machine.json");
const day = dates.at(-1),
  utc = "2026-12-28",
  rows = json("seed/intelligence-65.json").rows;
const chart = (f) => json(f).chart.result[0];
const prices = (f) => {
  const x = chart(f);
  return new Map(
    x.timestamp.map((t, i) => [
      new Date(t * 1000).toISOString().slice(0, 10),
      x.indicators.adjclose[0].adjclose[i],
    ]),
  );
};
const g = prices(".tmp/66/GLD.json"),
  s = prices(".tmp/machine/SPY.json"),
  i = prices(".tmp/65/IWM");
const gold = dates.map((d, n) => {
  if (n < 125) return null;
  const ps = dates.slice(n - 125, n + 1).map((d) => g.get(d));
  if (!ps.every((p) => p > 0)) return null;
  return +(
    ((ps.at(-1) * 126) / ps.reduce((x, y) => x + y, 0) - 1) *
    100
  ).toFixed(9);
});
const bars = completeCoinBars(json(".tmp/670/BTC.json"), utc);
const points = coinSeries(dates, bars).filter((p) => p[0] >= "2015-04-01");
const live = visibleLiquidity(points, bars.at(-1)[0], utc, day);
const small = rows.at(-1).inputs.iwm_spy,
  start = dates.at(-64);
assert.equal(
  +(
    100 *
    (i.get(day) / s.get(day) / (i.get(start) / s.get(start)) - 1)
  ).toFixed(8),
  small,
);
assert.equal(small.toFixed(2), "-0.85");
assert.equal(gold.at(-1).toFixed(3), "-11.165");
assert.equal(live.metrics.btc_dist_ma200_pct.toFixed(2), "-28.71");
assert.equal(live.as_of_live, day);
const lastMonth = dates.findLastIndex((d) => d.slice(0, 7) !== day.slice(0, 7)),
  me = dates[lastMonth];
const latest = {
  day,
  small,
  gold: gold.at(-1),
  usd: json("seed/growth-dollar.json").growth_dollar_quad.metrics.usd_up,
};
const month = {
  day: me,
  small: rows.find((r) => r.day === me).inputs.iwm_spy,
  gold: gold[lastMonth],
  usd: [2, 4].includes(growth[lastMonth][0]),
};
writeFileSync(
  "seed/context67.json",
  JSON.stringify({ latest, month, gold, points, bars: bars.slice(-410) }) +
    "\n",
);
console.log({ latest, month, live, first: points[0], length: points.length });
