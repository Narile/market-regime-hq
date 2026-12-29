// Presentation policy over the existing model flags. No market calls.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const dates = ["2026-11-25", "2026-11-27", "2026-11-30", "2026-12-01"];
const context = {
  small: { metrics: { broad_on: true } },
  metal: { stress_active: false },
  coin: { metrics: { liq_on: true } },
};
const js = readFileSync("app/overview.js", "utf8");
const inspect = Function(
  "dates",
  "indexByDay",
  "contextReadings",
  js.slice(0, js.indexOf("function installOverview")) + "\nreturn ovFacts;",
)(dates, new Map(dates.map((d, i) => [d, i])), context);
const result = {
  trend: true,
  credit: true,
  trend_diff: 1,
  credit_bps: 50,
  projected_share_pct: 100,
};
const subject = {
  day: dates[2],
  r: result,
  i: { epPassCount: 28 },
  settled: true,
  agree: true,
  share: 50,
};
const report = {
  active_flags: [],
  as_of_et: dates[2],
  attention: { level: "Routine", level_id: 0 },
  trend_ok: true,
  credit_ok: true,
  clusters: { D_hedge_efficacy: { stressed: false } },
};
const previous = { ...report, as_of_et: dates[1] };
const read = (changes = {}, now = {}, prior = previous, settings = {}) =>
  inspect(
    { ...subject, ...changes },
    {},
    { ...report, ...now },
    prior,
    false,
    settings,
  );
const quiet = read();
assert.deepEqual(
  quiet.domains.map((d) => d.id),
  ["trend", "credit", "breadth", "vol", "rates", "liquidity", "hedge"],
);
assert(quiet.domains.every((d) => d.priority === 4));
assert.equal(quiet.risks.length, 0);
const p0 = read({ blocked: true, pending: { day: dates[2], share: 100 } });
assert.equal(p0.priority, 0);
assert.equal(p0.locked, false);
assert(p0.domains.slice(0, 2).every((d) => d.condition === "On hold"));
assert.equal(p0.provisional, false);
const pending = read({ pending: { day: dates[2], share: 0 } });
assert.equal(pending.activation, dates[3]);
assert.equal(pending.priority, 1);
assert.equal(pending.locked, true);
assert.equal(read({ pending: { day: dates[2], share: 50 } }).priority, 4);
const provisional = read({ agree: false }, {}, previous, {
  status: { waiting: true },
});
assert(!provisional.held && provisional.provisional && !provisional.locked);
assert.equal(
  read({}, {}, previous, { status: { rebalance: true } }).priority,
  1,
);
const flip = read({ r: { ...result, credit: false, credit_bps: 0 } });
assert.equal(flip.priority, 1);
assert.equal(flip.risks[0].id, "credit");
assert.equal(flip.domains[1].near, true);
assert.equal(
  read(
    { r: { ...result, trend_diff: -0.15, trend: false } },
    {},
    { ...previous, as_of_et: dates[0] },
  ).flips.length,
  0,
);
assert.equal(
  read({ r: { ...result, trend_diff: 0.15 } }).domains[0].priority,
  3,
);
assert.equal(
  read({ shadow: true, i: { epPassCount: 26 } }).domains[0].near,
  true,
);
assert.equal(
  read({ shadow: true }, {}, previous, { status: { rebalance: true } })
    .priority,
  4,
);
const p2 = read(
  {},
  { active_flags: ["rv20_90", "options_inversion"] },
  { ...previous, active_flags: ["rv20_80"] },
);
assert.equal(p2.domains[3].priority, 2);
assert.equal(p2.risks.length, 1);
assert.equal(p2.risks[0].change, "Worsened");
const repeat = read(
  {},
  {
    active_flags: ["rv20_90", "options_inversion"],
    attention: { level_id: 3, level: "Critical" },
  },
  { ...previous, active_flags: ["rv20_90", "options_inversion"] },
);
assert.equal(repeat.risks[0].change, "Persistent");
assert.equal(repeat.critical, true);
assert(!repeat.domains.some((x) => x.priority < 3));
const limited = read({}, { missing_inputs: ["options.vix3m"] });
assert(!limited.held && !limited.provisional);
assert.deepEqual(
  limited.domains.filter((d) => d.risk === null).map((d) => d.id),
  ["vol"],
);
assert(limited.domains[3].notices.includes("Reading incomplete"));
const caution = read(
  {},
  {
    active_flags: [
      "breadth_narrow",
      "high_yield_range",
      "options_inversion",
      "weak_diversification",
    ],
  },
);
assert.equal(caution.risks.length, 3);
assert.equal(caution.a.level, "Routine");
assert.deepEqual(subject.r, result);
console.log(
  "Overview priorities, preceding-session checks, local outages, overlap, conditional and pending state separation passed.",
);
