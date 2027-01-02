// The board's own arithmetic. No browser, requests or live data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const config = JSON.parse(read("seed/hq_signal_radar_v741_18families_config.json")), day = "2026-12-24";
const first = JSON.parse(read("seed/hq_signal_radar_14families_config.json"));
const catalogue = config.signal_families.map((f) => ({ id: f.id, name: f.name, horizon: f.horizon_days, formula: f.trigger_expression, stats: f.stats, posture: f.desk_posture }));
const board = Function("hqParts", "signalView730", "regimeView720", "esc", read("app/signal-board.js") + ";return signalBoard")(
  { day: (d) => d }, { catalogue }, {}, String);
const report = (change = () => ({})) => ({ day, families: config.signal_families.map((f, i) => ({ id: f.id, formula: f.trigger_expression, stats: f.stats, status: "ready", active: false, fired: false, fired_date: null, remaining: 0, level: 20 + i, ...change(f, i) })) });
const calm = { status: "Ready", day, states: { shock: "Calm", stress: "Neutral", hedge: "Quiet" }, legs: {} };

test("every signal has words, and the wording names the outcome in the study", () => {
  assert.deepEqual(Object.keys(board.words).sort(), config.signal_families.map((f) => f.id).sort());
  for (const f of config.signal_families) {
    const then = board.words[f.id][2], n = f.target_outcome.match(/(\d+)%/)?.[1];
    if (/Vol Storm/.test(f.target_outcome)) assert.match(then, /1\.4 times its usual level, or reached 20%/);
    else if (/Vol >/.test(f.target_outcome)) assert.match(then, /volatility ran above 1\.5 times/);
    else assert(then.includes(n + "%"), f.id + " says " + then);
    assert.match(then, f.tone === "green" ? /gained/ : /fell|down|volatility|gold/);
  }
  // Hits quoted as whole cases must be whole cases.
  for (const { stats: s } of config.signal_families) assert(Math.abs(s.n_episodes * s.hit_rate_pct / 100 - Math.round(s.n_episodes * s.hit_rate_pct / 100)) < 0.03);
});
test("the first 14 rules and results are unchanged from v7.3.0", () => {
  for (const a of first.signal_families) {
    const b = config.signal_families.find((f) => f.id === a.id);
    assert.equal(b.trigger_expression, a.trigger_expression);
    for (const k of ["window", "n_episodes", "hit_rate_pct", "base_rate_pct", "p_holm"]) assert.equal(b.stats[k], a.stats[k], a.id + " " + k);
  }
});
test("size is the low end of the Wilson range less the usual rate", () => {
  const edge = (id) => board.edge(config.signal_families.find((f) => f.id === id).stats);
  assert.equal(edge("w4_flight_to_safety_shock").toFixed(1), "32.6");
  assert.equal(edge("w2_65y_bear_trend_vol").toFixed(1), "20.0");
  assert.equal(edge("w2_four_pillar_quorum_endpoint"), 11, "a small edge gets the smallest size");
  assert.equal(board.edge(undefined), 11);
  assert(board.edge({ n_episodes: 100, hit_rate_pct: 60, base_rate_pct: 20 }) > board.edge({ n_episodes: 10, hit_rate_pct: 60, base_rate_pct: 20 }), "more cases, more room");
});
test("the squares fill the box, in proportion, without overlap", () => {
  const list = board.lights({ report: report(), stress: calm });
  assert.equal(list.length, 23);
  for (const [w, h] of [[350, 380], [350, 120], [840, 430]]) {
    const at = [...board.pack(list, w, h)], total = list.reduce((n, x) => n + x.size, 0);
    assert(Math.abs(at.reduce((n, [, [, , a, b]]) => n + a * b, 0) - 1e4) < 2);
    for (const [id, [x, y, a, b]] of at) {
      assert(x >= -0.01 && y >= -0.01 && x + a <= 100.01 && y + b <= 100.01);
      assert(Math.abs(a * b / 1e4 - list.find((z) => z.id === id).size / total) < 1e-3, id);
      for (const [other, [u, v, c, d]] of at) if (other !== id) assert(Math.min(x + a, u + c) - Math.max(x, u) < 0.01 || Math.min(y + b, v + d) - Math.max(y, v) < 0.01, id + " " + other);
    }
  }
});
test("missing is never off, and another ranking never lights two patterns", () => {
  const state = (data) => Object.fromEntries(board.lights(data).map((x) => [x.id, x.state]));
  assert(Object.values(state({})).every((x) => x === "none"));
  assert.equal(board.summary(board.lights({})).title, "No readings yet");
  assert.equal(board.summary(board.lights({ stress: calm })).title, "None on so far");
  assert.equal(board.summary(board.lights({ report: report(), stress: calm })).title, "All off");
  const hold = state({ report: report((f, i) => i === 4 ? { status: "stale", active: null, level: null } : {}), stress: { status: "Data stale", states: { stress: "Data stale" } } });
  assert.equal(hold.w4_gold_bear_surge, "none"); assert.equal(hold.macro, "none");
  const both = state({ report: report(), stress: { ...calm, states: { ...calm.states, stress: "Macro shock" }, legs: { def_seq_lead: true, dfii10_shock: true } } });
  const old = board.lights({ report: { day, families: report().families.slice(0, 14) }, stress: calm });
  assert.equal(old.filter((x) => x.pending).length, 4); assert.equal(board.summary(old).title, "All off"); assert.equal(board.summary(old).gaps.length, 0);
  const late = board.lights({ report: report((f, i) => i > 14 ? { status: "pending", active: null, level: null } : {}), stress: calm });
  assert.equal(board.summary(late).title, "None on so far"); assert.match(board.summary(late).cover, /20 of 23 ready\. 3 waiting/);
  assert.equal(both.macro, "on"); assert.equal(both.sequence, "recent"); assert.equal(both.washout, "off");
  const part = state({ stress: { ...calm, status: "Incomplete", states: { shock: "Incomplete", stress: "Macro shock", hedge: "Quiet" } } });
  assert.equal(part.macro, "on"); assert.equal(part.chop, "none"); assert.equal(part.w1_core_green_air_pocket, "none");
});
test("a recent signal is outlined, and a changed rule loses its plain words", () => {
  const list = board.lights({ stress: calm, report: report((f, i) => i === 2 ? { active: true, fired: true, fired_date: day, remaining: 63 } : i === 4 ? { remaining: 7, fired_date: "2026-12-01" } : i === 9 ? { formula: "vix > 99" } : {}) });
  const get = (id) => list.find((x) => x.id === id);
  assert.equal(get("w4_flight_to_safety_shock").state, "on"); assert.equal(get("w4_flight_to_safety_shock").fresh, true);
  assert.equal(get("w4_gold_bear_surge").state, "recent");
  assert.equal(get("w2_bear_credit_vol_storm").when, ""); assert.notEqual(get("w4_gold_bear_surge").when, "");
});
