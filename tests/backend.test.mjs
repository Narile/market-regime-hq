import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, api, initial, charts, sessions, spec, ts } from "./helpers.mjs";
test("Feedback stored once, escaped in owner-only inbox, inaccessible to other testers", async () => {
  const { send, db } = setup();
  const f = {
    id: crypto.randomUUID(),
    category: "Bug",
    message: "<b>private test</b>",
    mode: "base",
    simulation: false,
    score: 70,
    day: initial.day,
  };
  for (let j = 0; j < 2; j++)
    assert.equal((await send("/api/feedback", f)).status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) as n FROM feedback").get().n, 1);
  assert.equal((await send("/feedback")).status, 403);
  assert.equal(
    (
      await send("/feedback", null, {
        "oai-authenticated-user-email": "friend@example.org",
      })
    ).status,
    403,
  );
  const html = await (
    await send("/feedback", null, {
      "oai-authenticated-user-email": "owner@example.org",
    })
  ).text();
  assert.match(html, /&lt;b&gt;private test/);
  assert.doesNotMatch(html, /<b>private test/);
  assert.equal(
    (await send("/api/feedback", f, { origin: "https://other.example" }))
      .status,
    403,
  );
  assert.equal(
    (await send("/api/feedback", { ...f, message: "x".repeat(1201) })).status,
    422,
  );
  assert.equal((await send("/api/feedback", { ...f, score: "0" })).status, 422);
});

const stamp = ts("2026-12-25T16:00Z"),
  base = {
    ...initial,
    decisions: api.startingDecisions(),
    lastLocked: initial.day,
  };
const snap = (day, patch = {}, locked = true) => ({
  ...initial,
  day,
  locked,
  inputs: { ...initial.inputs, day, ...patch },
});
const view = (t, mode = "base_me", b = base) => api.viewOf(b, mode, ts(t));
test("Six handoff scores, tiers and projections via actual API, no write from simulator", async () => {
  const { send, db } = setup();
  for (const c of spec.qa_parity_test_vectors) {
    const v = await (await send("/api/simulate", c)).json();
    assert.deepEqual(
      [v.score, v.tier, v.projected_share_pct],
      [c.expected_score, c.expected_tier, c.expected_projected_pct],
    );
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM book45").get().n, 0);
  assert.equal((await send("/api/simulate", { spy: -1 })).status, 422);
  assert.equal((await send("/api/correction", { row_id: 1 })).status, 403);
});
test("A1 locked baseline and dates for both modes; archived decision is separate from projection", async () => {
  const { send } = setup();
  for (const [mode, share] of [
    ["base_me", 0],
    ["extra_patient_me", 50],
  ]) {
    const s = await (await send("/api/regime-snapshot?mode=" + mode)).json();
    assert.deepEqual(
      [
        s.share_in_force_pct,
        s.decision_date_et,
        s.next_decision_date_et,
        s.projected_share_pct,
        s.score_secondary,
      ],
      [share, "2026-11-30", "2026-12-31", 50, 59],
    );
    assert.equal(
      (await (await send("/api/widget?mode=" + mode)).json())
        .share_in_force_pct,
      share,
    );
  }
});
test("A2 neutral text, persistent warning precedence and exact decision context in clipboard", () => {
  for (const c of spec.qa_parity_test_vectors) {
    const sim = api.simulation(c, initial.inputs);
    let output = api.summary(api.viewOf(base, "base_me", stamp, sim));
    assert.match(
      output,
      /^SIMULATOR — INVENTED INPUTS\nReading date .+Core Base \(ME\).+\nShare in Force · 0%/,
    );
    assert.doesNotMatch(
      output,
      /\b(OPEN|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Full Risk-On|Constructive|Macro Overlay|T63)\b/i,
    );
    sim.stale = true;
    assert.match(
      api.summary(api.viewOf(base, "base_me", stamp, sim)),
      /^STALE FEED.*\nSIMULATOR/,
    );
  }
});
test("A3 first missed NYSE close, holiday, missing decision withdrawal and offline rollover", () => {
  assert.equal(view("2026-12-28T20:59:59Z").health.stale, false);
  const v = view("2026-12-28T21:00Z");
  assert.equal(v.health.missed, 1);
  assert(v.health.stale);
  assert.match(api.summary(v), /^STALE FEED/);
  const late = view("2026-12-31T21:00Z");
  assert(late.health.withdraw);
  assert.match(api.summary(late), /WITHDRAWN/);
  assert.equal(view("2027-01-01T04:59:59Z").result.score, 59);
  assert.equal(view("2027-01-01T05:00Z").result.score, 64);
  assert.equal(view("2027-07-01T03:59:59Z").result.t62, 1);
  assert.equal(view("2027-07-01T04:00Z").result.t62, 0);
});
test("A4 null MOVE and raw volatility never change the score", () => {
  const s = initial.inputs;
  for (const x of [{ move: null }, { moveRoc: null }, { move: undefined }]) {
    const r = api.model({ ...s, ...x, rv20: 55 });
    assert.equal(r.move_status, "MOVE MISSING");
    assert.equal(r.score, 59);
    assert.equal(r.max_rv, 55);
  }
  assert.equal(api.model({ ...s, vix: 19, vix3m: 19 }).backwardation, true);
  assert.equal(api.washout(Array(41).fill(100), { armed: true }).vt, "FIRED");
});
test("Core boundaries remain disjoint across calendar, credit, trend and rate thresholds", () => {
  for (const day of ["2026-12-24", "2027-04-01", "2027-09-02"])
    for (const spy of [99.999, 100])
      for (const hyg of [0.42, 0.42001])
        for (const t65 of [59.999, 60, 80, 80.001]) {
          const s = { ...initial.inputs, day, spy, sma: 100, hyg, lqd: 1, t65 };
          const a = api.model(s),
            lights = Number(spy === 100) + Number(hyg > 0.42);
          const [lo, hi] = [
            [0, 34],
            [35, 64],
            [67, 100],
          ][lights];
          assert.equal(a.lights, lights);
          assert.ok(a.score >= lo && a.score <= hi);
          if (day.includes("-09-")) assert.equal(a.score, lo);
          assert.equal(a.ratePts, t65 < 60 ? 15 : t65 <= 80 ? 8 : 0);
          assert.equal(
            api.model({ ...s, epPct: 20 }, "extra_patient_me").trend,
            true,
          );
          assert.equal(
            api.model({ ...s, epPct: 19.99 }, "extra_patient_me").trend,
            false,
          );
        }
});
test("No midmonth switch, both modes take effect only at the following session's opening bell", async () => {
  const {
    env: { DB },
  } = setup();
  await api.seedClose(DB, stamp);
  const t = ts("2026-12-31T21:15Z"),
    reading = snap("2026-12-31", { hyg: 2, epPct: 1 });
  await api.saveReading(DB, t, reading, initial, initial);
  const before = await api.decisionsAt(DB, t);
  assert.equal(before.base_me.share_in_force_pct, 0);
  assert.equal(before.base_me.pending.share, 100);
  assert.equal(before.extra_patient_me.pending.share, 50);
  const b = { ...reading, decisions: before, lastLocked: reading.day };
  assert.equal(
    view("2027-01-04T14:29:59Z", "base_me", b).decision.share_in_force_pct,
    0,
  );
  const after = view("2027-01-04T14:30Z", "base_me", b);
  assert.equal(after.decision.share_in_force_pct, 100);
  assert.equal(after.decision.next_decision_date_et, "2027-01-29");
  assert.equal(after.health.withdraw, false);
  assert.equal(
    api.preClose(
      snap("2026-12-16", { spy: 700 }, false),
      initial,
      ts("2026-12-16T20:30Z"),
    ).length,
    0,
  );
});
test("Normal and half-day rate cutoffs are exclusive and pre-close checks follow NYSE", () => {
  for (const [day, h] of [
    ["2026-12-24", 18],
    ["2026-12-31", 21],
    ["2026-11-27", 18],
  ]) {
    const t = ts(day + "T" + h + ":00Z");
    assert(api.validRate(t - 1, 4, day, t));
    assert(!api.validRate(t, 4, day, t));
    assert(!api.validRate(t - 86400, 4, day, t));
    assert.equal(api.target(t + 899).locked, false);
    assert.equal(api.target(t + 900).locked, true);
  }
  const half = sessions.find(
    ([, a, c], i) =>
      c - a === 12600 &&
      sessions[i + 1] &&
      sessions[i + 1][0].slice(0, 7) !== sessions[i][0].slice(0, 7),
  );
  assert(half);
  const s = snap(half[0], { hyg: 0.1, lqd: 0 }, false);
  assert.equal(api.preClose(s, initial, half[2] - 1801).length, 0);
  assert.equal(api.preClose(s, initial, half[2] - 1800).length, 2);
});
test("Issuer payment and adjusted price gates fail closed on either missing payment", () => {
  const i = sessions.findIndex((x) => x[0] === initial.day),
    ex = { "2026-12-01": 1, "2026-12-18": 1 };
  const rows = new Map();
  let price = 100;
  for (const [day] of sessions.slice(i - 63, i + 1)) {
    price -= ex[day] || 0;
    rows.set(day, { close: price, adj: 98, div: ex[day] || 0 });
  }
  assert.equal(api.auditCredit("HYG", rows, i, ex).adjusted_pct, 0);
  assert.throws(() => api.auditCredit("HYG", rows, i, { "2026-12-01": 1 }));
  rows.get(initial.day).adj = null;
  assert.throws(() => api.auditCredit("LQD", rows, i, ex));
});
test("Append-only ledger, corrections, duplicate saves, full CSV and legacy archive isolation", async () => {
  const {
    db,
    env: { DB },
    send,
  } = setup();
  await api.seedClose(DB, stamp);
  await api.seedClose(DB, stamp + 10);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM book45").get().n, 2);
  assert.throws(() => db.exec("DELETE FROM book45"));
  assert.throws(() => db.exec("UPDATE book45 SET score_secondary=0"));
  const revision = snap(initial.day, { spy: 750 });
  await api.appendCorrection(DB, revision, stamp + 100, "Data correction", 1);
  assert.equal(
    db
      .prepare("SELECT correction_of_row_id AS n FROM book45 WHERE row_id=3")
      .get().n,
    1,
  );
  assert.equal(
    JSON.parse(
      db.prepare("SELECT snapshot FROM book45 WHERE row_id=1").get().snapshot,
    ).inputs.spy,
    initial.inputs.spy,
  );
  const csv = await (await send("/api/ledger.csv")).text();
  assert.equal(csv.trim().split("\r\n").length, 5);
  assert(
    csv.startsWith(
      spec.data_hygiene_and_controls.immutable_ledger_columns.join(","),
    ),
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM readings43").get().n, 0);
});
test("Server alerts are deduplicated, opt-in and private, and calendar changes work without market traffic", async () => {
  const { db, env } = setup(),
    t = ts("2027-01-01T05:00Z");
  await api.checkCalendar(env.DB, t);
  await api.checkCalendar(env.DB, t + 50);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notices43").get().n, 1);
  const saved = globalThis.fetch,
    calls = [];
  try {
    globalThis.fetch = async (u, opts) => {
      calls.push(u);
      return new Response("OK");
    };
    await api.deliver(env, t);
    assert.equal(calls.length, 0);
    env.HQ_ALERT_WEBHOOK = "https://example.org";
    await api.deliver(env, t);
    await api.deliver(env, t + 5);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = saved;
  }
});
test("Missing source returns the last verified close with named fault; simulations cannot clear it", async () => {
  const { env } = setup(),
    saved = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw Error("provider disconnected");
    };
    const status = await api.marketStatus(env, ts("2026-12-28T21:15Z"));
    assert.equal(status.day, initial.day);
    assert.equal(status.stale, true);
    assert.match(status.fault, /HYG|LQD|SPY/);
  } finally {
    globalThis.fetch = saved;
  }
});
