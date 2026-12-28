// Build only a derived snapshot. Private raw maps never enter the deployment.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
const read = (k) => readFileSync(k, "utf8"),
  data = (k) => JSON.parse(read(k));
const day = data("seed/close.json").day;
const { triangleResult, trianglePair } = Function(
  "spec",
  "sessions",
  "stressSeed",
  read("worker/model.js") +
    "\nconst positive=n=>Number.isFinite(n)&&n>0;\n" +
    read("worker/growth.js") +
    "\n" +
    read("worker/triangle-rules.js") + "\n" + read("worker/triangle.js") +
    "\nreturn {triangleResult,trianglePair};",
)(data("seed/spec.json"), data("seed/sessions.json"), data("seed/stress_daily_v465.json"));
const load = (v) =>
  Object.fromEntries(
    ["SPY", "IEF", "GLD"].map((k) => [
      k,
      new Map(Object.entries(data(".tmp/triangle/" + v + "-" + k + ".json"))),
    ]),
  );
const y = load("yahoo"),
  t = load("tiingo");
assert(trianglePair(y, t, day));
const a = triangleResult(y, day),
  b = triangleResult(t, day);
for (const q of [a, b]) {
  assert.equal(q.status, "ok");
  assert.equal(q.as_of_live, day);
  assert.equal(q.last_12_month_ends.length, 12);
  assert(Object.values(q.metrics).every(Number.isFinite));
}
assert.equal(a.live_state, b.live_state);
assert.equal(a.month_end_state, b.month_end_state);
const matches = b.last_12_month_ends.filter(
  (h, j) => h.state === a.last_12_month_ends[j].state,
).length;
console.log("Same month-end classifications:", matches, "of 12");
writeFileSync(
  "seed/triangle.json",
  JSON.stringify(
    { corr_triangle: b, verification: { checked: true, source: "Tiingo" } },
    null,
    2,
  ) + "\n",
);
