// Offline adapter tests. Invoke with the handoff's reference/Cases.json to
// also exercise every reference scenario against native model results.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { api, spec, initial, sessions } from "./helpers.mjs";

const dates = sessions.map((t) => t[0]),
  indexByDay = new Map(dates.map((d, i) => [d, i]));
const instant = (t) => Date.parse(t) / 1000;
const isME = (d) => dates[indexByDay.get(d) + 1]?.slice(0, 7) !== d.slice(0, 7);
const deps = {
  dates,
  indexByDay,
  spec,
  sessions,
  instant,
  et: api.et,
  isME,
  fillTime: api.fillTime,
  nextME: (d) => dates.find((day) => day > d && isME(day)),
  gapIssue: () => false,
};
const adapt = Function(
  ...Object.keys(deps),
  readFileSync("app/today.js", "utf8") + "; return todayFacts;",
)(...Object.values(deps));
const displayBrief = Function(
  "location",
  readFileSync("app/today.js", "utf8") + "; return todayFlag();",
);
for (const search of ["", "?mode=client", "?mode=quant", "?today=unknown", "?today=brief"])
  assert.equal(displayBrief({search}), true);
for (const search of ["?today=classic", "?mode=client&today=classic"])
  assert.equal(displayBrief({search}), false);

const crossingView = Function(
  "location",
  readFileSync("app/today.js", "utf8") + "; return todayCrossings();",
);
for (const search of ["", "?mode=client", "?mode=quant", "?today=a", "?today=unknown", "?theme=daylight&mode=client"])
  assert.equal(displayBrief({search}) && crossingView({search}), true, search);
for (const search of ["?today=brief", "?today=classic"])
  assert.equal(crossingView({search}), false, search);

const active = "2026-11-30",
  end = "2026-12-31",
  order = "2027-01-04",
  next = "2027-01-29";
export function sample({
  kind = "normal",
  phase = "verified",
  share = 0,
  trend = 2,
  credit = -30,
  flips = [],
  priorProjection,
  day = "2026-12-28",
  pendingShare = 50,
  sma = 2000,
  spy,
  decided = active,
  review = end,
} = {}) {
  const settled = phase !== "preview",
    agree = phase === "verified",
    shift = kind === "shift",
    waiting = kind === "waiting",
    effective = kind === "effective";
  const session = sessions[indexByDay.get(day)],
    prior = dates[indexByDay.get(day) - 1];
  const stamp = new Date(
    ((settled ? session[2] : session[1]) + 1800) * 1000,
  ).toISOString();
  const i = {
    ...initial.inputs,
    day,
    spy: spy ?? sma + (trend * sma) / 100,
    sma,
    lqd: 0,
    hyg: credit / 100,
  };
  const daily = api.dailyState(i),
    r = daily.results.base_me,
    projection = r.projected_share_pct;
  const pending = shift
    ? { share: pendingShare, day: end, at: api.fillTime(end) }
    : null;
  const evidence = {
    active: { day: decided, targetEquityPct: share },
    pending: shift ? { day: end, targetEquityPct: pendingShare } : null,
  };
  const target = pending?.share ?? projection;
  const source = {
    mode: "base_me",
    engineVersion: spec.engineVersion,
    governingPolicy: "base_me",
    activeEquityPct: share,
    targetEquityPct: target,
    inputs: i,
    daily,
    day,
    locked: settled,
    serverTime: stamp,
    as_of: stamp,
    decisions: {
      base_me: {
        share_in_force_pct: share,
        decision_date_et: decided,
        pending,
      },
    },
    allocations: {
      base_me: { activeEquityPct: share, evidence, targetEquityPct: target },
    },
  };
  const prev = flips && {
    day: prior,
    trend: r.trend !== flips.includes("trend") ? 1 : -1,
    credit: r.credit !== flips.includes("credit") ? 25 : -25,
    projection: priorProjection,
  };
  const s = {
    mode: source.mode,
    settled,
    agree,
    share,
    projection,
    pending,
    review,
    decided,
    day,
    asOf: stamp,
    i,
    r,
    prev,
    effective: dates[indexByDay.get(decided) + 1],
  };
  const f = { activation: shift ? order : null },
    closed = settled ? day : prior;
  const ctx = {
    source,
    closed,
    time: instant(stamp),
    status: {
      kind,
      changed: shift,
      waiting,
      rebalance: effective,
      unchanged: kind === "unchanged",
      held: false,
      review,
    },
    comparisonCheck: { day: closed, state: agree ? "verified" : "single" },
  };
  return { s, f, ctx };
}
const results = [];
function run(label, { s, f, item, ctx }, family, check = () => {}) {
  const input = [s, f, item, ctx],
    before = structuredClone(input),
    out = adapt(...input);
  assert.deepEqual(input, before, label);
  assert.deepEqual(adapt(...input), out, label);
  results.push({
    label,
    day: s.day,
    stamp: s.asOf,
    clock: ctx.source.serverTime,
    spy: s.i.spy,
    sma: s.i.sma,
    trend: s.r.trend_diff,
    bps: s.r.credit_bps,
    near: ctx.source.daily.nearTies,
    prior: s.prev,
    expected: family,
    out,
  });
  assert.equal(out?.family ?? "outside", family, label);
  if (out) {
    assert(Object.isFrozen(out));
    if (out.blocked) {
      assert.equal(out.projection, "Withheld");
      assert.equal(out.pending, "Withheld");
    }
  }
  check(out);
}
function reference({ id, input: x, expect }) {
  const gap = (t) =>
    (t.pass ? 1 : -1) *
    (t.gap?.startsWith("<") ? 0.001 : parseFloat(t.gap || "1"));
  const day =
    x.status === "shift" && x.pending?.review
      ? x.phase === "preview"
        ? order
        : end
      : x.status === "effective"
        ? order
        : x.phase === "preview"
          ? "2026-12-29"
          : "2026-12-28";
  const z = sample({
    kind: x.status,
    phase: x.phase,
    share: x.active,
    trend: gap(x.trend),
    credit: gap(x.credit),
    day,
    flips: x.flips,
    pendingShare: x.pending?.share,
    priorProjection: x.priorProjection,
    decided: !x.decided ? null : x.status === "effective" ? end : active,
    review: x.review === "Jan 29" ? next : x.review ? end : null,
  });
  const { s, f, ctx } = z,
    b = ctx.source;
  if (x.status === "shift" && !x.pending?.effective) f.activation = null;
  if (!x.trend.gap) s.r.trend_diff = null;
  if (!x.valid) b.engineVersion = "unknown";
  if (!x.activeValid) b.allocations.base_me.evidence.active = null;
  if (x.held) {
    s.blocked = true;
    s.projection = null;
    f.held = true;
  }
  if (x.scope === "replay") s.replay = true;
  if (x.scope === "sandbox") ctx.hypothetical = true;
  if (x.scope === "shadow") s.shadow = true;
  if (x.scope === "other") s.mode = "unknown";
  if (x.context?.valid) {
    const level = x.context.level;
    f.a = {
      level,
      level_id: ["Routine", "Monitor", "Elevated", "Critical"].indexOf(level),
    };
    z.item = {
      as_of_et: ctx.closed,
      allocation_authority_pct: 0,
      attention: f.a,
    };
  }
  run(id, z, expect.family, (out) => {
    if (!out) return;
    assert.equal(
      out.active,
      x.activeValid && x.decided && x.active != null
        ? x.active + "% equity"
        : "Unavailable",
      id,
    );
    if (["critical", "plus-critical"].includes(id)) assert(out.critical, id);
    if (out.blocked) return;
    assert.equal(out.projection, x.projection + "% equity", id);
    assert.equal(!!out.closeCall, x.trend.near || x.credit.near, id);
    if (!x.flips) assert.match(out.changes, /unavailable/);
    if (id === "near-pending") {
      assert.match(out.pending, /50%.*Jan 4/);
      assert.match(out.closeCall, /fails/);
    }
    if (id === "unchanged") assert.equal(out.pending, "No change");
    if (id === "both-flip") assert.match(out.detail, /stays at 50%/);
    if (id === "waiting") assert.match(out.pending, /verification/);
    if (id === "unverified-flip") assert.match(out.changes, /Unverified close/);
    if (id === "unknown") assert.match(out.context, /unavailable/);
  });
}
if (process.argv[2])
  for (const c of JSON.parse(readFileSync(process.argv[2]))) reference(c);
for (const driver of ["trend", "credit"])
  for (const sign of [-1, 1])
    for (const amount of [0, 0.00001, 0.15, 0.150001]) {
      const gap = sign * amount,
        pass = driver === "trend" ? gap >= 0 : gap > 0;
      const z = sample({ [driver]: gap * (driver === "credit" ? 100 : 1) });
      run(driver + gap, z, amount <= 0.15 ? "fragile" : "routine", (o) => {
        assert(o[driver].includes(pass ? "passes" : "fails"));
        if (amount > 0 && amount < 0.01)
          assert.match(o[driver], /less than 0.01/);
        if (amount === 0) assert.match(o[driver], /equality|zero/);
      });
    }
for (const [label, change] of Object.entries({
  invalidShare: (z) => (z.s.share = 150),
  invalidTarget: (z) => (z.ctx.source.targetEquityPct = null),
  stale: (z) => (z.ctx.source.offline = true),
  conflict: (z) => (z.ctx.status.rebalance = true),
  mixed: (z) => (z.s.i = { ...z.s.i }),
  version: (z) => (z.ctx.source.engineVersion = null),
  future: (z) => (z.s.asOf = "2027-02-03T00:00:00Z"),
  units: (z) => (z.s.r.credit_bps /= 100),
  nullActive: (z) => (z.s.share = null),
  staleCheck: (z) => (z.ctx.comparisonCheck.day = end),
})) {
  const z = sample();
  change(z);
  run(label, z, "blocked");
}
for (const val of [
  { day: active },
  { credit: null },
  { mode: "extra_patient_me" },
  { archive: true },
  { verified: false },
]) {
  const z = sample();
  Object.assign(z.s.prev, val);
  run("prior " + JSON.stringify(val), z, "routine", (o) =>
    assert.match(o.changes, /unavailable/),
  );
}
for (const day of ["2026-12-24", "2026-12-28"]) {
  for (const phase of ["preview", "provisional", "verified"]) {
    const z = sample({
      day,
      phase,
      kind: phase === "provisional" ? "waiting" : "normal",
    });
    run(day + phase, z, "routine", (o) => assert.equal(o.phase, phase));
  }
}
for (const [n, phase, trend] of [
  [1, "preview", -0.3],
  [2, "preview", 0.3],
  [3, "verified", 0.3],
]) {
  const z = sample({ phase, trend, flips: n === 1 ? ["trend"] : [] });
  run("crossover" + n, z, "routine", (o) =>
    assert.match(o.changes, n === 1 ? /Preview/ : /Neither/),
  );
}
for (const sma of [100, 100.04])
  run("recalculate" + sma, sample({ spy: 100.08, sma }), "fragile");
run(
  "pending preview",
  sample({
    day: order,
    kind: "shift",
    phase: "preview",
    trend: -0.03,
    review: next,
  }),
  "changed",
);
run(
  "first active close",
  sample({
    day: order,
    kind: "effective",
    share: 50,
    decided: end,
    review: next,
  }),
  "changed",
);

// Every optional observation may arrive after the first scoped rendering.
{
  const live = readFileSync("app/intelligence-live.js", "utf8");
  const observations = readFileSync("app/live-observations.js", "utf8");
  const read = Function("latestIntel", "breadth", "day",
    live.slice(live.indexOf("function scopedEvidence"), live.indexOf("function paintLiveIntel")) +
    ";return currentIntelEvidence(day)");
  const day = "2026-12-28";
  const report = {
    as_of_et: day, display_inputs: {c06_cnt: 3}, credit_ok: true,
    clusters: {B_credit_breadth: {primary: ["sector breadth"]}},
    observed: "sector participation", seven_questions: {}, attention_uncertain: false
  };
  const frozen = structuredClone(report);
  for (const grid of [null, {day: "2026-12-24", count: 3}, {day, count: 2}]) {
    const item = read(report, grid, day);
    assert.equal(item.attention_uncertain, true);
    assert.equal(item.display_inputs.c06_cnt, null);
    assert.deepEqual(item.missing_inputs, ["breadth"]);
  }
  assert.equal(read(report, {day, count: 3}, day), report);
  assert.equal(read(report, null, "2026-12-24"), null);
  assert.deepEqual(report, frozen);
  assert.equal(observations.match(/showLiveLevels\(currentIntelEvidence\(intelligenceClose\(bundle\)\)\)/g)?.length, 4);
}

console.log(process.argv[2] ? JSON.stringify(results, null, 1) : results.length+" native Today checks passed");
