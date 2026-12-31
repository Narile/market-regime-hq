// Independent completed-close observation. Nothing here is a model input.
// Use the exchange calendar, never the previous 63 available quotes.
const growthSymbols = ["XLI", "XLU", "UUP"];
function growthAt(series, index) {
  if (index < 126) return null;
  const window = dates.slice(index - 126, index + 1);
  if (
    window.length !== 127 ||
    !growthSymbols.every((k) =>
      window.every((d) => positive(series[k]?.get(d))),
    )
  )
    return null;
  return growthWindow(series, window.slice(1));
}
// Shared 126 closes. The live adapter independently checks its extra guard day.
function growthWindow(series, window) {
  // Decimal cross-products keep exact equality on the defensive/easing side.
  const values = window.map((d) => decimal(series.UUP.get(d)));
  const unit = values.reduce((u, [, den]) => (den > u ? den : u), 1n);
  const scaled = values.map(([n, den]) => n * (unit / den));
  const total = scaled.reduce((a, b) => a + b, 0n);
  const gap = 126n * scaled.at(-1) - total;
  const [x, u] = decimal(series.XLI.get(window[125]));
  const [y, v] = decimal(series.XLU.get(window[125]));
  const [p, w] = decimal(series.XLI.get(window[62]));
  const [q, z] = decimal(series.XLU.get(window[62]));
  const numerator = x * q * v * w,
    denominator = y * p * u * z;
  const cyc_up = numerator > denominator,
    usd_up = gap > 0n;
  return {
    quad: cyc_up ? (usd_up ? "Q2" : "Q1") : usd_up ? "Q4" : "Q3",
    metrics: {
      xli_xlu_63d_pct: fraction(100n * (numerator - denominator), denominator),
      cyc_up,
      uup_dist_ma126_pct: fraction(100n * gap, total),
      usd_up,
    },
  };
}
function ageGrowth(reading, day, lag = 0) {
  if (
    !reading ||
    !indexByDay.has(reading.as_of_live) ||
    reading.as_of_live > day
  )
    return null;
  const stale_days = Math.max(
    lag,
    reading.stale_days ?? 0,
    indexByDay.get(day) - indexByDay.get(reading.as_of_live),
  );
  const stale = stale_days >= 2;
  return { ...reading, status: stale ? "stale" : "ok", stale, stale_days };
}
function growthLag(prices, day) {
  const last = indexByDay.get(day);
  for (let i = last; i >= 0; i--)
    if (positive(prices?.get(dates[i]))) return last - i;
  return null;
}
function growthQuad(series, day, prior = null) {
  const last = indexByDay.get(day);
  if (last === undefined) return null;
  const lag = growthSymbols.map((k) => growthLag(series[k], day));
  const delay = Math.max(...lag);
  const previous = ageGrowth(prior, day, delay);
  if (lag.includes(null)) return previous;
  const through = last - delay;
  if (through < 126 || (previous && dates[through] < previous.as_of_live))
    return previous;
  const value = growthAt(series, through);
  if (!value || (last - through >= 2 && previous)) return previous;
  const live = dates[through];
  const stored = new Map(
    (previous?.last_12_month_ends ?? []).map((x) => [x.month, x.quad]),
  );
  const history = [];
  let end = null;
  for (const close of monthEnds.filter((d) => d <= live).slice(-12)) {
    const month = close.slice(0, 7);
    // Once a month is closed its classification is independent of later
    // vendor revisions. Missing history never becomes a fabricated quadrant.
    const quad =
      stored.get(month) ?? growthAt(series, indexByDay.get(close))?.quad;
    if (quad) {
      history.push({ month, quad });
      end = close;
    }
  }
  return ageGrowth(
    {
      id: "ca266_growth_dollar",
      tier: "observational",
      allocation_authority_pct: 0,
      as_of_live: live,
      as_of_month_end: end,
      metrics: value.metrics,
      live_quad: value.quad,
      month_end_quad: history.at(-1)?.quad ?? null,
      last_12_month_ends: history,
    },
    day,
  );
}
async function observationYahoo(symbol, day) {
  ensure(symbol==="IWM" || growthSymbols.includes(symbol) || triangleSymbols.includes(symbol));
  const response = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
      symbol +
      "?range=2y&interval=1d&includeAdjustedClose=true&events=div%2Csplits",
  );
  const payload=await response.json(),prices=decodePrices(payload,symbol);
  const adj=payload.chart.result[0].indicators.adjclose?.[0]?.adjclose;
  ensure(Array.isArray(adj)&&adj.length===payload.chart.result[0].timestamp.length);
  return new Map(
    Array.from(prices, ([d, p]) => [d, p.adj]).filter(
      ([d, p]) => d <= day && indexByDay.has(d) && positive(p),
    ),
  );
}
async function observationTiingo(key, day, symbol="UUP") {
  ensure(symbol==="UUP" || triangleSymbols.includes(symbol));
  const start = dates[indexByDay.get(day) - 400];
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 7200);
  try {
    const response = await fetch(
      "https://api.tiingo.com/tiingo/daily/" + symbol + "/prices?startDate=" + start,
      {
        headers: { Authorization: "Token " + key, Accept: "application/json" },
        signal: controller.signal,
        redirect: "error",
      },
    );
    ensure(response.ok);
    const rows = await response.json();
    const result = new Map();
    for (const row of rows) {
      const d = row.date.slice(0, 10);
      if (d > day || !indexByDay.has(d) || !positive(row.adjClose)) continue;
      ensure(!result.has(d));
      result.set(d, row.adjClose);
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}
// Compare the two adjusted 126-session distances, separately from spot-price provenance.
function uupEvidence(proof, selected) {
  if (!proof) return null;
  const y = proof.yahoo_distance_pct;
  const ready = proof.dollar === "Tiingo" && Number.isFinite(y) && Number.isFinite(selected);
  const gap = ready ? Math.abs(selected-y)*100 : null;
  return {...proof, tiingo_distance_pct:proof.dollar==="Tiingo" ? selected : null,
    uup_divergence_bps:gap, uup_divergence_warning:ready ? gap > 150 : null,
    adjustment_review: ready && gap>150 ? "Adjusted histories disagree. Verify the distribution factors." : null,
    threshold_bps:150};
}
function growthEnvelope(saved, day) {
  const value = ageGrowth(saved?.growth_dollar_quad, day);
  return {
    growth_dollar_quad: value,
    verification: value ? uupEvidence(saved.verification, value.metrics.uup_dist_ma126_pct) : null,
  };
}
// The ordinary twelve-ETF reconciliation supplies the XLI and XLU checks.
// One leased UUP history request after 17:30 ET per completed session. The
// correction slot reuses it. Side failures cannot fail the settlement job.
async function growthReading(
  env,
  now,
  sources = { yahoo: observationYahoo, tiingo: observationTiingo },
) {
  const day = sectorDay(now),
    db = env.DB;
  let saved = growthEnvelope(growthSeed, day);
  if (!day || day <= growthSeed.growth_dollar_quad.as_of_live) return saved;
  try {
    const row = await db
      .prepare(
        "SELECT day,started,slot,payload,dollar FROM growth631 WHERE day<=? ORDER BY day DESC LIMIT 1",
      )
      .bind(day)
      .first();
    if (row?.payload) saved = growthEnvelope(JSON.parse(row.payload), day);
    const today = et(now).day,
      slot = today > day ? 2 : checkSlot(day, now);
    const current = row?.day === day;
    if (
      current &&
      row.slot >= slot &&
      (now - row.started < 900 ||
        (saved.growth_dollar_quad?.as_of_live === day &&
          !saved.growth_dollar_quad.stale &&
          (slot === 0 || saved.verification?.checked)))
    )
      return saved;
    const lease = await db
      .prepare(
        "INSERT INTO growth631(day,started,slot,payload) VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET started=excluded.started,slot=excluded.slot WHERE started=? AND started<? AND slot<=excluded.slot",
      )
      .bind(
        day,
        now,
        slot,
        JSON.stringify(saved),
        current ? row.started : -1,
        now - 30,
      )
      .run();
    if (!lease.meta.changes) return saved;
    const dollar =
      current && row.dollar ? new Map(JSON.parse(row.dollar)) : null;
    const claim =
      slot > 0 && env.TIINGO_API_KEY && (!current || row.slot === 0);
    const [xli, xlu, yahoo, usd, proof] = await Promise.all([
      ...growthSymbols.map((k) => sources.yahoo(k, day).catch(() => null)),
      claim
        ? (async()=>{
            const tape=typeof dailyFeeds==="undefined"?null:await dailyFeeds.adjusted(db,"UUP",day).catch(()=>null);
            // A first bootstrap still needs the longer month-end archive.
            return tape&&saved.growth_dollar_quad?.last_12_month_ends?.length===12?tape:
              sources.tiingo(env.TIINGO_API_KEY, day).catch(()=>null);
          })()
        : dollar,
      cachedCheck(db, day, 2).catch(() => null),
    ]);
    if (claim && usd)
      await db
        .prepare("UPDATE growth631 SET dollar=? WHERE day=? AND started=?")
        .bind(JSON.stringify([...usd]), day, now)
        .run();
    // An older vendor response can flag a lag but cannot roll back the
    // latest saved observation, even during a same-session correction.
    const lag = Math.max(
      ...[xli, xlu, yahoo, usd].filter(Boolean).map((p) => growthLag(p, day)),
    );
    if (lag >= 2) {
      saved.growth_dollar_quad = ageGrowth(saved.growth_dollar_quad, day, lag);
      await db
        .prepare("UPDATE growth631 SET payload=? WHERE day=? AND started=?")
        .bind(JSON.stringify(saved), day, now)
        .run();
      return saved;
    }
    const sectors = ["XLI", "XLU"].map((k) =>
      proof?.checks?.find((x) => x.symbol === k),
    );
    if (sectors.some((r) => r?.divergent || r?.bps > 25)) return saved;
    // Keep an entire adjusted series from one provider. Never splice levels
    // across an ex-date. Check the dollar close on the same 25 bp ETF basis.
    const paired = positive(yahoo?.get(day)) && positive(usd?.get(day));
    if (paired && Math.abs(percentChange(yahoo.get(day), usd.get(day))) > 0.25)
      return saved;
    if (!xli || !xlu || !yahoo) return saved;
    const checked =
      paired && sectors.every((r) => sameSession(r, day) && !r.pending.length);
    const series = { XLI: xli, XLU: xlu, UUP: usd ?? yahoo };
    const prior = saved.growth_dollar_quad;
    const reading = growthQuad(series, day, prior);
    if (!reading || reading.as_of_live !== day || !positive(yahoo.get(day)))
      return saved;
    const other = paired
      ? growthAt({ ...series, UUP: yahoo }, indexByDay.get(day))
      : null;
    const result = {
      growth_dollar_quad: reading,
      verification: {
        checked,
        dollar: usd ? "Tiingo" : "Yahoo Finance",
        yahoo_field:"indicators.adjclose[0].adjclose",
        tiingo_field:usd?"adjClose":null,
        yahoo_distance_pct: other?.metrics.uup_dist_ma126_pct ?? null,
      },
    };
    await db
      .prepare("UPDATE growth631 SET payload=? WHERE day=? AND started=?")
      .bind(JSON.stringify(result), day, now)
      .run();
    return growthEnvelope(result, day);
  } catch {
    return saved;
  }
}
