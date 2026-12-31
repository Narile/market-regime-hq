// This feed is independent of the Core snapshot, decision timer and ledger.
const sectorSymbols = spec.tier_3_tactical_radar_info_only.signals.c06.symbols;
function sectorDay(now) {
  // A partial trading session is never counted as a close.
  return sessions.findLast((s) => s[2] + 900 <= now)?.[0];
}
function sectorResult(day, series) {
  const index = indexByDay.get(day);
  const sectors = sectorSymbols.map((symbol) => {
    try {
      const prices = dayWindow(series[symbol], index, 50).map((v) => v.adj);
      ensure(prices.every(positive),"Missing adjusted sector close");
      const close = prices.at(-1);
      // Compare as decimal integers so an exact tie cannot round into a pass.
      const scaled = prices.map(decimal);
      const units = scaled.reduce((u, [, d]) => (d > u ? d : u), 1n);
      const ticks = scaled.map(([n, d]) => n * (units / d));
      const sum = ticks.reduce((x, y) => x + y, 0n);
      const sma50 = fraction(sum, 50n * units);
      return {
        symbol,
        day,
        source: series[symbol].source,
        close,
        sma50,
        above: ticks.at(-1) * 50n > sum,
      };
    } catch {
      return { symbol, close: null, sma50: null, above: null };
    }
  });
  const missing = sectors.filter((r) => r.above == null).map((r) => r.symbol);
  const count = missing.length ? null : sectors.filter((r) => r.above).length;
  return {
    id: "C06",
    day,
    period: 50,
    basis: "adjusted_close",
    count,
    total: 9,
    state: count == null ? "UNAVAILABLE" : count <= 1 ? "WASHOUT" : "NORMAL",
    points: 0,
    missing,
    sectors,
  };
}
// A dated display correction, never an overwrite of the original capture.
function reviewedSector710(day, review=typeof sectorReview710==="undefined"?null:sectorReview710){
  if(!review||day!==review.day)return null;
  const {dates:period,adjusted,source}=review;
  const bars=Object.fromEntries(sectorSymbols.map(symbol=>[symbol,Object.assign(
    new Map(period.map((d,j)=>[d,{close:adjusted[symbol][j],adj:adjusted[symbol][j]}])),{source})]));
  return {...recount({...sectorResult(day,bars),source},day),basis:"adjusted_close",period:50};
}
async function fetchSectors(provider, day, historyDB = null) {
  let cursor = 0;
  const series = {};
  async function next() {
    while (cursor < sectorSymbols.length) {
      const sym = sectorSymbols[cursor++];
      try {
        series[sym] = await provider.getEquityHistory(sym, day);
      } catch {
        series[sym] = null;
      }
    }
  }
  await Promise.all([next(), next(), next()]);
  const result = sectorResult(day, series);
  if (historyDB && result.count != null) {
    try {
      await archiveBreadth(historyDB, day, series, result.count);
    } catch {
      console.warn("Sector chart cache unavailable", day);
    }
  }
  return {
    ...result,
    source:
      series[sectorSymbols.find((k) => series[k]?.source)]?.source ??
      "Unavailable",
  };
}
async function sectorReading(env, now) {
  const day = sectorDay(now);
  ensure(indexByDay.has(day), "Unknown close");
  const db = env.DB;
  const prior = await db
    .prepare("SELECT day,started,payload FROM breadth_cache WHERE id=1")
    .first();
  if (prior?.day === day && prior.payload) {
    const reading = JSON.parse(prior.payload);
    try {
      if(reading.basis==="adjusted_close")return {...recount(reading, day),basis:reading.basis,period:50};
    } catch {
      if (reading.count === null && now - prior.started < 180) return reading;
    }
  }
  // A short lease keeps multiple dashboard visitors from issuing duplicate requests.
  const lock = await db
    .prepare(
      "INSERT INTO breadth_cache(id,day,started) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,started=excluded.started,payload=NULL WHERE day<excluded.day OR (day=excluded.day AND started<=? AND started=?)",
    )
    .bind(day, now, now - 60, prior?.started ?? -1)
    .run();
  if (!lock.meta.changes) return { day, checking: true };
  const data = await fetchSectors(providerFor(env), day, db);
  await db
    .prepare(
      "UPDATE breadth_cache SET payload=? WHERE id=1 AND day=? AND started=?",
    )
    .bind(JSON.stringify(data), day, now)
    .run();
  return data;
}
