import {stage} from "./settled-fixture.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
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
const snapshot = async (send, t) =>
  (await send("/api/regime-snapshot", null, {}, t)).json();
test("Reject both modes' invalid shares, extra fields, corrupt prices, signed return inconsistencies and time travel", async () => {
  const { send } = setup(),
    good = await snapshot(send, at);
  api.validateSnapshot(good, at);
  const changes = [
    (b) => (b.share_in_force_pct = 75),
    (b) => (b.projected_share_pct = 150),
    (b) => (b.cash = -50),
    (b) => (b.decisions.base_me.share_in_force_pct = NaN),
    (b) => (b.decisions.extra_patient_me.share_in_force_pct = -50),
    (b) => (b.projections.base_me = 75),
    (b) => (b.projections.extra_patient_me = 150),
    (b) => (b.result.projected_share_pct = 75),
    (b) => (b.inputs.epPassCount = 127),
    (b) => (b.inputs.epPassCount = -1),
    (b) => (b.inputs.epPassCount = 7.1),
    (b) => (b.inputs.epPassCount = 105),
    (b) => (b.inputs.hyg = Infinity),
    (b) => (b.diagnostics.credit.HYG.start_adj = 0),
    (b) => (b.diagnostics.credit.LQD.end_adj = -1),
    (b) => (b.decisions.base_me.decision_date_et = day),
    (b) => (b.serverTime = stamp(at + 86400)),
    (b) => (b.lockedAt = stamp(at + 1)),
    (b) => (b.lockedAt = stamp(ts("2026-12-23T21:15:00Z"))),
    (b) =>
      (b.decisions.extra_patient_me.pending = {
        day,
        share: 100,
        at: at - 86400,
        lockedAt: stamp(at - 1),
      }),
    (b) => (b.authority = "extra_patient_me"),
    (b) => b.result.score++,
    (b) => (b.inputs.t11Start = day),
    ...["spy", "sma", "vix", "move", "vixMA", "moveMA", "y10"].flatMap((k) =>
      [0, -1, NaN, Infinity, null, "100"].map((n) => (b) => (b.inputs[k] = n)),
    ),
  ];
  for (const mutate of changes) {
    const bad = structuredClone(good);
    mutate(bad);
    assert.throws(
      () => api.validateSnapshot(bad, at),
      (e) => e.invalidPayload === true,
      String(mutate),
    );
  }
  assert.throws(
    () => api.validateSnapshot(good, at, { ...good, lockedAt: stamp(at + 1) }),
    /rollback/,
  );
});
test("All twelve ETF timestamps and provenance are mandatory. C06 is counted again using strict above", () => {
  const q = fixture();
  api.validateComparison(q, day, first);
  for (const symbol of symbols)
    for (const key of [
      "day",
      "yahooDate",
      "tiingoDate",
      "yahooSource",
      "tiingoSource",
      "status",
    ]) {
      const bad = structuredClone(q);
      bad.checks.find((x) => x.symbol === symbol)[key] = "2026-12-30";
      assert.throws(
        () => api.validateComparison(bad, day, first),
        new RegExp(symbol),
      );
    }
  const b = {
    day,
    id: "C06",
    source: "Yahoo Finance",
    period: 50,
    total: 9,
    points: 0,
    count: 9,
    state: "NORMAL",
    sectors: symbols.slice(3).map((symbol, i) => ({
      symbol,
      day,
      source: "Yahoo Finance",
      close: i ? 100 : 101,
      sma50: 100,
      above: true,
    })),
  };
  assert.equal(api.recount(b, day).state, "WASHOUT");
  assert.equal(api.recount(b, day).count, 1);
  b.sectors[1].close = 101;
  assert.equal(api.recount(b, day).state, "NORMAL");
  b.sectors[8].day = "2026-12-30";
  assert.throws(() => api.recount(b, day), /XLY/);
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
test("Near-tie staging holds until both raw prints are sealed and pending can activate only at the exact T+1 close", async () => {
  const { db, env, send, load, cache } = await staged(),
    q = cache(1);
  await load(first);
  const shown=await snapshot(send,first);
  api.validateSnapshot(shown,first);
  assert.equal(shown.decisions.base_me.pending,undefined);
  assert.equal(shown.allocations.base_me.evidence.final_review.state,"Final verification pending");
  // The sealed candidate still needs the strict original T+1 chronology tests.
  const control=await stage();
  await control.settle();
  const s=api.expose(await api.readBundle(control.env,second,false),"base_me",second);
  api.validateSnapshot(s, second);
  const fill = ts("2027-01-04T21:00Z");
  assert.equal(s.decisions.base_me.pending.at, fill);
  for (const at of [close - 1, first, fill - 1, fill + 1]) {
    const bad = structuredClone(s);
    bad.decisions.base_me.pending.at = at;
    assert.throws(() => api.validateSnapshot(bad, second), /pending/);
  }
  assert.equal(
    (await api.decisionsAt(env.DB, fill - 1)).base_me.share_in_force_pct,
    0,
  );
  assert.equal(
    (await api.decisionsAt(control.env.DB, fill)).base_me.share_in_force_pct,
    50,
  );
  for (const x of db
    .prepare("SELECT snapshot FROM book45 WHERE decision=1")
    .all()) {
    const e = JSON.parse(x.snapshot).diagnostics.near_tie_quotes;
    assert.equal(e.yahoo.SPY.observed_at, stamp(close));
    assert.equal(e.tiingo.HYG.observed_at, stamp(first));
    assert.equal(e.tiingo.LQD.start_adj, 100);
  }
  await api.settleLedger(env, first, day, q);
  const v = await api.verifyLedger(env.DB);
  assert(v.verified);
  assert.equal(JSON.parse(v.latest.near_tie_quotes).tiingo.HYG.close, 100);
  const csv = await (await send("/api/ledger.csv", null, {}, first)).text();
  assert.match(csv, /near_tie_quotes/);
  assert.match(csv, /Tiingo EOD/);
  const corrected = cache(2, { HYG: 100.01 });
  await api.settleLedger(env, second, day, corrected);
  assert.equal(
    (await api.decisionsAt(env.DB, fill)).base_me.share_in_force_pct,
    0,
  );
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM discrepancies46 WHERE reviewed IS NULL")
      .get().n,
    1,
  );
});
test("SPY equality passes and credit equality fails. Opposing signs at either light archive both vendors and stop both locks", async () => {
  for (const bad of [{ SPY: 99.99 }, { HYG: 100.01 }]) {
    const { db, env, load, cache } = await staged();
    cache(1, bad);
    await load(first);
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM book45 WHERE decision=1").get().n,
      0,
    );
    const q = db.prepare("SELECT * FROM tie_evidence465").get();
    assert.equal(q.status, "disagreement");
    assert.equal(JSON.parse(q.quotes).yahoo.HYG.close, 100);
    assert.throws(() => db.exec("DELETE FROM tie_evidence465"));
    assert.equal(
      (await api.decisionsAt(env.DB, second)).base_me.pending,
      undefined,
    );
  }
});
test("Scheduled calls authenticate, ordinary visits do not log runs, and the latest verified receipt survives failures", async () => {
  const { env, db, send, load, cache, pending } = await staged();
  cache(1);
  await load(first);
  const name = "eod_verification",
    path = "/api/scheduled/" + name;
  env.HQ_SCHEDULE_IDS = JSON.stringify({ [name]: "private-test-only" });
  assert.equal((await send(path, {}, {}, first)).status, 403);
  await send("/api/operations", null, {}, first);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM receipts465").get().n, 0);
  const sig = createHmac("sha256", "private-test-only")
    .update(name + "|" + day)
    .digest("hex");
  const run = await (
    await send(path, { status: "fake" }, { "X-HQ-Run": sig }, first)
  ).json();
  assert.deepEqual(run.receipt, {
    job_name: name,
    run_at_et: day + " 17:45:00.000 ET",
    market_date: day,
    status: "verified",
    symbols_verified: 12,
  });
  await Promise.all(pending);
  const archive = await api.archivedFile(env.DB);
  assert.equal(archive.through, day);
  delete env.TIINGO_API_KEY;
  const later = await api.runScheduled(
    env,
    second,
    null,
    () => second,
    "correction_verification",
  );
  assert.notEqual(later.receipt.status, "verified");
  assert.deepEqual(await api.archivedFile(env.DB), archive);
  const log = await (await send("/api/receipts", null, {}, second)).json();
  assert.equal(log.recent.length, 2);
  assert.deepEqual(log.latest_verified, run.receipt);
  assert.throws(() => db.exec("UPDATE receipts465 SET status='forged'"));
});

test("HQ-03 signed threshold gate outside legacy near ties and at the exact five bp boundary", async () => {
  const yahoo = observation({ SPY: 102, HYG: 99.7 });
  const secondary = prints("Tiingo EOD", first, { SPY: 102, HYG: 100.2 });
  const proof = {
    day,
    slot: 1,
    yahoo: yahoo.diagnostics.yahoo_prints,
    tiingo: secondary,
  };
  assert.equal(api.model(yahoo.inputs).near_tie, false);
  assert.throws(
    () => api.verifyTie(yahoo, proof, first),
    (err) =>
      err.code === "POLARITY" &&
      err.details.dispute.label === "credit" &&
      Math.abs(err.details.dispute.delta - 50) < 1e-8,
  );
  assert.equal(
    api.thresholdDispute(
      { trend_diff: 0, credit_spread: 0 },
      { trend_diff: -0.05, credit_spread: 0 },
    ),
    null,
  );
  assert.equal(
    api.thresholdDispute(
      { trend_diff: 0, credit_spread: 0 },
      { trend_diff: -0.05001, credit_spread: 0 },
    ).label,
    "equity trend",
  );
  assert.equal(
    api.thresholdDispute(
      { trend_diff: 1, credit_spread: 0.1 },
      { trend_diff: 2, credit_spread: 0.3 },
    ),
    null,
  );
  const { env, db, cache, load, send } = await staged();
  cache(1, { HYG: 100.06 });
  await load(first);
  const b = await snapshot(send, first);
  assert.equal(b.hold.details.dispute.label, "credit");
  assert.equal(b.share_in_force_pct, 0);
  assert(!b.decisions.base_me.pending);
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM book45 WHERE decision=1").get().n,
    0,
  );
  assert.equal(
    (await api.decisionsAt(env.DB, api.fillTime(day))).base_me
      .share_in_force_pct,
    0,
  );
});

test("HQ-04 and fixture 12: append a real v2 pair without rewriting the sealed v1", async () => {
  const { env, db, cache, load, send } = await staged();
  const q = cache(1);
  await load(first);
  await api.settleLedger(env, first, day, q);
  const original = await api.verifyLedger(env.DB);
  const v1 = await snapshot(send, first);
  assert.equal(v1.vintage.versions.base_me.revision, 1);
  assert.equal(original.latest.mode, "extra_patient_me");
  assert.equal(original.latestGoverning.mode, "base_me");
  const secondPrint = observation({ HYG: 100.12 });
  const later = cache(2, { HYG: 100.12 });
  const pair = {
    day,
    slot: 2,
    yahoo: secondPrint.diagnostics.yahoo_prints,
    tiingo: later.tiingoPrints,
  };
  secondPrint.diagnostics.near_tie_quotes = pair;
  assert(api.verifyTie(secondPrint, pair, second));
  await api.appendCorrection(
    env.DB,
    secondPrint,
    second,
    "Dividend sync",
    original.latestGoverning.coreRowId,
  );
  await api.settleLedger(env, second, day, later);
  const v2 = await snapshot(send, second);
  const audit = await api.verifyLedger(env.DB);
  assert(audit.verified);
  assert.equal(audit.rows, original.rows + 2);
  assert.equal(audit.latestGoverning.entryType, "CORE_CORRECTION");
  assert.equal(
    audit.latestGoverning.correction_of_row_id,
    original.latestGoverning.row_id,
  );
  assert.equal(
    db
      .prepare("SELECT row_sha256 FROM journal465 WHERE audit_id=?")
      .get(original.latest.row_id).row_sha256,
    original.head_sha256,
  );
  assert.equal(v2.vintage.versions.base_me.revision, 2);
  assert.equal(v2.vintage.versions.base_me.previous.credit, 0);
  assert.equal(v2.governingPolicy, "base_me");
  assert.equal(v2.activeEquityPct, v1.activeEquityPct);
  assert.equal((await api.decisionsAt(env.DB,second)).base_me.pending,undefined);
  assert.equal(v2.projections.base_me,100);
  assert.equal(v2.decisions.base_me.pending,undefined);
  assert.equal(v2.allocations.base_me.evidence.final_review.state,"Final verification pending");
  assert.throws(() => api.validateSnapshot(v1, second, v2), /rollback/);
  const newYear = await snapshot(send, ts("2027-01-01T06:00Z"));
  assert.equal(newYear.vintage.versions.base_me.prior.score, v2.result.score);
});

test("Base near-tie uses all 200 prices without requiring the extra 125 or matching comparison votes", () => {
  const obs = observation(), yahoo = obs.diagnostics.yahoo_prints;
  const tiingo = prints("Tiingo EOD", first);
  const check = () => api.verifyTie(obs, {day, slot: 1, yahoo, tiingo}, first);
  Object.assign(tiingo.SPY, {epPassCount: 0, epPct: 0});
  assert.equal(check(), true);
  const end = sessions.findIndex(x => x[0] === day);
  const rows = new Map(sessions.slice(end-199, end+1).map(([d]) =>
    [d, {close: 100, adj: 100, bar_at: d + "T00:00:00.000Z"}]));
  rows.source = "Tiingo EOD";
  tiingo.SPY = api.observedPrint("SPY", rows, day, stamp(first));
  assert.equal(tiingo.SPY.epPassCount, null);
  assert.equal(check(), true);
  const evidence = api.nearTieEvidence(obs, {day, slot:1, tiingoPrints:tiingo});
  assert.equal(evidence.comparison_status, "unavailable");
  tiingo.SPY.sma += 0.01;
  assert.throws(check, /VENDOR DISCREPANCY/);
  rows.delete(sessions[end-199][0]);
  assert.throws(() => api.observedPrint("SPY", rows, day, stamp(first)), /price is missing/);
});
test("Release 682 · Early correction then signed retry resolves once with original comparison timestamp",async t=>{
 const {db,env,send,load,cache,pending}=await staged();
 const original=global.fetch;
 global.fetch=async()=>{throw Error("isolated")};
 t.after(async()=>{await Promise.allSettled(pending);global.fetch=original;db.close()});
 cache(1);await load(first);
 const name="correction_verification",path="/api/scheduled/"+name,key="correction-fixture";
 env.HQ_SCHEDULE_IDS=JSON.stringify({[name]:key});
 const headers={"X-HQ-Run":createHmac("sha256",key).update(name+"|"+day).digest("hex")};
 const go=async time=>(await send(path,{},headers,time)).json();
 const early=await go(second-206);
 assert.equal(early.receipt.status,"outside_window");
 const q=cache(2);
 const checked=await go(second+300);await Promise.allSettled(pending);
 const n=db.prepare("SELECT COUNT(*) n FROM journal465").get().n;
 const duplicate=await go(second+1200);
 assert.equal(duplicate.duplicate,true);
 assert.equal(checked.receipt.status,"verified");
 assert.equal(checked.receipt.symbols_verified,12);
 assert.equal(duplicate.checked_at,q.checked_at);
 assert.deepEqual(duplicate.receipt,checked.receipt);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM journal465").get().n,n);
 const log=await(await send('/api/receipts',null,{},second+1300)).json();
 assert.equal(log.corrections[0].resolution,"verified");
 console.log(JSON.stringify({early:early.receipt,retry:checked.receipt,duplicate,rows:n,corrections:log.corrections}));
});

for (const failure of ["INSERT ON receipts465", "UPDATE ON correction_delivery"])
test("Interrupted " + failure + " recovers one receipt with a sealed comparison",async t=>{
 const {db,env,send,load,cache,pending}=await staged();
 const original=global.fetch;
 global.fetch=async()=>{throw Error("isolated")};
 t.after(async()=>{await Promise.allSettled(pending);global.fetch=original;db.close()});
 cache(1);await load(first);
 const name="correction_verification",key="correction-fixture";
 env.HQ_SCHEDULE_IDS=JSON.stringify({[name]:key});
 const headers={"X-HQ-Run":createHmac("sha256",key).update(name+"|"+day).digest("hex")};
 const go=async time=>(await send("/api/scheduled/"+name,{},headers,time)).json();
 const q=cache(2);
 q.yahoo_lineage={observed_at:stamp(first),compared_at:q.checked_at,symbols:["XLY"],provider:"Yahoo Finance"};
 q.yahoo_reuse=q.yahoo_lineage;
 db.prepare("UPDATE eod_checks SET payload=? WHERE slot=2").run(JSON.stringify(q));
 db.exec("CREATE TRIGGER fail_receipt BEFORE "+failure+" BEGIN SELECT RAISE(ABORT,'interrupted'); END");
 await assert.rejects(go(second),/interrupted/);
 const chain=()=>db.prepare("SELECT row_sha256 FROM journal465 ORDER BY audit_id").all();
 const sealed=chain();
 const read=async path=>(await send(path,null,{},second+180)).json();
 const preflight=await read("/api/receipts");
 assert.equal(preflight.recent.length,0);
 assert(!preflight.latest_verified);
 const open=preflight.corrections[0];
 assert.equal(open.ledger_head,sealed.at(-1).row_sha256);
 assert.equal(open.phase,"Receipt pending");assert.equal(open.resolution,"unresolved");
 assert.equal(open.observed_at,stamp(first));assert.equal(open.checked_at,q.checked_at);
 assert.deepEqual(open.coverage,symbols);
 assert.match(open.notice,/Open 3 min.*Yahoo observed.*17:45:00.*Compared.*20:15:00/);
 assert.equal((await read("/api/alerts")).correction_notice,open.notice);
 assert.equal((await read("/api/eod-cross-check")).correction_notice,open.notice);
 db.exec("DROP TRIGGER fail_receipt");
 const goAgain=await go(second+300);
 assert(goAgain.recovered && goAgain.duplicate);
 assert.equal(goAgain.receipt.status,"verified");assert.equal(goAgain.receipt.symbols_verified,12);
 assert.deepEqual((await go(second+4400)).receipt,goAgain.receipt);
 const log=await(await send('/api/receipts',null,{},second+4500)).json();
 assert.equal(log.recent.length,1);assert(!log.corrections[0].open);
 assert.equal(log.corrections[0].attempts,3);
 assert.equal(log.corrections[0].resolution,"verified");
 assert.deepEqual(chain(),sealed);
});

test("Fresh Yahoo and Tiingo independently trigger review on every crossed decision boundary", async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  const target = sessions.findIndex((x) => x[0] === day);
  const d = sessions.slice(target - 324, target + 1).map((x) => x[0]);
  const cases = [];
  for (const symbol of ["SPY", "HYG", "LQD"]) {
    const dir = symbol === "HYG" ? 1 : -1;
    for (const start of [100, 100 - dir * 0.01, 100 + dir * 0.01]) {
      const next = start === 100 ? 100 + dir * 0.01 : 200 - start;
      for (const [source, yahoo, tiingo] of [
        ["Yahoo", next, start],
        ["Tiingo", start, next],
        ["Both", next, next],
        ["Neither", start, start],
      ])
        cases.push([symbol, start, source, yahoo, tiingo]);
    }
  }
  for (const [symbol, start, source, yraw, traw] of cases) {
    globalThis.fetch = async () => {
      throw Error("offline");
    };
    const yadj = yraw,
      tadj = traw;
    const { db, env, send, load, cache, pending } = await staged({
      [symbol]: start,
    });
    cache(1, { [symbol]: start });
    await load(first);
    const seals = () =>
      db.prepare("SELECT row_sha256 FROM journal465 ORDER BY audit_id").all();
    const originalRows = seals();
    const old = await api.decisionsAt(env.DB, first);
    const oldShare = old.base_me.pending?.share;
    const original = api.dailyState(observation({ [symbol]: start }).inputs)
      .results.base_me.projected_share_pct;
    assert.equal(oldShare, undefined);
    assert.equal((await api.latest(env.DB)).daily.results.base_me.projected_share_pct, original);
    globalThis.fetch = async (input) => {
      const u = new URL(input),
        isT = u.hostname === "api.tiingo.com",
        sym = u.pathname.split("/").at(isT ? -2 : -1);
      if (!symbols.includes(sym)) throw Error("outside test");
      const px = (v, x) => (v === day && sym === symbol ? x : 100);
      if (isT)
        return Response.json(
          d.map((v) => ({
            date: v + "T00:00:00Z",
            close: px(v, traw),
            adjClose: px(v, tadj),
            divCash: 0,
          })),
        );
      return Response.json({
        chart: {
          result: [
            {
              meta: { symbol: sym },
              timestamp: d.map((v) => ts(v)),
              indicators: {
                quote: [{ close: d.map((v) => px(v, yraw)) }],
                adjclose: [{ adjclose: d.map((v) => px(v, yadj)) }],
              },
            },
          ],
        },
      });
    };
    const eod = await api.eodCheck(api.scheduledFixture(env),second-600);
    const job = "correction_verification",
      key = "fake";
    const header = {
      "X-HQ-Run": createHmac("sha256", key)
        .update(job + "|" + day)
        .digest("hex"),
    };
    env.HQ_SCHEDULE_IDS = JSON.stringify({ [job]: key });
    const result = await (
      await send("/api/scheduled/" + job, {}, header, second)
    ).json();
    await Promise.allSettled(pending);
    const v = await api.verifyLedger(env.DB);
    const hypothetical = api.dailyState(observation({ [symbol]: yraw }).inputs)
      .results.base_me;
    const booked = (await api.decisionsAt(env.DB, second)).base_me;
    const control = source === "Neither";
    assert.equal(eod.yahoo_observations[symbol].at(-1).close, yraw);
    assert.equal(result.receipt.status, control ? "verified" : "review");
    assert.equal(booked.pending?.share ?? null, control ? original : null);
    assert(v.verified);
    assert.deepEqual(seals().slice(0, originalRows.length), originalRows);
    assert.equal(
      v.latest.crossCheckStatus,
      control ? "verified" : "divergence",
    );
    const proof = JSON.parse(v.latest.near_tie_quotes);
    assert.equal(proof.fresh_yahoo[symbol].close, yraw);
    assert.equal(proof.tiingo[symbol].adjClose, traw);
    assert.equal(
      proof.decision_review.yahoo.projected_share_pct,
      hypothetical.projected_share_pct,
    );
    assert.equal(
      proof.decision_review.tiingo.projected_share_pct,
      api.dailyState(observation({ [symbol]: traw }).inputs).results.base_me
        .projected_share_pct,
    );
    db.close();
  }
});
test("Monitor requires a matched ledger and completed claim, and recovery cannot repeat a settlement", async (t) => {
  const prior = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = prior;
  });
  global.fetch = async () => {
    throw Error("offline");
  };
  for (const mode of [
    "noPrimary",
    "early",
    "healthy",
    "outage",
    "interrupt",
    "completion_interrupt",
    "prepare_interrupt",
    "evidence_lost",
    "legacy_unacked",
  ]) {
    const { db, env, send, load, cache, pending } = await staged();
    cache(1);
    await load(first);
    const name = "correction_verification",
      path = "/api/scheduled/" + name,
      key = "correction-fixture";
    env.HQ_SCHEDULE_IDS = JSON.stringify({ [name]: key });
    const headers = {
      "X-HQ-Run": createHmac("sha256", key)
        .update(name + "|" + day)
        .digest("hex"),
    };
    const go = async (time) => (await send(path, {}, headers, time)).json();
    if (mode === "prepare_interrupt")
      db.exec(
        "CREATE TRIGGER offline_failure BEFORE UPDATE OF prepared ON correction_trace BEGIN SELECT RAISE(ABORT,'prepare interrupted'); END",
      );
    if (mode === "interrupt" || mode === "evidence_lost")
      db.exec(
        "CREATE TRIGGER offline_failure BEFORE INSERT ON receipts465 BEGIN SELECT RAISE(ABORT,'write interrupted'); END",
      );
    if (mode === "completion_interrupt")
      db.exec(
        "CREATE TRIGGER offline_failure BEFORE UPDATE ON correction_delivery BEGIN SELECT RAISE(ABORT,'completion interrupted'); END",
      );
    if (mode !== "outage") cache(2);
    let before = null;
    if (mode !== "noPrimary")
      try {
        before = (await go(second - (mode === "early" ? 206 : 0))).receipt
          .status;
      } catch (e) {
        before = e.message;
      }
    await Promise.allSettled(pending);
    if (mode.includes("interrupt") || mode === "evidence_lost")
      db.exec("DROP TRIGGER offline_failure");
    if (mode === "outage") {
      db.exec("DELETE FROM eod_checks WHERE slot=2");
      cache(2);
    }
    if (mode === "legacy_unacked") {
      db.exec(
        "DELETE FROM correction_trace;UPDATE correction_delivery SET completed=NULL",
      );
    }
    if (mode === "evidence_lost") {
      db.exec("DELETE FROM eod_checks WHERE slot=2");
    }
    const seals = () =>
      db.prepare("SELECT row_sha256 FROM journal465 ORDER BY audit_id").all();
    const sealed = seals();
    // Model the planned receipt check, then exercise server deduplication separately.
    const beforeLog = await (
        await send("/api/receipts", null, {}, second + 300)
      ).json(),
      recent = beforeLog.recent;
    const today = recent.filter(
      (x) => x.market_date === day && x.job_name === name,
    );
    const action = beforeLog.monitor.action;
    assert.equal(beforeLog.monitor.market_date, day);
    if (mode === "legacy_unacked") assert.equal(today[0].reconciled, false);
    // Force an offline request even where the planned task would stop or escalate.
    const result = await go(second + 300);
    await Promise.allSettled(pending);
    const log = await (
      await send("/api/receipts", null, {}, second + 4600)
    ).json();
    const n = db
      .prepare(
        "SELECT count(*) n FROM correction_delivery WHERE completed is null",
      )
      .get().n;
    const actual = [
      action,
      before,
      result.receipt.status,
      !!result.duplicate,
      result.receipt.symbols_verified,
      log.corrections[0]?.resolution ?? null,
      n,
    ];
    const expected = {
      noPrimary: ["check", null, "verified", false, 12, "verified", 0],
      early: ["check", "outside_window", "verified", false, 12, "verified", 0],
      healthy: ["complete", "verified", "verified", true, 12, "verified", 0],
      outage: ["escalate", "review", "review", true, 0, "unresolved", 0],
      interrupt: [
        "reconcile",
        "write interrupted",
        "verified",
        true,
        12,
        "verified",
        0,
      ],
      completion_interrupt: [
        "reconcile",
        "completion interrupted",
        "verified",
        true,
        12,
        "verified",
        0,
      ],
      prepare_interrupt: [
        "reconcile",
        "prepare interrupted",
        "unresolved",
        true,
        0,
        "unresolved",
        1,
      ],
      evidence_lost: [
        "reconcile",
        "write interrupted",
        "unresolved",
        true,
        0,
        "unresolved",
        1,
      ],
      legacy_unacked: [
        "reconcile",
        "verified",
        "verified",
        true,
        12,
        "verified",
        0,
      ],
    };
    if (result.receipt.status === "verified") {
      assert.equal(log.monitor.action, "complete");
      assert.equal(log.corrections[0].completed_jobs, 1);
      assert.equal(log.corrections[0].ledger_matched, true);
    } else assert.notEqual(log.monitor.action, "complete");
    if (mode !== "noPrimary" && mode !== "early")
      assert.deepEqual(seals(), sealed);

    assert.deepEqual(actual, expected[mode]);
    db.close();
  }
});

test("Fresh evidence is mandatory even when the allocation total is unchanged", async (t) => {
  const save = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = save;
  });
  globalThis.fetch = async () => {
    throw Error("offline");
  };
  for (const kind of [
    "opposing lights",
    "reused",
    "stale",
    "missing price",
    "missing lookback",
    "missing recheck",
  ]) {
    const { db, env, cache, load } = await staged();
    const initialCheck = cache(1);
    await load(first);
    await api.settleLedger(env, first, day, initialCheck);
    const q = kind === "missing recheck" ? null : cache(2);
    if (kind === "opposing lights")
      q.yahooPrints = prints("Yahoo Finance", second, {
        SPY: 99.99,
        HYG: 100.01,
      });
    if (kind === "reused") q.yahoo_reuse = { symbols: ["SPY"] };
    if (kind === "stale") q.yahooPrints.SPY.observed_at = stamp(first);
    if (kind === "missing price") delete q.tiingoPrints.HYG.adjClose;
    if (kind === "missing lookback") delete q.yahooPrints.LQD.start_adj;
    await api.settleLedger(env, second, day, q);
    const report = await api.verifyLedger(env.DB);
    assert.equal(report.verified, true, kind);
    const proof = JSON.parse(report.latest.near_tie_quotes).decision_review;
    if (kind === "opposing lights") {
      assert.equal(
        proof.original.projected_share_pct,
        proof.yahoo.projected_share_pct,
      );
      assert.equal(proof.changed.length, 2);
      assert.equal(proof.status, "review");
    } else assert.equal(proof.status, "incomplete", kind);
    assert.equal(
      (await api.decisionsAt(env.DB, second)).base_me.pending,
      undefined,
      kind,
    );
    assert.equal(
      (await api.decisionsAt(env.DB, ts("2027-01-04T21:00Z"))).base_me
        .share_in_force_pct,
      0,
    );
    db.close();
  }
});

test("Dashboard and operations GETs cannot claim either verification slot, even during a staged month-end",async t=>{
 const {db,env,send,pending}=await staged();
 const old=global.fetch;let calls=0;
 global.fetch=async()=>{calls++;throw Error("unplanned network")};
 t.after(async()=>{await Promise.allSettled(pending);global.fetch=old;db.close()});
 const stagedBefore=db.prepare("SELECT * FROM staged465").all();
 for(const when of [first-900,first,second-900,second]){
   for (const p of ["/api/eod-cross-check?slot=2","/api/operations","/api/regime-snapshot"]) {
     const result=await send(p,null,{"X-HQ-Run":"forged"},when);
     assert.equal(result.status,200,p);
     const status=await result.json();
     if(p.includes("eod-cross-check"))assert.notEqual(status.state,"verified");
   }
 }
 assert.deepEqual(db.prepare("SELECT * FROM staged465").all(),stagedBefore);
 for (const table of ["eod_checks","receipts465","correction_delivery"])
  assert.equal(db.prepare("SELECT COUNT(*) n FROM "+table).get().n,0,table);
 assert.equal(calls,0);
});
test("Operational cutoff holds both models on missing, interrupted, late or partial evidence. A completed correction remains eligible",async t=>{
 const old=global.fetch;global.fetch=async()=>{throw Error("offline")};
 t.after(()=>{global.fetch=old});
 for (const variant of ["absent","interrupted","outside","unsealed","sector","verified"]){
  const {db,env,send,load,cache,pending}=await staged();
  const initialCheck=cache(1);
  await load(first);
  await api.settleLedger(env,first,day,initialCheck);
  const name="correction_verification",key="offline";
  env.HQ_SCHEDULE_IDS=JSON.stringify({[name]:key});
  const headers={"X-HQ-Run":createHmac("sha256",key).update(name+"|"+day).digest("hex")};
  const go=async time=>(await send("/api/scheduled/"+name,{},headers,time)).json();
  if(variant==="outside")assert.equal((await go(second-20)).receipt.status,"outside_window");
  if(variant==="interrupted")db.prepare("INSERT INTO correction_delivery(market_date,claimed_at) VALUES(?,?)").run(day,stamp(second));
  if(["verified","sector","unsealed"].includes(variant)){
    const q=cache(2);
    if(variant==="sector"){
      q.state="single"; q.missing=["XLB"];
      Object.assign(q.checks.find(x=>x.symbol==="XLB"),{yahooDate:null,bps:null});
      db.prepare("UPDATE eod_checks SET payload=? WHERE day=? AND slot=2").run(JSON.stringify(q),day);
    }
    if(variant!=="unsealed"){
      const r=await go(second);
      assert.equal(r.receipt.status==="verified",variant==="verified",JSON.stringify(r.receipt));
    }
  }
  await Promise.allSettled(pending);
  const prior=await api.verifyLedger(env.DB);
  const fill=ts("2027-01-04T21:00Z"), cutoff=ts("2027-01-01T02:30Z");
  await api.enforceClosingEvidence(env.DB,cutoff-1);
  assert.equal(!!(await api.decisionsAt(env.DB,cutoff-1)).base_me.pending, variant==="verified");
  await api.enforceClosingEvidence(env.DB,cutoff);
  await api.enforceClosingEvidence(env.DB,fill);
  const confirmed=await api.decisionsAt(env.DB,fill);
  const response=await snapshot(send,cutoff+1);
  assert.equal(response.hold?.details?.reason,variant==="verified"?undefined:"final_confirmation_missing",variant);
  assert.equal(confirmed.base_me.share_in_force_pct,variant==="verified"?50:0,variant);
  if(variant!=="verified")assert.equal(confirmed.extra_patient_me.decision_date_et,"2026-11-30");
  assert.deepEqual(await api.verifyLedger(env.DB),prior);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM discrepancies46 WHERE reviewed IS NULL").get().n,variant==="verified"?0:1);
  db.close();
 }
});
test("Only reconciled final evidence permits confirmation across public surfaces",async t=>{
  const old=global.fetch;
  global.fetch=async()=>{throw Error("offline")};
  t.after(()=>{global.fetch=old});
  for(const completed of [true,false]) {
    const {db,env,send,load,cache,pending}=await staged();
    const q=cache(1);await load(first);await api.settleLedger(env,first,day,q);
    const cutoff=ts("2027-01-01T02:30Z"), fill=ts("2027-01-04T21:00Z");
    for(const at of [first+120,second+300,cutoff-1,cutoff,fill]){
      if(at===second+300 && completed){
        const job="correction_verification",key="offline";
        env.HQ_SCHEDULE_IDS=JSON.stringify({[job]:key});
        cache(2);
        const header={"X-HQ-Run":createHmac("sha256",key).update(job+"|"+day).digest("hex")};
        const r=await (await send("/api/scheduled/"+job,{},header,second)).json();
        assert.equal(r.receipt.status,"verified");
      }
      const json=async url=>(await send("/api/"+url,null,{},at)).json();
      const w=await json("widget"),s=await json("regime-snapshot"),a=await json("alerts");
      const history=await json("decision-history");
      const csv=await (await send("/api/ledger.csv",null,{},at)).text();
      const confirmed=completed && at>=second;
      const label=confirmed?"Final verification complete":at>=cutoff?"Withheld":"Final verification pending";
      assert(csv.includes(","+label+","));
      assert(history.ledger.records.some(x=>x.reading_date_et===day && x.month_end_verification===label));
      assert.equal(w.share_in_force_pct,confirmed && at>=fill?50:0);
      assert.equal(a.decision_status,w.summary);
      if(!confirmed) {
        assert.equal(s.decisions.base_me.pending,undefined);
        assert.equal(s.decisions.extra_patient_me.pending,undefined);
        assert.doesNotMatch(w.summary,/Shift for|Increase by|No change pending/);
        assert.match(w.summary,at<cutoff?/Final verification pending/:/incomplete final confirmation/);
      }else if(at<fill){
        assert.equal(s.decisions.base_me.pending.share,50);
        assert.match(w.summary,/Shift for/);
      }
    }
    await Promise.allSettled(pending);
    db.close();
  }
});
