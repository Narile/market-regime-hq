import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { api, sessions, setup, ts } from "./helpers.mjs";

const day = "2026-12-28",
  close = ts("2026-12-28T21:15:00Z");
const dates = sessions.map((s) => s[0]),
  i = dates.indexOf(day);
function prices(end = day, n = 40) {
  const t = dates.indexOf(end);
  const window = dates.slice(t - n + 1, t + 1);
  return [
    new Map(window.map((d) => [d, 18])),
    new Map(window.map((d) => [d, 20])),
  ];
}
const feed = (maps) => async (symbol) => maps[symbol === "^VIX" ? 0 : 1];
test("unrounded state boundaries, one session warmup and invalid closes", () => {
  for (const [n, state] of [
    [0.8999, "CALM_CONTANGO"],
    [0.9, "NORMAL"],
    [0.9999, "NORMAL"],
    [1, "MILD_INVERSION"],
    [1.0799, "MILD_INVERSION"],
    [1.08, "PANIC_BACKWARDATION"],
  ]) {
    const r = api.curveResult(new Map([[day, n]]), new Map([[day, 1]]), day);
    assert.equal(r.live_state, state);
    assert.equal(r.metrics.vix_ratio, n);
    assert.equal(r.metrics.delta_5d, null);
    assert.equal(r.as_of_month_end, null);
    assert.equal(r.trailing_30d.length, 1);
  }
  for (const k of [0, 1])
    for (const bad of [0, null, -1, NaN, Infinity, undefined]) {
      const p = prices();
      p[k].set(day, bad);
      const r = api.curveResult(...p, day);
      assert.equal(r.status, "error");
      assert.equal(r.stale, true);
      assert.equal(r.metrics.vix_ratio, null);
      assert.equal(r.live_state, null);
      assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
    }
});
test("exact boundary classifications survive real two-decimal index prints", () => {
  for (const [a, b, value, state] of [
    [16.2, 18, 0.9, "NORMAL"],
    [14.04, 13, 1.08, "PANIC_BACKWARDATION"],
  ]) {
    const r = api.curveResult(new Map([[day, a]]), new Map([[day, b]]), day);
    assert.equal(r.metrics.vix_ratio, value);
    assert.equal(r.live_state, state);
  }
});
test("all four read-only signatures and uncovered combinations", () => {
  for (const [ratio, lights, key] of [
    [1, 1, "FAST_CRASH"],
    [1.08, 2, "FAST_CRASH"],
    [0.99, 1, "SLOW_GRIND"],
    [0.8, 0, "SLOW_GRIND"],
    [1.08, 0, "FULL_CRISIS"],
    [0.899, 2, "CALM_EXPANSION"],
    [0.9, 2, null],
    [1.0799, 0, null],
    [0.82, null, null],
    [1.25, 3, null],
  ])
    assert.equal(api.curveCross(ratio, lights), key);
});
test("30 NYSE sessions, exact t−5, incomplete months, holidays and no forward fills", () => {
  const [v, t] = prices("2027-01-04", 60);
  v.set(dates[i - 5], 24);
  v.set("2026-12-25", 900);
  t.set("2026-12-25", 5);
  v.set("2026-11-30", 17);
  v.set("2026-12-31", 28);
  const a = api.curveResult(v, t, day);
  assert.equal(a.as_of_month_end, "2026-11-30");
  assert.equal(a.month_end_state, "CALM_CONTANGO");
  assert.equal(a.metrics.delta_5d, 18 / 20 - 24 / 20);
  assert.deepEqual(
    a.trailing_30d.map((p) => p.date),
    dates.slice(i - 29, i + 1),
  );
  const b = api.curveResult(v, t, "2026-12-31", a);
  assert.equal(b.as_of_month_end, "2026-12-31");
  assert.equal(b.month_end_state, "PANIC_BACKWARDATION");
  v.set("2026-12-31", 15);
  assert.equal(
    api.curveResult(v, t, "2027-01-04", b).month_end_state,
    b.month_end_state,
  );
  t.delete(dates[i - 5]);
  const gap = api.curveResult(v, t, day);
  assert.equal(gap.metrics.delta_5d, null);
  assert.equal(gap.trailing_30d.length, 29);
  const six = prices(day, 6);
  assert.equal(api.curveResult(...six, day).metrics.delta_5d, 0);
});
test("Yahoo quote closes only, exact symbol, no holiday or future reading, Cboe CSV fallback", () => {
  const stamps = ["2026-12-24", "2026-12-25", day, "2026-12-29"].map((d) =>
    ts(d + "T14:30Z"),
  );
  const y = {
    chart: {
      result: [
        {
          meta: { symbol: "^VIX3M", instrumentType: "INDEX" },
          timestamp: stamps,
          indicators: {
            quote: [{ close: [18.70999908447, 22, 21, 26] }],
            adjclose: [{ adjclose: [91, 22, 99, 55] }],
          },
        },
      ],
    },
  };
  const expected = [
    ["2026-12-24", 18.71],
    [day, 21],
  ];
  assert.deepEqual([...api.curveYahooRows(y, "^VIX3M", day)], expected);
  assert.throws(() => api.curveYahooRows(y, "^VIX", day));
  const csv =
    "DATE,OPEN,HIGH,LOW,CLOSE\r\n12/24/2026,0,0,0,18.710000\r\n12/25/2026,0,0,0,20\r\n12/28/2026,0,0,0,21\r\n12/29/2026,0,0,0,33";
  assert.deepEqual([...api.curveCboeRows(csv, day)], expected);
});
test("wait for 16:15 ET, use Cboe first and Yahoo only for missing prints and cache the matched close", async () => {
  const { env } = setup(),
    [v, t] = prices(),
    calls = [];
  const lag = new Map(t);
  lag.delete(day);
  const get = async (symbol, d, cboe) => {
    calls.push([symbol, cboe]);
    return symbol === "^VIX"
      ? v
      : !cboe
        ? new Map([
            [day, 15],
            [dates[i - 5], 88],
          ])
        : lag;
  };
  assert.equal(
    (await api.curveReading(env, close - 1, get)).vix_curve_radar.as_of_live,
    "2026-12-24",
  );
  assert.equal(calls.length, 0);
  const live = await api.curveReading(env, close, get);
  assert.equal(live.vix_curve_radar.live_state, "PANIC_BACKWARDATION");
  assert.equal(live.vix_curve_radar.metrics.delta_5d, 18 / 15 - 18 / 20);
  assert.equal(live.sources.vix3m_close, "Yahoo Finance");
  assert.equal(live.sources.vix_close, "Cboe");
  assert.deepEqual(await api.curveReading(env, close + 1800, get), live);
  assert.deepEqual(calls, [
    ["^VIX", true],
    ["^VIX3M", true],
    ["^VIX3M", false],
  ]);
  const unpaired = (await api.curveEnvelope(env, close + 1)).vix_curve_radar;
  assert.equal(unpaired.cross_read_key, null);
  assert.equal(unpaired.core_lights, null);
});
test("stale VIX or VIX3M holds only this tile, keeps the stamped Core digest and recovers", async () => {
  for (const k of [0, 1]) {
    const { env, send } = setup();
    const hash = async () => {
      const b = await (await send("/api/regime-snapshot")).json();
      assert.equal(b.engineVersion, "v4.6.5");
      assert.equal(b.activeEquityPct, 0);
      assert.equal(b.projected_share_pct, 50);
      return createHash("sha256")
        .update(
          JSON.stringify([
            b.result,
            b.daily,
            b.inputs,
            b.allocations,
            b.projections,
            b.decisions,
            b.summary,
          ]),
        )
        .digest("hex");
    };
    const before = await hash(),
      seals = await api.verifyLedger(env.DB);
    const base = (await (await send("/api/vix-curve-radar")).json())
      .vix_curve_radar;
    assert.equal(base.core_lights, 1);
    assert.equal(base.cross_read_key, "SLOW_GRIND");
    assert.equal(base.metrics.vix_ratio, 14.82 / 18.71);
    assert.equal(base.metrics.delta_5d, 1482 / 1871 - 2038 / 2201);
    assert.equal(base.allocation_authority_pct, 0);
    const maps = prices();
    maps[k].delete(day);
    const one = api.curveResult(...maps, day, base);
    assert.equal(one.stale, false);
    assert.equal(one.stale_days, 1);
    maps[k].delete(dates[i - 1]);
    await api.curveReading(env, close, feed(maps));
    const stale = (
      await (await send("/api/vix-curve-radar", null, {}, close + 1)).json()
    ).vix_curve_radar;
    assert.deepEqual(stale, {
      ...base,
      status: "stale",
      stale: true,
      stale_days: 2,
      core_lights: null,
      cross_read_key: null,
    });
    assert.equal(await hash(), before);
    assert.deepEqual(await api.verifyLedger(env.DB), seals);
    assert.equal(
      (await api.curveReading(env, close + 901, feed(prices()))).vix_curve_radar
        .status,
      "ok",
    );
  }
});
test("explicit bad denominator freezes a dated valid reading without a new signature", async () => {
  const { env } = setup(),
    m = prices();
  m[1].set(day, 0);
  await api.curveReading(env, close, feed(m));
  const g = (await api.curveEnvelope(env, close + 1)).vix_curve_radar;
  assert(g.stale);
  assert.equal(g.status, "error");
  assert.equal(g.as_of_live, "2026-12-24");
  assert.equal(g.live_state, "CALM_CONTANGO");
  assert.equal(g.cross_read_key, null);
  assert.equal(g.metrics.vix3m_close, 18.71);
});
