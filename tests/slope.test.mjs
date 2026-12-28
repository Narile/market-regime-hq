import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { api, sessions, setup, ts } from "./helpers.mjs";
const dates = sessions.map((s) => s[0]);
const sample = "2026-12-18",
  close = ts("2026-12-28T21:00:00Z");
const day = "2026-12-28",
  i = dates.indexOf(day);
function history(d = sample, two = 0.17, y = 4.979, three = 0.56) {
  const end = dates.indexOf(d);
  const all = (value) =>
    new Map(dates.slice(end - 128, end + 1).map((k) => [k, value]));
  return [all(0.27).set(d, two), all(three), all(4.963).set(d, y)];
}
test("Handoff vector at 63 NYSE sessions and independently dated FRED check", () => {
  const data = history();
  const g = api.slopeResult(...data, sample);
  assert.equal(g.status, "ok");
  assert.equal(g.baseline.session, "2026-09-21");
  assert.equal(g.T10Y2Y.value, 0.17);
  assert.equal(g.T10Y3M.value, 0.56);
  assert.equal(g.TNX.value, 4.979);
  assert.equal(g.dc, -0.1);
  assert.equal(g.dr, 0.016);
  assert.equal(g.quadrant, "BEAR_FLATTENER");
  assert.equal(g.shape, "POSITIVE (UN-INVERTED)");
  assert.equal(g.tail.length, 63);
  assert.equal(g.tail[0].date, dates[dates.indexOf(sample) - 62]);
  data[0].set(g.baseline.session, 0.2);
  const observed = api.slopeResult(...data, sample);
  assert.equal(observed.dc, -0.03);
  assert.equal(observed.quadrant, g.quadrant);
});
test("exact ties, all four quadrants and either spread can invert", () => {
  for (const [a, b, state] of [
    [0.27, 4.963, "BULL_STEEPENER"],
    [0.28, 4.962, "BULL_STEEPENER"],
    [0.27, 4.964, "BEAR_STEEPENER"],
    [0.26, 4.963, "BULL_FLATTENER"],
    [0.26, 4.964, "BEAR_FLATTENER"],
  ])
    assert.equal(
      api.slopeResult(...history(sample, a, b), sample).quadrant,
      state,
    );
  for (const [a, b] of [
    [0, 0],
    [0.2, -0.1],
    [-0.01, 0.1],
    [-0.01, -0.1],
  ])
    assert.equal(
      api.slopeResult(...history(sample, a, 4.98, b), sample).shape,
      a < 0 || b < 0 ? "INVERTED" : "POSITIVE (UN-INVERTED)",
    );
});
test("FRED parser excludes invalid rows, weekends, holidays and future prints", () => {
  const csv =
    "observation_date,T10Y2Y\r\n2026-12-21,.\r\n2026-12-22,\r\n2026-12-23,-0.03\r\n2026-12-24,0\r\n2026-12-25,9\r\n2026-12-26,9\r\n2026-12-29,9";
  assert.deepEqual(
    [...api.slopeFredRows(csv, "T10Y2Y", day)],
    [
      ["2026-12-23", -0.03],
      ["2026-12-24", 0],
    ],
  );
  assert.throws(() => api.slopeFredRows(csv, "T10Y3M", day));
  assert.throws(() =>
    api.slopeFredRows(csv.replace(",-0.03", ",Infinity"), "T10Y2Y", day),
  );
});
test("causal fill, carry on the 63rd session, exact three-session limit", () => {
  for (const k of [0, 1]) {
    const data = history(day);
    const prev = api.slopeResult(...data, day);
    for (let n = 1; n <= 4; n++) {
      data[k].delete(dates[i - n + 1]);
      data[k].set(dates[i + 1], -2);
      const g = api.slopeResult(...data, day, prev);
      if (n <= 3) {
        assert.equal(g.status, "ok");
        assert.equal(g[k ? "T10Y3M" : "T10Y2Y"].date, dates[i - n]);
        assert.equal(g.shape, "POSITIVE (UN-INVERTED)");
      } else {
        assert.equal(g.stale, true);
        assert.equal(g.reason, k ? "T10Y3M" : "T10Y2Y");
        assert.equal(g.quadrant, prev.quadrant);
        assert.deepEqual(g.tail, prev.tail);
      }
    }
  }
  const m = history(day);
  m[0].delete(dates[i - 63]);
  m[0].set(dates[i - 62], -2);
  const point = api.slopeResult(...m, day);
  assert.equal(point.baseline.T10Y2Y.date, dates[i - 64]);
  assert.equal(point.dc, -0.1);
  m[2].delete(day);
  assert.equal(api.slopeResult(...m, day, point).reason, "^TNX");
});
test("server cache retries delayed sources only, preserving actual as-of dates", async () => {
  const { env } = setup();
  const calls = [];
  const get = async (key) => {
    calls.push(key);
    return new Map([[day, 0.11]]);
  };
  const rates = async () => history(day)[2];
  assert.equal(
    (await api.slopeReading(env, close - 1, get, rates)).yield_curve.as_of,
    "2026-12-24",
  );
  assert.equal(calls.length, 0);
  const lag = async (key) =>
    key === "T10Y2Y" ? get(key) : Promise.reject(Error("lag"));
  const live = (await api.slopeReading(env, close, lag, rates)).yield_curve;
  assert.equal(live.as_of, day);
  assert.equal(live.status, "ok");
  assert.equal(live.T10Y3M.date, "2026-12-24");
  assert.equal(live.T10Y2Y.date, day);
  assert.deepEqual(
    (await api.slopeReading(env, close + 120, get, rates)).yield_curve,
    live,
  );
  const fresh = (await api.slopeReading(env, close + 1800, get, rates))
    .yield_curve;
  assert.equal(fresh.T10Y3M.date, day);
  await api.slopeReading(env, close + 4000, get, rates);
  assert.deepEqual(calls, ["T10Y2Y", "T10Y3M"]);
});
test("lag >3 sessions freezes only the observation, recovers with no Core or seal change", async () => {
  for (const missing of ["T10Y2Y", "T10Y3M"]) {
    const { send, env } = setup();
    async function hash() {
      const r = await (await send("/api/regime-snapshot")).json();
      assert.equal(r.engineVersion, "v4.6.5");
      return createHash("sha256")
        .update(
          JSON.stringify([
            r.result,
            r.daily,
            r.inputs,
            r.allocations,
            r.projections,
            r.decisions,
            r.summary,
          ]),
        )
        .digest("hex");
    }
    const before = await hash(),
      seals = await api.verifyLedger(env.DB);
    const seed = (await (await send("/api/yield-curve")).json()).yield_curve;
    assert.equal(seed.allocation_authority_pct, 0);
    assert.equal(seed.dc, -0.17);
    assert.equal(seed.dr, -0.152);
    assert.equal(seed.TNX.value, 5.032);
    const later = "2026-12-31",
      at = ts(later + "T21:15:00Z");
    const rows = history(later, 0.4, 5.15, -0.03);
    const get = async (k) => rows[k === "T10Y2Y" ? 0 : 1],
      rates = async () => rows[2];
    await api.slopeReading(
      env,
      at,
      async (k) => (k === missing ? new Map() : get(k)),
      rates,
    );
    const held = (
      await (await send("/api/yield-curve", null, {}, at + 2)).json()
    ).yield_curve;
    assert.equal(held.stale, true);
    assert.equal(held.reason, missing);
    assert.equal(held.as_of, seed.as_of);
    assert.equal(held.quadrant, seed.quadrant);
    const fresh = (await api.slopeReading(env, at + 1850, get, rates))
      .yield_curve;
    assert.equal(fresh.as_of, later);
    assert.equal(fresh.stale, false);
    assert.equal(fresh.shape, "INVERTED");
    assert.equal(await hash(), before);
    assert.deepEqual(await api.verifyLedger(env.DB), seals);
  }
});
test("Yahoo history is read without changing its published precision or asking for a new quote", async () => {
  const { env, send } = setup();
  await send("/api/regime-snapshot");
  const values = await api.slopeRates(env.DB, "2026-12-24");
  assert.equal(values.get("2026-12-24").toFixed(3), "5.032");
  assert.equal(values.get("2026-09-25").toFixed(3), "5.184");
  assert(!values.has(day));
});
