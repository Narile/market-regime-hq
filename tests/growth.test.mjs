import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { api, sessions, setup, ts } from "./helpers.mjs";

const dates = sessions.map(([d]) => d);
const day = "2026-12-28",
  i = dates.indexOf(day);
const tickers = ["XLI", "XLU", "UUP"];
function market(end = day, count = 420, price = 100) {
  const j = dates.indexOf(end);
  return Object.fromEntries(
    tickers.map((k) => [
      k,
      new Map(dates.slice(j - count + 1, j + 1).map((d) => [d, price])),
    ]),
  );
}
const providers = (m) => ({
  yahoo: async (k) => m[k],
  tiingo: async () => m.UUP,
});

test("127 complete closes, exact ratio at t−63 and inclusive 126-day mean", () => {
  assert.equal(api.growthAt(market(day, 126), i), null);
  const books = market(day, 127);
  books.UUP.set(dates[i - 126], 999).set(day, 101);
  books.XLI.set(dates[i - 64], 999).set(day, 120);
  books.XLU.set(day, 80);
  const { metrics, quad } = api.growthAt(books, i);
  assert.equal(quad, "Q2");
  assert.equal(metrics.xli_xlu_63d_pct, 50);
  assert(
    Math.abs(metrics.uup_dist_ma126_pct - 100 * (101 / (12601 / 126) - 1)) <
      1e-11,
  );
  books.XLU.delete(dates[i - 36]);
  assert.equal(api.growthAt(books, i), null);
  books.XLU.set(dates[i - 36], NaN);
  assert.equal(api.growthAt(books, i), null);
});

test("four quadrants and decimal equality on both axes", () => {
  for (const [x, u, expected] of [
    [101, 99, "Q1"],
    [101, 101, "Q2"],
    [99, 99, "Q3"],
    [99, 101, "Q4"],
    [100, 101, "Q4"],
    [101, 100, "Q1"],
  ]) {
    const m = market();
    m.XLI.set(day, x);
    m.UUP.set(day, u);
    assert.equal(api.growthAt(m, i).quad, expected);
  }
  const m = market(day, 127, 23.57);
  m.XLI.set(day, 33.21);
  m.XLU.set(day, 33.21);
  assert.deepEqual(api.growthAt(m, i), {
    quad: "Q3",
    metrics: {
      cyc_up: false,
      usd_up: false,
      xli_xlu_63d_pct: 0,
      uup_dist_ma126_pct: 0,
    },
  });
});

test("incomplete calendar month and future quotes excluded, then month-end is immutable", () => {
  const m = market("2027-01-04");
  m.XLI.set("2026-12-31", 120);
  const v = api.growthQuad(m, day);
  assert.equal(v.live_quad, "Q3");
  assert.equal(v.last_12_month_ends.length, 12);
  assert.equal(v.as_of_month_end, "2026-11-30");
  assert.equal(v.last_12_month_ends.at(-1).month, "2026-11");
  const final = api.growthQuad(m, "2026-12-31", v);
  assert.equal(final.month_end_quad, "Q1");
  m.XLI.set("2026-12-31", 80);
  const jan = api.growthQuad(m, "2027-01-04", final);
  assert.equal(jan.live_quad, "Q3");
  assert.equal(jan.as_of_month_end, "2026-12-31");
  assert.deepEqual(jan.last_12_month_ends, final.last_12_month_ends);
});

test("weekends and holidays do not age a close, any regressing feed freezes the last state", () => {
  const v = api.growthQuad(market("2026-12-24"), "2026-12-24");
  assert.equal(api.ageGrowth(v, day).stale_days, 1);
  assert.equal(api.ageGrowth(v, "2026-12-29").stale, true);
  for (const k of tickers) {
    const m = market();
    m.XLI.set(day, 120);
    m[k].delete(day);
    assert.equal(api.growthQuad(m, day, v).stale, false);
    m[k].delete("2026-12-24");
    const aged = api.growthQuad(m, day, v);
    assert.equal(aged.stale_days, 2);
    assert.equal(aged.stale, true);
    assert.equal(aged.live_quad, v.live_quad);
    assert.equal(aged.as_of_live, v.as_of_live);
  }
});

test("delayed UUP on the public route changes neither the Core digest nor the sealed ledger", async () => {
  const { env, send } = setup();
  const hash = async () => {
    const b = await (await send("/api/regime-snapshot")).json();
    assert.equal(b.engineVersion, "v4.6.5");
    assert.equal(b.activeEquityPct, 0);
    assert.equal(b.projected_share_pct, 50);
    const keys = [
      "daily",
      "result",
      "inputs",
      "decisions",
      "allocations",
      "projections",
      "summary",
    ];
    return createHash("sha256")
      .update(JSON.stringify(keys.map((k) => b[k])))
      .digest("hex");
  };
  const before = await hash(),
    head = await api.verifyLedger(env.DB);
  const initial = await (await send("/api/growth-dollar")).json();
  assert.equal(initial.growth_dollar_quad.live_quad, "Q4");
  assert.equal(initial.growth_dollar_quad.allocation_authority_pct, 0);
  const m = market();
  m.UUP.delete(day);
  m.UUP.delete("2026-12-24");
  const now = ts("2026-12-28T21:16:00Z");
  const pending = await api.growthReading(env, now, providers(m));
  const response = await send("/api/growth-dollar", null, {}, now + 5);
  assert.equal(response.status, 200);
  const aged = (await response.json()).growth_dollar_quad;
  assert.deepEqual(aged, pending.growth_dollar_quad);
  assert.equal(aged.stale_days, 2);
  assert.equal(aged.status, "stale");
  assert.equal(aged.live_quad, initial.growth_dollar_quad.live_quad);
  assert.deepEqual(await api.verifyLedger(env.DB), head);
  assert.equal(await hash(), before);
  const updated = await api.growthReading(env, now + 901, providers(market()));
  assert.equal(updated.growth_dollar_quad.status, "ok");
  assert.equal(updated.growth_dollar_quad.as_of_live, day);
});

test("sector checks reused, one dollar request across both slots and no private data in output", async () => {
  const { env, db } = setup();
  env.TIINGO_API_KEY = "fixture-only";
  const now = ts("2026-12-28T22:46Z");
  const proof = {
    day,
    checks: ["XLI", "XLU"].map((symbol) => ({
      day,
      symbol,
      yahooDate: day,
      tiingoDate: day,
      yahooSource: "Yahoo Finance",
      tiingoSource: "Tiingo EOD",
      status: 200,
      bps: 1,
      divergent: false,
      pending: [],
    })),
  };
  db.prepare(
    "INSERT INTO eod_checks(day,slot,started,payload) VALUES(?,?,?,?)",
  ).run(day, 1, now, JSON.stringify(proof));
  let calls = 0;
  const m = market(),
    tiingo = market(day, 401, 99);
  tiingo.UUP.set(day, 100);
  const sources = {
    ...providers(m),
    tiingo: async () => {
      calls++;
      return tiingo.UUP;
    },
  };
  for (const t of [now, now + 60, now + 9000]) {
    const result = await api.growthReading(env, t, sources);
    assert.equal(result.verification.checked, true);
    assert.equal(result.verification.dollar, "Tiingo");
    assert.equal(result.verification.yahoo_distance_pct, 0);
    assert.equal(result.growth_dollar_quad.live_quad, "Q4");
    assert(!JSON.stringify(result).includes(env.TIINGO_API_KEY));
  }
  assert.equal(calls, 1);
});

test("before settlement, no request. After settlement, divergence or vendor outage keeps prior", async () => {
  const { env } = setup();
  env.TIINGO_API_KEY = "fixture-only";
  const m = market();
  let calls = 0;
  const sources = {
    ...providers(m),
    tiingo: async () => {
      calls++;
      return market(day, 400, 80).UUP;
    },
  };
  const early = await api.growthReading(
    env,
    ts("2026-12-28T21:14:59Z"),
    sources,
  );
  assert.equal(early.growth_dollar_quad.as_of_live, "2026-12-24");
  assert.equal(calls, 0);
  const held = await api.growthReading(env, ts("2026-12-28T22:45Z"), sources);
  assert.equal(calls, 1);
  assert.equal(held.growth_dollar_quad.as_of_live, "2026-12-24");
  const down = await api.growthReading(env, ts("2026-12-29T21:16Z"), {
    yahoo: async () => {
      throw Error("offline");
    },
  });
  assert.equal(down.growth_dollar_quad.status, "stale");
  assert.equal(down.growth_dollar_quad.as_of_live, "2026-12-24");
});
