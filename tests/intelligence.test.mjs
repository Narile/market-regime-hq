import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { api, setup, datedReading, initial, sessions, ts } from "./helpers.mjs";
import {
  advanceAttention,
  computeRawLevel,
  stepHysteresis,
  matchedEvidence,
  intelligenceSnapshot,
  realized20,
} from "../worker/intelligence.js";

const rows = JSON.parse(readFileSync("seed/intelligence-65.json")).rows;
const table = JSON.parse(readFileSync("seed/cond_probs_v215.json"));
const endpoint = "/api/intelligence-snapshot";
test("I1 · Replay is causal and observational across the frozen calendar", () => {
  const history = JSON.parse(readFileSync("seed/history_daily_v465.json"));
  assert.equal(rows.length, 4897);
  for (const [i, row] of rows.entries()) {
    assert.equal(row.day, history.days[i]);
    assert.deepEqual(
      advanceAttention(row.inputs, rows[i - 1]?.state),
      row.state,
      row.day,
    );
    assert.equal(
      row.inputs.rv20,
      realized20(history.spy.slice(Math.max(0, i - 20), i + 1)),
    );
    assert(row.inputs.real_date === null || row.inputs.real_date <= row.day);
    assert.equal(intelligenceSnapshot(row, table).allocation_authority_pct, 0);
  }
});
test("I2/I3 · Historical API, example boundaries, collision and read-only contract", async (t) => {
  const { send, db } = setup();
  t.after(() => db.close());
  async function replay(day) {
    const res = await send(endpoint + (day ? "?date=" + day : ""));
    assert.equal(res.status, 200);
    const value = await res.json();
    assert.deepEqual(value.shadow_log, []);
    return value;
  }
  const a = await replay("2026-12-18");
  assert.equal(a.attention.level, "Critical");
  assert.deepEqual(
    Object.values(a.clusters).map((g) => g.stressed),
    [true, true, false, false],
  );
  assert.equal(Object.keys(a.seven_questions).length, 7);
  assert.match(a.seven_questions.misread_risk, /Bear-trap.*C06 1\/9/);
  assert.equal(a.matched_config.n_ep, 58);
  assert.equal(a.matched_config.reference_only, true);
  assert.equal((await replay("2008-10-15")).matched_config.suppressed, true);
  const b = await replay("2026-03-23");
  assert.match(b.conflict_banner, /conflict/i);
  assert.doesNotMatch(JSON.stringify(b), /bounce|contrarian/i);
  assert.equal((await replay("2026-12-20")).as_of_et, a.as_of_et);
  assert.equal((await replay()).as_of_et, initial.day);
  assert.equal((await send(endpoint + "?date=2026-02-29")).status, 400);
  assert.equal((await send(endpoint + "?date=1900-01-01")).status, 404);
  assert.equal((await send(endpoint, {})).status, 405);
});
test("I4 · Exact levels and uninterrupted two-up, three-down, critical shock", () => {
  const calm = {
    core_trend: 1,
    core_credit: 1,
    core_lights: 2,
    vix_ratio: 0.95,
    rv20_pct: 19,
    c06_cnt: null,
    vb2_alert: null,
  };
  const raw = (x) => computeRawLevel({ ...calm, ...x });
  assert.equal(raw({ vix_ratio: 1 }), 0);
  assert.equal(raw({ vb2_alert: 1 }), 1);
  assert.equal(raw({ rv20_pct: 80 }), 1);
  assert.equal(raw({ c06_cnt: 2, vix_ratio: 1 }), 2);
  assert.equal(
    raw({ core_lights: 0, core_trend: 0, core_credit: 0, rv20_pct: 90 }),
    3,
  );
  assert.equal(raw({ core_lights: 1, core_credit: 0, vix_ratio: 1.08 }), 3);
  const start = { level: 0, up_streak: 0, dn_streak: 0 };
  const next = stepHysteresis;
  const first = next(start, 3, 1.049);
  assert.equal(first.level, 0);
  assert.equal(first.up_streak, 1);
  assert.deepEqual(next(first, 0, 0.8), start);
  const critical = next(first, 3, 1.049);
  assert.equal(critical.level, 3);
  assert.deepEqual(next(start, 3, 1.05), critical);
  assert.equal(next(start, 2, 1.05).level, 0);
  const dip = next(critical, 0, 0.9);
  assert.equal(dip.level, 3);
  assert.deepEqual(next(dip, 3, 1), critical);
  const lower = next(dip, 1, 0.91);
  assert.equal(lower.level, 3);
  assert.equal(next(lower, 0, 0.92).level, 2);
});
test("I5 · Suppression strips estimates and does not interpolate", () => {
  const c = { core_lights: 1 };
  for (const config of [
    { n_ep: 14, oos_sign_flip: false },
    { n_ep: 88, oos_sign_flip: true },
    { n_ep: 22 },
    { n_ep: 59, suppressed: true },
  ]) {
    assert.deepEqual(
      matchedEvidence(c, {
        configs: { CORE_1_2: { suppressed: false, vol21: 80, ...config } },
      }),
      { id: "CORE_1_2", suppressed: true },
    );
  }
  assert.equal(
    matchedEvidence({ ...c, t11_active: true, t65: 81 }, table).suppressed,
    true,
  );
  assert.equal(
    matchedEvidence(c, {
      configs: {
        CORE_1_2: { n_ep: 15, oos_sign_flip: false, suppressed: false },
      },
    }).suppressed,
    false,
  );
});
test("I6 · Independent optional faults, real yield lag, correction monotonicity", async (t) => {
  const { db, env, send } = setup();
  t.after(() => db.close());
  const day = "2026-12-28",
    now = ts("2026-12-28T23:15:00Z"),
    row = datedReading(day);
  const before = structuredClone(row);
  const series = new Map(sessions.map(([d]) => [d, 100]));
  const provider = {
    yahoo: async () => series,
    check: async () => 100,
    real: async () =>
      "DATE,DFII10\n2026-12-18,2.1\n2026-12-21,2.8\n2026-12-29,3",
  };
  const fail = async () => {
    throw Error("unreachable");
  };
  const partial = async (overrides) =>
    api.intelligenceFeeds(env, day, { ...provider, ...overrides });
  assert.equal(
    (await partial({ check: async () => 105 })).iwm_status,
    "divergent",
  );
  const noFred = await partial({ real: fail });
  assert.equal(noFred.iwm_status, "verified");
  assert.equal(noFred.real_yield, null);
  const noIwm = await partial({ check: fail });
  assert.equal(noIwm.real_yield, 2.8);
  assert.equal(noIwm.iwm_status, "unavailable");
  assert.equal(
    api.realYieldObservation("DATE,DFII10\n2026-12-17,2.7", day).real_yield,
    null,
  );
  const capture = (revision, feeds) =>
    api.captureIntelligence(
      env,
      row,
      revision,
      2,
      [null, null, null, null],
      now,
      feeds,
    );
  const captured = await capture(1, async () => noIwm);
  assert(Number.isFinite(captured.inputs.rv20_pct));
  assert.equal(
    captured.inputs.core_lights,
    api.dailyState(row.inputs).results.base_me.lights,
  );
  const changed = await capture(2, async () => noFred);
  assert.equal(changed.inputs.iwm_status, "verified");
  assert.deepEqual((await capture(1, fail)).state, captured.state);
  assert.deepEqual(
    JSON.parse(
      db.prepare("SELECT record FROM intelligence_daily").get().record,
    ),
    changed,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM intelligence_shadow_log").get().n,
    0,
  );
  assert.deepEqual(row, before);
  const out = await (await send(endpoint, null, {}, now)).json();
  assert.equal(out.as_of_et, day);
  assert.match(
    out.clusters.C_rates_bondvol.context_badge,
    /DFII10 unavailable/,
  );
});
test("I7/I8 · Only derived observations, append once in 2027, no corrections to first prints", async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const sample = { ...rows.at(-1), day: "2027-01-04" },
    now = ts("2027-01-04T23:14:00Z");
  await api.writeIntelligenceShadow(env.DB, sample, now);
  await api.writeIntelligenceShadow(
    env.DB,
    { ...sample, state: { ...sample.state, level: 3 } },
    now + 100,
  );
  const log = db.prepare("SELECT * FROM intelligence_shadow_log").all();
  assert.equal(log.length, 1);
  assert.equal(log[0].attention_level, "Elevated");
  assert.equal(log[0].allocation_authority_pct, 0);
  for (const stmt of [
    "DELETE FROM intelligence_shadow_log",
    "UPDATE intelligence_shadow_log SET cluster_b=0",
    "INSERT OR REPLACE INTO intelligence_shadow_log SELECT * FROM intelligence_shadow_log",
  ])
    assert.throws(() => db.exec(stmt), /Append-only|already recorded/);
  const payload = intelligenceSnapshot(sample, table),
    c = Object.values(payload.clusters);
  assert.match(c[0].nested[0], /VIX gap/);
  assert.match(c[3].nested[0], /IEF worst-day/);
  assert.match(c[2].primary[0], /10Y−3M/);
  assert.match(c[3].primary[0], /IEF−GLD/);
  assert.doesNotMatch(
    JSON.stringify([log, payload]),
    /email|account|broker|credential|api_key|CA396|CA14\b|THREEFYTP10/i,
  );
});
