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
async function macroTerm() {
  return (
    await fetchVendor(
      "https://fred.stlouisfed.org/graph/fredgraph.csv?id=THREEFYTP10",
    )
  ).text();
}
