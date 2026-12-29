// Real settlement, deterministic dated vendor histories. No network or fabricated receipts.
import assert from "node:assert/strict";
import { api, initial, ts, sessions, setup } from "./helpers.mjs";

export async function stage(ctx=setup(),day="2026-12-31",start={},side={}) {
const at = ts("2026-12-26T19:00:00Z"),
  close = sessions.find(x=>x[0]===day)[2]+900,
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
        sessions.slice(end - 324, end + 1).map(([date],i) => {
          const price = date === day ? (patch[symbol] ?? 100) : symbol==="SPY" && patch.declining ? 100+(324-i)*.01 : 100;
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
  Object.assign(s.inputs,side);
  return s;
}
  const { db, env } = ctx;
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
  assert.equal(db.prepare("SELECT COUNT(*) n FROM staged465 WHERE day=?").get(day).n, 1);
  async function settle(final=true) {
    const fetch0=global.fetch;
    global.fetch=async()=>{throw Error("isolated")};
    try {
      for(const [slot,t,job] of [[1,first,"eod_verification"],[2,second,"correction_verification"]]){
        if(slot===2&&!final)break;
        cache(slot,start);
        if(slot===1)await load(first);
        const result=await api.runScheduled(env,t,ctx.ctx,()=>t,job);
        await Promise.allSettled(ctx.pending);
        assert.equal(result.receipt.status,"verified",JSON.stringify(result.receipt));
      }
    } finally {global.fetch=fetch0}
    return ctx;
  }
  return { ...ctx, load, cache, settle, first,second,day,close };
}
