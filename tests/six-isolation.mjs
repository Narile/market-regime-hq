import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { api, initial, ts, sessions, setup } from "../tests/helpers.mjs";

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
import release from "../dist/server/index.js";
// In-process, fake keys and a fresh in-memory database. No external network.
const exercise=async disabled=>{
 global.fetch=async()=>{throw Error("offline")};
 const {db,env,ctx,req,cache,load,pending}=await staged();
 cache(1);await load(first);Date.now=()=>first*1000;
 const name="eod_verification";env.HQ_SCHEDULE_IDS=JSON.stringify({[name]:"local-only"});
 if(disabled)env.HQ_SIX_DISABLED="true";
 const sig=createHmac("sha256","local-only").update(name+"|"+day).digest("hex");
 const response=await release.fetch(req("/api/scheduled/"+name,{},{'X-HQ-Run':sig}),env,ctx);
 const result=await response.json();
 assert.equal(result.receipt.status,'verified');
 assert.equal(result.receipt.symbols_verified,12);
 await Promise.allSettled(pending);
 const get=table=>db.prepare('SELECT * FROM '+table).all();
 console.log(disabled,"verified",result.receipt.symbols_verified,"research records",get("six_capture").length,"intelligence",get("intelligence_daily").length);
 assert.equal(get("six_capture").length,disabled?0:1);
 const data=await (await release.fetch(req("/data/six-1/"+day+".json"),env,ctx)).json();
 assert.equal(data.v.flag,null);
 assert.equal(data.v.state,disabled?"DISABLED":"UNAVAILABLE");
 assert.equal((await release.fetch(req("/data/six-1/"+day+".json",{update:true}),env,ctx)).status,405);
 return {ledger:get("book45"),receipt:get("receipts465"),locks:get("staged465"),verification:get("eod_checks")};
};
assert.deepEqual(await exercise(true),await exercise(false));
console.log("PASS · Same ledger, locks, verification, timestamps and receipts with research disabled and with a total research outage");
