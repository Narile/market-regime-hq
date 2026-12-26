// Offline release task. Inputs are Yahoo Finance daily chart responses with
// adjusted closes, dividends and 10y of warm-up history. Never run on the EOD path.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const dir = process.argv[2];
if (!dir)
  throw Error(
    "Pass the directory containing one Yahoo daily JSON file per ticker.",
  );
const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const spec = json("seed/spec.json"),
  sessions = json("seed/sessions.json"),
  initial = json("seed/close.json");
const code = ["model", "market", "providers", "sectors", "history"]
  .map((k) => read("worker/" + k + ".js"))
  .join("\n");
const helpers = Function(
  "spec",
  "sessions",
  code +
    ";return {symbols,sectorSymbols,sectorResult,trend,roc,model,historyPoint,radarHistory,decodePrices}",
)(spec, sessions);
const { day: last } = initial;
const dates = sessions.map(([d]) => d);
const frames = {};
for (const k of [...helpers.symbols, ...helpers.sectorSymbols]) {
  const data = json(join(dir, k + ".json"));
  assert.equal(data.chart.result[0].meta.dataGranularity, "1d");
  frames[k] = helpers.decodePrices(data, k);
}
const vs = new Map(),
  ms = new Map();
helpers.radarHistory(frames["^VIX"], last, vs);
helpers.radarHistory(frames["^MOVE"], last, ms);
const out = {
  CORE_TREND: [],
  CORE_CREDIT: [],
  EP: [],
  T65: [],
  T11: [],
  C06: [],
  SCORE: [],
  SCORE_EP: [],
  CALENDAR: [],
};
const end = dates.indexOf(last);
for (let i = end - 1259; i <= end; i++) {
  const day = dates[i];
  const credit = (k) =>
    helpers.roc(frames[k].get(day).adj, frames[k].get(dates[i - 63]).adj);
  const rates = dates
    .slice(i - 62, i + 1)
    .map((d) => frames["^TNX"].get(d).close);
  const lo = Math.min(...rates),
    hi = Math.max(...rates),
    y10 = rates.at(-1);
  const v = vs.get(day),
    m = ms.get(day);
  // Historical closes are descriptive. Only a captured reading can supply
  // the pre-close rate. The service overlays later recorded closes at read time.
  const s =
    day === last
      ? initial.inputs
      : {
          day,
          ...helpers.trend(frames.SPY, i),
          hyg: credit("HYG"),
          lqd: credit("LQD"),
          y10,
          t65: Math.round(((y10 - lo) / (hi - lo)) * 1e12) / 1e10,
          vix: v.level,
          move: m?.level ?? null,
          vixMA: v.ma,
          moveMA: m?.ma ?? null,
        };
  const diagnostics =
    day === last ? initial.diagnostics : { rates_min: lo, rates_max: hi };
  const base = helpers.model(s),
    ep = helpers.model(s, "extra_patient_me");
  const breadth = helpers.sectorResult(day, frames);
  assert.equal(breadth.missing.length, 0);
  for (const [key, points] of Object.entries(out)) {
    const values =
      key === "C06"
        ? [breadth.count]
        : helpers.historyPoint(
            key,
            s,
            key === "SCORE_EP" ? ep : base,
            diagnostics,
          );
    assert(
      values.every((n) => Number.isFinite(n) || (key === "T11" && n === null)),
    );
    points.push([day, ...values]);
  }
}
assert.equal(out.SCORE.at(-1)[1], 59);
assert.equal(out.C06.at(-1)[1], 3);
writeFileSync("seed/charts.json", JSON.stringify(out) + "\n");
console.log(
  "NYSE sessions",
  out.SCORE.length,
  out.SCORE[0][0],
  last,
  "MOVE gaps",
  out.T11.filter((p) => p[1] == null).length,
);
