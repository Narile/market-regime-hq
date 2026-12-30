// Reporting only. No dependency on allocation, settlement or attention state.
const liquiditySample = "11.7y history (2015–2026)";
const contextOnly = { tier: "observational", allocation_authority_pct: 0 };
function panelAge(day, lag) {
  return {
    ...contextOnly,
    as_of_live: day,
    lag_sessions: lag,
    halted: lag >= 2,
    eligible: lag === 0,
    state: lag >= 2 ? "STALE_HALTED" : lag ? "HISTORY_ONLY" : "ELIGIBLE",
  };
}
function breadthState(p) {
  return p >= 0 ? "BROAD_ON" : "NARROW_STRESS";
}
function smallPanel(day, change, month, lag = 0) {
  return {
    ...panelAge(day, lag),
    as_of_month_end: month?.day ?? null,
    metrics: { iwm_spy_63d_pct: change, broad_on: change >= 0 },
    live_state: breadthState(change),
    month_end_state: month ? breadthState(month.change) : null,
  };
}
function goldQuad(usd, gold) {
  return usd ? (gold > 0 ? "Q3" : "Q4") : gold > 0 ? "Q1" : "Q2";
}
function metalPanel(day, dollar, gold, month, lag = 0) {
  // Use the other tile's observed sign, including exact ties, before any display rounding.
  const { usd_up, uup_dist_ma126_pct } = dollar,
    live_quad = goldQuad(usd_up, gold);
  return {
    ...panelAge(day, lag),
    as_of_month_end: month?.day ?? null,
    metrics: {
      uup_dist_ma126_pct,
      usd_up,
      gld_dist_ma126_pct: gold,
      gld_up: gold > 0,
    },
    live_quad,
    month_end_quad: month?.quad ?? null,
    stress_active: live_quad === "Q3",
  };
}
function dateShift67(d, n) {
  return new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
}
function liquidityPanel(observation, lastPrint, utc, week) {
  const [day, btc_close, btc_ma200, bar] = observation;
  const liq_on = btc_close >= btc_ma200;
  // Session bar age and the seven-day source heartbeat are distinct on holidays.
  const age = (day) => (Date.parse(utc) - Date.parse(day)) / 86400000;
  const lag_calendar_days = age(bar);
  const feed_lag_calendar_days = age(lastPrint);
  return {
    ...contextOnly,
    as_of_live: day,
    as_of_btc_utc: lastPrint,
    bar_date_utc: bar,
    available_at_utc: dateShift67(bar, 1) + "T00:00:00Z",
    lag_calendar_days,
    availability_lag_calendar_days: age(dateShift67(bar, 1)),
    feed_lag_calendar_days,
    halted: feed_lag_calendar_days > 3,
    metrics: {
      btc_close,
      btc_ma200,
      btc_dist_ma200_pct: 100 * (btc_close / btc_ma200 - 1),
      liq_on,
    },
    live_state: liq_on ? "LIQ_EXPANSION" : "LIQ_CONTRACTION",
    as_of_week_end: week?.[0] ?? null,
    week_end_state: week
      ? week[1] >= week[2]
        ? "LIQ_EXPANSION"
        : "LIQ_CONTRACTION"
      : null,
    sample_badge: liquiditySample,
  };
}
// Yahoo stamps each daily candle at its UTC open. Its Eastern evening label
// is a session identifier only. Require the *end* of the candle before use.
function completeCoinBars(chart, utc) {
  const r = chart?.chart?.result?.[0];
  if (r?.meta?.symbol !== "BTC-USD" || r.meta.currency !== "USD")
    throw Error("BTC-USD feed mismatch");
  const map = new Map();
  for (const [i, t] of r.timestamp.entries()) {
    if (!Number.isInteger(t) || t % 86400 !== 0) continue;
    const d = new Date(t * 1000).toISOString().slice(0, 10),
      p = r.indicators.quote[0].close[i];
    if (d >= utc || !Number.isFinite(p) || p <= 0) continue;
    if (map.has(d)) throw Error("Duplicate Bitcoin close");
    map.set(d, p);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b));
}
function coinSeries(calendar, bars) {
  // One observation per exchange session. Carry the most recent completed
  // date forward across missing labels. A weekend never gets a vote of its own.
  const points = [],
    window = [];
  let i = 0,
    last;
  for (const day of calendar) {
    const paired = dateShift67(day, 1);
    while (i < bars.length && bars[i][0] <= paired) last = bars[i++];
    if (!last || last[0] < dateShift67(paired, -3)) {
      window.length = 0;
      continue;
    }
    window.push(last[1]);
    if (window.length > 200) window.shift();
    if (window.length === 200 && last[0] === paired) {
      const avg = window.every((p) => p === last[1])
        ? last[1]
        : window.reduce((x, y) => x + y, 0) / 200;
      points.push([day, last[1], avg, last[0]]);
    }
  }
  return points;
}
function visibleLiquidity(points, lastPrint, utc, through) {
  const ready = (p) => p[0] <= through && p[3] < utc;
  const item = points.findLast(ready);
  if (!item || !lastPrint || lastPrint >= utc) return null;
  const monday = dateShift67(
    item[0],
    -((new Date(item[0]).getUTCDay() + 6) % 7),
  );
  const week = points.findLast(
    (p) => ready(p) && (p[0] < monday || new Date(p[0]).getUTCDay() === 5),
  );
  return liquidityPanel(item, lastPrint, utc, week);
}
