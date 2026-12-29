import { test } from "node:test";
import assert from "node:assert/strict";
import { api, initial, ts, sessions, setup } from "./helpers.mjs";

const at = ts("2026-12-26T19:00:00Z"),
  day = "2026-12-31",
  close = ts(day + "T21:15:00Z"),
  first = close + 5400,
  second = first + 9000;
const symbols = "SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ");
const stamp = (t) => new Date(t * 1000).toISOString();
const fixture = (slot = 1) => ({
  day,
  slot,
  checked_at: stamp(slot === 1 ? first : second),
  state: "verified",
  checks: symbols.map((symbol) => ({
    symbol,
    day,
    yahooDate: day,
    tiingoDate: day,
    yahooSource: "Yahoo Finance",
    tiingoSource: "Tiingo EOD",
    status: 200,
    pending: [],
    divergent: false,
    bps: 0,
  })),
  pending: [],
  divergent: [],
  missing: [],
  max_core_bps: 0,
});
function prints(source, time, patch = {}) {
  const end = sessions.findIndex((x) => x[0] === day);
  return Object.fromEntries(
    symbols.slice(0, 3).map((symbol) => {
      const rows = new Map(
        sessions.slice(end - 324, end + 1).map(([date]) => {
          const price = date === day ? (patch[symbol] ?? 100) : 100;
          return [
            date,
            { close: price, adj: price, bar_at: date + "T00:00:00.000Z" },
          ];
        }),
      );
      rows.source = source;
      return [symbol, api.observedPrint(symbol, rows, day, stamp(time))];
    }),
  );
}
function observation(patch = {}) {
  const s = structuredClone(initial),
    d = s.diagnostics;
  s.day = day;
  s.as_of = stamp(close);
  d.tnx_at = stamp(close - 960);
  for (const k in d.price_dates) d.price_dates[k] = day;
  const p = (d.yahoo_prints = prints("Yahoo Finance", close, patch));
  d.cross_check = { status: "verified", source: "Nasdaq + iShares" };
  Object.assign(s.inputs, {
    day,
    spy: p.SPY.close,
    sma: p.SPY.sma,
    epPct: p.SPY.epPct,
    epPassCount: p.SPY.epPassCount,
    t11Start: null,
    t11LastTrigger: null,
    t11SessionsRemaining: 0,
    t11SessionsElapsed: 0,
  });
  for (const k of ["HYG", "LQD"]) {
    s.inputs[k.toLowerCase()] = p[k].return_pct;
    Object.assign(d.credit[k], {
      start_adj: p[k].start_adj,
      end_adj: p[k].end_adj,
      adjusted_pct: p[k].return_pct,
    });
  }
  return s;
}
async function staged(start = {}) {
  const ctx = setup(),
    { db, env } = ctx;
  await api.seedClose(env.DB, at);
  env.TIINGO_API_KEY = "fixture";
  const load = async (t) =>
    api.sync(
      env,
      t,
      initial,
      db.prepare("SELECT * FROM sync45").get(),
      async () => observation(start),
    );
  const cache = (slot, patch = {}) => {
    const time = slot === 1 ? first : second;
    const q = {
      ...fixture(slot),
      yahooPrints: prints("Yahoo Finance", time, start), tiingoPrints: prints("Tiingo EOD", time, patch),
    };
    db.prepare("INSERT INTO eod_checks VALUES(?,?,?,?)").run(
      day,
      slot,
      time,
      JSON.stringify(q),
    );
    return q;
  };
  await load(close);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM staged465").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM book45").get().n, 2);
  return { ...ctx, load, cache };
}
globalThis.fetch=async()=>{throw Error('offline')};

// Copy beside the app's tests/helpers.mjs. Run node build.mjs, then
// node tests/allocation-gate.mjs. All dates are simulated. No outbound API calls.
// Independent-multiread fixture from the R73 audit, extended with assertions.
// Each first read starts with a fresh DB and no intervening recovery job.
const before = "2027-01-29T20:59Z"; // 15:59 ET
const boundary = "2027-01-29T21:00Z"; // 16:00 ET
const monday = "2027-02-01T20:35Z";
const modes = ["base_me", "extra_patient_me"];
const previous = { base_me: ["2026-11-30", 0], extra_patient_me: ["2026-11-30", 50] };

function decisions(snapshot) {
  return Object.fromEntries(modes.map(mode => {
    const row = snapshot.decisions?.[mode];
    return [mode, [row?.decision_date_et, row?.share_in_force_pct]];
  }));
}

for (const [target, proven, firstRead, timestamp] of [
  [50, false, "regime-snapshot", before],
  [100, false, "regime-snapshot", before],
  ...["regime-snapshot","operations","decision-history","alerts","widget"]
    .map(endpoint => [50, false, endpoint, boundary]),
  [100, false, "regime-snapshot", boundary],
  [100, false, "widget", monday],
  [50, true, "regime-snapshot", boundary],
  [100, true, "regime-snapshot", boundary],
  [100, true, "widget", monday],
]) {
  const label = [timestamp, firstRead, proven ? "verified" : "withheld", target + "%"].join(" | ");
  test(label, async testContext => {
    const patch = target === 100 ? { HYG: 101 } : {};
    const {db, env, send, load, cache, pending, ctx} = await staged(patch);
    testContext.after(async () => {
      await Promise.allSettled(pending);
      db.close();
    });
    cache(1, patch);
    await load(first);
    const run = async (time, job) => {
      const result = await api.runScheduled(env, time, ctx, () => time, job);
      assert.equal(result.receipt.status, "verified", job);
      await Promise.allSettled(pending);
    };
    await run(first, "eod_verification");
    if (proven) {
      cache(2, patch);
      await run(second, "correction_verification");
    }
    const t = ts(timestamp);
    const read = async (endpoint, time = t) => {
      const response = await send("/api/" + endpoint, null, {}, time);
      assert.equal(response.status, 200, endpoint);
      return endpoint === "ledger.csv" ? response.text() : response.json();
    };
    const firstResult = await read(firstRead);
    const w = await read("widget");
    const r = await read("regime-snapshot");
    const h = await read("decision-history");
    const alerts = await read("alerts");
    const csv = await read("ledger.csv");
    const repeat = await read("regime-snapshot");
    const later = await read("regime-snapshot", t + 86400);
    const seal = await api.verifyLedger(env.DB);
    const history = [...new Set(h.ledger.records.filter(row => row.reading_date_et === day)
      .map(row => row.month_end_verification))];
    const expected = proven ? {base_me: [day, target], extra_patient_me: [day, target]} : previous;
    const actual = {
      history, csvWithheld: csv.includes(",Withheld,"), ledgerVerified: seal.verified,
      widget: w.share_in_force_pct, alertMatches: !!w.summary && alerts.decision_status === w.summary,
      current: decisions(r), sameDay: decisions(repeat), nextDay: decisions(later)
    };
    const wanted = {
      history: [proven ? "Final verification complete" : "Withheld"],
      csvWithheld: !proven, ledgerVerified: true, widget: expected.base_me[1],
      alertMatches: true, current: expected, sameDay: expected, nextDay: expected
    };
    if (firstRead === "regime-snapshot") {
      actual.firstSnapshot = decisions(firstResult);
      wanted.firstSnapshot = expected;
    }
    if (firstRead === "widget") {
      actual.firstWidget = firstResult.share_in_force_pct;
      wanted.firstWidget = expected.base_me[1];
    }
    console.log(JSON.stringify({label, actual}));
    assert.deepStrictEqual(actual, wanted);
  });
}
