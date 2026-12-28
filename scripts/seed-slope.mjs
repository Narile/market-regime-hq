import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const read = (p) => readFileSync(p, "utf8"),
  json = (p) => JSON.parse(read(p));
const { slopeResult, slopeFredRows } = Function(
  "spec",
  "sessions",
  ["model", "slope-rules", "slope"]
    .map((k) => read("worker/" + k + ".js"))
    .join("\n") + "\nreturn {slopeResult,slopeFredRows}",
)(json("seed/spec.json"), json("seed/sessions.json"));
const rates = new Map(json("seed/charts.json").T65.map(([d, , n]) => [d, n]));
function sample(day) {
  const maps = ["T10Y2Y", "T10Y3M"].map((k) =>
    slopeFredRows(read(".tmp/yield/" + k + ".csv"), k, day),
  );
  const result = slopeResult(...maps, rates, day);
  assert.equal(result.status, "ok");
  assert.equal(result.tail.length, 63);
  const { tail, ...summary } = result;
  console.log(summary);
  return result;
}
const historical = sample("2026-12-18");
assert.equal(historical.quadrant, "BEAR_FLATTENER");
assert.equal(historical.shape, "POSITIVE (UN-INVERTED)");
const current = sample(json("seed/close.json").day);
writeFileSync(
  "seed/slope.json",
  JSON.stringify(
    {
      reading: current,
      ...Object.fromEntries(
        ["T10Y2Y", "T10Y3M"].map((k) => [
          k,
          [
            ...slopeFredRows(
              read(".tmp/yield/" + k + ".csv"),
              k,
              current.as_of,
            ),
          ],
        ]),
      ),
    },
    null,
    2,
  ) + "\n",
);
