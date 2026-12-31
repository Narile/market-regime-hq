import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { api, setup, sessions, ts, datedReading } from "./helpers.mjs";
const sample = JSON.parse(readFileSync("seed/intelligence-65.json")).rows.at(
  -1,
);
test("2027 forecasts preserve the first print and append both outcomes only at exact session horizons", async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const days = sessions
    .map(([d]) => d)
    .filter((d) => d >= "2027-01-04")
    .slice(0, 64);
  assert.equal(days.length, 64);
  const capture = (day, spy) =>
    api.writeIntelligenceShadow(
      env.DB,
      { ...sample, day, prints: { spy } },
      ts(day + "T23:15:00Z"),
    );
  for (const [i, day] of days.entries()) {
    await capture(day, i === 10 ? 90 : 100);
    if (!i) await capture(day, 77);
    if ([0, 20, 21, 62, 63].includes(i)) {
      const first = (await api.forecastRows(env.DB, days[0], days[0])).get(
        days[0],
      );
      assert.equal(JSON.parse(first.raw_features).spy, 100);
      const {uiVersion, releaseVersion}=JSON.parse(readFileSync("seed/spec.json"));
      assert.equal(first.app_version, [uiVersion,"v4.6.5",releaseVersion].join("/"));
      assert.equal(JSON.parse(first.data_vintage).SPY.as_of, days[0]);
      assert.equal(
        JSON.parse(first.frozen_forecasts).allocation_authority_pct,
        0,
      );
      assert.deepEqual(
        Object.keys(first.matured_outcomes ?? {}),
        i < 21 ? [] : i < 63 ? ["+21"] : ["+21", "+63"],
      );
      for (const [h, r] of Object.entries(first.matured_outcomes ?? {})) {
        assert.equal(r.through_date, days[+h]);
        assert.equal(r.max_drawdown_pct, -10);
      }
    }
  }
  for (const sql of [
    "DELETE FROM attention_outcomes",
    "UPDATE attention_outcomes SET outcome='{}'",
    "INSERT OR REPLACE INTO attention_outcomes SELECT * FROM attention_outcomes",
  ])
    assert.throws(() => db.exec(sql), /Append-only|already recorded/);
});
test("Entire archive, episode continuity, audited dates and legacy nulls", async (t) => {
  const { send, db } = setup();
  t.after(() => db.close());
  const get = async (path) => {
    const r = await send(path);
    assert.equal(r.status, 200, path);
    return r;
  };
  const csv = await (await get("/api/ledger.csv")).text();
  const lines = csv.trim().split(/\r?\n/);
  assert.match(
    lines[0],
    /raw_features,data_vintage,app_version,frozen_forecasts,matured_outcomes/,
  );
  for (const line of lines.slice(1))
    assert.match(line.slice(-32), /null,null,,null,null$/);
  const report = await (await get("/files/attention-episodes.csv")).text();
  const rows = report
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((x) => x.replaceAll('"', "").split(","));
  assert.equal(rows[0][0], "2007-07-11");
  assert.equal(rows.at(-1)[2], "2026-12-24");
  assert.equal(rows.at(-1)[3], "open");
  assert.equal(
    rows.reduce((n, r) => n + Number(r[5]), 0),
    4897,
  );
  assert.ok(rows.every((r) => !r[7].includes("vb2")));
  assert.ok(Number(rows[0][8]) < 0 && Number(rows[0][9]) < 0);
  for (const [d, b, c] of [
    ["2026-12-24", 3, "0.54"],
    ["2026-12-03", 7, "1.70"],
  ]) {
    const s = await (await get("/api/intelligence-snapshot?date=" + d)).json();
    assert.equal(s.evidence_status, "COMPLETE");
    assert.equal(s.allocation_authority_pct, 0);
    assert.ok(
      s.observed.includes(c) && s.observed.includes(String(b)),
      s.observed,
    );
    assert.doesNotMatch(s.observed, /participation strain/);
  }
});
test("Daily supporting series stay usable through two sessions, then are excluded with their old date", async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const day = "2026-12-28",
    reading = datedReading(day);
  for (const [lag, date] of [
    [2, "2026-12-23"],
    [3, "2026-12-22"],
  ]) {
    const rec = await api.captureIntelligence(
      env,
      reading,
      lag,
      3,
      [
        null,
        null,
        null,
        {
          yield_curve: {
            status: "ok",
            as_of: day,
            T10Y3M: { date, value: -1 },
          },
        },
      ],
      ts(day + "T23:45:00Z"),
      async () => ({}),
    );
    assert.equal(rec.inputs.t10y3m, lag === 2 ? -1 : null);
    assert.deepEqual(
      rec.delays.filter((x) => x.id === "T10Y3M"),
      lag === 2
        ? []
        : [{ id: "T10Y3M", as_of: date, lag_sessions: 3, halted: true }],
    );
  }
});
