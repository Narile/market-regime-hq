let request67 = 0;
function accepted67(key, r) {
  const iso = (d) =>
    typeof d === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d));
  const m = r?.metrics,
    finite = Number.isFinite;
  if (
    !m ||
    r.allocation_authority_pct !== 0 ||
    r.tier !== "observational" ||
    !indexByDay.has(r.as_of_live) ||
    !iso(r.as_of_live)
  )
    return null;
  if (key === "coin") {
    if(Date.parse(r.available_at_utc)>Date.now())return null;
    if (
      !iso(r.as_of_btc_utc) ||
      !iso(r.bar_date_utc) ||
      r.bar_date_utc > r.as_of_btc_utc ||
      r.available_at_utc !== dateShift67(r.bar_date_utc, 1) + "T00:00:00Z" ||
      !Number.isInteger(r.lag_calendar_days) ||
      r.lag_calendar_days < 0 ||
      !Number.isInteger(r.feed_lag_calendar_days) ||
      r.feed_lag_calendar_days < 0 ||
      r.lag_calendar_days !== r.feed_lag_calendar_days +
        (Date.parse(r.as_of_btc_utc) - Date.parse(r.bar_date_utc)) / 86400000 ||
      r.halted !== r.feed_lag_calendar_days > 3 ||
      ![m.btc_close, m.btc_ma200, m.btc_dist_ma200_pct].every(finite) ||
      m.btc_close <= 0 ||
      m.btc_ma200 <= 0 ||
      m.liq_on !== m.btc_close >= m.btc_ma200 ||
      r.live_state !== (m.liq_on ? "LIQ_EXPANSION" : "LIQ_CONTRACTION") ||
      Math.abs(m.btc_dist_ma200_pct - 100 * (m.btc_close / m.btc_ma200 - 1)) >
        0.001 ||
      (r.as_of_week_end != null &&
        (!iso(r.as_of_week_end) || r.as_of_week_end > r.as_of_live))
    )
      return null;
  } else {
    if (
      !Number.isInteger(r.lag_sessions) ||
      r.lag_sessions < 0 ||
      r.halted !== (r.lag_sessions >= 2) ||
      (r.as_of_month_end != null &&
        (!iso(r.as_of_month_end) || r.as_of_month_end > r.as_of_live))
    )
      return null;
    if (key === "small") {
      if (
        !finite(m.iwm_spy_63d_pct) ||
        m.iwm_spy_63d_pct <= -100 ||
        m.broad_on !== m.iwm_spy_63d_pct >= 0 ||
        r.live_state !== breadthState(m.iwm_spy_63d_pct) ||
        ![null, "BROAD_ON", "NARROW_STRESS"].includes(r.month_end_state)
      )
        return null;
    } else if (
      ![m.gld_dist_ma126_pct, m.uup_dist_ma126_pct].every(
        (x) => finite(x) && x > -100,
      ) ||
      m.usd_up !== m.uup_dist_ma126_pct > 0 ||
      m.gld_up !== m.gld_dist_ma126_pct > 0 ||
      r.live_quad !== goldQuad(m.usd_up, m.gld_dist_ma126_pct) ||
      r.stress_active !== (r.live_quad === "Q3") ||
      ![null, "Q1", "Q2", "Q3", "Q4"].includes(r.month_end_quad)
    )
      return null;
  }
  return r;
}
async function fetchContext67() {
  const token = ++request67;
  const pairs = await Promise.all(
    Object.entries({
      small: "smallcap-breadth",
      metal: "dollar-gold-quad",
      coin: "btc-liquidity",
    }).map(async ([key, path]) => {
      try {
        const res = await fetch(closeURL704("/api/" + path), {
          cache: "no-store",
          signal: hqDeadline(14000),
        });
        if (res.ok) return [key, accepted67(key, await res.json())];
      } catch {}
      return [key, null];
    }),
  );
  if (token !== request67) return;
  contextReadings = Object.fromEntries(pairs);
  if (bundle || quarantineReason) paintLiveIntel();
}
