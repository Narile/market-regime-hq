import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { api, setup, sessions, ts, initial, datedReading } from "./helpers.mjs";
import { monthEndWindow, json } from "../scripts/release-policy.mjs";
const clock = ts("2026-12-26T18:00Z");
const first = ts("2026-12-31T21:15Z");
const firstOrder = ts("2027-01-04T21:00Z");
async function setupDay(day = "2026-12-31", patch = {}) {
  const { env } = setup();
  await api.seedClose(env.DB, clock);
  const snap = datedReading(day, patch);
  const now = ts(snap.as_of);
  await api.saveReading(env.DB, now, snap, initial, initial);
  return env;
}
async function snapshot(env, time) {
  const b = api.expose(await api.readBundle(env, time, false), "base_me", time);
  return api.displayBundle(api.assessReading(b, time));
}
test("Independent worksheet matches both modes on 233 month-ends with 166 no-change and 66 shifts", () => {
  const sheet = readFileSync("app/month-end-check.html", "utf8");
  const manual = Function(
    sheet.slice(
      sheet.indexOf("function manualTarget"),
      sheet.indexOf("const form="),
    ) + ";return manualTarget",
  )();
  assert(!manual(50, 50, -0.21, -0.5).credit);
  assert.equal(manual(0, 50, 0, 0), null);
  assert.equal(manual(1, 1, 0.42, 1).share, 50);
  const h = json("seed/history_daily_v465.json"),
    rows = json("evidence/parity482.json").rows;
  assert.equal(h.days.length, 4897);
  let changes = 0,
    unchanged = 0;
  for (const [j, row] of rows.entries()) {
    const i = h.days.indexOf(row.day);
    assert(i >= 0);
    const ret = (k) => 100 * (h[k][i + 63] / h[k][i] - 1);
    const t = manual(h.spy[i], h.sma[i], ret("hyg_adj"), ret("lqd_adj"));
    assert.deepEqual(
      [t.share, 50 * (Number(t.credit) + Number(h.passes[i] >= 26))],
      row.before,
      row.day,
    );
    if (j > 0) rows[j - 1].before[0] === t.share ? unchanged++ : changes++;
  }
  assert.deepEqual([rows.length, unchanged, changes], [233, 166, 66]);
});
test("No premature shift, post-close effective share and unchanged month-end have distinct states", async () => {
  const env = await setupDay();
  for (const time of [first, firstOrder - 900, firstOrder, firstOrder + 899]) {
    const b = await snapshot(env, time),
      status = api.decisionLine(b, time);
    assert.equal(status.review, "2027-01-29");
    assert.match(
      status.message,
      time < firstOrder
        ? /Shift for Jan 4, 2027, 3:45–3:55 PM ET.*from 0% to 50%/
        : /New target in force.*50%/,
    );
    assert.equal(b.activeEquityPct, time < firstOrder ? 0 : 50);
    assert.match(
      api.decisionLine(b, time, "", true).message,
      /Comparison \/ Sandbox View.*governs/,
    );
  }
  const same = await setupDay("2026-12-31", { spy: 700 });
  for (const t of [first, firstOrder - 60, firstOrder + 1]) {
    const line = api.decisionLine(await snapshot(same, t), t);
    assert.match(line.message, /No change.*No order.*Jan 29/);
    assert.doesNotMatch(line.message, /3:45|Pending/);
  }
});
test("Short and regular close settlement, stale server and device-clock guards", async () => {
  for (const [day, prior, close, hour] of [
    ["2026-12-24", "2026-12-23", 18, "1"],
    ["2026-12-28", "2026-12-24", 21, "4"],
    ["2026-12-31", "2026-12-30", 21, "4"],
  ]) {
    for (const gap of [0, 300, 900, 1800, 1801]) {
      const now = ts(day + "T" + close + ":00Z") + gap;
      const b = {
        serverTime: new Date(now * 1000).toISOString(),
        lastLocked: prior,
        decisions: api.startingDecisions(),
        issues: [],
      };
      const line = api.decisionLine(b, now);
      if (gap <= 1800)
        assert(
          line.message.startsWith("Waiting for the " + hour + ":15 PM ET lock"),
          line.message,
        );
      else assert.match(line.message, /lock is late/);
      assert(line.review > day);
    }
  }
  const env = await setupDay();
  for (const [t, ttl] of [
    [first, 1200],
    [firstOrder - 1200, 180],
  ]) {
    const b = await snapshot(env, t);
    assert(api.exchangeClock(b, t + 61).drift);
    assert(!api.exchangeClock(b, t + ttl).stale);
    assert(api.decisionLine(b, t + ttl + 1).held);
  }
});
test("A skipped December remains in history and does not block a January lock", async () => {
  const { env, db } = setup();
  await api.seedClose(env.DB, clock);
  const time = ts("2027-01-04T16:00Z");
  assert.match(
    api.decisionLine(await snapshot(env, time), time).message,
    /missing Dec 31.*Jan 29/,
  );
  db.prepare(
    "INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?)",
  ).run(
    "2026-12-31",
    first,
    JSON.stringify({
      primary: { trend_diff: 0.02 },
      secondary: { trend_diff: -0.02 },
    }),
  );
  const s = datedReading("2027-01-29"),
    t = ts(s.as_of);
  await api.saveReading(env.DB, t, s, initial, initial);
  const b = await snapshot(env, t);
  assert(!b.hold);
  assert.equal(b.decisions.base_me.pending.day, "2027-01-29");
  assert.equal(b.activeEquityPct, 0);
  assert.equal(
    (await snapshot(env, ts("2027-02-01T21:00Z"))).activeEquityPct,
    50,
  );
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM discrepancies46 WHERE reviewed IS NULL",
      )
      .get().n,
    1,
  );
});
test("Side-feed failures preserve the live close and month-end pending target", async () => {
  for (const [ticker, patch] of [
    ["MOVE", { move: null, moveMA: null }],
    ["VIX", { vix: null, vixMA: null }],
    ["10Y", { y10: null, t65: null }],
  ]) {
    const env = await setupDay("2026-12-31", patch);
    const b = await snapshot(env, first);
    assert.deepEqual(b.quality.faults, [ticker]);
    assert.equal(b.targetEquityPct, 50);
    assert.equal(api.decisionLine(b, first).kind, "shift");
    assert.equal(b.daily.results.base_me.score, ticker === "10Y" ? null : 59);
    const next = datedReading("2027-01-04");
    await api.saveReading(env.DB, ts(next.as_of), next, initial, initial);
    assert.equal((await snapshot(env, ts(next.as_of))).activeEquityPct, 50);
    assert((await api.verifyLedger(env.DB)).verified);
  }
});
test("Only the live alert channels are published and the active countdown agrees", async () => {
  const { send } = setup();
  const a = await (await send("/api/alerts")).json();
  assert.deepEqual(Object.keys(a.watch).sort(), [
    "Base",
    "Credit",
    "September",
    "T11",
    "T65",
  ]);
  assert.equal(a.watch.T11, "ACTIVE · 53d");
  const events = api.changes(initial.inputs, {
    ...initial.inputs,
    day: "2027-01-04",
    epPassCount: 0,
    epPct: 0,
  });
  assert(!events.some((e) => /T62|Extra-Patient/.test(e.signal)));
});
test("Advisory operations window spans NYSE T−2 midnight to T+1 through 16:15 ET", () => {
  const inWindow = (s) => !!monthEndWindow(sessions, ts(s));
  for (const t of [
    "2026-12-29T05:00Z",
    "2027-01-01T19:00Z",
    "2027-01-04T21:15:59Z",
    "2027-04-28T04:00Z",
    "2027-05-03T20:15Z",
  ])
    assert(inWindow(t), t);
  for (const t of [
    "2026-12-29T04:59Z",
    "2027-01-04T21:16Z",
    "2027-04-28T03:59Z",
    "2027-05-03T20:16Z",
  ])
    assert(!inWindow(t), t);
});
