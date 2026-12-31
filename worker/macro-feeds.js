async function macroYahoo(symbol, day) {
  ensure(symbol === "GLD" || symbol === "DBC");
  // Match the correlation panel's complete adjusted window. The shorter
  // chart can omit today's print even when the full GLD history is present.
  if (symbol === "GLD" && typeof observationYahoo === "function") {
    const aligned = await observationYahoo(symbol, day).catch(() => null);
    if (aligned && goldAverage67(aligned, day) != null) return aligned;
  }
  const response = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
      symbol +
      "?range=1y&interval=1d&includeAdjustedClose=true",
  );
  const quotes = decodePrices(await response.json(), symbol);
  return new Map(
    Array.from(quotes, ([date, v]) => [date, v.adj]).filter(
      ([date, p]) => date <= day && positive(p),
    ),
  );
}
async function macroTerm(day,db,apiKey) {
  const seed=typeof repairSeed701==="undefined"?null:repairSeed701;
  const prior=seed&&day>=seed.day&&Date.parse(seed.received)<=Date.now()?{
    csv:"observation_date,THREEFYTP10\n"+seed.term.map(x=>x.join(",")).join("\n"),
    received:seed.received,count:seed.term.length,last:seed.term.at(-1)[0]
  }:null;
  return publications701.load("THREEFYTP10",db,{apiKey,prior,accept:csv=>{
    const s=macroFred(csv,"THREEFYTP10");
    return s.size>=127&&Number.isFinite(macroSample(dates,indexByDay.get(day),{THREEFYTP10:s}).values[1]);
  }});
}
