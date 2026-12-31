// Independent observation. No allocation, model or ledger dependencies.
const triangleSymbols = ["SPY", "IEF", "GLD"];
function trianglePearson(a, b) {
  if (
    a.length !== 64 ||
    b.length !== 64 ||
    a.every((v) => v === a[0]) ||
    b.every((v) => v === b[0])
  )
    return null;
  const mean = (x) => x.reduce((s, v) => s + v, 0) / 64;
  const ma = mean(a),
    mb = mean(b);
  let xx = 0,
    yy = 0,
    xy = 0;
  for (let i = 0; i < 64; i++) {
    const x = a[i] - ma,
      y = b[i] - mb;
    xx += x * x;
    yy += y * y;
    xy += x * y;
  }
  const rho = xy / Math.sqrt(xx * yy);
  return Number.isFinite(rho) ? Math.max(-1, Math.min(1, rho)) : null;
}
// t-64 ... t are 65 *consecutive* closes. Do not fill or compact gaps.
// Reuse returns by trading date across overlapping windows in one read.
function triangleWindows(series, book = stressSeed) {
  const cash = new Map(book.dates.map((d, j) => [d, book.cash[j]]));
  const intervals = new Map();
  // Use the same vendor, month pairs and net cash series for both assets.
  function month(from, to) {
    if (intervals.has(to)) return intervals.get(to);
    const returns = [];
    for (const ticker of triangleSymbols) {
      const a = series[ticker].get(from), b = series[ticker].get(to);
      if (!positive(a) || !positive(b)) return null;
      returns.push(b / a - 1);
    }
    let wealth = 1;
    for (let j = indexByDay.get(from) + 1; j <= indexByDay.get(to); j++) {
      const rate = cash.get(dates[j]);
      if (!Number.isFinite(rate)) return null;
      wealth *= 1 + rate;
    }
    const value = {returns, cash: wealth - 1};
    intervals.set(to, value);
    return value;
  }
  function downside(bars, end) {
    const spy = bars[0], order = spy.map((_, i) => i).sort((a, b) => spy[a] - spy[b]);
    const down = order.filter((i) => spy[i] < 0);
    const worst = order.slice(0, Math.ceil(spy.length * 0.1));
    const closes = monthEnds.filter((d) => d <= dates[end]).slice(-13);
    const months = closes.slice(1).map((to, j) => month(closes[j], to)).filter(Boolean);
    const losses = months.filter((m) => m.returns[0] < 0);
    const mean = (x, ids) => ids.reduce((a, i) => a + x[i], 0) / ids.length;
    function asset(k) {
      const y = bars[k];
      let beta = null;
      if (down.length > 1 && down.some((i) => spy[i] !== spy[down[0]])) {
        const x0 = mean(spy, down), y0 = mean(y, down);
        const cov = down.reduce((s, i) => s + (spy[i] - x0) * (y[i] - y0), 0);
        const variance = down.reduce((s, i) => s + (spy[i] - x0) ** 2, 0);
        if (Number.isFinite(cov / variance)) beta = cov / variance;
      }
      // Leave the registered 64-return beta and seven-day mean unchanged.
      // The single-day diagnostic uses the final 63 paired returns only.
      const single = order.find(i=>i>=spy.length-63);
      return {beta, worst_mean_pct: 100 * mean(y, worst),
        ...(k===1?{ief_single_worst_day:100*y[single],ief_worst_date:dates[end-spy.length+1+single]}:{}),
        cash_wins: losses.filter((m) => m.returns[k] > m.cash).length};
    }
    return {down_sessions: down.length, worst_sessions: worst.length,
      matched_months: months.length, down_months: losses.length,
      IEF: asset(1), GLD: asset(2)};
  }
  const cache = triangleSymbols.map(() => new Map());
  return function at(end) {
    if (end < 64 || !dates[end] || dates[end - 64] < "2004-11-18") return null;
    const bars = [[], [], []];
    for (let i = end - 63; i <= end; i++)
      for (const [k, symbol] of triangleSymbols.entries()) {
        if (!cache[k].has(i)) {
          const a = series[symbol]?.get(dates[i - 1]),
            b = series[symbol]?.get(dates[i]);
          if (!positive(a) || !positive(b)) return null;
          cache[k].set(i, percentChange(b, a) / 100);
        }
        bars[k].push(cache[k].get(i));
      }
    const bonds = trianglePearson(bars[0], bars[1]),
      gold = trianglePearson(bars[0], bars[2]),
      pair = trianglePearson(bars[1], bars[2]);
    if (bonds == null || gold == null || pair == null) return { error: true };
    return {
      state: triangleState(bonds, gold),
      corr_spy_ief: bonds,
      corr_spy_gld: gold,
      corr_ief_gld: pair,
      downside: downside(bars, end),
    };
  };
}
function ageTriangle(g, day, lag = 0) {
  if (
    !g ||
    !indexByDay.has(day) ||
    !indexByDay.has(g.as_of_live) ||
    g.as_of_live > day
  )
    return null;
  const stale_days = Math.max(
    lag,
    g.stale_days,
    indexByDay.get(day) - indexByDay.get(g.as_of_live),
  );
  const stale = stale_days >= 2;
  return { ...g, stale_days, stale, status: stale ? "stale" : g.status };
}
function triangleResult(series, day, prior = null, book = stressSeed) {
  const end = indexByDay.get(day);
  if (end === undefined) return null;
  const lags = triangleSymbols.map((k) => growthLag(series[k], day));
  const lag = Math.max(...lags);
  const saved = ageTriangle(prior, day, lag);
  if (lags.includes(null) || (lag > 0 && saved)) return saved;
  const t = end - lag,
    live = dates[t],
    at = triangleWindows(series, book);
  const now = at(t);
  if (!now) return null;
  const previous = at(t - 63);
  const locked = new Map(
    (saved?.last_12_month_ends ?? []).map((h) => [h.month, h]),
  );
  const history = [];
  let last = null;
  for (const close of monthEnds.filter((d) => d <= live).slice(-12)) {
    const month = close.slice(0, 7);
    const point = locked.get(month) ?? at(indexByDay.get(close));
    if (point?.state) {
      history.push({ month, ...point });
      last = close;
    }
  }
  const delta = (field) =>
    now.error || !previous?.state ? null : now[field] - previous[field];
  return ageTriangle(
    {
      id: "corr_triangle_63d",
      tier: "observational",
      allocation_authority_pct: 0,
      status: now.error ? "error" : "ok",
      stale: false,
      stale_days: 0,
      as_of_live: live,
      as_of_month_end: last,
      metrics: {
        corr_spy_ief_63d: now.corr_spy_ief ?? null,
        corr_spy_gld_63d: now.corr_spy_gld ?? null,
        corr_ief_gld_63d: now.corr_ief_gld ?? null,
        delta_ief_gld_vs_63d_ago: delta("corr_ief_gld"),
        delta_spy_ief_vs_63d_ago: delta("corr_spy_ief"),
        delta_spy_gld_vs_63d_ago: delta("corr_spy_gld"),
      },
      downside: now.downside ?? null,
      gold_pct: goldAverage67(series.GLD,dates[t]),
      live_state: now.state ?? null,
      month_end_state: history.at(-1)?.state ?? null,
      last_12_month_ends: history,
    },
    day,
  );
}
function trianglePair(yahoo, tiingo, day) {
  return triangleSymbols.every(
    (k) =>
      positive(yahoo[k]?.get(day)) &&
      positive(tiingo[k]?.get(day)) &&
      Math.abs(percentChange(yahoo[k].get(day), tiingo[k].get(day))) <=
        (k === "SPY" ? 0.1 : 0.25),
  );
}
function triangleEnvelope(saved, day) {
  const g = ageTriangle(saved?.corr_triangle, day);
  return { corr_triangle: g, verification: g ? saved.verification : null };
}
// The close+15 read is Yahoo. Claim one independent set of adjusted Tiingo
// histories per NYSE date after 17:30 ET. Never mix vendors within a window.
async function triangleReading(
  env,
  now,
  sources = { yahoo: observationYahoo, tiingo: observationTiingo },
) {
  const day = sectorDay(now),
    db = env.DB;
  let saved = triangleEnvelope(triangleSeed, day);
  if (!day || day <= triangleSeed.corr_triangle.as_of_live) return saved;
  try {
    const row = await db
      .prepare(
        "SELECT day,started,paired,payload FROM triangle632 WHERE day<=? ORDER BY day DESC LIMIT 1",
      )
      .bind(day)
      .first();
    if (row?.payload) {
      const cached = JSON.parse(row.payload);
      // An older two-leg cache cannot establish the third correlation.
      if ("corr_ief_gld_63d" in (cached.corr_triangle?.metrics ?? {}))
        saved = triangleEnvelope(cached, day);
    }
    const current = row?.day === day;
    const claim =
      !!env.TIINGO_API_KEY &&
      (!current || !row.paired) &&
      (et(now).day > day || checkSlot(day, now) > 0);
    const g = saved.corr_triangle;
    if (
      current &&
      !claim &&
      (now - row.started < 900 || (g?.as_of_live === day && g.status === "ok"))
    )
      return saved;
    const lease = await db
      .prepare(
        "INSERT INTO triangle632(day,started,paired,payload) VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET started=excluded.started,paired=excluded.paired WHERE started=? AND started<? AND paired<=excluded.paired",
      )
      .bind(
        day,
        now,
        Number(claim || (current && row.paired)),
        JSON.stringify(saved),
        current ? row.started : -1,
        now - 30,
      )
      .run();
    if (!lease.meta.changes) return saved;
    const load = async (fn) =>
      Object.fromEntries(
        await Promise.all(
          triangleSymbols.map(async (k) => [k, await fn(k).catch(() => null)]),
        ),
      );
    const [yahoo, tiingo] = await Promise.all([
      load((k) => sources.yahoo(k, day)),
      claim ? load(async k=>{
        const tape=typeof dailyFeeds==="undefined"?null:await dailyFeeds.adjusted(db,k,day).catch(()=>null);
        return tape?.size>=128&&g?.last_12_month_ends?.length===12?tape:sources.tiingo(env.TIINGO_API_KEY,day,k);
      }) : null,
    ]);
    const lag = Math.max(
      ...[...Object.values(yahoo), ...Object.values(tiingo ?? {})]
        .filter(Boolean)
        .map((x) => growthLag(x, day)),
    );
    const hasBoth =
      tiingo &&
      triangleSymbols.every(
        (k) => positive(tiingo[k]?.get(day)) && positive(yahoo[k]?.get(day)),
      );
    const checked = !!hasBoth && trianglePair(yahoo, tiingo, day);
    let result = saved;
    if (lag >= 2) {
      result = triangleEnvelope(
        { ...saved, corr_triangle: ageTriangle(g, day, lag) },
        day,
      );
    } else if (hasBoth && !checked) {
      result = {
        corr_triangle: g,
        verification: {
          checked: false,
          source: saved.verification?.source,
          divergent: true,
        },
      };
    } else {
      const {book} = await readStressBook(db).catch(() => ({book: stressSeed}));
      const reading = triangleResult(checked ? tiingo : yahoo, day, g, book);
      if (
        reading &&
        reading.as_of_live === day &&
        triangleSymbols.every((k) => positive(yahoo[k]?.get(day)))
      ) {
        result = {
          corr_triangle: reading,
          verification: {
            checked,
            source: checked ? "Tiingo" : "Yahoo Finance",
          },
        };
      }
    }
    await db
      .prepare("UPDATE triangle632 SET payload=? WHERE day=? AND started=?")
      .bind(JSON.stringify(result), day, now)
      .run();
    return result;
  } catch {
    return saved;
  }
}
