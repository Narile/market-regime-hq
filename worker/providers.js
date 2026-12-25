async function tnxQuote(meta, day, now) {
  if (validRate(meta.regularMarketTime, meta.regularMarketPrice, day, now))
    return [meta.regularMarketTime, meta.regularMarketPrice];
  const r = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/%5ETNX?range=5d&interval=5m",
  );
  const intraday = (await r.json()).chart.result[0];
  ensure(intraday.meta.symbol === "^TNX");
  const values = intraday.indicators.quote[0].close;
  const i = intraday.timestamp.findLastIndex((t, i) =>
    validRate(t, values[i], day, now),
  );
  ensure(i >= 0, "No same-session ^TNX quote before 16:00 ET");
  return [intraday.timestamp[i], values[i]];
}
async function fetchVendor(url, headers = {}) {
  const get = (address) =>
    fetch(address, {
      headers: {
        "User-Agent": "Market-Regime-HQ/4.3 (market data verification)",
        ...headers,
      },
      signal: AbortSignal.timeout(7200),
    });
  const yahoo = url.startsWith("https://query1.finance.yahoo.com/");
  let res;
  try {
    res = await get(url);
  } catch (e) {
    if (!yahoo) throw e;
  }
  if (yahoo && !res?.ok)
    res = await get(
      url.replace("query1.finance.yahoo.com", "query2.finance.yahoo.com"),
    );
  ensure(res.ok, "A data provider is unavailable.");
  return res;
}
function decodePrices(payload, symbol) {
  const r = payload.chart.result[0];
  ensure(r.meta.symbol === symbol);
  const div = {},
    bond = symbol === "HYG" || symbol === "LQD";
  if (bond) {
    ensure(
      !Object.keys(r.events?.splits || {}).length &&
        r.indicators.adjclose?.[0]?.adjclose,
      "Dividend-adjusted prices unavailable.",
    );
    for (const d of Object.values(r.events?.dividends || {})) {
      ensure(Number.isFinite(d.amount) && d.amount >= 0);
      const day = iso(d.date);
      div[day] = (div[day] || 0) + d.amount;
    }
  }
  const q = r.indicators.quote[0],
    rows = new Map();
  let prev = "";
  for (const [i, t] of r.timestamp.entries()) {
    const day = iso(t);
    ensure(day > prev);
    prev = day;
    if (!Number.isFinite(q.close[i])) continue;
    rows.set(day, {
      close: q.close[i],
      high: q.high?.[i],
      low: q.low?.[i],
      adj: r.indicators.adjclose?.[0]?.adjclose?.[i],
      div: div[day] || 0,
    });
  }
  ensure(Object.keys(div).every((d) => rows.has(d)));
  rows.source = "Yahoo Finance";
  return rows;
}

// MarketDataProvider returns date-keyed OHLC maps with source attribution.
// Credit requires adj and div. Quotes are [Unix seconds, yield in %].
class MarketDataProvider {
  async getEquityHistory(symbol, day) {
    throw Error("Missing equity adapter");
  }
  async getVolatilityAndRates(symbol, day) {
    throw Error("Missing index adapter");
  }
  async getLiveQuote(symbol, day, now) {
    throw Error("Missing quote adapter");
  }
}
class YahooProvider extends MarketDataProvider {
  async history(s) {
    const range =
      { SPY: "4y", "^GSPC": "100y", "^VIX": "6y", "^MOVE": "6y" }[s] || "6mo";
    const url =
      "https://query1.finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(s) +
      "?range=" +
      range +
      "&interval=1d&includeAdjustedClose=true&events=div%2Csplits";
    const payload = await (await fetchVendor(url)).json();
    const rows = decodePrices(payload, s);
    if (s === "^TNX") this.meta = payload.chart.result[0].meta;
    return rows;
  }
  getEquityHistory(symbol, day) {
    return this.history(symbol);
  }
  getVolatilityAndRates(symbol, day) {
    return this.history(symbol);
  }
  getLiveQuote(symbol, day, now) {
    ensure(symbol === "^TNX");
    return tnxQuote(this.meta || {}, day, now);
  }
}
// Optional alternate equity adapter. Index observations stay on Yahoo.
class TiingoProvider extends YahooProvider {
  constructor(key) {
    super();
    this.key = ensure(key, "Tiingo is not configured");
  }
  async getEquityHistory(s, day) {
    const start = iso(
      Date.parse(day) / 1000 - 86400 * (s === "SPY" ? 1500 : 183),
    );
    const url =
      "https://api.tiingo.com/tiingo/daily/" +
      encodeURIComponent(s) +
      "/prices?startDate=" +
      start +
      "&endDate=" +
      day;
    const data = await (
      await fetchVendor(url, { Authorization: "Token " + this.key })
    ).json();
    const rows = new Map();
    rows.source = "Tiingo";
    for (const v of data) {
      const key = v.date.slice(0, 10);
      ensure(!rows.has(key) && v.splitFactor === 1);
      rows.set(key, {
        close: v.close,
        low: v.low,
        high: v.high,
        adj: v.adjClose,
        div: v.divCash,
      });
    }
    return rows;
  }
}
function providerFor(env = {}) {
  switch (env.MARKET_DATA_PROVIDER || "yahoo") {
    case "yahoo":
      return new YahooProvider();
    case "tiingo":
      return new TiingoProvider(env.TIINGO_TOKEN);
    default:
      throw Error("Unsupported provider");
  }
}
async function quotes(day, now, provider = providerFor()) {
  const frames = {};
  let next = 0;
  async function run() {
    while (next < symbols.length) {
      const s = symbols[next++];
      const rows = (frames[s] = await (s.startsWith("^")
        ? provider.getVolatilityAndRates(s, day)
        : provider.getEquityHistory(s, day)));
      if (s === "^TNX") {
        const [stamp, close] = await provider.getLiveQuote(s, day, now);
        ensure(
          validRate(stamp, close, day, now),
          "No same-session ^TNX quote before 16:00 ET",
        );
        rows.set(day, { close });
        rows.stamp = stamp;
      }
    }
  }
  await Promise.all([run(), run(), run(), run()]);
  return frames;
}
