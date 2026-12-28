// Offline bootstrap only. Inputs are vendor extracts, never part of the deploy.
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
const read = (f) => readFileSync(f, "utf8"),
  json = (f) => JSON.parse(read(f));
const core = json("seed/history_daily_v465.json"),
  end = core.days.at(-1);
function yahoo(symbol, adjusted = false) {
  const src =
    symbol === "VIX3M"
      ? ".tmp/curve/term-history.json"
      : ".tmp/machine/" + symbol + ".json";
  const { timestamp, indicators, meta } = json(src).chart.result[0];
  assert.equal(meta.symbol.replace(/^\^/, ""), symbol);
  const values = adjusted
    ? indicators.adjclose[0].adjclose
    : indicators.quote[0].close;
  return new Map(
    timestamp
      .map((t, i) => [new Date(t * 1000).toISOString().slice(0, 10), values[i]])
      .filter(([day, v]) => day <= end && Number.isFinite(v) && v > 0),
  );
}
function fred(k) {
  return new Map(
    read(".tmp/yield/" + k + ".csv")
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.split(","))
      .filter(([d, v]) => d <= end && v && Number.isFinite(+v))
      .map(([d, v]) => [d, +v]),
  );
}
const dates = [
  ...[...yahoo("GSPC").keys()].filter((d) => d < core.days[0]),
  ...core.days,
];
assert(dates.every((d, i) => !i || dates[i - 1] < d));
const sessions = dates
  .map((d) => [d])
  .concat(json("seed/sessions.json").filter(([d]) => d > end));
const rules = [
  "model",
  "growth",
  "triangle-rules",
  "triangle",
  "curve-rules",
  "slope-rules",
  "slope",
  "observation-pack",
]
  .map((k) => read("worker/" + k + ".js"))
  .join("\n");
const {
  growthWindow,
  triangleWindows,
  packedGrowth,
  packedTriangle,
  packedCurve,
  packedSlope,
  slopeResult,
} = Function(
  "spec",
  "sessions",
  "stressSeed",
  "const positive=n=>Number.isFinite(n)&&n>0;\n" +
    rules +
    "\nreturn {growthWindow,triangleWindows,packedGrowth,packedTriangle,packedCurve,packedSlope,slopeResult};",
)(json("seed/spec.json"), sessions, json("seed/stress_daily_v465.json"));
function inputs() {
  const growth = {},
    mixed = {},
    triangle = {},
    tiingo = {};
  const prices = (area, v, k) =>
    new Map(Object.entries(json(".tmp/" + area + "/" + v + "-" + k + ".json")));
  for (const k of ["SPY", "IEF", "GLD"]) {
    triangle[k] = yahoo(k, true);
    tiingo[k] = prices("triangle", "tiingo", k);
  }
  for (const k of ["XLI", "XLU", "UUP"]) {
    growth[k] = yahoo(k, true);
    mixed[k] = prices("growth", k === "UUP" ? "tiingo" : "yahoo", k);
  }
  const spot = yahoo("VIX"),
    rates = yahoo("TNX");
  core.days.forEach((d, i) => spot.set(d, core.vix[i]));
  for (const [d, , value] of json("seed/charts.json").T65) rates.set(d, value);
  return {
    growth,
    mixed,
    triangle,
    tiingo,
    spot,
    rates,
    term: yahoo("VIX3M"),
    two: fred("T10Y2Y"),
    three: fred("T10Y3M"),
  };
}
function build(
  { growth, mixed, triangle, tiingo, spot, rates, term, two, three },
  through = end,
) {
  const fallback = triangleWindows(triangle),
    primary = triangleWindows(tiingo);
  const out = { format:1,engineVersion:core.version, dates: [], growth: [], triangle: [], curve: [], slope: [] };
  for (let i = 125; i < dates.length && dates[i] <= through; i++) {
    const d = dates[i],
      window = dates.slice(i - 125, i + 1);
    out.dates.push(d);
    const book =
      window[0] >= "2007-03-01" &&
      [mixed, growth].find((s) =>
        window.every(
          (date, j) =>
            s.UUP.get(date) > 0 &&
            (j < 62 || (s.XLI.get(date) > 0 && s.XLU.get(date) > 0)),
        ),
      );
    const g = book && growthWindow(book, window);
    out.growth.push(g ? packedGrowth(g.quad, g.metrics, book === mixed) : null);
    const a = primary(i),
      t = a ?? fallback(i);
    out.triangle.push(
      t
        ? packedTriangle(
            t.corr_spy_ief,
            t.corr_spy_gld,
            t.corr_ief_gld,
            t.downside,
            t === a,
          )
        : null,
    );
    out.curve.push(
      d >= "2007-12-04" ? packedCurve(spot.get(d), term.get(d)) : null,
    );
    // Allow the same bounded, backward-only carry on historical rate holidays.
    const rateDate = dates
      .slice(i - 3, i + 1)
      .findLast((day) => rates.get(day) > 0);
    const local = {
      get: (day) =>
        rates.get(day) ?? (day === d ? rates.get(rateDate) : undefined),
    };
    const s = slopeResult(two, three, local, d);
    if (s?.status === "ok") s.TNX.date = rateDate;
    out.slope.push(s?.status === "ok" ? packedSlope(s) : null);
  }
  return out;
}
const raw = inputs(),
  data = build(raw),
  encoded = JSON.stringify(data);
for (const k of ["growth", "triangle", "curve", "slope"]) {
  const first = data[k].findIndex(Boolean);
  console.log(
    k,
    data.dates[first],
    data[k].slice(first).filter((t) => !t).length,
    "gaps",
    data[k].at(-1),
  );
}
if (process.argv.includes("--perturb")) {
  const D = "2020-03-23";
  for (const series of Object.values(raw))
    for (const map of series instanceof Map
      ? [series]
      : Object.values(series)) {
      for (const d of map.keys()) if (d > D) map.set(d, 999999);
    }
  const changed = build(raw),
    n = data.dates.indexOf(D) + 1;
  assert(n > 0);
  for (const k of Object.keys(data).filter(k=>Array.isArray(data[k])))
    assert.deepEqual(changed[k].slice(0, n), data[k].slice(0, n));
  assert.notDeepEqual(changed.slope.at(-1), data.slope.at(-1));
  console.log("All historical columns unchanged through", D);
}
console.log(
  data.dates.length,
  gzipSync(encoded, { level: 9 }).length,
  "bytes compressed",
);
writeFileSync("seed/time-machine.json", encoded + "\n");
