// Offline only. Each input is the unmodified Yahoo v8 daily chart response.
// Example: node scripts/build-replay.mjs raw-yahoo live-chart-yahoo
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { alignReplayAnchors } from "./replay-anchors.mjs";
import { gzipSync } from "node:zlib";
const [root, chartRoot] = process.argv.slice(2);
assert(
  root && chartRoot,
  "Provide the directory containing <Yahoo symbol>.json",
);
const read = (path) => readFileSync(path, "utf8"),
  json = (path) => JSON.parse(read(path));
const spec = json("seed/spec.json"),
  close = json("seed/close.json"),
  last = close.day,
  first = "2007-07-11";
const hashes = {};
function vendor(k, source = root) {
  const bytes = read(join(source, k + ".json"));
  hashes[source === root ? k : "chart_" + k] = createHash("sha256")
    .update(bytes)
    .digest("hex");
  const payload = JSON.parse(bytes),
    r = payload.chart.result[0];
  assert.equal(r.meta.dataGranularity, "1d");
  for (const [id, event] of Object.entries(r.events?.dividends || {})) {
    if (event.date < r.timestamp[0]) delete r.events.dividends[id];
  }
  return payload;
}
const spy = vendor("SPY"),
  sessions = spy.chart.result[0].timestamp.map((t) => [
    new Date(t * 1000).toISOString().slice(0, 10),
  ]);
const lib = ["model", "market", "providers", "sectors"]
  .map((k) => read("worker/" + k + ".js"))
  .join("\n");
const {
  symbols,
  sectorSymbols,
  dates,
  decodePrices,
  trend,
  radarHistory,
  replayRadar,
  sectorResult,
} = Function(
  "spec",
  "sessions",
  lib +
    ";return {symbols,sectorSymbols,dates,decodePrices,trend,radarHistory,replayRadar,sectorResult}",
)(spec, sessions);
const frames = Object.fromEntries(
  [...symbols, ...sectorSymbols].map((k) => [
    k,
    decodePrices(k === "SPY" ? spy : vendor(k), k),
  ]),
);
const calendar = json("seed/sessions.json").map((s) => s[0]);
const begin = dates.indexOf(first),
  end = dates.indexOf(last);
assert(begin >= 324 && end > begin);
assert.deepEqual(
  dates.slice(dates.indexOf(calendar[0]), end + 1),
  calendar.filter((x) => x <= last),
);
assert.equal([...frames.HYG.keys()][63], first);
const days = dates.slice(begin, end + 1);
const values = (k, lead = 0, col = "close") =>
  dates
    .slice(begin - lead, end + 1)
    .map((d) => frames[k].get(d)?.[col] ?? null);
const data = {
  version: spec.engineVersion,
  days,
  spy: values("SPY"),
  hyg_adj: values("HYG", 63, "adj"),
  lqd_adj: values("LQD", 63, "adj"),
  tnx: values("^TNX", 62),
  sma: [],
  passes: [],
  breadth: [],
};
// The live five-year chart was built from an earlier Yahoo download. Keep
// both ends of every return in that same vendor vintage. For the first 63
// overlapping sessions the denominators predate that chart's first day.
const chartStart = days.indexOf(json("seed/charts.json").CORE_CREDIT[0][0]);
assert(chartStart > 63);
data.creditAnchors = {};
for (const ticker of ["HYG", "LQD"]) {
  const source = decodePrices(vendor(ticker, chartRoot), ticker);
  const col = ticker.toLowerCase() + "_adj";
  for (let i = chartStart; i < days.length; i++) {
    const day = days[i];
    data[col][i + 63] = source.get(day).adj;
    if (i < chartStart + 63)
      (data.creditAnchors[day] ??= {})[col] = source.get(days[i - 63]).adj;
  }
}
for (const k of ["spy", "hyg_adj", "lqd_adj"])
  assert(
    data[k].every((n) => Number.isFinite(n) && n > 0),
    k,
  );
for (const key of ["vix", "move"]) {
  const timeline = new Map();
  radarHistory(frames["^" + key.toUpperCase()], last, timeline);
  data[key] = days.map((d) => timeline.get(d)?.level ?? null);
  data[key + "MA"] = days.map((d) => timeline.get(d)?.ma ?? null);
}
for (let i = begin; i <= end; i++) {
  const t = trend(frames.SPY, i);
  data.sma.push(t.sma);
  data.passes.push(t.epPassCount);
  data.breadth.push(sectorResult(dates[i], frames).count);
}
// Only this first archived date has an actual pre-close yield and the
// contemporaneous Yahoo adjusted anchors. Never revise an earlier observation.
data.captured = [
  {
    day: last,
    inputs: {
      ...close.inputs,
      ...replayRadar(last, frames["^VIX"], frames["^MOVE"]).window,
      epPassCount: data.passes.at(-1),
    },
    lo: close.diagnostics.rates_min,
    hi: close.diagnostics.rates_max,
    breadth: data.breadth.at(-1),
  },
];
alignReplayAnchors(data, close);
const output = JSON.stringify(data) + "\n";
writeFileSync("seed/history_daily_v465.json", output);
const digest = createHash("sha256").update(output).digest("hex");
writeFileSync(
  "evidence/replay510.json",
  JSON.stringify(
    {
      engineVersion: spec.engineVersion,
      first,
      last,
      sessions: days.length,
      changes_the_share: false,
      sha256: digest,
      source:
        "Yahoo Finance v8 daily 2003-01-02 through 2026-12-24. Raw closes except HYG and LQD adjusted closes. Overlapping credit uses the live chart Yahoo vintage. Captured closes take precedence.",
      hashes,
    },
    null,
    2,
  ) + "\n",
);
console.log({
  first,
  last,
  sessions: days.length,
  gzip: gzipSync(output, { level: 9 }).length,
  digest,
});
