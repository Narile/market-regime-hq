import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { api, sessions, setup, ts } from "./helpers.mjs";
const dates = sessions.map(([d]) => d),
  day = "2026-12-28",
  i = dates.indexOf(day);
const tickers = ["SPY", "IEF", "GLD"];
const close = ts("2026-12-28T21:15Z");
function market(last = day, n = 400) {
  const end = dates.indexOf(last);
  return Object.fromEntries(
    tickers.map((s, k) => [
      s,
      new Map(
        dates
          .slice(end - n + 1, end + 1)
          .map((d, j) => [
            d,
            100 + ((j * (k + 3)) % 17) + Math.sin(j * (k + 1)),
          ]),
      ),
    ]),
  );
}
const providers = (m) => ({
  yahoo: async (k) => m[k],
  tiingo: async (_key, _day, k) => m[k],
});
const near = (a, b) => assert(Math.abs(a - b) < 1e-12, a + " vs " + b);
// Independent raw-moments reference over exactly the 64 return dates.
function reference(prices, symbol, t, base = "SPY") {
  const r = (k) =>
    Array.from(
      { length: 64 },
      (_, j) =>
        prices[k].get(dates[t - 63 + j]) / prices[k].get(dates[t - 64 + j]) - 1,
    );
  const a = r(base),
    b = r(symbol),
    sum = (x) => x.reduce((s, v) => s + v, 0);
  const cov = (x, y) => 64 * sum(x.map((v, j) => v * y[j])) - sum(x) * sum(y);
  return cov(a, b) / Math.sqrt(cov(a, a) * cov(b, b));
}
test("aligned simple returns include both endpoints, 63-session deltas, no lookahead or skipped holidays", () => {
  const m = market("2027-01-04");
  const result = api.triangleResult(m, day),
    v = result.metrics;
  near(v.corr_ief_gld_63d, reference(m, "GLD", i, "IEF"));
  for (const k of ["IEF", "GLD"]) {
    const n = reference(m, k, i);
    near(v["corr_spy_" + k.toLowerCase() + "_63d"], n);
    near(
      v["delta_spy_" + k.toLowerCase() + "_vs_63d_ago"],
      n - reference(m, k, i - 63),
    );
  }
  for (const k of tickers) m[k].set("2027-01-04", 5);
  assert.deepEqual(api.triangleResult(m, day), result);
  const window = market(day, 65);
  assert.equal(
    api.triangleResult(window, day).metrics.delta_spy_ief_vs_63d_ago,
    null,
  );
  near(
    api.triangleResult(window, day).metrics.corr_spy_ief_63d,
    reference(window, "IEF", i),
  );
  assert.equal(api.triangleResult(market(day, 64), day), null);
  m.IEF.delete(dates[i - 21]);
  assert.equal(api.triangleResult(m, day), null);
  m.IEF.set(dates[i - 21], 0);
  assert.equal(api.triangleResult(m, day), null);
});
test("the unrounded negative cutoff is strict and the positive cutoff is inclusive", () => {
  for (const [a, b, expected] of [
    [-0.1500001, 1, "BOND_INVERSE"],
    [-0.15, 0.1499999, "WEAK_LINK"],
    [-0.15, 0.15, "WEAK_LINK"],
    [0, 0, "WEAK_LINK"],
    [0.2, -0.2, "GOLD_INVERSE"],
    [-0.9, -0.18, "BOTH_INVERSE"],
    [0.5, 0.15, "CO_MOVE"],
  ])
    assert.equal(api.triangleState(a, b), expected);
});
test("perfect positive and negative returns, flat series fail without fabricating a state", () => {
  const m = market(day, 65);
  let a = 100,
    b = 100;
  for (let k = 0; k < 65; k++) {
    const d = dates[i - 64 + k],
      r = ((k % 3) - 1) / 100;
    a *= 1 + r;
    b *= 1 - r;
    m.SPY.set(d, a);
    m.IEF.set(d, a);
    m.GLD.set(d, b);
  }
  const g = api.triangleResult(m, day);
  near(g.metrics.corr_spy_ief_63d, 1);
  near(g.metrics.corr_spy_gld_63d, -1);
  for (const symbol of tickers) {
    const n = structuredClone(m);
    for (const d of n[symbol].keys()) n[symbol].set(d, 104.99);
    const error = api.triangleResult(n, day);
    assert.equal(error.status, "error");
    assert.equal(error.live_state, null);
    assert(Object.values(error.metrics).every((v) => v === null));
    assert.deepEqual(JSON.parse(JSON.stringify(error)), error);
  }
});
test("last 12 completed closes only, locked inputs survive vendor revisions", () => {
  const m = market("2027-01-04");
  const prior = api.triangleResult(m, day);
  assert.equal(prior.as_of_month_end, "2026-11-30");
  assert.equal(prior.last_12_month_ends.length, 12);
  assert.equal(prior.last_12_month_ends.at(-1).month, "2026-11");
  const december = api.triangleResult(m, "2026-12-31", prior);
  assert.equal(december.as_of_month_end, "2026-12-31");
  assert.equal(december.live_state, december.month_end_state);
  m.IEF.set("2026-12-31", 700);
  const jan = api.triangleResult(m, "2027-01-04", december);
  assert.deepEqual(jan.last_12_month_ends, december.last_12_month_ends);
  assert.notDeepEqual(
    api.triangleResult(m, "2027-01-04").last_12_month_ends,
    jan.last_12_month_ends,
  );
});
test("two-session gold or Treasury lag freezes only the observation, no decision or ledger change", async () => {
  for (const symbol of ["GLD", "IEF"]) {
    const { env, send } = setup();
    async function digest() {
      const b = await (await send("/api/regime-snapshot")).json();
      assert.equal(b.engineVersion, "v4.6.5");
      assert.equal(b.activeEquityPct, 0);
      assert.equal(b.projected_share_pct, 50);
      return createHash("sha256")
        .update(
          JSON.stringify([
            b.daily,
            b.result,
            b.inputs,
            b.decisions,
            b.allocations,
            b.projections,
            b.summary,
          ]),
        )
        .digest("hex");
    }
    const before = await digest(),
      head = await api.verifyLedger(env.DB);
    const initial = (await (await send("/api/corr-triangle")).json())
      .corr_triangle;
    assert.equal(initial.allocation_authority_pct, 0);
    const feb = initial.last_12_month_ends.find(h => h.month === "2026-02");
    assert.equal(feb.state, "WEAK_LINK");
    assert.equal(feb.corr_spy_ief.toFixed(3), "-0.058");
    assert.equal(feb.corr_spy_gld.toFixed(3), "0.114");
    near(initial.metrics.corr_ief_gld_63d, 0.032315524489326425);
    const {down_sessions, worst_sessions, matched_months, down_months, IEF, GLD} = initial.downside;
    assert.deepEqual([down_sessions,worst_sessions,matched_months,down_months,IEF.cash_wins,GLD.cash_wins], [32,7,12,6,2,1]);
    near(IEF.beta, -0.17744991444107652);
    near(GLD.beta, 0.3750955096483217);
    near(IEF.worst_mean_pct, 0.432222912387452);
    near(GLD.worst_mean_pct, -1.6779571513681208);
    assert.equal(initial.as_of_live, "2026-12-24");
    const m = market();
    m[symbol].delete(day);
    const one = api.triangleResult(m, day, initial);
    assert.equal(one.stale_days, 1);
    assert(!one.stale);
    m[symbol].delete("2026-12-24");
    await api.triangleReading(env, close, providers(m));
    const out = (
      await (await send("/api/corr-triangle", null, {}, close + 1)).json()
    ).corr_triangle;
    assert.deepEqual(out, {
      ...initial,
      status: "stale",
      stale: true,
      stale_days: 2,
    });
    assert.equal(await digest(), before);
    assert.deepEqual(await api.verifyLedger(env.DB), head);
    const recovered = await api.triangleReading(
      env,
      close + 901,
      providers(market()),
    );
    assert.equal(recovered.corr_triangle.status, "ok");
    assert.equal(recovered.corr_triangle.as_of_live, day);
  }
});
test("settled NYSE session, isolated daily vendor claims, strict pairing and no private data", async () => {
  const { env } = setup();
  env.TIINGO_API_KEY = "isolated-fake";
  const m = market(),
    calls = [];
  const feed = {
    yahoo: async (k) => {
      calls.push("y" + k);
      return m[k];
    },
    tiingo: async (_key, _day, k) => {
      calls.push("t" + k);
      return m[k];
    },
  };
  const early = await api.triangleReading(env, close - 1, feed);
  assert.equal(early.corr_triangle.as_of_live, "2026-12-24");
  assert.equal(calls.length, 0);
  const preliminary = await api.triangleReading(env, close, feed);
  assert.equal(preliminary.verification.checked, false);
  assert.equal(calls.length, 3);
  const after = ts("2026-12-28T22:32Z");
  const checked = await api.triangleReading(env, after, feed);
  assert.equal(checked.verification.checked, true);
  assert.deepEqual(checked.corr_triangle, preliminary.corr_triangle);
  assert(!JSON.stringify(checked).includes(env.TIINGO_API_KEY));
  await api.triangleReading(env, after + 10000, feed);
  assert.deepEqual(
    calls.filter((s) => s.startsWith("t")),
    ["tSPY", "tIEF", "tGLD"],
  );
  const db2 = setup().env;
  db2.TIINGO_API_KEY = "isolated-fake";
  const other = structuredClone(m);
  other.SPY.set(day, m.SPY.get(day) * 1.002);
  const held = await api.triangleReading(db2, after, {
    ...feed,
    tiingo: providers(other).tiingo,
  });
  assert.equal(held.verification.divergent, true);
  assert.equal(held.corr_triangle.as_of_live, "2026-12-24");
});
test("a constant feed returns a tile error in the endpoint and recovers on retry", async () => {
  const { env, send } = setup(),
    prices = market();
  for (const d of prices.GLD.keys()) prices.GLD.set(d, 250);
  await api.triangleReading(env, close, providers(prices));
  const g = (
    await (await send("/api/corr-triangle", null, {}, close + 1)).json()
  ).corr_triangle;
  assert.equal(g.status, "error");
  assert.equal(g.live_state, null);
  assert.equal(
    (await api.triangleReading(env, close + 901, providers(market())))
      .corr_triangle.status,
    "ok",
  );
});
