import { test } from "node:test";
import assert from "node:assert/strict";
import { api, setup, initial, ts, datedReading } from "./helpers.mjs";

const at = ts("2026-12-26T19:00Z"),
  close = ts("2026-12-31T21:15Z"),
  day = "2026-12-31";
const owner = { "oai-authenticated-user-email": "owner@example.org" };
const snapshot = async (send, headers = {}) =>
  (await send("/api/regime-snapshot", null, headers, at)).json();

test("Exact allocation domains and input dates are required on both sides", async () => {
  const { send } = setup(),
    good = await snapshot(send);
  assert.equal(good.engineVersion, "v4.6.5");
  assert.equal(good.releaseVersion, "v5.0.0");
  assert.deepEqual(good.inputConventions.SPY, {
    field: "close",
    adjusted: false,
    windows: [200, 126],
  });
  for (const scope of ["top", "base_me", "extra_patient_me"])
    for (const field of [
      "activeEquityPct",
      "targetEquityPct",
      "equityPct",
      "tbillsPct",
    ]) {
      for (const value of [null, NaN, -1, 25.5, 75, 150, Infinity, "50"]) {
        const b = structuredClone(good);
        (scope === "top" ? b : b.allocations[scope])[field] = value;
        assert.throws(() => api.validateSnapshot(b, at), new RegExp(field));
      }
    }
  for (const [fn, pattern] of [
    [(b) => (b.tbillsPct = 50), /tbillsPct/],
    [(b) => (b.inputConventions.HYG.field = "close"), /input conventions/],
    [(b) => (b.daily.watch.T11 = "QUIET"), /alert state/],
    [
      (b) => (b.diagnostics.price_dates.HYG = "2026-12-23"),
      /HYG · last 2026-12-23 · expected 2026-12-24/,
    ],
    [(b) => delete b.inputs.spy, /SPY close/],
    [(b) => delete b.decisions.base_me, /decision missing/],
  ]) {
    const b = structuredClone(good);
    fn(b);
    assert.throws(() => api.validateSnapshot(b, at), pattern);
  }
});
test("All six stale series are reported, no new lock, and previous decision stands", async () => {
  const { env, db, send } = setup();
  await api.seedClose(env.DB, at);
  const stale = datedReading(day);
  for (const k in stale.diagnostics.price_dates)
    stale.diagnostics.price_dates[k] = "2026-12-30";
  await api.sync(env, close, initial, null, async () => stale);
  const b = await (
    await send("/api/regime-snapshot", null, {}, close + 1)
  ).json();
  assert.deepEqual(
    b.staleSeries,
    ["SPY", "HYG", "LQD", "VIX", "MOVE", "10Y"].map((ticker) => ({
      ticker,
      lastDate: "2026-12-30",
      expectedDate: day,
    })),
  );
  assert.ok(b.stale && b.alerts_paused);
  assert.match(b.summary, /Decision Withheld — Hold Prior Allocation/);
  assert.equal(b.activeEquityPct, 0);
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM book45 WHERE decision=1").get().n,
    0,
  );
});
test("A late observation cannot overwrite newer timestamps in memory, cache, or storage", async () => {
  const { env, db } = setup();
  await api.seedClose(env.DB, at);
  const first = datedReading(day, {}, false);
  first.diagnostics.observedAt = Object.fromEntries(
    api.symbols.map((k) => [k, first.diagnostics.tnx_at]),
  );
  const t = ts(first.as_of);
  await api.saveReading(env.DB, t, first, initial, initial);
  const older = structuredClone(first);
  older.as_of = day + "T20:31:00Z";
  older.diagnostics.observedAt.SPY = day + "T20:01:00Z";
  assert.throws(
    () => api.checkObservation(older, first),
    /SPY observation rollback/,
  );
  await assert.rejects(
    api.saveReading(env.DB, t + 60, older, initial, initial),
    /Observation timestamp rollback/,
  );
  assert.equal(
    db.prepare("SELECT observed FROM feed_clock482 WHERE ticker='SPY'").get()
      .observed,
    Date.parse(first.diagnostics.tnx_at),
  );
  assert.throws(
    () => api.checkObservation({ ...older, as_of: day + "T20:29:00Z" }, first),
    /timestamp rollback/,
  );
});
test("One new observation drives alerts, projection, both ledger modes and a dated pending decision", async () => {
  const { env, db } = setup();
  await api.seedClose(env.DB, at);
  const s = datedReading(day, { hyg: 1.2 });
  await api.saveReading(env.DB, close, s, initial, initial);
  const read = async (t) =>
    api.validateSnapshot(
      api.expose(await api.readBundle(env, t, false), "base_me", t),
      t,
    );
  const b = await read(close);
  assert.equal(b.activeEquityPct, 0);
  assert.equal(b.targetEquityPct, 100);
  for (const row of db
    .prepare("SELECT mode,snapshot FROM book45 WHERE decision=1")
    .all()) {
    const stored = JSON.parse(row.snapshot);
    assert.deepEqual(stored.daily, b.daily);
    assert.deepEqual(stored.recorded, b.daily.results[row.mode]);
    assert.equal(b.daily.watch.T11, stored.recorded.move_status);
  }
  const bad = structuredClone(b);
  bad.allocations.base_me.evidence.pending.dates.HYG = "2026-12-30";
  assert.throws(() => api.validateSnapshot(bad, close), /HYG · last/);
  const next = api.fillTime(day);
  assert.equal((await read(next - 1)).activeEquityPct, 0);
  assert.equal((await read(next)).activeEquityPct, 100);
  const withheld = api.viewOf(
    { ...b, decisions: api.startingDecisions() },
    "base_me",
    next,
  );
  assert.match(withheld.withheld, /Missing month-end decision/);
  assert.equal(withheld.decision.share_in_force_pct, 0);
});
test("Near-tie thresholds include equality on each side and only 25 or 26 passes", () => {
  for (const n of [24, 25, 26, 27])
    for (const diff of [-0.16, -0.15, 0, 0.15, 0.16]) {
      const state = api.dailyState({
        ...initial.inputs,
        sma: 100,
        spy: 100 + diff,
        hyg: diff,
        lqd: 0,
        epPassCount: n,
        epPct: (100 * n) / 126,
      });
      assert.deepEqual(state.nearTies, {
        base_me: Math.abs(diff) <= 0.15,
        extra_patient_me: n === 25 || n === 26,
        credit: Math.abs(diff) <= 0.15,
      });
    }
});
test("Owner-only persistent designation and append-only seal-specific display correction cannot change decisions", async () => {
  const { send, db } = setup(),
    b = await snapshot(send);
  const ledger = async () =>
    (await send("/api/ledger/verify", null, {}, at)).json();
  const before = await ledger();
  assert.equal(b.can_set_policy, false);
  assert.equal(b.governingPolicy, "base_me");
  const choice = { mode: "extra_patient_me" };
  assert.equal((await send("/api/policy", choice)).status, 403);
  assert.equal(
    (
      await send("/api/policy", choice, {
        ...owner,
        origin: "https://example.org",
      })
    ).status,
    403,
  );
  assert.equal(
    (await send("/api/policy", { mode: "unknown" }, owner)).status,
    422,
  );
  assert.equal((await send("/api/policy", choice, owner)).status, 200);
  const post = await snapshot(send, owner);
  assert.equal(post.can_set_policy, true);
  assert.equal((await snapshot(send)).governingPolicy, choice.mode);
  assert.deepEqual(post.decisions, b.decisions);
  assert.deepEqual(post.daily, b.daily);
  const note = {
    original_sha256: before.head_sha256,
    reason: "Display clarification for a prior close",
  };
  assert.equal((await send("/api/display-correction", note)).status, 403);
  assert.equal(
    (await send("/api/display-correction", note, owner, at)).status,
    201,
  );
  const after = await ledger();
  assert.equal(after.displayCorrections[0].entry_type, "correction");
  assert.equal(after.head_sha256, before.head_sha256);
  assert.ok(after.verified);
  assert.equal(after.rows, before.rows);
  assert.throws(() => db.exec("DELETE FROM display_notes482"), /Append only/);
  assert.throws(
    () => db.exec("UPDATE display_notes482 SET reason='Changed'"),
    /Append only/,
  );
});

test("Decision history is read-only and anchored to the verified journal", async () => {
  const { send } = setup();
  await snapshot(send);
  const get = async (path) => (await send("/api/" + path, null, {}, at)).json();
  const before = await get("ledger/verify");
  const view = await get("decision-history");
  assert.equal(view.through, "2026-12-24");
  assert.equal(view.ledger.head, before.head_sha256);
  assert.equal(view.ledger.records.length, before.rows_verified);
  assert.equal(view.ledger.records.at(-1).row_sha256, before.head_sha256);
  for (const [key, rows] of Object.entries(view.recent)) {
    const points = (await get("chart/" + key + "?sessions=1260")).recent;
    assert.deepEqual(rows, points.slice(-63), key + " must preserve all columns");
    assert.equal(rows.length, 63);
    assert.equal(rows.at(-1)[0], view.through);
  }
  assert.deepEqual(await get("ledger/verify"), before);
});
test("Scheduled closes distinguish DST, early close, Christmas and New Year", () => {
  assert.equal(api.fillTime("2026-12-31"), ts("2027-01-04T21:00Z"));
  assert.equal(api.fillTime("2026-12-23"), ts("2026-12-24T18:00Z"));
  assert.equal(api.fillTime("2026-12-24"), ts("2026-12-28T21:00Z"));
  assert.equal(api.fillTime("2026-03-05"), ts("2026-03-06T21:00Z"));
  assert.equal(api.fillTime("2026-03-06"), ts("2026-03-09T20:00Z"));
});
