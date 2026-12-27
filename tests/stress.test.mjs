import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { api, setup, datedReading } from "./helpers.mjs";
import handler from "../dist/server/index.js";
const { env, db, req, ctx } = setup();
const get = (path, headers) =>
  handler.fetch(req(path, null, headers), env, ctx);
const { book } = await api.readStressBook(env.DB);
const q = "/api/stress-test";
const windowOf = (a, b) => api.stressWindow(book, a, b, true);
const full = windowOf(book.dates[0], book.dates.at(-1));
const close = (a, b) => assert(Math.abs(a - b) < 1e-10, a + " vs " + b);
test("Both modes reproduce the 233 audited month-ends, including T+1 close, T+2 return and the inherited weight on every date", () => {
  const rows = JSON.parse(readFileSync("evidence/parity482.json")).rows;
  assert.equal(rows.length, 233);
  const byDay = new Map(rows.map((r) => [r.day, r.before]));
  assert.deepEqual(
    book.decisions.map((d) => [d.signal_date, d.base * 100, d.shadow * 100]),
    rows.map((r) => [r.day, ...r.before]),
  );
  for (const [j, k] of ["base", "shadow"].entries()) {
    assert.equal(book.opening[k], 0.5);
    let active = book.opening[k];
    for (const [i, d] of book.dates.entries()) {
      const ret = book[k + "Return"][i];
      if (i === 0) assert.equal(ret, null);
      else close(ret, active * book.spy[i] + (1 - active) * book.cash[i]);
      const prev = book.dates[i - 1];
      if (byDay.has(prev)) active = byDay.get(prev)[j] / 100;
      assert.equal(book[k][i], active, d);
    }
  }
  assert.equal(full.meta.first_execution, "2007-08-01");
  assert.equal(full.series.base_equity[0], 100000);
  close(
    full.series.base_equity[1],
    100000 * (1 + book.spy[1] / 2 + book.cash[1] / 2),
  );
  assert.equal(full.series.base_weight[book.dates.indexOf("2007-08-01")], 0.5);
  assert.equal(book.carried.length, 2);
  assert(book.cash.every((c) => c >= 0));
});
test("Crisis windows, local peaks, exact T+1 driver, window rebasing and future independence", () => {
  const gfc = windowOf("2007-10-09", "2009-03-09");
  assert.equal(gfc.meta.trading_days, 356);
  for (const [a, b, base, shadow] of [
    ["2020-02-19", "2020-03-23", -6.4, -17.9],
    ["2022-01-03", "2022-10-12", -9.7, -11.9],
  ]) {
    const { metrics, series } = windowOf(a, b);
    for (const [k, expected] of [
      ["base", base],
      ["shadow", shadow],
    ]) {
      assert(Math.abs(metrics[k].max_dd * 100 - expected) <= 0.15);
      assert.equal(series[k + "_drawdown"][0], 0);
      assert.equal(series[k + "_equity"][0], 100000);
      const values = full.series[k + "_equity"];
      const start = book.dates.indexOf(a);
      close(
        values[book.dates.indexOf(b)] / values[start] - 1,
        metrics[k].total_return,
      );
      assert.equal(series[k + "_weight"][0], book[k][start]);
    }
  }
  const covid = windowOf("2020-02-19", "2020-03-23");
  assert.equal(covid.series.base_weight[0], 0.5);
  assert.deepEqual(covid.switches, [
    {
      model: "base",
      signal_date: "2020-02-28",
      exec_date: "2020-03-02",
      from_weight: 0.5,
      to_weight: 0,
      reason: "Trend OFF",
    },
  ]);
  const sliced = windowOf("2020-03-02", "2020-04-03");
  assert.equal(sliced.series.base_weight[0], 0);
  assert.equal(sliced.metrics.base.switches, 1);
  assert.equal(
    sliced.series.base_equity[1],
    100000 * (1 + book.cash[book.dates.indexOf("2020-03-03")]),
  );
  const prefix = structuredClone(book);
  for (const k of [
    "base",
    "shadow",
    "baseReturn",
    "shadowReturn",
    "spy",
    "cash",
  ])
    prefix[k].fill(NaN, book.dates.indexOf("2020-03-24"));
  assert.deepEqual(
    api.stressWindow(prefix, "2020-02-19", "2020-03-23", true),
    covid,
  );
});
test("Trading-day snap, bounds, annualization minimums, no implicit shadow or database writes", async () => {
  const count = () => db.prepare("SELECT total_changes() n").get().n;
  const before = count();
  const r = await get(q + "?start=2020-02-15&end=2020-03-29");
  assert.equal(r.status, 200);
  const v = await r.json();
  assert.equal(v.meta.engine_version, "4.6.5");
  assert.equal(v.meta.effective_start, "2020-02-18");
  assert.equal(v.meta.effective_end, "2020-03-27");
  assert(
    !v.metrics.shadow &&
      !v.series.shadow_equity &&
      v.switches.every((s) => s.model === "base"),
  );
  for (const [a, b] of [
    ["2007-07-10", "2007-10-09"],
    ["2020-02-30", "2020-04-16"],
    ["2020-02-01", "2020-01-01"],
    ["2020-02-01", "2026-12-25"],
    [book.dates[0], book.dates[19]],
  ]) {
    assert.equal((await get(q + "?start=" + a + "&end=" + b)).status, 422);
  }
  for (const n of [21, 125, 126, 251, 252]) {
    const v = windowOf(book.dates[500], book.dates[499 + n]);
    assert.equal(v.meta.trading_days, n);
    assert.equal(v.metrics.spy.cagr === null, n < 252);
    assert.equal(v.metrics.spy.excess_sharpe === null, n < 126);
  }
  assert.equal((await get(q + "?include_shadow=yes")).status, 400);
  assert.equal(count(), before);
});
test("Client view cannot open either route or request a replay", async () => {
  for (const suffix of ["", "/"]) {
    for (const [extra, headers] of [
      ["?mode=client", {}],
      ["?mode=quant", { Cookie: "x=1; hq_view_mode=client; y=2" }],
    ]) {
      const r = await get("/stress-test" + suffix + extra, headers);
      assert.equal(r.status, 302);
      assert.equal(r.headers.get("location"), "/");
      assert.equal((await get(q + suffix + extra, headers)).status, 403);
    }
  }
  assert.equal((await get("/stress-test")).status, 200);
  assert.equal((await handler.fetch(req(q, {}), env, ctx)).status, 405);
});
test("Research cache recovers missed fetches, corrects only its latest day and preserves all seals", async () => {
  const { env, db } = setup();
  const before = await api.verifyLedger(env.DB);
  const first = "2026-12-28",
    second = "2026-12-29";
  const a = datedReading(first),
    b = datedReading(second);
  const prices = new Map([
    ["2026-12-24", { adj: 100 }],
    [first, { adj: 101, close: a.inputs.spy }],
    [second, { adj: 102, close: b.inputs.spy }],
  ]);
  const provider = {
    getEquityHistory: () => prices,
    getVolatilityAndRates: () =>
      new Map([
        [first, { close: 4 }],
        [second, { close: 4 }],
      ]),
  };
  await api.publishReplay(env.DB, a, 4, 8);
  await assert.rejects(
    api.refreshStress(env, first, 8, {
      ...provider,
      getEquityHistory: () => new Map(),
    }),
  );
  assert.equal(db.prepare("SELECT count(*) n FROM stress520").get().n, 0);
  await api.publishReplay(env.DB, b, 4, 9);
  await api.refreshStress(env, second, 9, provider);
  let updated = await api.readStressBook(env.DB);
  assert.deepEqual(updated.book.dates.slice(-2), [first, second]);
  close(updated.book.spy.at(-1), 102 / 101 - 1);
  prices.get(second).adj = 103;
  await api.publishReplay(env.DB, b, 4, 10);
  await api.refreshStress(env, second, 10, provider);
  await api.refreshStress(env, first, 8, provider);
  updated = await api.readStressBook(env.DB);
  assert.equal(updated.revision, 10);
  assert.equal(updated.book.dates.length, book.dates.length + 2);
  close(updated.book.spy.at(-1), 103 / 101 - 1);
  assert.deepEqual(await api.verifyLedger(env.DB), before);
});
test("Full-history results and warm slice/rebase timing", () => {
  const times = [];
  for (let i = 0; i < 43; i++) {
    const t = performance.now();
    windowOf(book.dates[0], book.dates.at(-1));
    if (i >= 3) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(
    "Full 3-series replay, ms, median",
    times[20],
    "p95",
    times[37],
    full.metrics,
  );
  assert.equal(full.metrics.spy.avg_equity, 1);
  assert.equal(full.metrics.spy.switches, 0);
});
