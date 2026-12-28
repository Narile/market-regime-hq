// Optional signed-off source files are kept outside Git. Published data is derived.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  realized20,
  rank20,
  intelligenceSnapshot,
  packIntel,
} from "../worker/intelligence.js";
const read = (p) => readFileSync(p, "utf8"),
  json = (p) => JSON.parse(read(p));
const d = json("seed/history_daily_v465.json"),
  cols = json("seed/time-machine.json"),
  table = json("seed/cond_probs_v215.json");
const calendar = d.days
  .map((x) => [x])
  .concat(json("seed/sessions.json").filter(([x]) => x > d.days.at(-1)));
const replay = Function(
  "spec",
  "sessions",
  [
    "worker/model",
    "worker/market",
    "worker/history",
    "app/charts",
    "app/replay-core",
  ]
    .map((f) => read(f + ".js"))
    .join("\n") + "\nreturn createReplay;",
)(
  json("seed/spec.json"),
  calendar,
)(d);
const yahoo = (file) => {
  const { timestamp, indicators } = json(file).chart.result[0];
  return new Map(
    timestamp.map((t, i) => [
      new Date(t * 1000).toISOString().slice(0, 10),
      indicators.adjclose[0].adjclose[i],
    ]),
  );
};
const iwm = yahoo(".tmp/65/IWM"),
  spy = yahoo(".tmp/machine/SPY.json"),
  ief = yahoo(".tmp/machine/IEF.json");
const checked = new Map(
  json(".tmp/65/check").map((r) => [r.date.slice(0, 10), r.adjClose]),
);
const fred = new Map(
  read(".tmp/65/DFII10")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split(","))
    .filter(([d, x]) => x && Number.isFinite(+x))
    .map(([d, x]) => [d, +x]),
);
const end = d.days.at(-1);
const delta = 1e4 * Math.abs(iwm.get(end) / checked.get(end) - 1);
console.log(
  "IWM Yahoo / Tiingo",
  end,
  iwm.get(end),
  checked.get(end),
  delta,
  "bps",
);
assert(delta <= 25);
const at = cols.dates.indexOf(d.days[0]),
  vol = [],
  rows = [],
  counts = [0, 0, 0, 0];
let previous,
  changes = 0;
for (const [i, day] of d.days.entries()) {
  const v = replay.snapshot(day, "base_me"),
    r = v.result,
    j = at + i;
  const rv = realized20(d.spy.slice(Math.max(i - 20, 0), i + 1)),
    pct = rank20(rv, vol);
  vol.push(rv);
  const [b, g, p, , , , , w] = cols.triangle[j] ?? [];
  const y = cols.slope[j],
    curve = cols.curve[j],
    x = cols.growth[j];
  const pos = cols.dates
    .slice(j - 5, j + 1)
    .reverse()
    .find((d) => fred.has(d));
  const start = cols.dates[j - 63];
  let worst = Infinity,
    worstReturn = null;
  for (let k = j - 63; k <= j; k++) {
    const now = cols.dates[k],
      before = cols.dates[k - 1],
      drop = spy.get(now) / spy.get(before) - 1;
    if (drop < worst) {
      worst = drop;
      worstReturn = 100 * (ief.get(now) / ief.get(before) - 1);
    }
  }
  const inputs = {
    core_trend: +r.trend,
    core_credit: +r.credit,
    core_lights: r.lights,
    trend_diff: r.trend_diff,
    credit_spread: r.credit_spread,
    rv20: rv,
    rv20_pct: pct,
    vix_ratio: curve ? curve[0] / curve[1] : null,
    c06_cnt: v.breadth,
    vb2_alert: null,
    vix_gap: v.hasVol ? v.inputs.vix - v.inputs.vixMA : null,
    t65: v.hasRate ? v.inputs.t65 : null,
    move: v.inputs.move,
    move_gap: v.hasVol ? v.inputs.move - v.inputs.moveMA : null,
    t10y3m: y ? y[1] / 100 : null,
    spy_ief: b / 1e4,
    spy_gld: g / 1e4,
    ief_gld: p / 1e4,
    ief_worst: w / 1e4,
    ief_worst_day: worstReturn,
    xli_xlu: x ? x[1] / 1e4 : null,
    iwm_spy:
      100 *
      (iwm.get(day) / iwm.get(start) / (spy.get(day) / spy.get(start)) - 1),
    iwm_status: day === end ? "verified" : "historical",
    real_yield: fred.get(pos) ?? null,
    real_date: pos ?? null,
    real_lag: pos ? j - cols.dates.indexOf(pos) : null,
    t11_active: !!r.t11Start,
  };
  const record = packIntel(day, inputs, previous);
  rows.push(record);
  if (day >= "2008-01-01") {
    counts[record.state.level]++;
    if (previous.state.level !== record.state.level) changes++;
  }
  if (["2026-12-18", "2026-12-24", "2026-03-23"].includes(day)) {
    const a = intelligenceSnapshot(record, table);
    console.log(
      day,
      a.attention,
      inputs.rv20_pct,
      a.conflict_banner,
      Object.values(a.clusters).map((c) => c.stressed),
    );
  }
  previous = record;
}
const total = counts.reduce((s, n) => s + n, 0);
console.log(
  "2008–2026",
  total,
  counts,
  counts.map((n) => ((100 * n) / total).toFixed(1)),
  changes,
  changes / 19,
);
writeFileSync(
  "seed/intelligence-65.json",
  JSON.stringify({ format: 1, rows }) + "\n",
);
