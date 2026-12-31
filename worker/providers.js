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
        "User-Agent": "Market-Regime-HQ/4.6.5 (market data verification)",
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
      bar_at: stamp(t),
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
// Secondary validation may never replace the primary feed.
function providerFor(env = {}) {
  ensure(
    !env.MARKET_DATA_PROVIDER || env.MARKET_DATA_PROVIDER === "yahoo",
    "Unsupported provider",
  );
  return new YahooProvider();
}

// Free independent prices and issuer distributions for confirmation checks.
const issuerURLs = {
  HYG: "https://www.ishares.com/us/products/239565/ishares-iboxx-high-yield-corporate-bond-etf",
  LQD: "https://www.ishares.com/us/products/239566/ishares-iboxx-investment-grade-corporate-bond-etf",
};
// iShares, page 2, first table. Recheck and pin with scripts/check-issuer-calendar.mjs.
// The data range and review lifetime are separate. A longer PDF never extends review.
const issuerCalendars = (() => {
  const required = [
    "2026-02-02","2026-03-02","2026-04-01","2026-05-01","2026-06-01","2026-07-01",
    "2026-08-03","2026-09-01","2026-10-01","2026-11-02","2026-12-01","2026-12-18",
    "2027-02-01","2027-03-01","2027-04-01","2027-05-03","2027-06-01","2027-07-01",
    "2027-08-02","2027-09-01","2027-10-01","2027-11-01","2027-12-01","2027-12-17",
    "2028-02-01","2028-03-01","2028-04-03","2028-05-01","2028-06-01","2028-07-03",
  ];
  const bondFund = symbol => Object.freeze({
    symbol, fund: issuerURLs[symbol], version: "iShares-2026-12-17-p2.1",
    source: "https://www.ishares.com/us/literature/shareholder-letters/isharesandblackrocketfsdistributionschedule.pdf",
    sha256: "2ad567d66de87b4b715f6e6d50bf3df8b6a3126f04b066e5257e9067ed6a68db",
    retrievedAt: "2026-12-31T20:10:02Z",
    validFrom: required[0], validThrough: required.at(-1),
    warnFrom: "2027-11-01", reviewThrough: "2027-12-31",
    required: Object.freeze([...required]),
    contingent: Object.freeze(["2026-12-30","2027-12-30"]),
  });
  return Object.freeze({HYG: bondFund("HYG"), LQD: bondFund("LQD")});
})();

function issuerWindow(symbol, day, start, calendar = issuerCalendars[symbol]) {
  ensure(calendar?.symbol === symbol && start >= calendar.validFrom &&
    day > start && day <= calendar.validThrough && day <= calendar.reviewThrough,
    symbol + " issuer calendar expired or outside coverage");
  const inWindow = d => start < d && d <= day;
  return {
    required: calendar.required.filter(inWindow),
    contingent: calendar.contingent.filter(inWindow),
    nextDue: calendar.required.find(d => d > day) ?? null,
    expiryWarning: day >= calendar.warnFrom,
  };
}

function issuerDate(raw) {
  const [mon, d, y] = raw.replace(",", "").split(" ");
  const month = "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(mon) / 3 + 1;
  const day = y + "-" + String(month).padStart(2, "0") + "-" + d.padStart(2, "0");
  ensure(indexByDay.has(day), "Invalid issuer date");
  return day;
}

function parseIssuerDates(sym, markup, requirePage = false) {
  let text = markup.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ").trim();
  const events = {};
  // The live fund page supplies identity, its latest NAV date and a paginated
  // event count. Reject partial rows instead of silently dropping a payment.
  if (requirePage || markup.includes("<")) {
    const title = markup.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim();
    const nav = text.match(/NAV as of ([A-Z][a-z]{2} \d{1,2}, \d{4})\b/);
    const table = text.match(/Record Date Ex-Date Payable Date Total Distribution Income ST Cap Gains LT Cap Gains Return of Capital (.*?) 1 to (\d+) of \d+\b/);
    ensure(title?.endsWith("| " + sym) && nav && table && Number(table[2]) > 0,
      sym + " issuer page unverified");
    text = table[1];
    // Metadata must never become a dividend in checks that iterate ex-dates.
    Object.defineProperties(events, {
      navDay: {value: issuerDate(nav[1])},
      rowCount: {value: Number(table[2])},
    });
  }
  const row = /([A-Z][a-z]{2} \d{1,2}, \d{4}) ([A-Z][a-z]{2} \d{1,2}, \d{4}) ([A-Z][a-z]{2} \d{1,2}, \d{4}) \$(\d+(?:\.\d+)?)(?: \$\d+(?:\.\d+)?){0,4}(?= |$)/g;
  const rest = text.replace(row, (_, recordDate, exDate, payDate, total) => {
    const day = issuerDate(exDate), amount = Number(total);
    ensure(!Object.hasOwn(events, day) && Number.isFinite(amount) && amount > 0,
      sym + " invalid or duplicate distribution");
    events[day] = amount;
    return "";
  });
  const count = Object.keys(events).length;
  ensure(!rest.trim() && count && (events.rowCount ?? count) === count,
    sym + " issuer dates unavailable or incomplete");
  return events;
}

async function issuerDates(sym) {
  const response = await fetchVendor(issuerURLs[sym]);
  if (response.url) {
    const url = new URL(response.url);
    ensure(url.origin + url.pathname === issuerURLs[sym], sym + " unexpected issuer");
  }
  return parseIssuerDates(sym, await response.text(), !!response.url);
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
// A comparison needs 125 older closes beyond the Base window.
function verificationTrend(rows, i) {
  const prices = dayWindow(rows, i, 200).map(v => v.close);
  const older = dates.slice(i - 324, i - 199);
  if (older.length === 125 && older.every(d => positive(rows.get(d)?.close)))
    return trend(rows, i);
  return { spy: prices.at(-1), sma: mean(prices), epPct: null, epPassCount: null };
}
async function crossCheck(day, inputs, events) {
  const i = indexByDay.get(day);
  const [spy, hyg, lqd] = await Promise.all(
    ["SPY", "HYG", "LQD"].map((sym) => alternate(sym, day)),
  );
  const altTrend = verificationTrend(spy, i);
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
  const a = dailyState(inputs).results.base_me,
    b = model(other);
  const status = {
    source,
    trend_diff: b.trend_diff,
    credit_spread: b.credit_spread,
    epPct: other.epPct,
    comparison_status: comparisonCheck(inputs, other),
  };
  if (a.credit !== b.credit || a.trend !== b.trend) {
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
  if (!isME(day) || (!manual && !dailyState(inputs).results.base_me.near_tie))
    return;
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
