// One-time bootstrap from private, dated adjusted-close maps. The deployable
// file contains derived figures only, no credentials or vendor price histories.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
const read = (k) => readFileSync(k, "utf8");
const data = (k) => JSON.parse(read(k));
const day = data("seed/close.json").day;
const { growthQuad, percentChange } = Function(
  "spec",
  "sessions",
  read("worker/model.js") +
    "\nconst positive=n=>Number.isFinite(n)&&n>0;\n" +
    read("worker/growth.js") +
    "\nreturn {growthQuad,percentChange};",
)(data("seed/spec.json"), data("seed/sessions.json"));
const symbols = ["XLI", "XLU", "UUP"];
const series = (vendor) =>
  Object.fromEntries(
    symbols.map((k) => [
      k,
      new Map(
        Object.entries(data(".tmp/growth/" + vendor + "-" + k + ".json")),
      ),
    ]),
  );
const y = series("yahoo"),
  t = series("tiingo");
for (const k of symbols)
  assert(Math.abs(percentChange(y[k].get(day), t[k].get(day))) <= 0.25);
const a = growthQuad(y, day),
  b = growthQuad(t, day),
  g = growthQuad({ ...y, UUP: t.UUP }, day);
for (const q of [a, b, g]) {
  assert.equal(q.as_of_live, day);
  assert.equal(q.last_12_month_ends.length, 12);
  assert.equal(q.live_quad, g.live_quad);
  assert.deepEqual(q.last_12_month_ends, g.last_12_month_ends);
}
writeFileSync(
  "seed/growth-dollar.json",
  JSON.stringify(
    {
      growth_dollar_quad: g,
      verification: {
        checked: true,
        dollar: "Tiingo",
        yahoo_distance_pct: a.metrics.uup_dist_ma126_pct,
      },
    },
    null,
    2,
  ) + "\n",
);
