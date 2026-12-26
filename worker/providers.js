async function tnxQuote(meta, day, now) {
  if (validRate(meta.regularMarketTime, meta.regularMarketPrice, day, now))
    return [meta.regularMarketTime, meta.regularMarketPrice];
  const r = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/%5ETNX?range=5d&interval=1m",
  );
  const intraday = (await r.json()).chart.result[0];
  ensure(intraday.meta.symbol === "^TNX");
  const values = intraday.indicators.quote[0].close;
  const i = intraday.timestamp.findLastIndex((t, i) =>
    validRate(t, values[i], day, now),
  );
  ensure(i >= 0, "No same-session ^TNX quote before the NYSE close");
  return [intraday.timestamp[i], values[i]];
}
async function fetchVendor(url, headers = {}) {
  const get = (address) =>
    fetch(address, {
      headers: {
        "User-Agent": "Market-Regime-HQ/4.6.1 (market data verification)",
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
    const range = { SPY: "4y", "^VIX": "4y", "^MOVE": "4y" }[s] || "6mo";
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

// Free independent prices and issuer distributions for confirmation checks.
const issuerURLs = {
  HYG: "https://www.ishares.com/us/products/239565/ishares-iboxx-high-yield-corporate-bond-etf",
  LQD: "https://www.ishares.com/us/products/239566/ishares-iboxx-investment-grade-corporate-bond-etf",
};
async function issuerDates(sym) {
  const markup = await (await fetchVendor(issuerURLs[sym])).text();
  const text = markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ");
  const events = {};
  for (const m of text.matchAll(
    /[A-Z][a-z]{2} \d{1,2}, \d{4} ([A-Z][a-z]{2} \d{1,2}, \d{4}) [A-Z][a-z]{2} \d{1,2}, \d{4} \$([\d.]+)/g,
  )) {
    const [mon, d, y] = m[1].replace(",", "").split(" ");
    const month = "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(mon) / 3 + 1;
    events[
      y + "-" + String(month).padStart(2, "0") + "-" + d.padStart(2, "0")
    ] = Number(m[2]);
  }
  ensure(Object.keys(events).length > 0, sym + " issuer dates unavailable");
  return events;
}
async function alternate(sym, day) {
  const i = indexByDay.get(day);
  const data = (
    await (
      await fetchVendor(
        "https://api.nasdaq.com/api/quote/" +
          sym +
          "/historical?assetclass=etf&fromdate=" +
          dates[i - 340] +
          "&todate=" +
          day +
          "&limit=500",
      )
    ).json()
  ).data;
  ensure(data.symbol === sym);
  const rows = new Map();
  for (const r of data.tradesTable.rows) {
    const [m, d, y] = r.date.split("/");
    rows.set([y, m, d].join("-"), {
      close: Number(r.close.replace(/[,$]/g, "")),
    });
  }
  rows.source = "Nasdaq";
  return rows;
}
async function crossCheck(day, inputs, events) {
  const i = indexByDay.get(day);
  const [spy, hyg, lqd] = await Promise.all(
    ["SPY", "HYG", "LQD"].map((sym) => alternate(sym, day)),
  );
  const altTrend = trend(spy, i);
  function total(sym, rows) {
    const x = dayWindow(rows, i, 64);
    let tr = 1;
    for (let k = 1; k < x.length; k++)
      tr *=
        (x[k].close + (events[sym][dates[i - 63 + k]] || 0)) / x[k - 1].close;
    return (tr - 1) * 100;
  }
  const other = {
    ...inputs,
    ...altTrend,
    hyg: total("HYG", hyg),
    lqd: total("LQD", lqd),
  };
  return compareLights(inputs, other, "Nasdaq + iShares");
}
const mismatchMessage = "VENDOR DISCREPANCY — MANUAL VERIFICATION REQUIRED";
function compareLights(inputs, other, source) {
  const a = model(inputs),
    b = model(other);
  const status = {
    source,
    trend_diff: b.trend_diff,
    credit_spread: b.credit_spread,
    epPct: other.epPct,
  };
  if (
    a.credit !== b.credit ||
    a.trend !== b.trend ||
    inputs.epPct >= 20 !== other.epPct >= 20
  ) {
    throw Object.assign(new Error(mismatchMessage), {
      code: "POLARITY",
      details: {
        primary: {
          trend_diff: a.trend_diff,
          credit_spread: a.credit_spread,
          epPct: inputs.epPct,
        },
        secondary: status,
      },
    });
  }
  ensure(
    Math.abs(a.trend_diff - b.trend_diff) <= 0.15 &&
      Math.abs(a.credit_spread - b.credit_spread) <= 0.15,
    "Independent data too far apart",
  );
  return { ...status, status: "verified" };
}
async function confirmPrices(
  snapshot,
  events,
  locked,
  independent = crossCheck,
  manual = false,
) {
  const { day, inputs, diagnostics } = snapshot;
  if (!isME(day) || (!manual && !model(inputs).near_tie)) return;
  try {
    diagnostics.cross_check = await independent(day, inputs, events);
    ensure(diagnostics.cross_check.status === "verified");
  } catch (err) {
    if (err.code === "POLARITY") {
      if (locked) throw err;
      snapshot.issues.push(mismatchMessage);
      diagnostics.cross_check = { status: "discrepancy", ...err.details };
      return;
    }
    if (locked)
      throw Error("NEAR-TIE · VERIFY QUOTE · Independent confirmation pending");
    diagnostics.cross_check = { status: "pending" };
  }
}
async function quotes(day, now, provider = providerFor()) {
  const frames = {},
    problems = [];
  let next = 0;
  async function run() {
    while (next < symbols.length) {
      const sym = symbols[next++];
      try {
        const rows = await (sym.startsWith("^")
          ? provider.getVolatilityAndRates(sym, day)
          : provider.getEquityHistory(sym, day));
        if (sym === "^TNX") {
          const [t, v] = await provider.getLiveQuote(sym, day, now);
          ensure(validRate(t, v, day, now));
          rows.set(day, { close: v });
          rows.stamp = t;
        }
        frames[sym] = rows;
        if (
          !Number.isFinite(rows.get(day)?.close) ||
          rows.get(day).close <= 0
        ) {
          const last = Array.from(rows.keys())
            .filter((d) => d < day)
            .at(-1);
          problems.push(sym + " MISSING" + (last ? " · last " + last : ""));
        }
      } catch {
        problems.push(sym + " MISSING");
      }
    }
  }
  await Promise.all([run(), run(), run()]);
  frames.issues = problems;
  return frames;
}
