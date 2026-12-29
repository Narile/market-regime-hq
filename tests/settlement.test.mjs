import { test } from "node:test";
import assert from "node:assert/strict";
import { datedReading, api, setup, initial, ts, sessions } from "./helpers.mjs";
const day = "2026-12-31",
  close = ts("2026-12-31T21:15Z"),
  first = ts("2026-12-31T22:45Z"),
  second = ts("2027-01-01T01:15Z");
const symbols = "SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ");
// Use two independently dated, full provider histories. The settlement
// adapter receives the already accepted first-slot decision below.
function prints(source, time) {
  const end=sessions.findIndex(([d])=>d===day);
  return Object.fromEntries(symbols.slice(0,3).map(symbol=>{
    const rows=new Map(sessions.slice(end-324,end+1).map(([d])=>{
      const price=d===day ? {SPY:102,HYG:101.2,LQD:100}[symbol] : 100;
      return [d,{close:price,adj:price,bar_at:d+"T00:00:00.000Z"}];
    }));
    rows.source=source;
    return [symbol,api.observedPrint(symbol,rows,day,new Date(1000*time).toISOString())];
  }));
}
const fixture = (slot, extra = {}) => ({
  day,
  slot,
  state: "verified",
  yahooPrints: prints("Yahoo Finance",slot===1?first:second),
  tiingoPrints: prints("Tiingo EOD",slot===1?first:second),
  checked_at: new Date(1000 * (slot === 1 ? first : second)).toISOString(),
  checks: symbols.map((symbol, i) => ({
    symbol,
    day,
    yahooDate: day,
    tiingoDate: day,
    yahooSource: "Yahoo Finance",
    tiingoSource: "Tiingo EOD",
    bps: extra.divergent?.includes(symbol) ? 28 : i === 0 ? 0.513 : 0,
    status: 200,
    pending: extra.pending?.includes(symbol) ? [day] : [],
    divergent: extra.divergent?.includes(symbol) ?? false,
  })),
  max_core_bps: 0.513,
  missing: [],
  pending: [],
  divergent: [],
  ...extra,
});
async function staged() {
  const ctx = setup(),
    { env, db, send } = ctx;
  await api.seedClose(env.DB, ts("2026-12-26T18:00Z"));
  const prints0=prints("Yahoo Finance",close);
  const {SPY,HYG,LQD}=prints0;
  const s = datedReading(day, { spy:SPY.close,sma:SPY.sma,epPct:SPY.epPct,
    hyg:HYG.return_pct,lqd:LQD.return_pct });
  for (const k of ["HYG","LQD"]) Object.assign(s.diagnostics.credit[k],{
    start_adj:prints0[k].start_adj,end_adj:prints0[k].end_adj
  });
  s.diagnostics.yahoo_prints=prints0;
  s.diagnostics.near_tie_quotes=api.nearTieEvidence(s,fixture(1));
  s.diagnostics.tnx_prior = 4.12;
  await api.saveReading(env.DB, first, s, initial, initial);
  env.TIINGO_API_KEY = "offline-test";
  const run = ctx.runSettlement;
  const check = async () => api.verifyLedger(env.DB);
  const cache = (q) =>
    db
      .prepare("INSERT INTO eod_checks VALUES(?,?,?,?)")
      .run(q.day, q.slot, ts(q.checked_at), JSON.stringify(q));
  return { ...ctx, run, cache, check };
}
test("Day Zero locks Core at 16:15 but settles once at 17:45 ET, then appends fresh 20:15 ET proof once without duplicating the decision", async () => {
  const { run, check, cache, env, send } = await staged();
  const before = await check();
  assert.equal(before.latest.reading_date_et, initial.day);
  assert.equal(before.genesis.entryType, "GENESIS_HANDOFF");
  assert.equal(
    before.genesis.allocation,
    "0% Equity / 100% FDRXX (Fidelity Government Cash Reserves)",
  );
  assert.equal(before.genesis.effectiveFrom, "2026-12-01");
  assert.equal(before.genesis.source, "manual_genesis_handoff");
  assert.equal(before.genesis.previous_sha256, "0".repeat(64));
  const d = await api.decisionsAt(env.DB, close);
  assert.equal(d.base_me.share_in_force_pct, 0);
  assert.equal(d.base_me.pending, undefined);
  assert.equal((await api.latest(env.DB)).daily.results.base_me.projected_share_pct,100);
  cache(fixture(1));
  assert.equal((await run(first - 1)).audit.day, initial.day);
  const r = await run(first);
  assert.equal(r.settlement, "EOD_CLOSE");
  assert.equal(r.audit.day, day);
  const v = await check();
  assert(v.verified && v.rows === before.rows + 2);
  assert.equal(v.latest.write_timestamp_utc, "2026-12-31T22:45:00.000Z");
  assert.equal(v.latest.write_timestamp_et, "2026-12-31 17:45:00.000 ET");
  assert.equal(v.latest.version, "4.6.5");
  assert.equal(v.latest.vendors, "yahoo+tiingo");
  assert.equal(v.latest.indexVendor, "yahoo");
  assert.equal(v.latest.secondary_crosscheck_status, "verified");
  assert.equal(v.latest.crossCheckStatus, "verified");
  assert.equal(v.latest.maxCrossCheckBps, 0.513);
  assert.equal(v.latest.exDivSyncStatus, "in-sync");
  assert.equal(v.latest.fredStatus, "disabled");
  assert.equal((await run(first + 120)).settlement, "current");
  cache(fixture(2));
  assert.equal((await run(second - 1)).settlement, "waiting");
  assert.equal((await run(second)).settlement, "EOD_CORRECTION");
  const refreshed=await check();
  assert(refreshed.verified);
  assert.equal(refreshed.rows,v.rows+2);
  assert.equal(refreshed.latest.coreSha256,v.latest.coreSha256);
  assert.equal(JSON.parse(refreshed.latest.near_tie_quotes).decision_review.status,"verified");
  assert.equal((await run(second+30)).settlement,"current");
  assert.deepEqual(await check(),refreshed);
  const csv = await (await send("/api/ledger.csv", null, {}, second)).text();
  const tail = await (
    await send("/api/ledger.csv?latest=1", null, {}, second)
  ).text();
  const lines = csv.split("\r\n");
  assert.equal(tail, [lines[0], lines.findLast(line=>line.includes(",base_me,")), ""].join("\r\n"));
  assert.deepEqual(await api.decisionsAt(env.DB, second), d);
});
test("Correction appends only changed evidence for both modes and never overwrites an earlier seal", async () => {
  const { run, check, cache, db, env } = await staged();
  cache(fixture(1, { pending: ["LQD"], state: "warning" }));
  await run(first);
  const a = await check();
  assert.equal(a.latest.exDivSyncStatus, "pending");
  assert.equal(a.latest.crossCheckStatus, "divergence");
  const decisions = await api.decisionsAt(env.DB, first);
  cache(fixture(2));
  await Promise.all([run(second), run(second)]);
  const b = await check();
  assert.equal(b.rows, a.rows + 2);
  assert.equal(b.latest.entryType, "EOD_CORRECTION");
  assert.equal(b.latest.correction_of_row_id, a.latest.row_id);
  assert.equal(b.latest.write_timestamp_et, "2026-12-31 20:15:00.000 ET");
  assert.equal(b.latest.crossCheckStatus, "verified");
  assert.equal(b.latest.coreSha256, a.latest.coreSha256);
  assert.equal(
    db
      .prepare("SELECT row_sha256 FROM audit465 WHERE audit_id=?")
      .get(a.latest.row_id).row_sha256,
    a.head_sha256,
  );
  assert(b.verified);
  assert.deepEqual(await api.decisionsAt(env.DB, second), decisions);
  assert.equal((await run(second + 600)).settlement, "current");
});
test("Missing ETF, sector divergence, prior-day cache and missing credentials cannot certify two feeds", async () => {
  for (const q of [
    fixture(1, { state: "single", missing: ["XLK"] }),
    fixture(1, { state: "warning", divergent: ["XLY"] }),
    { ...fixture(1), day: "2026-12-30" },
    null,
  ]) {
    const { env, check } = await staged();
    if (!q) delete env.TIINGO_API_KEY;
    await api.settleLedger(env, first, day, q);
    const v = await check();
    assert(v.verified);
    assert.equal(
      v.latest.crossCheckStatus,
      q?.state === "warning" ? "divergence" : "1-feed-degraded",
    );
    assert.equal(
      v.latest.vendors,
      q?.state === "warning" ? "yahoo+tiingo" : "yahoo",
    );
    assert.equal(
      v.latest.secondary_crosscheck_status,
      v.latest.crossCheckStatus,
    );
  }
});
test("Optional prior-session DGS10 uses the same Yahoo date, hides credentials and cannot change Core", async (t) => {
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  const key = crypto.randomUUID();
  for (const value of ["4.10", ".", "error", "wrong-day"]) {
    const { env, run, check, cache, send } = await staged();
    const before = await api.decisionsAt(env.DB, first);
    env.FRED_API_KEY = key;
    let url;
    globalThis.fetch = async (u, opts) => {
      assert.equal(opts.redirect, "error");
      url = new URL(u);
      if (value === "error") throw Error("offline " + key);
      return Response.json({
        observations: [
          {
            date: value === "wrong-day" ? day : "2026-12-30",
            value: value === "wrong-day" ? "4.10" : value,
          },
        ],
      });
    };
    cache(fixture(1));
    await run(first);
    assert.equal(url.hostname, "api.stlouisfed.org");
    for (const [name, expected] of Object.entries({
      api_key: key,
      series_id: "DGS10",
      observation_start: "2026-12-30",
      observation_end: "2026-12-30",
    }))
      assert.equal(url.searchParams.get(name), expected);
    const report = await check();
    assert(report.verified);
    assert.equal(
      report.latest.fredStatus,
      value === "4.10" ? "compared" : "unavailable",
    );
    if (value === "4.10") assert.equal(report.latest.fredDeltaBps, 2);
    assert.equal(report.latest.tnx_yield, initial.inputs.y10);
    assert.deepEqual(await api.decisionsAt(env.DB, first), before);
    assert(!JSON.stringify(report).includes(key));
    assert(
      !(await (await send("/api/ledger.csv", null, {}, first)).text()).includes(
        key,
      ),
    );
  }
});
test("Root and rows reject updates, deletion, replacement and skipped links. Verification detects dropped guards and tampering", async () => {
  const { run, cache, db, check } = await staged();
  cache(fixture(1));
  await run(first);
  for (const sql of [
    "DELETE FROM audit465",
    "UPDATE audit465 SET payload='{}'",
    "INSERT OR REPLACE INTO audit465 SELECT * FROM audit465 WHERE audit_id=0",
    "INSERT INTO audit465 VALUES(42,2,2,'{}',hex(zeroblob(32)),hex(zeroblob(32)))",
  ])
    assert.throws(() => db.exec(sql));
  assert((await check()).verified);
  db.exec("DROP TRIGGER immutable_update465");
  assert.equal((await check()).verified, false);
  db.exec(
    "UPDATE audit465 SET payload=json_set(payload,'$.vendors','fake') WHERE audit_id=2",
  );
  const failure = await check();
  assert.equal(failure.chain_valid, false);
  assert.equal(failure.first_invalid_id, 2);
});
test("Settlement windows use New York local time through summer, early close, holidays and year crossover", () => {
  for (const [d, utc] of [
    ["2027-06-04", "2027-06-04T21:45Z"],
    ["2026-12-24", "2026-12-24T22:45Z"],
    [day, "2026-12-31T22:45Z"],
  ]) {
    const n = ts(utc);
    assert.deepEqual(
      [-1, 0, 8999, 9000].map((i) => api.ledgerSlot(d, n + i)),
      [0, 1, 1, 2],
    );
  }
  assert.equal(api.ledgerSlot("2026-12-25", first), 0);
});
test("Published templates include continuity, data description, methodology and complete validation figures", async () => {
  const { env, req, ctx } = setup();
  const handler = (await import("../dist/server/index.js")).default;
  await api.seedClose(env.DB, ts("2026-12-26T18:00Z"));
  const html = async (url) => (await handler.fetch(req(url), env, ctx)).text();
  const report = await html("/files/");
  for (const label of [
    "Yahoo Finance and Tiingo EOD (CRSP adjusted closes)",
    "GENESIS_HANDOFF",
    "2026-11-30",
    "SHA-256 verified",
    "/files/methodology/",
    "18:00:00.000Z",
    "13:00:00.000 ET",
  ])
    assert(report.includes(label), label);
  assert(!report.includes("This edition uses the free Yahoo feed"));
  const sheet = (await html("/files/methodology/")).replace(/\s+/g, " ");
  for (const label of [
    "research review",
    "T-Bills",
    "leverage",
    "removing the 50% neutral step",
    "short-term mean reversion",
    "four-signal ensembles",
    "Standalone market-regime research tool",
    "60/40 SPY/IEF benchmark",
    "9.37%",
    "0.77",
    "−21.02%",
    "−1.91%",
    "1.2%–2.4%",
    "Historical results do not guarantee future performance.",
    "0.42",
    "756",
    "80%",
    "0% weight",
    "NYSE Arca",
  ])
    assert(sheet.includes(label), label);
  assert(!sheet.includes("<script"));
  // The live verifier embeds the unchanged engine for exact wire validation.
  assert.doesNotMatch(report.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"") + sheet, /FDRXX|screen-reading exercise/);
  assert.doesNotMatch(
    sheet,
    /\b(?:T11|T65|R65|T74|C06|C17|C22|C23|F7|P2-04)\b/,
  );
  assert.equal((await handler.fetch(req("/review/"), env, ctx)).status, 404);
  assert(!/FRED_API_KEY|TIINGO_API_KEY/.test(await html("/")));
});
