// A separate adapter keeps the Base provider and its twelve-symbol audit unchanged.
// Called by verified EOD jobs only, never by a page load.
async function intelligenceIwm(key, day) {
  if (!key) return null;
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(
      "https://api.tiingo.com/tiingo/daily/IWM/prices?startDate=" + day,
      {
        headers: { Authorization: "Token " + key, Accept: "application/json" },
        signal: controller.signal,
        redirect: "error",
      },
    );
    if (!response.ok) return null;
    const rows = await response.json();
    const exact = rows.filter((x) => x.date?.slice(0, 10) === day);
    return exact.length === 1 && positive(exact[0].adjClose)
      ? exact[0].adjClose
      : null;
  } finally {
    clearTimeout(timer);
  }
}
async function intelligenceYahoo(symbol, day) {
  if (symbol !== "IWM") return observationYahoo(symbol, day);
  const res = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/IWM?range=6mo&interval=1d&includeAdjustedClose=true",
  );
  const rows = decodePrices(await res.json(), "IWM");
  return new Map(
    Array.from(rows, ([d, p]) => [d, p.adj]).filter(
      ([d, v]) => d <= day && positive(v),
    ),
  );
}
async function intelligenceReal() {
  return (
    await fetchVendor(
      "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFII10",
    )
  ).text();
}
function realYieldObservation(csv, day) {
  const empty = { real_yield: null, real_date: null, real_lag: null };
  if (
    typeof csv !== "string" ||
    !/^(observation_date|DATE),DFII10\r?\n/.test(csv)
  )
    return empty;
  const end = indexByDay.get(day);
  let best = empty;
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [date, raw] = line.split(","),
      lag = end - indexByDay.get(date);
    if (
      !(lag >= 0 && lag <= 5) ||
      !/^[-+]?\d+(\.\d+)?$/.test(raw) ||
      !Number.isFinite(+raw)
    )
      continue;
    if (best.real_lag == null || lag < best.real_lag)
      best = { real_yield: +raw, real_date: date, real_lag: lag };
  }
  return best;
}
async function intelligenceFeeds(
  env,
  day,
  provider = {
    yahoo: intelligenceYahoo,
    check: intelligenceIwm,
    real: intelligenceReal,
    term: macroTerm,
    asset: macroYahoo,
  },
) {
  const optional = (fn) =>
    Promise.resolve()
      .then(fn)
      .catch(() => null);
  let termReceived;
  const [iwm, spy, ief, secondary, csv, term, GLD, DBC] = await Promise.all([
    ...["IWM", "SPY", "IEF"].map((k) => optional(() => provider.yahoo(k, day))),
    optional(() => provider.check(env.TIINGO_API_KEY, day)),
    optional(async () => {
      const text=await provider.real(day);
      if(typeof context81!=="undefined")context81.remember(env,day,text);
      return text;
    }),
    optional(async () => {
      try { return await provider.term(day); }
      finally { termReceived = new Date().toISOString(); }
    }),
    optional(() => provider.asset("GLD",day)),
    optional(() => provider.asset("DBC",day)),
  ]);
  const t = indexByDay.get(day),
    start = dates[t - 63],
    value = iwm?.get(day);
  let iwm_status = "unavailable",
    iwm_spy = null;
  if (
    [value, secondary, iwm?.get(start), spy?.get(day), spy?.get(start)].every(
      positive,
    )
  ) {
    if (Math.abs(percentChange(value, secondary)) <= 0.25) {
      iwm_status = "verified";
      iwm_spy =
        100 * (value / iwm.get(start) / (spy.get(day) / spy.get(start)) - 1);
    } else iwm_status = "divergent";
  }
  let worst = Infinity,
    ief_worst_day = null;
  for (let i = t - 63; i <= t; i++) {
    const a = dates[i - 1],
      b = dates[i];
    if (![spy?.get(a), spy?.get(b), ief?.get(a), ief?.get(b)].every(positive)) {
      ief_worst_day = null;
      break;
    }
    const drop = spy.get(b) / spy.get(a) - 1;
    if (drop < worst) {
      worst = drop;
      ief_worst_day = 100 * (ief.get(b) / ief.get(a) - 1);
    }
  }
  const termSeries = macroFred(term,"THREEFYTP10");
  return {
    termDelivery: {received:termReceived, rows:termSeries.size,
      result:term==null?"No response":termSeries.size?"Received":"No valid observations"},
    iwm_status,
    iwm_spy,
    ief_worst_day,
    ...realYieldObservation(csv, day),
    goldDistance:goldAverage67(GLD,day),
    macroInput:macroSample(dates,t,{DFII10:macroFred(csv,"DFII10"),THREEFYTP10:termSeries,GLD,DBC}),
  };
}
