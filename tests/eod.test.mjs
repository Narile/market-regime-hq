import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, ts, api, initial, sessions, datedReading } from "./helpers.mjs";

const day = "2026-12-24",
  earlier = "2026-12-23";
const first = "2026-12-24T22:30Z",
  second = "2026-12-25T01:00Z";
const allowed = "SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ");
const path = "/api/eod-cross-check";
function fixture(t, prices = {}, daily = day) {
  const { send, env, db, runComparison } = setup();
  const calls = [],
    yahoo = [],
    errors = [];
  const secret = crypto.randomUUID();
  env.TIINGO_API_KEY = secret;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url);
    if (u.hostname === "api.tiingo.com") {
      const symbol = u.pathname.split("/")[3];
      calls.push(symbol);
      if (
        !allowed.includes(symbol) ||
        u.pathname !== "/tiingo/daily/" + symbol + "/prices" ||
        !/^\?startDate=\d{4}-\d{2}-\d{2}$/.test(u.search) ||
        opts.redirect !== "error" ||
        opts.headers.Authorization !== "Token " + secret ||
        (daily === day &&
          u.searchParams.get("startDate") !==
            sessions[
              sessions.findIndex((x) => x[0] === day) -
                ({ SPY: 324, HYG: 63, LQD: 63 }[symbol] ?? 1)
            ][0])
      )
        errors.push(symbol);
      const q = prices[symbol] || {};
      if (q.down) throw Error("offline " + secret);
      if (q.code) return new Response(secret, { status: q.code });
      const row = {
        date: daily + "T00:00:00.000Z",
        adjClose: q.t ?? 100,
        close: 110,
        divCash: q.div ?? 0,
      };
      return Response.json(q.absent ? [{ ...row, date: earlier }] : [row]);
    }
    const symbol = u.pathname.split("/").at(-1);
    if (
      !allowed.includes(symbol) ||
      !u.hostname.endsWith(".finance.yahoo.com") ||
      opts.headers.Authorization
    )
      errors.push(symbol);
    yahoo.push(symbol);
    const q = prices[symbol] || {};
    return Response.json({
      chart: {
        result: [
          {
            meta: { symbol },
            timestamp: [ts(earlier), ts(daily)],
            indicators: {
              quote: [{ close: [100, q.blank ? null : 100] }],
              adjclose: [{ adjclose: [q.prev ?? 100, q.blank ? null : (q.y ?? 100)] }],
            },
          },
        ],
      },
    });
  };
  t.after(() => {
    globalThis.fetch = original;
    assert.deepEqual(errors, []);
  });
  async function check(time,publicRead=false) {
    const r = publicRead
      ? await send(path,null,{},ts(time))
      : Response.json(await runComparison(ts(time)));
    assert.equal(r.status, 200);
    const body = await r.text();
    assert(!body.includes(secret));
    assert(
      !JSON.stringify(db.prepare("SELECT * FROM eod_checks").all()).includes(
        secret,
      ),
    );
    return JSON.parse(body);
  }
  return { db, env, check, calls, yahoo };
}
test("Absent secret spends no quota, including the holiday after an early close", async (t) => {
  const { check, env, calls, yahoo, db } = fixture(t);
  delete env.TIINGO_API_KEY;
  assert.equal((await check("2026-12-25T23:00Z")).state, "unconfigured");
  assert.equal((await check(first)).state, "unconfigured");
  assert.equal((await check(second)).state, "unconfigured");
  assert.equal(calls.length + yahoo.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM eod_checks").get().n, 0);
});
test("ET slot claims protect all 12 ETFs across visitors, two runs and next-day reads", async (t) => {
  const { check, db, calls, yahoo } = fixture(t, {
    SPY: { y: 100.1 },
    HYG: { y: 99.97 },
    XLB: { y: 99.75 },
  });
  assert.equal((await check("2026-12-24T22:29:59Z")).state, "waiting");
  assert.equal(calls.length, 0);
  await Promise.all(Array.from({ length: 8 }, () => check(first)));
  const a = await check("2026-12-25T00:59:59Z");
  assert.equal(a.state, "verified");
  assert.equal(a.max_core_bps, 10);
  assert.equal(a.slot, 1);
  assert.equal(a.day, day);
  assert.deepEqual(calls.slice().sort(), allowed.slice().sort());
  assert.deepEqual(yahoo.slice().sort(), allowed.slice().sort());
  assert(a.checks.every((r) => r.status === 200));
  const b = await check(second);
  assert.equal(b.slot, 2);
  assert.deepEqual(await check("2026-12-27T01:02Z"), b);
  assert.equal(calls.length, 24);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM eod_checks").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM book45").get().n, 0);
});
test("First activation on a non-trading day verifies the latest close once", async (t) => {
  const { check, calls } = fixture(t);
  const a = await check("2026-12-26T17:30Z");
  assert.equal(a.state, "verified");
  assert.equal(a.slot, 2);
  assert.equal(a.day, day);
  assert.deepEqual(await check("2026-12-27T23:50Z"), a);
  assert.deepEqual(await check("2026-12-28T17:00Z"), a);
  assert.equal(calls.length, 12);
});
test("Summer check follows daylight saving time and skips the weekend", async (t) => {
  const { check, calls } = fixture(t, {}, "2027-06-04");
  await check("2027-06-04T21:29:59Z");
  assert.equal(calls.length, 0);
  assert.equal((await check("2027-06-04T21:30Z")).state, "verified");
  assert.equal((await check("2027-06-05T00:00Z")).slot, 2);
  await check("2027-06-06T23:15Z");
  assert.equal(calls.length, 24);
});
test("Strict thresholds on adjusted prices, Core-only maximum and corrected close", async (t) => {
  const prices = {
    SPY: { y: 99.89999 },
    HYG: { y: 100.11 },
    LQD: { y: 100.1 },
    XLE: { y: 100.25001 },
    XLV: { y: 99.75 },
  };
  const { check } = fixture(t, prices);
  const a = await check(first);
  assert.equal(a.state, "warning");
  assert.deepEqual(a.divergent, ["SPY", "HYG", "XLE"]);
  assert.equal(a.max_core_bps, 11);
  for (const k of Object.keys(prices)) prices[k].y = 100;
  const b = await check(second);
  assert.equal(b.state, "verified");
  assert.equal(b.max_core_bps, 0);
});
test("All three Core ex-dates require the Yahoo historical factor change even if today's closes agree", async (t) => {
  const prices = {
    SPY: { div: 1 },
    HYG: { div: 0.4 },
    LQD: { div: 0.45 },
    XLI: { div: 0.1 },
  };
  const { check } = fixture(t, prices);
  const a = await check(first);
  assert.equal(a.state, "warning");
  assert.deepEqual(a.pending, ["SPY", "HYG", "LQD"]);
  assert.equal(a.max_core_bps, 0);
  for (const x of Object.values(prices)) x.prev = 100 - x.div;
  assert.equal((await check(second)).state, "verified");
});
test("Outages, missed closes, malformed adjustments and rate limits degrade without leaking vendor data", async (t) => {
  const prices = {
    SPY: { div: 0.25 },
    HYG: { down: true },
    LQD: { absent: true },
    XLY: { code: 429 },
    XLF: { y: 0 },
  };
  const { check, calls } = fixture(t, prices);
  const a = await check(first);
  assert.equal(a.state, "single");
  assert.equal(a.max_core_bps, null);
  assert.deepEqual(a.missing, ["HYG", "LQD", "XLF", "XLY"]);
  assert.deepEqual(a.pending, ["SPY"]);
  prices.SPY.down = true;
  const b = await check(second);
  assert.deepEqual(b.pending, ["SPY"]);
  assert.equal(b.state, "single");
  assert.equal(calls.length, 24);
});
test("Expired interrupted work cannot overspend the same slot", async (t) => {
  const { db, check, calls } = fixture(t);
  db.prepare("INSERT INTO eod_checks(day,slot,started) VALUES(?,1,?)").run(
    day,
    ts(first),
  );
  assert.equal((await check(first)).state, "checking");
  assert.equal((await check("2026-12-24T22:45Z")).state, "single");
  assert.equal(calls.length, 0);
  assert.equal((await check(second)).state, "verified");
  assert.equal(calls.length, 12);
});

test("first trading morning uses only the newer, validated and sealed holiday proof", async (t) => {
  const { check, db, env, calls } = fixture(t);
  const stamp = ts("2026-12-26T16:58Z");
  const morning = "2026-12-28T10:00Z";
  const proof = await check("2026-12-26T19:05Z");
  // Convert the isolated fixture to the exact two pre-launch cache formats.
  const old = structuredClone(proof);
  old.checked_at = new Date(stamp * 1000).toISOString();
  for (const row of old.checks)
    for (const k of ["day", "yahooDate", "tiingoDate", "yahooSource", "tiingoSource"]) delete row[k];
  db.prepare("UPDATE eod_checks SET payload=?, started=? WHERE day=?").run(JSON.stringify(old), stamp, day);
  proof.proof = true;
  const verifiedAt = ts("2026-12-26T19:05Z");
  db.prepare("INSERT INTO proof465 (day,started,payload) VALUES(?,?,?)")
    .run(day, verifiedAt, JSON.stringify(proof));
  const invalid = /ETF source or session/;
  assert.match((await check(morning,true)).quarantine, invalid);
  await api.seedClose(env.DB, verifiedAt, env, () => verifiedAt);
  await api.settleLedger(env, verifiedAt, day, proof, () => verifiedAt);
  const head = await api.verifyLedger(env.DB);
  assert.equal(head.verified, true);
  assert.equal(head.latest.checkSlot, 3);
  assert.deepEqual(await check(morning,true), proof);
  const broken = structuredClone(proof);
  broken.checks[0].tiingoDate = earlier;
  db.prepare("UPDATE proof465 SET payload=?").run(JSON.stringify(broken));
  assert.match((await check(morning,true)).quarantine, invalid);
  const mismatch = structuredClone(proof);
  mismatch.max_core_bps = mismatch.checks[0].bps = 1;
  db.prepare("UPDATE proof465 SET payload=?").run(JSON.stringify(mismatch));
  assert.match((await check(morning,true)).quarantine, invalid);
  assert.equal(calls.length, 12);
  assert.deepEqual(await api.verifyLedger(env.DB), head);
  assert.equal((await check("2026-12-28T21:16Z")).state,"waiting");
});

test("A blank repeat bar uses the same day's confirmed Yahoo pair against fresh Tiingo, with durable provenance", async (t) => {
  const prices = {};
  const {check, calls, db} = fixture(t, prices);
  const a = await check(first);
  assert.equal(a.state,"verified");
  for (const k of allowed) prices[k] = {blank:true};
  const b = await check(second);
  assert.equal(b.state, "verified");
  assert.deepEqual(b.yahoo_reuse.symbols, allowed.slice().sort());
  assert.equal(b.yahoo_reuse.observed_at, a.checked_at);
  assert.equal(b.max_core_bps,0);
  assert.deepEqual(await check("2026-12-27T01:00Z"),b);
  assert.equal(calls.length,24);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM yahoo_eod_bars").get().n,1);
});

test("Blank bars do not hide Tiingo corrections, dividend warnings or new Yahoo prices", async (t) => {
  const prices = {};
  const {check,calls} = fixture(t, prices);
  assert.equal((await check(first)).state,"verified");
  prices.SPY = {blank:true,t:105};
  prices.HYG = {blank:true,div:0.3};
  prices.LQD = {y:103};
  const b = await check(second);
  assert.equal(b.state,"warning");
  assert.deepEqual(b.divergent,["SPY","LQD"]);
  assert.deepEqual(b.pending,["HYG"]);
  assert.deepEqual(b.yahoo_reuse.symbols,["HYG","SPY"]);
  assert.equal(calls.length,24);
});

test("Prior-day adjustment revision, raw-only quote or wrong session cannot be filled from cache", async (t) => {
  const prices = {};
  const {check,calls,db} = fixture(t, prices);
  await check(first);
  prices.SPY = {blank:true,prev:99};
  prices.LQD = {y:0};
  prices.XLB = {blank:true};
  const json=JSON.parse(db.prepare("SELECT bars FROM yahoo_eod_bars").get().bars);
  json.XLB[1].bar_at = earlier+"T14:30:00.000Z";
  db.prepare("UPDATE yahoo_eod_bars SET bars=?").run(JSON.stringify(json));
  const b = await check(second);
  assert.equal(b.state,"single");
  assert.deepEqual(b.missing,["SPY","LQD","XLB"]);
  assert.equal(b.yahoo_reuse,undefined);
  assert.equal(calls.length,24);
});

test("Legacy null recheck exposes only matching sealed evidence and never upgrades the failed slot", async () => {
  const {db,env,send} = setup();
  const d = "2026-12-28", index = sessions.findIndex(([x]) => x === d);
  const prints = (source, observed) => {
    const series = new Map(sessions.slice(index-324,index+1).map(([date]) => [
      date, {close:100,adj:100,bar_at:date+"T00:00:00.000Z"}
    ]));
    series.source = source;
    return Object.fromEntries(allowed.slice(0,3).map(k => [k, api.observedPrint(k, series, d, observed)]));
  };
  const s = datedReading(d, {spy:100,sma:100,epPct:100,epPassCount:126,hyg:0,lqd:0});
  const diag = s.diagnostics;
  diag.yahoo_prints = prints("Yahoo Finance",s.as_of);
  for (const k of ["HYG","LQD"]) Object.assign(diag.credit[k], {start_adj:100,end_adj:100});
  env.TIINGO_API_KEY = "isolated";
  await api.seedClose(env.DB,ts("2026-12-26T01:00Z"),env);
  await api.saveReading(env.DB,ts(s.as_of),s,await api.latest(env.DB),null);
  const read = async time => (await send(path,null,{},ts(time))).json();
  const evidence = (slot, checked_at) => {
    const blank = slot===2;
    return {
      day:d, checked_at, slot, state:blank?"single":"verified",
      pending:[], divergent:[], missing:blank?allowed:[], max_core_bps:blank?null:0,
      tiingoPrints:prints("Tiingo EOD",checked_at),
      checks:allowed.map(symbol=>({day:d,symbol,status:200,divergent:false,pending:[],
        bps:blank?null:0, yahooDate:blank?null:d, tiingoDate:d,
        yahooSource:"Yahoo Finance",tiingoSource:"Tiingo EOD"})),
    };
  };
  const save = q => db.prepare("INSERT INTO eod_checks VALUES(?,?,?,?)")
    .run(d,q.slot,ts(q.checked_at),JSON.stringify(q));
  const a = evidence(1,"2026-12-28T22:33:35.000Z");
  save(a);
  await api.settleLedger(env,ts("2026-12-28T22:48Z"),d,a);
  assert.equal((await read("2026-12-28T22:48Z")).state,"verified");
  const b = evidence(2,"2026-12-29T01:01:34.000Z");
  save(b);
  const now = "2026-12-29T01:18Z";
  await api.settleLedger(env,ts(now),d,b);
  const result = await read(now), ledger = await api.verifyLedger(env.DB);
  assert.equal(result.earlier_check?.checked_at,a.checked_at);
  assert.equal(result.state,"single");
  assert.equal(ledger.latestGoverning.crossCheckStatus,"1-feed-degraded");
  assert.equal(ledger.verified,true);
  for(const mutate of [
    x=>x.pending.push("SPY"),x=>x.divergent.push("XLY"),
    x=>x.tiingoPrints.SPY.adjClose=101,x=>x.tiingoPrints.HYG.start_adj=99,
    x=>x.checks[1].tiingoDate=day,x=>x.checks[11].day=day,
    x=>x.tiingoPrints.LQD.observed_at=a.checked_at,
  ]){
    const bad = structuredClone(b);
    mutate(bad);
    db.prepare("UPDATE eod_checks SET payload=? WHERE day=? AND slot=2").run(JSON.stringify(bad),d);
    assert.equal((await read(now)).earlier_check,undefined);
  }
  assert.deepEqual(await api.verifyLedger(env.DB),ledger);
});
