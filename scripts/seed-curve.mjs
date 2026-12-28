// Use the same parsers, dates and observation rules as the Worker.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const read = (p) => readFileSync(p, "utf8"),
  json = (p) => JSON.parse(read(p));
const day = json("seed/close.json").day;
const { curveResult, curveYahooRows, curveCboeRows } = Function(
  "spec",
  "sessions",
  read("worker/model.js") +
    "\nconst positive=n=>Number.isFinite(n)&&n>0;\n" +
    read("worker/curve-rules.js") +
    "\n" +
    read("worker/curve.js") +
    "\nreturn {curveResult,curveYahooRows,curveCboeRows}",
)(json("seed/spec.json"), json("seed/sessions.json"));
const secondary = [];
const maps = ["VIX", "VIX3M"].map((k) => {
  const path = ".tmp/curve/" + k;
  const y = curveYahooRows(json(path + ".json"), "^" + k, day);
  const c = curveCboeRows(read(path + ".csv"), day);
  assert.equal(c.size, 30);
  for (const [d, value] of c) {
    if (y.get(d) !== value)
      console.log("Historical close difference", k, d, y.get(d), value);
    assert(y.get(d) > 0 && value > 0);
  }
  secondary.push(c);
  return y;
});
const value = curveResult(...maps, day);
assert.equal(value.as_of_live, day);
assert.equal(value.status, "ok");
assert.equal(value.trailing_30d.length, 30);
assert(value.month_end_state);
const reference = curveResult(...secondary, day);
assert.deepEqual(reference.metrics, value.metrics);
assert.equal(reference.month_end_state, value.month_end_state);
console.log(
  "Matched live metrics and month-end state",
  day,
  value.live_state,
  value.metrics,
);
writeFileSync(
  "seed/curve.json",
  JSON.stringify(
    {
      vix_curve_radar: value,
      sources: { vix_close: "Yahoo Finance", vix3m_close: "Yahoo Finance" },
    },
    null,
    2,
  ) + "\n",
);
