async function macroYahoo(symbol, day) {
  ensure(symbol === "GLD" || symbol === "DBC");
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
