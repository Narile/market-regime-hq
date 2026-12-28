import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { api, setup, ts, sessions } from "./helpers.mjs";
import { intelligenceSnapshot } from "../worker/intelligence.js";

// Synthetic test data only. No production build imports this test or its panel.
const day = "2026-12-31",
  now = ts("2027-01-01T01:15:00Z");
const seed = (name) => JSON.parse(readFileSync("seed/" + name + ".json"));
const calendar = [
  "1993-01-29",
  ...seed("stress_daily_v465").dates,
  ...sessions
    .filter(([d]) => d > "2026-12-24" && d < "2027-04-02")
    .map(([d]) => d),
];
const endDays = calendar.filter(
  (d, i) => d >= "2024-12-01" && d.slice(0, 7) !== calendar[i + 1]?.slice(0, 7),
);
const names = Array.from({ length: 19 }, (_, i) => "predictor" + (i + 1));
const csv = [
  "date," + names.join(","),
  ...endDays.map((d, i) =>
    [
      d,
      ...names.map((_, k) => (k < 13 ? Math.sin(i + k * 1.6) : "unused")),
    ].join(","),
  ),
].join("\n");
function source(d = day, at = now) {
  const dataset = (base, freq) =>
    new Map(
      calendar.map((date, i) => [
        date,
        {
          adj: base + Math.sin(i * freq) + 0.2 * Math.cos(i / 3),
          bar_at: date + "T14:30:00.000Z",
        },
      ]),
    );
  const utc = new Date(at * 1000).toISOString();
  const prev = calendar[calendar.indexOf(d) - 1];
  const shift = (v, n) =>
    new Date(Date.parse(v) + 86400000 * n).toISOString().slice(0, 10);
  return {
    spy: dataset(100, 0.747),
    ief: dataset(91, 0.917),
    panel: api.hedgeCSV(csv),
    observed: Object.fromEntries(
      ["SPY", "IEF", "bitcoin", "dollar_gold", "monthly_features"].map((k) => [
        k,
        utc,
      ]),
    ),
    metal: {
      as_of_live: d,
      live_quad: "Q4",
      metrics: { uup_dist_ma126_pct: 2, gld_dist_ma126_pct: -2 },
    },
    coin: {
      as_of_live: prev,
      bar_date_utc: shift(prev, 1),
      available_at_utc: shift(prev, 2) + "T00:00:00Z",
      metrics: { btc_dist_ma200_pct: -9 },
    },
  };
}
const freeze = (s) => api.hedgeFreeze(day, now, s, null, []);
test("13 columns only, population standardization, unpenalized mean and causal maturity", () => {
  const panel = api.hedgeCSV(csv);
  assert.deepEqual(panel.names, names.slice(0, 13));
  assert.equal(panel.rows.get(day).values.length, 13);
  assert.throws(() => api.hedgeCSV("date,x\n2026-10-30,1"));
  assert.throws(() => api.hedgeCSV(csv + "\n" + csv.split("\n")[1]));
  assert.throws(() => api.hedgeRidge([[1], [null]], [1, 3], [3]));
  // z = ±1, centered y = ±1 gives slope 2/(2+10).
  assert.equal(
    api.hedgeRidge(
      [
        [10, 7],
        [20, 7],
      ],
      [1, 3],
      [20, 100],
    ),
    2 + 1 / 6,
  );
  const cutoff = "2027-01-01T01:15:00.000Z";
  const x = { reference: [0.05, 1], panel: Array(13).fill(1) };
  const f = api.hedgeFit(
    ["2026-09-01", "2027-01-02"].map((d, i) => ({
      ...x,
      day: d,
      y: i ? 100 : 0.02,
      matured_at_utc: d + "T21:00:00.000Z",
      observed_at_utc: cutoff,
    })),
    x,
    cutoff,
  );
  assert.deepEqual(f, { R: 0.02, P: 0.02, B: 0.02, training_count: 1 });
});
test("21 sessions select the first three tied worst days, excluding the initial execution return", () => {
  const prices = Array.from({ length: 22 }, (_, i) => [
    "d" + String(i).padStart(2, "0"),
    100,
    100 + i,
  ]);
  const y = api.hedgeOutcome(prices);
  assert.deepEqual(y.days, ["d01", "d02", "d03"]);
  assert(Math.abs(y.mean - (1 / 100 + 1 / 101 + 1 / 102) / 3) < 1e-12);
  prices.at(-1)[1] = 80;
  assert.deepEqual(api.hedgeOutcome(prices).days, ["d21", "d01", "d02"]);
  const bars = Array.from({ length: 65 }, (_, i) => [
    "d" + String(i).padStart(2, "0"),
    100 + i,
    100 + i,
  ]);
  const [rho, mean] = api.hedgeReference(bars);
  assert.equal(rho, 1);
  assert(
    Math.abs(
      mean -
        Array.from({ length: 7 }, (_, i) => 1 / (157 + i)).reduce(
          (a, b) => a + b,
        ) /
          7,
    ) < 1e-12,
  );
});
test("Dry-run first freeze, exact NYSE execution boundaries, prior-only training and immutable maturity", async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const select = () =>
    db
      .prepare("SELECT * FROM hedge_forecast_log ORDER BY recorded_at_utc")
      .all();
  const inputs = source(),
    fetch = async () => inputs,
    prices = async (id) => (id === "SPY" ? inputs.spy : inputs.ief);
  const run = (at = now) =>
    api.runHedgeResearch(
      env,
      at,
      () => at,
      "correction_verification",
      fetch,
      prices,
    );
  const ledger = await api.verifyLedger(env.DB);
  await run();
  const [first] = select();
  const f = JSON.parse(first.payload);
  assert.equal(f.status, "forecast", JSON.stringify(f.reasons));
  assert.equal(f.execution_close_utc, "2027-01-04T21:00:00.000Z");
  assert.equal(f.maturity_close_utc, "2027-02-01T21:00:00.000Z");
  assert(f.cutoff_utc < f.execution_close_utc);
  assert.equal(f.training_rows.at(-1).day, "2026-10-30");
  assert.equal(f.allocation_authority_pct, 0);
  assert.equal(f.B, (f.R + f.P) / 2);
  assert.equal(f.raw_inputs.bars.length, 65);
  assert.equal(f.raw_inputs.feature_names.length, 13);
  assert(f.bitcoin.available_at_utc && f.dollar_gold.available_at_utc);
  assert.equal(f.stress_flag, false);
  console.log(
    "Dry run only",
    first.month_end,
    first.event,
    first.model_version,
    f.status,
    f.training_count,
    "matured samples",
    Object.keys(f).join(","),
  );
  inputs.spy.get("2027-01-04").adj = 30;
  assert.deepEqual(freeze(inputs), f);
  inputs.spy.get(day).adj = 40;
  assert.equal(freeze(inputs).stress_flag, true);
  await run();
  assert.deepEqual(select(), [first]);
  for (const sql of [
    "UPDATE hedge_forecast_log SET payload='{}'",
    "DELETE FROM hedge_forecast_log",
    "INSERT OR REPLACE INTO hedge_forecast_log SELECT * FROM hedge_forecast_log",
  ])
    assert.throws(() => db.exec(sql));
  const maturity = ts(f.maturity_close_utc);
  await api.matureHedges(env.DB, f.maturity_date, () => maturity - 1, prices);
  assert.equal(select().length, 1);
  const saved = inputs.ief.get("2027-01-07");
  inputs.ief.delete("2027-01-07");
  await api.matureHedges(env.DB, f.maturity_date, () => maturity + 10, prices);
  assert.equal(select()[1].event, "outcome_pending");
  inputs.ief.set("2027-01-07", saved);
  await api.matureHedges(env.DB, f.maturity_date, () => maturity + 20, prices);
  const events = select(),
    o = JSON.parse(events[2].payload);
  assert.deepEqual(events[0], first);
  assert.equal(o.event, "outcome");
  assert.equal(o.bars[0][0], "2027-01-04");
  assert.equal(o.bars.at(-1)[0], "2027-02-01");
  assert(!o.worst_spy_sessions.includes("2027-01-04"));
  assert.equal(o.worst_spy_sessions.length, Math.ceil(o.sessions / 10));
  for (const k of ["R", "P", "B"]) {
    const error = f[k] - o.realized_ief_return;
    assert.deepEqual(o.errors[k], {
      absolute_error: Math.abs(error),
      squared_error: error ** 2,
    });
  }
  inputs.ief.get("2027-01-07").adj = 150;
  await api.matureHedges(env.DB, f.maturity_date, () => maturity + 100, prices);
  assert.deepEqual(select(), events);
  const next = "2027-02-26",
    later = ts("2027-02-27T01:15:00Z");
  await api.runHedgeResearch(
    env,
    later,
    () => later,
    "correction_verification",
    async () => source(next, later),
    prices,
  );
  const feb = JSON.parse(select().find((x) => x.month_end === next).payload);
  assert.equal(feb.status, "forecast", String(feb.reasons));
  assert.equal(feb.training_rows.at(-1).y, o.realized_ief_return);
  assert.deepEqual(feb.training_rows[0], f.training_rows[0]);
  assert.deepEqual(await api.verifyLedger(env.DB), ledger);
});
test("Missing and stale inputs abstain. No public invocation, imputation or late backfill", async (t) => {
  for (const modify of [
    (x) => (x.panel = null),
    (x) => x.panel.rows.delete(day),
    (x) => (x.panel.rows.get(day).values[3] = null),
    (x) => (x.observed.IEF = "2026-12-30T19:00:00.000Z"),
    (x) => x.spy.delete(day),
    (x) => (x.metal.as_of_live = "2026-12-30"),
    (x) => (x.coin.available_at_utc = "2027-01-02T00:00:00Z"),
    (x) => (x.ief.get(day).adj = NaN),
    (x) => (x.coin.halted = true),
  ]) {
    const s = source();
    modify(s);
    const f = freeze(s);
    assert.equal(f.status, "abstention");
    assert(f.reasons.length);
    assert.deepEqual([f.R, f.P, f.B], [null, null, null]);
  }
  const { env, db, send } = setup();
  t.after(() => db.close());
  assert.equal(
    (await send("/api/scheduled/correction_verification", {}, {}, now)).status,
    403,
  );
  assert.equal((await send("/api/hedge-forecast")).status, 404);
  assert.equal(
    db.prepare("SELECT count(*) n FROM hedge_forecast_log").get().n,
    0,
  );
  const late = ts("2027-01-04T22:00:00.000Z");
  await api.runHedgeResearch(env, late, () => late, "eod_verification");
  const entry = JSON.parse(
    db.prepare("SELECT payload FROM hedge_forecast_log").get().payload,
  );
  assert.equal(entry.status, "abstention");
  assert.match(entry.reasons[0], /missed/);
});
test("Outages flag potential understatement separately from deliberate exclusions", async (t) => {
  const { send, db } = setup();
  t.after(() => db.close());
  const good = await (await send("/api/intelligence-snapshot")).json();
  assert.equal(good.attention_uncertain, false);
  assert.deepEqual(good.excluded_inputs, ["vb2"]);
  assert(!good.missing_inputs.includes("vb2"));
  const row = seed("intelligence-65").rows.at(-1);
  row.inputs.vix_ratio = null;
  const x = intelligenceSnapshot(row, seed("cond_probs_v215"));
  assert.equal(x.attention_uncertain, true);
  assert.equal(x.attention_uncertainty.could_understate, true);
  assert.deepEqual(x.attention_uncertainty.affected_inputs, ["options.vix3m"]);
  assert.equal(x.allocation_authority_pct, 0);
});

test("A signed month-end verification logs a single abstention during an outage without modifying its receipt", async (t) => {
  const { createHmac } = await import("node:crypto");
  const { db, send, env, pending } = setup();
  t.after(() => db.close());
  const old = global.fetch;
  t.after(() => (global.fetch = old));
  global.fetch = async () => {
    throw Error("Offline fixture");
  };
  const name = "correction_verification",
    key = "fixture-key";
  env.HQ_SCHEDULE_IDS = JSON.stringify({ [name]: key });
  const signature = createHmac("sha256", key)
    .update(name + "|" + day)
    .digest("hex");
  for (let i = 0; i < 2; i++) {
    const res = await send(
      "/api/scheduled/" + name,
      { R: 1, P: 1, B: 1 },
      { "X-HQ-Run": signature },
      now,
    );
    const response = await res.json();
    assert.equal(response.receipt.job_name, name);
    assert(!JSON.stringify(response).includes("monthly_features"));
    await Promise.all(pending);
    assert.equal(
      db
        .prepare("SELECT status FROM receipts465 ORDER BY id DESC LIMIT 1")
        .get().status,
      response.receipt.status,
    );
  }
  const logs = db.prepare("SELECT payload FROM hedge_forecast_log").all();
  assert.equal(logs.length, 1);
  const entry = JSON.parse(logs[0].payload);
  assert.equal(entry.status, "abstention");
  assert.equal(entry.B, null);
  assert(entry.reasons.some((x) => x.includes("monthly_features.csv")));
});
