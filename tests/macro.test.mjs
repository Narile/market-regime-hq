import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  macroSample,
  macroStep,
  macroPack,
  macroUnpack,
  macroFred,
} from "../worker/macro.js";
import { api, initial, setup, ts, sessions, datedReading } from "./helpers.mjs";
const day = "2026-12-28";
const sample = (values = [0.26, 0.35, 0.1, 0.2]) => ({
  values,
  ages: [0, 0, 0, 0],
  anchors: [0, 0, 0, 0],
  observed: ["2026-12-24", "2026-12-24", day, day],
  real: 1,
});
function streak(count, values, prev = null) {
  for (let i = 0; i < count; i++) prev = macroStep(day, sample(values), prev);
  return prev;
}
test("Three and five close persistence, inclusive reset boundaries and diagnostic only premium", () => {
  const a = streak(2);
  assert.equal(a.tile10.state, "Watch");
  assert.equal(a.tile10.termPremBadge, "Calm");
  const b = streak(1, undefined, a);
  assert.deepEqual(b.matrix, {
    rateRepricingVote: 1,
    inflationVote: 0,
    tantrumQualifier: true,
  });
  assert.equal(b.tile10.termPremBadge, "Tantrum");
  assert.equal(streak(4).tile11.state, "Watch");
  const c = streak(5);
  assert.deepEqual(c.matrix, { ...b.matrix, inflationVote: 1 });
  assert.equal(streak(3, [0.25, 0.35, 0, 0.1]).tile10.state, "Watch");
  assert.equal(streak(3, [0.1, 0.35, 0, 0.1]).matrix.tantrumQualifier, false);
  assert.equal(streak(3, [0.26, 0.3499, 0, 0]).tile10.termPremBadge, "Calm");
  assert.equal(streak(3, [0.26, 0.3499, 0, 0]).matrix.rateRepricingVote, 1);
  const reset = [0.1, 0, 0, 0.2];
  assert.equal(streak(2, reset, c).tile10.state, "Alert");
  assert.equal(streak(3, reset, c).tile10.state, "Calm");
  assert.equal(streak(4, reset, c).tile11.state, "Alert");
  assert.equal(streak(5, reset, c).tile11.state, "Calm");
  assert.equal(streak(5, [0.25, 0, 0.2, 0.1], c).tile10.state, "Alert");
});
test("Holiday shift at both ends, same-session adjusted ETF closes, no look-ahead", async () => {
  const calendar = sessions.map(([d]) => d),
    t = calendar.indexOf(day);
  const f = (k) =>
    "observation_date," +
    k +
    "\n" +
    calendar[t - 127] +
    ",1.05\n" +
    calendar[t - 126] +
    ",4.11\n2026-12-23,.\n2026-12-24,1.40\n2026-12-28,99";
  assert.equal(macroFred(f("DFII10"), "THREEFYTP10").size, 0);
  const asset = new Map([
    [calendar[t - 126], 100],
    [day, 115],
  ]);
  const feeds = await api.intelligenceFeeds({}, day, {
    real: () => f("DFII10"),
    term: () => f("THREEFYTP10"),
    asset: () => asset,
  });
  assert.deepEqual(feeds.macroInput.values, [0.35, 0.35, 0.15, 0.15]);
  assert.deepEqual(feeds.macroInput.observed, [
    "2026-12-24",
    "2026-12-24",
    day,
    day,
  ]);
  assert.deepEqual(feeds.macroInput.ages, [0, 0, 0, 0]);
  const missing = macroSample(calendar, t, { GLD: asset, DBC: asset });
  assert.equal(macroStep(day, missing).tile10.halted, true);
  assert.equal(macroStep(day, missing).tile11.halted, false);
});
test("Any lag beyond the applicable SLA halts only the affected vote and interrupts its counter", () => {
  const prior = streak(5);
  for (let i = 0; i < 4; i++)
    for (const k of ["ages", "anchors"]) {
      const f = sample();
      f[k][i] = i===1?7:2;
      assert.deepEqual(macroStep(day, f, prior).matrix, prior.matrix);
      f[k][i]++;
      const m = macroStep(day, f, prior);
      const t = i < 2 ? "tile10" : "tile11";
      assert.equal(m[t].state, "STALE — HALTED");
      assert.deepEqual(m.matrix, {
        rateRepricingVote: i < 2 ? null : 1,
        inflationVote: i < 2 ? 1 : null,
        tantrumQualifier: i >= 2,
      });
      assert.equal(streak(1, undefined, m)[t].up, 1);
    }
});
test("Both core signals, targets and all daily model outputs are invariant to all eight forecast combinations", () => {
  const base = api.dailyState(initial.inputs);
  assert.deepEqual(Object.keys(base.results).sort(), [
    "base_me",
    "extra_patient_me",
  ]);
  for (const real of [0, 0.3])
    for (const prem of [0, 0.35])
      for (const gold of [-0.3, 0.2]) {
        const macro = streak(5, [real, prem, gold, 0.05]);
        assert.equal(macro.allocation_authority_pct, 0);
        assert.deepEqual(api.dailyState({ ...initial.inputs, macro }), base);
      }
});
test("Same stored state in the API, replay and immutable first 2027 print", async (t) => {
  const { db, env, send } = setup();
  t.after(() => db.close());
  const hist = JSON.parse(readFileSync("seed/time-machine.json")).dates;
  const rows = JSON.parse(readFileSync("seed/macro-66.json")).rows;
  const url = "/api/intelligence-snapshot";
  for (const d of ["2025-03-31", "2026-12-24"]) {
    const result = await (await send(url + "?date=" + d)).json();
    assert.deepEqual(result.macro, macroUnpack(d, rows[hist.indexOf(d)]));
    if (d === "2025-03-31")
      assert.equal(result.macro.matrix.tantrumQualifier, true);
    else {
      assert.equal(result.macro.sources.THREEFYTP10.lag, 3);
      assert.equal(result.macro.matrix.rateRepricingVote, 1);
      assert.equal(result.macro.sources.THREEFYTP10.value,0.8779);
      assert.equal(result.macro.tile11.state, "Watch");
    }
  }
  const start = sessions.findIndex(([s]) => s === "2027-01-04");
  const on=d=>({...sample(),observed:[sessions[sessions.findIndex(x=>x[0]===d)-1][0],sessions[sessions.findIndex(x=>x[0]===d)-1][0],d,d]});
  for (const [d] of sessions.slice(start, start + 5)) {
    const now = ts(d + "T23:14:00Z"),
      snap = datedReading(d);
    await api.captureIntelligence(env, snap, 1, 2, [], now, async () => ({
      macroInput: on(d),
    }));
  }
  const date = sessions[start + 4][0],
    now = ts(date + "T23:14:00Z");
  const read = () =>
    JSON.parse(
      db
        .prepare(
          "SELECT macro_json FROM intelligence_shadow_log WHERE market_date=?",
        )
        .get(date).macro_json,
    );
  const m = read();
  assert.equal(m.tile10.termPremBadge, "Tantrum");
  assert.equal(m.tile11.raw, "Alert");
  assert.equal(m.tile11.state, "Alert");
  assert.equal(m.tile10.d_dfii126, 0.26);
  assert.deepEqual(m, macroUnpack(date, macroPack(on(date), streak(4))));
  await api.captureIntelligence(
    env,
    datedReading(date),
    2,
    2,
    [],
    now,
    async () => ({ macroInput: sample([0, 0, 0, 0]) }),
  );
  assert.deepEqual(read(), m);
  const res = await (await send(url, null, {}, now)).json();
  assert.deepEqual(res.shadow_log[0].macro, m);
  assert.throws(
    () => db.exec("UPDATE intelligence_shadow_log SET macro_json=NULL"),
    /Append-only/,
  );
});
test("Neutral public copy in generated worker, templates and JSON responses", async (t) => {
  const { db, get } = await (await import("./ui-fixture.cjs")).default();
  t.after(() => db.close());
  const prohibited =
    /80\s*\/\s*20\b|cohort firewall|volatility.sensitive|market.tracker|tail.fortress|all.weather\s*\(60\/10\/30\)|\bsleeves?\b/i;
  for (const path of [
    "/",
    "/history",
    "/stress-test",
    "/files/",
    "/files/methodology/",
    "/files/month-end-check.html",
    "/api/regime-snapshot",
    "/api/intelligence-snapshot",
  ]) {
    const r = await get(path,"quant");
    assert.equal(r.status, 200, path);
    assert.equal((await r.text()).match(prohibited)?.[0], undefined, path);
  }
  assert.equal(
    readFileSync("dist/server/index.js", "utf8").match(prohibited)?.[0],
    undefined,
  );
});
