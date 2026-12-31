// The volatility curve has its own observation cache. Its only link to
// allocation is a SELECT on the same day's published Month-End result.
// Keep the last valid date and label. Never attach an old ratio to a new date.
function curveHold(prior, day, error = false, lag = 0) {
  const empty = {
    id: "vix_curve_radar",
    tier: "observational",
    allocation_authority_pct: 0,
    as_of_live: null,
    as_of_month_end: null,
    live_state: null,
    month_end_state: null,
    metrics: {
      vix_close: null,
      vix3m_close: null,
      vix_ratio: null,
      delta_5d: null,
    },
    trailing_30d: [],
  };
  const last = prior?.as_of_live <= day ? prior : empty;
  const age = indexByDay.get(day) - indexByDay.get(last.as_of_live);
  const stale_days = Math.max(
    lag,
    last.stale_days || 0,
    Number.isFinite(age) ? age : 0,
  );
  const failed = error || !last.as_of_live;
  const stale = failed || stale_days >= 2;
  return {
    ...last,
    stale_days,
    stale,
    status: failed ? "error" : stale ? "stale" : "ok",
  };
}
function curveResult(vix, term, day, prior = null) {
  const end = indexByDay.get(day);
  if (end === undefined) return null;
  const ratioAt = (i) => curveRatio(vix?.get(dates[i]), term?.get(dates[i]));
  // An explicit invalid print is a data error, distinct from a missing date.
  const invalid = [vix, term].some((m) => m?.has(day) && !positive(m.get(day)));
  let t = end;
  while (t >= 0 && !ratioAt(t)) t--;
  const lag = t < 0 ? 0 : end - t;
  if (invalid || t < 0 || (lag && prior?.as_of_live))
    return curveHold(
      prior,
      day,
      invalid || (!!vix?.has(day) && !!term?.has(day)),
      lag,
    );
  const live = dates[t],
    ratio = ratioAt(t),
    previous = ratioAt(t - 5);
  const trailing_30d = [];
  // Break the plot at missing sessions. Never compress a hole into a 5-day change.
  for (let i = Math.max(0, t - 29); i <= t; i++) {
    const value = ratioAt(i);
    if (value !== null) trailing_30d.push({ date: dates[i], ratio: value });
  }
  const month = monthEnds.findLast((d) => d <= live);
  const monthState =
    month && month === prior?.as_of_month_end
      ? prior.month_end_state
      : curveState(ratioAt(indexByDay.get(month)));
  return {
    id: "vix_curve_radar",
    tier: "observational",
    allocation_authority_pct: 0,
    status: lag >= 2 ? "stale" : "ok",
    stale: lag >= 2,
    stale_days: lag,
    as_of_live: live,
    as_of_month_end: monthState ? month : null,
    metrics: {
      vix_close: vix.get(live),
      vix3m_close: term.get(live),
      vix_ratio: ratio,
      delta_5d: previous === null ? null : ratio - previous,
    },
    live_state: curveState(ratio),
    month_end_state: monthState,
    trailing_30d,
  };
}
function curveYahooRows(payload, symbol, day) {
  const data = payload.chart.result[0];
  ensure(data.meta.symbol === symbol && data.meta.instrumentType === "INDEX");
  const rows = new Map(),
    closes = data.indicators.quote[0].close;
  for (const [i, stamp] of data.timestamp.entries()) {
    const d = iso(stamp);
    if (!indexByDay.has(d) || d > day) continue;
    ensure(!rows.has(d));
    const n = closes[i];
    // Yahoo transports the published two-decimal Cboe closes as binary32.
    rows.set(d, Number.isFinite(n) ? Number(n.toFixed(2)) : null);
  }
  return rows;
}
function curveCboeRows(csv, day) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const fields = header.toUpperCase().split(","),
    col = fields.indexOf("CLOSE");
  ensure(fields[0] === "DATE" && col > 0);
  const min = dates[indexByDay.get(day) - 29];
  const rows = new Map();
  for (const line of lines) {
    const cells = line.split(",");
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0]);
    if (!match) continue;
    const d = match[3] + "-" + match[1] + "-" + match[2];
    if (d > day || d < min || !indexByDay.has(d)) continue;
    ensure(!rows.has(d));
    rows.set(d, cells[col]?.trim() ? Number(cells[col]) : null);
  }
  return rows;
}
async function curveGet(symbol, day, cboe) {
  ensure(["^VIX", "^VIX3M"].includes(symbol));
  const url = cboe
    ? "https://cdn-api.cboe.com/api/global/us_indices/daily_prices/" +
      symbol.slice(1) +
      "_History.csv"
    : "https://query1.finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(symbol) +
      "?interval=1d&range=6mo";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6200);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "error",
      headers: { "User-Agent": "Market-Regime-HQ/6.3.3" },
    });
    ensure(response.ok);
    return cboe
      ? curveCboeRows(await response.text(), day)
      : curveYahooRows(await response.json(), symbol, day);
  } finally {
    clearTimeout(timer);
  }
}
async function curveSeries(symbol, day, get, env) {
  const rows = new Map(await get(symbol, day, true).catch(() => null));
  const i = indexByDay.get(day);
  const window = dates.slice(i - 29, i + 1);
  let source = "Cboe";
  const missing = () => window.some(d => !rows.has(d));
  const fill = (series, provider) => {
    for (const d of window) {
      if (rows.has(d) || !positive(series?.get(d))) continue;
      rows.set(d, series.get(d));
      if (d === day) source = provider;
    }
  };
  // Never substitute yesterday's VIX for a missing close. An explicitly
  // invalid Cboe close still freezes the curve under the original rule.
  if (missing() && symbol === "^VIX" && env.FRED_API_KEY?.trim()) {
    try {
      const back = await publications701.load("VIXCLS",env.DB,{apiKey:env.FRED_API_KEY});
      fill(macroFred(back.csv, "VIXCLS"), "FRED VIXCLS");
    } catch { /* one independent backup remains */ }
  }
  if (missing()) fill(await get(symbol, day, false).catch(() => null), "Yahoo Finance");
  return { rows, source };
}
// Refresh on the normal close jobs or on demand. One lease per market date.
// sectorDay uses the exchange close + 15 minutes, including shortened sessions.
async function curveReading(env, now, get = curveGet) {
  const day = sectorDay(now),
    db = env.DB;
  const seed = curveSeed.vix_curve_radar;
  if (!day || day < seed.as_of_live) return { vix_curve_radar: null };
  let saved = curveSeed;
  if (day > seed.as_of_live) {
    try {
      const row = await db
        .prepare(
          "SELECT day,started,payload FROM curve633 WHERE day<=? ORDER BY day DESC LIMIT 1",
        )
        .bind(day)
        .first();
      if (row) saved = JSON.parse(row.payload);
      const old = saved.vix_curve_radar;
      const current = row?.day === day;
      if (
        current &&
        ((old.as_of_live === day && old.status === "ok") ||
          now - row.started < 900)
      )
        return saved;
      const hold = { ...saved, vix_curve_radar: curveHold(old, day) };
      const lease = await db
        .prepare(
          "INSERT INTO curve633(day,started,payload) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET started=excluded.started WHERE started=? AND started<=?",
        )
        .bind(
          day,
          now,
          JSON.stringify(hold),
          current ? row.started : -1,
          now - 900,
        )
        .run();
      if (!lease.meta.changes) return hold;
      const [front, term] = await Promise.all(
        ["^VIX", "^VIX3M"].map((k) => curveSeries(k, day, get, env)),
      );
      const value = curveResult(front.rows, term.rows, day, old);
      const result = {
        vix_curve_radar: value,
        sources:
          value.as_of_live === day
            ? { vix_close: front.source, vix3m_close: term.source }
            : saved.sources,
      };
      await db
        .prepare("UPDATE curve633 SET payload=? WHERE day=? AND started=?")
        .bind(JSON.stringify(result), day, now)
        .run();
      return result;
    } catch {
      return {
        ...saved,
        vix_curve_radar: curveHold(saved.vix_curve_radar, day, true),
      };
    }
  }
  return saved;
}
// Read the matching sealed Core result separately on every request. The two
// closes can arrive in either order. Never sync, lock or recalculate Core here.
async function curveEnvelope(env, now) {
  const result = await curveReading(env, now),
    g = result.vix_curve_radar;
  if (!g) return result;
  let lights = null;
  if (!g.stale && g.stale_days === 0) {
    try {
      const row = await env.DB.prepare(
        "SELECT projected_share_pct AS projection FROM ledger46 WHERE reading_date_et=? AND mode='base_me' AND row_sha256 IS NOT NULL ORDER BY row_id DESC LIMIT 1",
      )
        .bind(g.as_of_live)
        .first();
      if ([0, 50, 100].includes(row?.projection)) lights = row.projection / 50;
    } catch {
      /* A missing Core close suppresses only the comparison. */
    }
  }
  return {
    ...result,
    vix_curve_radar: {
      ...g,
      core_lights: lights,
      cross_read_key: curveCross(g.metrics.vix_ratio, lights),
    },
  };
}
