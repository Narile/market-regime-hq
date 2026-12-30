import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, setup, ts, sessions } from "./helpers.mjs";
const now = ts("2026-12-28T19:00Z");
test("December 24 observations, shared adjusted dollar, and read-only authority", async (t) => {
  const { send, db, env } = setup();
  t.after(() => db.close());
  const get = async (p) => {
    const res = await send("/api/" + p, null, {}, now);
    assert.equal(res.status, 200);
    return res.json();
  };
  const before = await get("ledger/verify");
  const values = [];
  for (const p of ["smallcap-breadth", "dollar-gold-quad", "btc-liquidity"]) {
    const r = await get(p);
    assert.equal(r.allocation_authority_pct, 0);
    assert.equal(r.as_of_live, "2026-12-24");
    assert.equal(r.halted, false);
    values.push(r);
    const post = await send("/api/" + p, { payload: "blocked" }, {}, now);
    assert.equal(post.status, 405);
    assert.equal((await post.json()).allocation_authority_pct, 0);
  }
  const [b, g, c] = values;
  assert.equal(b.metrics.iwm_spy_63d_pct.toFixed(2), "-0.85");
  assert.equal(b.live_state, "NARROW_STRESS");
  assert.equal(b.as_of_month_end, "2026-11-30");
  const growth = await get("growth-dollar");
  const other = growth.growth_dollar_quad;
  assert.equal(growth.allocation_authority_pct, 0);
  assert.deepEqual(g.verification, growth.verification);
  assert.equal(g.verification.uup_divergence_bps.toFixed(2), "239.01");
  assert.equal(g.verification.uup_divergence_warning, true);
  assert.equal(c.bar_date_utc, "2026-12-25");
  assert.equal(c.lag_calendar_days, 3);
  assert.equal(c.availability_lag_calendar_days, 2);
  assert.equal(c.feed_lag_calendar_days, 1);
  assert.equal(before.latest.mode, "base_me");
  assert.deepEqual(before.latest_governing, before.latest);
  assert.equal(before.latest_shadow.mode, "extra_patient_me");
  assert.equal(before.chain_head.row_sha256, before.head_sha256);
  assert.equal(before.latest.release_version, "4.6.5");
  assert.equal(await api.priorYield(env.DB, "2026-12-28", 5.028), 5.032);
  for (const k of ["usd_up", "uup_dist_ma126_pct"])
    assert.equal(g.metrics[k], other.metrics[k]);
  assert.equal(g.metrics.uup_dist_ma126_pct.toFixed(3), "5.325");
  assert.equal(g.metrics.gld_dist_ma126_pct.toFixed(3), "-11.165");
  assert.equal(g.live_quad, "Q4");
  assert.equal(g.stress_active, false);
  assert.equal(c.metrics.btc_dist_ma200_pct.toFixed(2), "-28.71");
  assert.equal(c.live_state, "LIQ_CONTRACTION");
  assert.equal(c.sample_badge, "11.7y history (2015–2026)");
  assert.equal(c.available_at_utc, "2026-12-26T00:00:00Z");
  assert.deepEqual(await get("ledger/verify"), before);
});
test("Zero is broad, flat averages are down, only Q3 activates stress", () => {
  assert.equal(api.smallPanel("2026-12-24", 0).live_state, "BROAD_ON");
  for (const [i, u, g] of [
    [1, 0, 1],
    [2, 0, 0],
    [3, 1, 1],
    [4, 1, 0],
  ]) {
    const a = api.metalPanel(
      "2026-12-24",
      { usd_up: u > 0, uup_dist_ma126_pct: u },
      g,
      null,
      2,
    );
    assert.equal(a.live_quad, "Q" + i);
    assert.equal(a.stress_active, i === 3);
    // The quadrant belongs to the dated observation. Age controls current use.
    assert.equal(a.halted, true);
    assert.equal(a.eligible,false);
    for(const lag of [0,1,2,3]){
      const z=api.metalPanel("2026-12-24",a.metrics,g,null,lag);
      assert.equal(z.live_quad,"Q"+i);
      assert.equal(z.eligible,lag===0);
      assert.equal(z.halted,lag>=2);
      assert.equal(z.state,["ELIGIBLE","HISTORY_ONLY","STALE_HALTED","STALE_HALTED"][lag]);
    }
    assert.equal(
      api.metalPanel("2026-12-24", a.metrics, g, null, 3).halted,
      true,
    );
  }
});
test("Trading-day and calendar-day halts differ, retaining the last complete observation", async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  for (const [d, age] of [
    [29, 2],
    [30, 3],
  ]) {
    const b = await api.etfPanel67(
      env,
      ts("2026-12-" + d + "T22:00Z"),
      "small",
    );
    assert.equal(b.lag_sessions, age);
    assert.equal(b.halted, age >= 2);
    assert.equal(b.eligible, false);
    assert.equal(b.metrics.iwm_spy_63d_pct.toFixed(2), "-0.85");
  }
  let n = 0;
  for (const d of [30, 31, 31]) {
    const c = await api.liquidityReading(
      env.DB,
      ts("2026-12-" + d + "T20:00Z"),
      async () => {
        n++;
        throw Error("offline");
      },
    );
    assert.equal(c.lag_calendar_days, d - 25);
    assert.equal(c.feed_lag_calendar_days, d - 27);
    assert.equal(c.halted, d === 31);
    assert.equal(c.as_of_btc_utc, "2026-12-27");
    assert.equal(c.metrics.btc_dist_ma200_pct.toFixed(2), "-28.71");
  }
  assert.equal(n, 2);
});
test("No partial crypto bars, no weekend double counts or forward reads, exact 200-session warm-up", () => {
  const chart = {
    chart: {
      result: [
        {
          meta: { symbol: "BTC-USD", currency: "USD" },
          timestamp: [
            ts("2026-12-23"),
            ts("2026-12-24"),
            ts("2026-12-24T21:00Z"),
          ],
          indicators: { quote: [{ close: [100, 150, 151] }] },
        },
      ],
    },
  };
  assert.deepEqual(api.completeCoinBars(chart, "2026-12-24"), [
    ["2026-12-23", 100],
  ]);
  const days = sessions
    .map((s) => s[0])
    .filter((d) => d <= "2026-12-24")
    .slice(-201);
  const bars = days.map((d) => [
    new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10),
    100,
  ]);
  bars.at(-1)[1] = 200;
  assert.equal(api.coinSeries(days.slice(0, 199), bars).length, 0);
  const pts = api.coinSeries(days, bars);
  assert.equal(pts.length, 2);
  assert.equal(pts[1][2], 100.5);
  assert.equal(
    api.visibleLiquidity(pts, "2026-12-23", "2026-12-24", "2026-12-24"),
    null,
  );
  const asof = api.visibleLiquidity(
    pts,
    "2026-12-24",
    "2026-12-25",
    "2026-12-24",
  );
  assert.equal(asof.metrics.btc_close, 100);
  assert.equal(asof.live_state, "LIQ_EXPANSION");
});

test("Fresh month-end, Q3 near zero, BTC cache and incomplete UTC bar exclusion", async (t) => {
  const { db, env } = setup(),
    day = "2026-12-31",
    now = ts(day + "T23:00Z");
  t.after(() => db.close());
  t.mock.method(global, "fetch", async () => {
    assert.fail("Unexpected vendor query");
  });
  const before = await api.verifyLedger(env.DB);
  const g = JSON.parse(readFileSync("seed/growth-dollar.json"));
  Object.assign(g.growth_dollar_quad, { as_of_live: day, live_quad: "Q4" });
  Object.assign(g.growth_dollar_quad.metrics, {
    uup_dist_ma126_pct: 0.0000000123,
    usd_up: true,
  });
  db.prepare(
    "INSERT INTO growth631(day,started,slot,payload) VALUES(?,?,2,?)",
  ).run(day, now, JSON.stringify(g));
  const dates = sessions
    .map((s) => s[0])
    .filter((d) => d <= day)
    .slice(-126);
  const prices = new Map(dates.map((d, i) => [d, i === 125 ? 100.1 : 100]));
  const gold = api.goldAverage67(prices, day);
  assert(Math.abs(gold - 100 * (100.1 / (12600.1 / 126) - 1)) < 1e-10);
  const row = {
    day,
    inputs: { iwm_spy: 0 },
    context67: {
      gold,
      usd: true,
      usdDistance: 0.0000000123,
      verification: g.verification,
    },
  };
  db.prepare(
    "INSERT INTO intelligence_daily(day,revision,spy,rv,record) VALUES(?,1,700,8,?)",
  ).run(day, JSON.stringify(row));
  const small = await api.etfPanel67(env, now, "small"),
    metal = await api.etfPanel67(env, now, "metal");
  assert.equal(small.live_state, "BROAD_ON");
  assert.equal(small.month_end_state, "BROAD_ON");
  assert.equal(metal.live_quad, "Q3");
  assert(metal.stress_active);
  assert.equal(metal.month_end_quad, "Q3");
  assert.equal(
    metal.metrics.uup_dist_ma126_pct,
    g.growth_dollar_quad.metrics.uup_dist_ma126_pct,
  );
  const seed = JSON.parse(readFileSync("seed/context67.json"));
  const bars = seed.bars.concat([
    ["2026-12-28", 51000],
    ["2026-12-29", 51200],
    ["2026-12-30", 51400],
    ["2026-12-31", 52000],
  ]);
  let n = 0;
  const load = async () => {
    n++;
    return {
      chart: {
        result: [
          {
            meta: { currency: "USD", symbol: "BTC-USD" },
            timestamp: bars.map((b) => ts(b[0])),
            indicators: { quote: [{ close: bars.map((b) => b[1]) }] },
          },
        ],
      },
    };
  };
  let entry = await api.liquidityReading(env.DB, now, load);
  assert.equal(entry.as_of_live, "2026-12-29");
  assert.equal(entry.metrics.btc_close, 51400);
  assert.deepEqual(entry, await api.liquidityReading(env.DB, now + 60, load));
  assert.equal(n, 1);
  assert.deepEqual(await api.verifyLedger(env.DB), before);
  assert.equal(global.fetch.mock.callCount(), 0);
});

test("Dollar cross-check is strictly over 150 bps and needs both vendors", () => {
  const proof = { dollar: "Tiingo", yahoo_distance_pct: 2.5 };
  for (const [x, warn] of [[4,false], [1,false], [4.01,true], [0.99,true], [null,null]])
    assert.equal(api.uupEvidence(proof,x).uup_divergence_warning, warn);
  assert.equal(api.uupEvidence({...proof,dollar:"Yahoo"},4.01).uup_divergence_warning, null);
});

test("Backdrop summarizes four pillars without granting allocation authority", () => {
  const source = readFileSync("app/backdrop.js","utf8").split("function paintBackdrop")[0];
  const roll = Function(source + ";return marketBackdrop")();
  const ok = {move_status:"ACTIVE (63d)", t11_tailwind:true, t65_gate:false};
  const state = (q, broad, liq, inputs = ok, halted = false) => {
    const feeds = {
      small: {metrics:{broad_on:broad}, halted},
      coin: {metrics:{liq_on:liq}},
      metal: {live_quad:q}
    };
    const r = roll(inputs, feeds);
    assert.equal(r.allocation_authority_pct, 0);
    return r.state;
  };
  assert.equal(state("Q4",false,false), "Mixed");
  for (const q of ["Q1","Q2","Q4"]) {
    assert.equal(state(q,true,true), "Tailwind");
    assert.equal(state(q,false,true), "Mixed");
    assert.equal(state(q,true,false), "Mixed");
    assert.equal(state(q,true,true,ok,true), "Mixed");
    assert.equal(state(q,true,true,{...ok, t11_tailwind:false}), "Mixed");
    assert.equal(state(q,true,true,{...ok, move_status:"DANGER"}), "Headwind");
    assert.equal(state(q,true,true,{...ok, t65_gate:true}), "Headwind");
  }
  assert.equal(state("Q3",true,true), "Headwind");
  assert.equal(state("Q3",false,false), "Headwind");
  assert.equal(roll(ok, {}).state, "Mixed");
});
