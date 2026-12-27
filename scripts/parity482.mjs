// Usage: node scripts/parity482.mjs <directory containing raw Yahoo v8 daily SPY/HYG/LQD.json>
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const baseline = "e684d36bc39fd5ec5fc59fc8ed509128e6dcc402";
const sources = {},
  symbols = ["SPY", "HYG", "LQD"];
const raw = symbols.map((symbol) => {
  const file = readFileSync(process.argv[2] + "/" + symbol + ".json");
  sources[symbol] = createHash("sha256").update(file).digest("hex");
  const data = JSON.parse(file);
  const series = data.chart.result[0];
  // Yahoo includes a 2004-12-31 LQD dividend before the first Jan 2005 bar.
  for (const [id, event] of Object.entries(series.events.dividends)) {
    if (event.date < series.timestamp[0]) delete series.events.dividends[id];
  }
  return data;
});
const sessions = raw[0].chart.result[0].timestamp.map((t) => [
  new Date(t * 1000).toISOString().slice(0, 10),
]);
const modes = ["base_me", "extra_patient_me"];
function replay(old) {
  const read = (file) =>
    old
      ? execFileSync("git", ["show", baseline + ":" + file], {
          encoding: "utf8",
        })
      : readFileSync(file, "utf8");
  const spec = JSON.parse(read("seed/spec.json"));
  assert.equal(spec.engineVersion, "v4.6.5");
  const code = ["model", "validation", "market", "providers"]
    .map((k) => read("worker/" + k + ".js"))
    .join("\n");
  const api = Function(
    "spec",
    "sessions",
    code +
      "\nreturn {decodePrices,trend,roc,model,dates," +
      (old ? "" : "dailyState") +
      "}",
  )(spec, sessions);
  const [spy, hyg, lqd] = raw.map((data, i) =>
    api.decodePrices(data, symbols[i]),
  );
  const records = {};
  for (const [i, day] of api.dates.entries()) {
    if (
      day < "2007-07-01" ||
      day > "2026-11-30" ||
      day.slice(0, 7) === api.dates[i + 1]?.slice(0, 7)
    )
      continue;
    const tr = (m) => {
      const closes = api.dates.slice(i - 63, i + 1).map((d) => m.get(d)?.adj);
      assert.ok(
        closes.length === 64 &&
          closes.every((x) => Number.isFinite(x) && x > 0),
        day,
      );
      return api.roc(closes.at(-1), closes[0]);
    };
    const s = { day, ...api.trend(spy, i), hyg: tr(hyg), lqd: tr(lqd) };
    const result = old
      ? Object.fromEntries(modes.map((m) => [m, api.model(s, m)]))
      : api.dailyState(s).results;
    records[day] = modes.map((m) => result[m].projected_share_pct);
    const credit = s.hyg - 0.42 * s.lqd > 0;
    assert.deepEqual(
      records[day],
      [s.spy >= s.sma, s.epPassCount >= 26].map(
        (t) => 50 * (Number(t) + Number(credit)),
      ),
      day,
    );
  }
  assert.equal(Object.keys(records).length, 233);
  return records;
}
const before = replay(true),
  after = replay(false);
assert.deepEqual(after, before);
const report = {
  baseline,
  engineVersion: "v4.6.5",
  source:
    "Yahoo v8 daily. SPY close and HYG/LQD adjclose, paired model replay.",
  sources,
  modes,
  months: 233,
  changes_the_share: false,
  rows: Object.keys(before).map((day) => ({
    day,
    before: before[day],
    after: after[day],
  })),
};
writeFileSync(
  "evidence/parity482.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  "233/233 both modes · 466 matched decisions · changes_the_share: false",
  report.rows.at(-1),
);
