import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { api, setup } from "./helpers.mjs";
const report = Function(
  readFileSync("app/protection.js", "utf8") + ";return protectionReport",
)();
const { book } = await api.readStressBook(setup().env.DB);
const replay = (from, to) => api.stressWindow(book, from, to, true);
const fixture = (base, spy) =>
  report({
    base_equity: base,
    spy_equity: spy,
    dates: base.map((_, i) => "d" + i),
  });
const pct = (x) => (x * 100).toFixed(2);
test("Full protection study is paired on 4,645 intervals and preserves the 233 decisions", () => {
  const { series, metrics } = replay("2007-07-11", "2026-12-24");
  const { counts, total, missed, avoided, episodes } = report(series);
  assert.equal(book.decisions.length, 233);
  assert.equal(total, 4645);
  assert.deepEqual(counts, { behind: 3258, ahead: 1092, tied: 295 });
  assert.equal(((100 * counts.behind) / total).toFixed(1), "70.1");
  assert.deepEqual(
    ["base", "spy"].map((k) => pct(metrics[k].max_dd)),
    ["-18.23", "-55.19"],
  );
  assert.deepEqual(
    [missed, avoided].map((p) => [pct(p.gap), p.from, p.to]),
    [
      ["49.19", "2020-03-23", "2021-03-23"],
      ["44.88", "2007-11-21", "2008-11-20"],
    ],
  );
  assert.equal(episodes.length, 56);
  assert.equal(episodes.filter((e) => e.caught).length, 51);
  assert.equal(episodes[0].caught, null);
  assert.equal(episodes[0].low, "2009-03-09");
  const a = episodes.find((x) => x.low === "2018-12-24");
  assert.deepEqual(
    [a.lag, a.caught, a.sessions],
    ["2018-12-26", "2020-03-16", 306],
  );
});
test("252 returns require 253 observations and use unrounded values", () => {
  const values = Array(252).fill(100);
  assert.equal(fixture(values, values).total, 0);
  const last = (a, b) => fixture([...values, a], [...values, b]);
  assert.equal(last(100, 100 + 1e-12).counts.tied, 1);
  assert.equal(last(100, 100.001).counts.behind, 1);
  assert.equal(last(100.001, 100).counts.ahead, 1);
  assert.equal(pct(last(95, 110).missed.gap), "10.00");
  assert.equal(pct(last(105, 90).avoided.gap), "10.00");
  assert.throws(() => last(null, 100));
  assert.throws(() => last(100, NaN));
  assert.equal(report(replay("2020-02-19", "2020-03-23").series).total, 0);
});
test("Relative catch-up measures from the low and includes unresolved or truncated declines", () => {
  const base = [100, 100, 100, 100, 130],
    spy = [100, 80, 85, 100, 101];
  assert.equal(fixture(base.slice(0, 2), spy.slice(0, 2)).episodes.length, 0);
  assert.equal(
    fixture(base.slice(0, 3), spy.slice(0, 3)).episodes[0].sessions,
    0,
  );
  assert.equal(
    fixture(base.slice(0, 4), spy.slice(0, 4)).episodes[0].caught,
    null,
  );
  const recovered = fixture(base, spy).episodes;
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].caught, "d4");
  assert.equal(recovered[0].sessions, 2);
  assert.equal(fixture(spy, spy).episodes.length, 0);
});
