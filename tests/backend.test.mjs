import {stage} from "./settled-fixture.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  datedReading,
  setup,
  api,
  initial,
  charts,
  sessions,
  spec,
  ts,
} from "./helpers.mjs";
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

const stamp = ts("2026-12-26T17:00Z"),
  base = {
    ...initial,
    decisions: api.startingDecisions(),
    lastLocked: initial.day,
  };
const snap = datedReading;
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
    assert.match(
      s.summary,
      /T\+1 close, 3:45–3:55 PM ET via marketable limit orders/,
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
      /\b(OPEN|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Full Risk-On|Constructive|Macro Overlay|T63|T74|T02|Vol-Target Washout|Volatility washout|Momentum thrust|Previous T74 state|Max RV|SPY 28d)\b/i,
    );
    assert.match(output, /T\+1 close, 3:45–3:55 PM ET/);
    sim.stale = true;
    assert.match(
      api.summary(api.viewOf(base, "base_me", stamp, sim)),
      /^STALE — NEW LOCKS SUSPENDED.*\nSIMULATOR/,
    );
  }
});
test("A3 first missed NYSE close, holiday, missing decision prior hold and offline rollover", () => {
  assert.equal(view("2026-12-28T20:59:59Z").health.stale, false);
  const v = view("2026-12-28T21:00Z");
  assert.equal(v.health.missed, 1);
  assert(v.health.stale);
  assert.match(api.summary(v), /^STALE — NEW LOCKS SUSPENDED/);
  const late = view("2026-12-31T21:00Z");
  assert(!late.health.withdraw);
  assert.match(api.summary(late), /Decision Withheld — Hold Prior Allocation/);
  assert.equal(view("2027-01-01T04:59:59Z").result.score, 59);
  assert.equal(view("2027-01-01T05:00Z").result.score, 64);
  assert.equal(view("2027-07-01T03:59:59Z").result.t62, 1);
  assert.equal(view("2027-07-01T04:00Z").result.t62, 0);
});
test("A4 missing MOVE is isolated from the core", () => {
  const s = initial.inputs;
  for (const x of [{ move: null }, { moveMA: null }, { move: undefined }]) {
    const r = api.model({ ...s, ...x });
    assert.equal(r.move_status, "MOVE MISSING");
    assert.equal(r.score, 59);
    assert.equal(r.projected_share_pct, 50);
  }
  assert.deepEqual(api.symbols, ["SPY", "HYG", "LQD", "^TNX", "^VIX", "^MOVE"]);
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
test("No midmonth switch, both modes take effect only at the T+1 NYSE close", async () => {
  const h=await stage(setup(),"2026-12-31",{SPY:102,HYG:102,declining:true});
  const {env:{DB}}=h,t=h.second;
  await h.settle();
  const reading=await api.latest(DB);
  const before = await api.decisionsAt(DB, t);
  assert.equal(before.base_me.share_in_force_pct, 0);
  assert.equal(before.base_me.pending.share, 100);
  assert.equal(before.extra_patient_me.pending.share, 50);
  const b = { ...reading, decisions: before, lastLocked: reading.day };
  assert.equal(
    view("2027-01-04T20:59:59Z", "base_me", b).decision.share_in_force_pct,
    0,
  );
  assert.equal(before.base_me.pending.at, ts("2027-01-04T21:00Z"));
  assert.equal(
    (await api.decisionsAt(DB, ts("2027-01-04T14:30Z"))).base_me
      .share_in_force_pct,
    0,
  );
  assert.equal(
    (await api.decisionsAt(DB, ts("2027-01-04T20:55Z"))).base_me
      .share_in_force_pct,
    0,
  );
  assert.equal(
    (await api.decisionsAt(DB, ts("2027-01-04T21:00Z"))).base_me
      .share_in_force_pct,
    100,
  );
  assert.match(
    api.executionText(before.base_me),
    /2027-01-04 · 100% equity takes effect at 4:00 PM ET/,
  );
  const after = view("2027-01-04T21:00Z", "base_me", b);
  assert.equal(after.decision.share_in_force_pct, 100);
  assert.equal(after.decision.next_decision_date_et, "2027-01-29");
  assert.equal(after.health.withdraw, false);
  await api.saveReading(
    DB,
    ts("2027-01-04T21:15Z"),
    snap("2027-01-04", {}),
    reading,
    reading,
  );
  assert.equal(
    DB.prepare(
      "SELECT share_in_force_pct FROM book45 WHERE reading_date_et='2027-01-04' AND mode='base_me'",
    ).first().share_in_force_pct,
    100,
  );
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
  assert.equal(api.preClose(s, initial, half[2] - 1800).length, 1);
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
  await api.settleLedger({ DB }, stamp + 100, initial.day);
  const csv = await (await send("/api/ledger.csv")).text();
  assert.equal(csv.trim().split("\r\n").length, 7);
  assert(
    csv.startsWith(
      spec.data_hygiene_and_controls.immutable_ledger.columns.join(","),
    ),
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM readings43").get().n, 0);
});
test("Server alerts are deduplicated, opt-in and private, and calendar changes work without market traffic", async () => {
  const { db, env } = setup(),
    t = ts("2027-09-01T04:00Z");
  await api.checkCalendar(env.DB, ts("2027-01-01T05:00Z"));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notices43").get().n, 0);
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

test("Missing MOVE isolates the side panel and preserves both pending decisions", async () => {
  const h=await stage(setup(),"2026-12-31",{},{move:null,moveMA:null});
  await h.settle();
  const {env:{DB},second:close}=h;
  const d = await api.decisionsAt(DB, close);
  for (const [mode, starting] of Object.entries(api.startingDecisions())) {
    assert.equal(d[mode].share_in_force_pct, starting.share_in_force_pct);
    assert.equal(d[mode].pending.day, "2026-12-31");
  }
});
test("A2 old snapshots and queued alerts cannot restore removed readings", async () => {
  const { db, send, env } = setup();
  const old = snap(initial.day, {
    rv20: 42,
    t02: 17,
    armed: true,
    vt: "ARMED",
    shadowDays: 63,
  });
  await api.seedClose(env.DB,stamp);
  await api.appendCorrection(env.DB,old,stamp+1,"legacy snapshot",1);
  const body = JSON.stringify({
    day: initial.day,
    changes: [{ signal: "T74" }, { signal: "T02" }],
  });
  db.prepare("INSERT INTO notices43(token,stamp,body) VALUES(?,?,?)").run(
    "historical",
    stamp,
    body,
  );
  const forbid =
    /\b(T74|T02|t74_shadow|t02_status|max_rv|rv20|rv40|armed|vt|shadowDays)\b/i;
  for (const route of [
    "regime-snapshot",
    "alerts",
    "widget",
    "ledger.csv",
    "snapshot",
  ])
    assert.doesNotMatch(
      await (await send("/api/" + route)).text(),
      forbid,
      route,
    );
  for (const key of ["T74", "T02"])
    assert.equal((await send("/api/chart/" + key)).status, 404);
  const saved = globalThis.fetch;
  try {
    let count = 0;
    globalThis.fetch = async () => {
      count++;
      return new Response("ok");
    };
    await api.deliver(
      { ...env, HQ_ALERT_WEBHOOK: "https://example.org" },
      stamp,
    );
    assert.equal(count, 0);
  } finally {
    globalThis.fetch = saved;
  }
});
test("A5 inclusive near-tie requests independent quotes only on decision days", async () => {
  for (const [day, spy, hyg, expected] of [
    ["2026-12-31", 100.15, 1, 1],
    ["2026-12-31", 99.85, 1, 1],
    ["2026-12-31", 110, -0.15, 1],
    ["2026-12-31", 110, 0.15, 1],
    ["2026-12-31", 110, 0, 1],
    ["2026-12-31", 110, 0.15001, 0],
    ["2026-12-30", 100, 0, 0],
  ]) {
    const s = structuredClone(snap(day, { spy, sma: 100, hyg, lqd: 0 }));
    let calls = 0;
    await api.confirmPrices(s, {}, true, async (d, x) => {
      calls++;
      return api.compareLights(x, x, "source B");
    });
    assert.equal(calls, expected);
  }
  const s = snap("2026-12-31", { spy: 100, sma: 100, hyg: 0, lqd: 0 });
  await assert.rejects(
    api.confirmPrices(s, {}, true, async () => {
      throw Error("unavailable");
    }),
    /Independent confirmation pending/,
  );
  for (const [patch, flag] of [
    [{epPct: 0, epPassCount: 0}, "discrepancy"],
    [{epPct: null, epPassCount: null}, "unavailable"],
    [{epPct: 0, epPassCount: 127}, "unavailable"]
  ]) {
    await api.confirmPrices(s, {}, true, async (d, x) =>
      api.compareLights(x, { ...x, ...patch }, "source B"));
    assert.equal(s.diagnostics.cross_check.status, "verified");
    assert.equal(s.diagnostics.cross_check.comparison_status, flag);
  }
  for (const patch of [{ spy: 99.99 }, { hyg: 0.01 }])
    await assert.rejects(
      api.confirmPrices(s, {}, true, async (d, x) =>
        api.compareLights(x, { ...x, ...patch }, "source B"),
      ),
      /VENDOR DISCREPANCY/,
    );
});
test("A5 opposing polarity persists on refresh and prevents database lock until verified review", async () => {
  const { db, env, send } = setup(),
    day = "2026-12-31",
    close = ts(day + "T21:15Z");
  await api.seedClose(env.DB, stamp);
  const x = structuredClone(snap(day, { hyg: 0, lqd: 0 }));
  let count = 0;
  const read = async () => {
    count++;
    await api.confirmPrices(x, {}, true, async (d, s) =>
      api.compareLights(s, { ...s, hyg: 0.01 }, "independent"),
    );
    return x;
  };
  await api.sync(env, close, initial, null, read);
  await api.sync(env, close + 950, initial, null, read);
  assert.equal(count, 1);
  const v = await (
    await send("/api/regime-snapshot", null, {}, close + 1000)
  ).json();
  assert.match(v.summary, /VENDOR DISCREPANCY — MANUAL VERIFICATION REQUIRED/);
  assert.equal(v.share_in_force_pct, 0);
  assert.equal(v.alerts_paused, true);
  assert.equal(v.hold.day, day);
  assert.equal(
    (await send("/api/vendor-review", { day, reason: "check" })).status,
    403,
  );
  await api.confirmPrices(x, {}, true, async (d, s) =>
    api.compareLights(s, s, "independent"),
  );
  await assert.rejects(
    api.saveReading(env.DB, close, x, initial, initial),
    /Both dated vendor prints required/,
  );
  await assert.rejects(
    api.saveReading(
      env.DB,
      close + 1001,
      x,
      initial,
      initial,
      "Reviewed both sources",
    ),
    /Both dated vendor prints required/,
  );
  assert.equal(db.prepare("SELECT COUNT(*) n FROM book45").get().n, 2);
  assert.equal((await api.verifyLedger(env.DB)).verified, true);
});
test("A6 read-only verifier, linked corrections, protected hashes and deliberate corruption in disposable database", async () => {
  const { db, env, send } = setup();
  const before = () => db.prepare("SELECT total_changes() n").get().n;
  await api.seedClose(env.DB, stamp);
  const n = before();
  const check = async () => await (await send("/api/ledger/verify")).json();
  const v = await check();
  assert.equal(before(), n);
  assert.equal(v.core.rows_verified, 2);
  assert.equal(v.rows_verified, 4);
  assert.equal(v.verified, true);
  assert.equal(v.role_grants, false);
  for (const sql of [
    "UPDATE seals46 SET primary_vendor='edited'",
    "DELETE FROM seals46",
    "INSERT OR REPLACE INTO seals46 SELECT * FROM seals46",
    "INSERT OR REPLACE INTO book45 SELECT * FROM book45 WHERE row_id=1",
  ]) {
    try {
      db.exec(sql);
    } catch {}
    assert.deepEqual(await check(), v);
  }
  await api.appendCorrection(
    env.DB,
    snap(initial.day, { spy: 760 }),
    stamp + 200,
    "verified revision",
    1,
  );
  await api.settleLedger(env, stamp + 200, initial.day);
  const after = await check();
  assert(
    after.verified &&
      after.head_sha256 !== v.head_sha256 &&
      after.rows_verified === 6 &&
      after.core.rows_verified === 4,
  );
  db.exec("DROP TRIGGER no_updates45");
  assert.equal((await check()).verified, false);
  db.exec("UPDATE book45 SET score_secondary=score_secondary+1 WHERE row_id=2");
  assert.equal((await check()).first_invalid_id, 2);
  assert.equal((await send("/api/ledger/verify")).status, 409);
});

test("T11 uses strict gaps, gates the tailwind, and never changes score or projected shares", () => {
  const s = { ...initial.inputs, t11Start: null, vixMA: 17, moveMA: 90 };
  for (const [vix, move, expected] of [
    [22, 89, "QUIET"],
    [22, 106, "QUIET"],
    [22.01, 90, "QUIET"],
    [23, 105, "QUIET"],
    [23, 105.01, "DANGER"],
    [22.01, 89.99, "ACTIVE (63d)"],
    [19, null, "MOVE MISSING"],
    [null, 90, "VIX MISSING"],
  ]) {
    for (const t65 of [80, 80.001]) {
      const r = api.model({ ...s, vix, move, t65 });
      assert.equal(
        r.move_status,
        expected === "ACTIVE (63d)" && t65 > 80
          ? "ACTIVE (63d) · NEUTRALIZED BY T65"
          : expected,
      );
      assert.equal(r.t11_tailwind, expected === "ACTIVE (63d)" && t65 === 80);
      assert.equal(r.score, api.model({ ...initial.inputs, t65 }).score);
      assert.equal(r.projected_share_pct, 50);
    }
  }
});
test("T11 trigger holds for exactly 63 NYSE sessions, even across gaps and holidays", () => {
  const id = sessions.findIndex(([d]) => d === "2026-12-31");
  const s = {
    ...initial.inputs,
    t11Start: null,
    day: sessions[id][0],
    vix: 25,
    move: 70,
  };
  const start = api.t11(s);
  assert.equal(start.t11_start, s.day);
  for (let i = 1; i <= 63; i++) {
    const row = {
      ...initial.inputs,
      day: sessions[id + i][0],
      t11Start: start.t11_start,
    };
    const held = api.t11(row);
    assert.equal(held.move_status, i === 63 ? "QUIET" : "ACTIVE (63d)");
    assert.equal(held.t11_days_left, 63 - i);
    if (i === 15) {
      assert.equal(
        api.t11({ ...row, vix: 30, move: 110 }).move_status,
        "DANGER",
      );
      assert.equal(api.t11({ ...row, move: null }).move_status, "MOVE MISSING");
      assert.equal(api.t11({ ...row, vix: 25, move: 80 }).t11_days_left, 48);
    }
  }
});
test("Index-specific 756-day averages skip missing observations and never use future values", () => {
  const data = sessions.slice(0, 800).map(([d], i) => [d, { close: i + 1 }]);
  const series = new Map(data);
  series.delete(data[771][0]);
  series.delete(data[745][0]);
  const today = data[785][0],
    r = api.radarHistory(series, today);
  assert.equal(r.observations, 756);
  assert.equal(r.level, 786);
  assert.deepEqual(r.gaps, [data[745][0], data[771][0]]);
  assert.equal(r.ma, ((786 * 787) / 2 - (28 * 29) / 2 - 772 - 746) / 756);
  assert.equal(api.radarHistory(new Map(data.slice(0, 755)), today).ma, null);
  assert.equal(
    api.radarHistory(new Map(data.slice(0, 785)), today).level,
    null,
  );
});
test("T+1 calendar honors short sessions, year boundary, and January versus September pills", () => {
  const half = sessions.findIndex((r, i) => i > 0 && r[2] - r[1] === 12600);
  const day = sessions[half - 1][0];
  assert.equal(api.fillTime(day), sessions[half][2]);
  assert.match(
    api.executionText({ next_decision_date_et: day }),
    /12:45–12:55 PM ET/,
  );
  assert.equal(api.cycleLabel("2026-12-31"), "OFF (Arms Jan 1, 2027)");
  assert.equal(api.cycleLabel("2027-01-01"), "ACTIVE");
  assert.equal(api.cycleLabel("2027-07-01"), "OFF (Arms Jan 1, 2031)");
  assert.equal(api.cycle("2027-09-01").t18, 1);
});

const sectorKeys = "XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ");
const sectorDates = sessions
  .filter((r) => r[0] <= initial.day)
  .slice(-50)
  .map((r) => r[0]);
function sectorFixtures(n) {
  return Object.fromEntries(
    sectorKeys.map((sym, i) => [
      sym,
      new Map(
        sectorDates.map((day, j) => [
          day,
          { close: 100.1 + (j === 49 && i < n ? 0.01 : 0), adj: 100.1 + (j === 49 && i < n ? 0.01 : 0) },
        ]),
      ),
    ]),
  );
}
test("C06 real close replay, dates, exact ties, and all washout thresholds", async () => {
  const data = JSON.parse(
    (await import("node:fs")).readFileSync("evidence/sectors.json", "utf8"),
  );
  assert.deepEqual(sectorDates, data.dates);
  assert.deepEqual(
    spec.tier_3_tactical_radar_info_only.signals.c06.symbols,
    sectorKeys,
  );
  const series = Object.fromEntries(
    data.sectors.map((s) => [
      s.symbol,
      new Map(data.dates.map((d, i) => [d, { close: s.values[i], adj: s.values[i] }])),
    ]),
  );
  const reading = api.sectorResult(initial.day, series);
  assert.equal(reading.count, 3);
  assert.equal(reading.state, "NORMAL");
  assert.deepEqual(
    reading.sectors.filter((r) => r.above).map((r) => r.symbol),
    ["XLI", "XLU", "XLY"],
  );
  for (const [i, r] of reading.sectors.entries()) {
    assert(Math.abs(r.sma50 - data.sectors[i].sma50) < 1e-10);
    assert.equal(r.above, data.sectors[i].above);
  }
  for (const n of [0, 1, 2, 3, 9]) {
    const f = sectorFixtures(n);
    f.XLB.set("2026-12-28", { close: 0.1 });
    const r = api.sectorResult(initial.day, f);
    assert.equal(r.count, n);
    assert.equal(r.state, n < 2 ? "WASHOUT" : "NORMAL");
    assert.equal(r.points, 0);
  }
  assert.equal(api.sectorDay(ts("2026-12-24T18:14Z")), "2026-12-23");
  assert.equal(api.sectorDay(ts("2026-12-24T18:15Z")), "2026-12-24");
  assert.equal(api.sectorDay(ts("2026-12-28T20:59Z")), "2026-12-24");
  assert.equal(api.sectorDay(ts("2026-12-28T21:15Z")), "2026-12-28");
});
test("C06 never treats a missing sector, incomplete history or data error as washout", async () => {
  const series = sectorFixtures(1);
  series.XLB.delete(sectorDates.at(-1));
  series.XLU.delete(sectorDates[0]);
  series.XLF.set(sectorDates[12], { close: NaN });
  const r = await api.fetchSectors(
    {
      getEquityHistory: async (sym) => {
        if (sym === "XLE") throw Error("unavailable");
        return series[sym];
      },
    },
    initial.day,
  );
  assert.deepEqual(r.missing, ["XLB", "XLE", "XLF", "XLU"]);
  assert.equal(r.state, "UNAVAILABLE");
  assert.equal(r.count, null);
  assert.equal(r.points, 0);
});
test("C06 endpoint caches nine reads separately and cannot affect either allocation, scores, alerts or ledger", async (t) => {
  // Keep both cache reads and all snapshot comparisons outside a session transition.
  t.mock.timers.enable({apis:["Date"], now:Date.parse("2026-12-26T17:00:00Z")});
  const { send, db } = setup();
  const snapshots = async () =>
    Promise.all(
      [
        "regime-snapshot?mode=base_me",
        "regime-snapshot?mode=extra_patient_me",
        "alerts",
        "ledger.csv",
        "ledger/verify",
      ].map(async (path) => await (await send("/api/" + path)).text()),
    );
  await send("/api/regime-snapshot"); // Initialize the disposable ledger before taking the comparison.
  const original = await snapshots();
  const saved = globalThis.fetch;
  let calls = 0;
  try {
    for (const n of [0, 1, 2, 9]) {
      const fixtures = sectorFixtures(n);
      db.exec("DELETE FROM breadth_cache");
      globalThis.fetch = async (url) => {
        const symbol = new URL(url).pathname.split("/").pop();
        calls++;
        const bars = fixtures[symbol];
        return Response.json({
          chart: {
            result: [
              {
                meta: { symbol },
                timestamp: sectorDates.map((d) => ts(d + "T15:00Z")),
                indicators: {
                  quote: [{ close: [...bars.values()].map((v) => v.close) }],
                  adjclose: [{adjclose: [...bars.values()].map(v=>v.adj)}],
                },
              },
            ],
          },
        });
      };
      const one = await (await send("/api/sector-breadth")).json();
      const two = await (await send("/api/sector-breadth")).json();
      assert.equal(one.count, n);
      assert.deepEqual(one, two);
      assert.equal(one.state, n <= 1 ? "WASHOUT" : "NORMAL");
      assert.deepEqual(await snapshots(), original);
    }
    assert.equal(calls, 36);
  } finally {
    globalThis.fetch = saved;
  }
});

test("T11 live path matches independent as-of averages for each of 63 NYSE closes", async () => {
  const { readFileSync } = await import("node:fs");
  const raw = JSON.parse(readFileSync("seed/t11-history.json", "utf8"));
  const trace = JSON.parse(readFileSync("evidence/t11-trace.json", "utf8"));
  const rows = (x) =>
    new Map(
      Object.entries(x)
        .reverse()
        .map(([day, close]) => [day, { close }]),
    );
  const v = rows(raw.VIX),
    m = rows(raw.MOVE);
  assert.equal(trace.length, 63);
  let prior = null;
  for (const x of trace) {
    const cold = api.replayRadar(x.day, v, m);
    const warm = api.replayRadar(x.day, v, m, prior);
    assert.deepEqual(warm.window, cold.window);
    assert.equal(cold.vix.level, x.vix);
    assert.equal(cold.move.level, x.move);
    assert(Math.abs(cold.vix.ma - x.vixMA) < 1e-10);
    assert(Math.abs(cold.move.ma - x.moveMA) < 1e-10);
    assert.equal(cold.scan.through, x.day);
    const detected = cold.scan.triggers.find((t) => t.day === x.day);
    assert.equal(
      detected?.signal ?? null,
      x.signal === "ACTIVE"
        ? "ACTIVE (63d)"
        : x.signal === "DANGER"
          ? "DANGER"
          : null,
    );
    prior = { ...cold.window, day: x.day };
  }
  const old = api.replayRadar("2026-12-24", v, m, {
    day: "2026-12-23",
    t11Start: "2026-12-16",
  });
  assert.equal(old.window.t11Start, "2026-12-10");
  assert.deepEqual(prior, {
    day: "2026-12-24",
    t11Start: "2026-12-10",
    t11LastTrigger: "2026-12-16",
    t11SessionsElapsed: 10,
    t11SessionsRemaining: 53,
  });
  const { send } = setup();
  for (const mode of ["base_me", "extra_patient_me"]) {
    const s = await (await send("/api/regime-snapshot?mode=" + mode)).json();
    for (const [k, val] of Object.entries(prior)) {
      assert.equal(s[k], val);
      assert.equal(s.inputs[k], val);
      if (k !== "day") assert.equal(s.result[k], val);
    }
    assert.deepEqual(
      s.diagnostics.radar.scan.triggers.map((x) => x.day),
      ["2026-12-10", "2026-12-11", "2026-12-16"],
    );
    assert.equal(s.result.move_status, "ACTIVE (63d)");
    assert.equal(s.result.t11_tailwind, true);
    assert.equal(s.score_secondary, 59);
  }
});
test("T11 suppresses overlaps past the left edge, clears DANGER, skips gaps and restarts only after expiry", () => {
  const ds = sessions.slice(0, 960).map(([day]) => day);
  const v = new Map(ds.map((d) => [d, { close: 15 }]));
  const m = new Map(ds.map((d) => [d, { close: 90 }]));
  const signal = (i, level = 70) => {
    v.set(ds[i], { close: 30 });
    m.set(ds[i], { close: level });
  };
  signal(800);
  signal(801);
  signal(824, 120);
  signal(850);
  m.delete(ds[850]);
  signal(862);
  const sample = (i, prior = null) => {
    const r = api.replayRadar(ds[i], v, m, prior);
    const data = {
      day: ds[i],
      vix: r.vix.level,
      vixMA: r.vix.ma,
      move: r.move.level,
      moveMA: r.move.ma,
      t65: 80,
      ...r.window,
    };
    return { ...data, ...api.t11(data) };
  };
  assert.equal(sample(799).move_status, "QUIET");
  assert.equal(sample(800).t11SessionsRemaining, 63);
  assert.equal(sample(801).t11Start, ds[800]);
  assert.equal(sample(824).move_status, "DANGER");
  assert.equal(sample(825).move_status, "ACTIVE (63d)");
  assert.equal(sample(825).t11SessionsElapsed, 25);
  assert.equal(sample(850).move_status, "MOVE MISSING");
  assert.equal(sample(851).t11LastTrigger, ds[801]);
  assert.equal(sample(862).t11SessionsRemaining, 1);
  assert.equal(sample(862).t11LastTrigger, ds[862]);
  const expired = sample(863, sample(862));
  assert.equal(expired.move_status, "QUIET");
  assert.equal(expired.t11SessionsRemaining, 0);
  assert.equal(sample(864, expired).t11Start, null);
  assert.equal(sample(864).t11LastTrigger, null);
  signal(863);
  assert.equal(sample(863, sample(862)).t11Start, ds[863]);
  assert.equal(sample(863).t11SessionsRemaining, 63);
});
test("T11 rate override is independent of the split-Core gate and simulation agrees for held and fresh signals", () => {
  for (const [spy, hyg] of [
    [101, 1],
    [101, -1],
    [99, -1],
  ]) {
    const s = { ...initial.inputs, spy, sma: 100, hyg, lqd: 0, t65: 80.00001 };
    const r = api.model(s);
    const quiet = api.model({ ...s, t11Start: null });
    assert.equal(r.move_status, "ACTIVE (63d) · NEUTRALIZED BY T65");
    assert.equal(r.t11_tailwind, false);
    assert.equal(r.t65_gate, r.lights === 1);
    assert.equal(r.score, quiet.score);
    assert.equal(r.projected_share_pct, quiet.projected_share_pct);
    assert.equal(api.model({ ...s, t65: 80 }).t11_tailwind, true);
    assert.equal(api.model({ ...s, vix: 30, move: 120 }).move_status, "DANGER");
    assert.equal(
      api.simulation(s, initial.inputs).result.move_status,
      r.move_status,
    );
    assert.equal(
      api.simulation({ ...s, vix: 30 }, initial.inputs).result.move_status,
      r.move_status,
    );
  }
});
