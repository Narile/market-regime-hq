// Calendar-indexed columns, including empty slots for missing scheduled closes.
// A selection does two binary searches and touches at most 12 months and 63 days.
function createObservationalArchive(seed, captured, replay) {
  const calendar = seed.dates,
    keys = ["growth", "triangle", "curve", "slope"];
  ensure(seed.format === 1 && seed.engineVersion === "v4.6.5");
  ensure(calendar.every((d, i) => !i || calendar[i - 1] < d));
  for (const k of keys) ensure(seed[k].length === calendar.length);
  const end = indexByDay.get(calendar.at(-1));
  ensure(
    end != null &&
      dates
        .slice(0, end + 1)
        .every((d, i) => calendar[calendar.length - 1 - end + i] === d),
  );
  const additions = new Map(captured.map((c) => [c.day, c.panels]));
  for (let i = end + 1; i <= replay.end; i++) {
    const d = dates[i],
      record = additions.get(d);
    calendar.push(d);
    for (const key of keys) seed[key].push(record?.[key] ?? null);
  }
  const first = calendar.find((d) => d >= "2005-01-01"),
    last = calendar.at(-1);
  const months = [];
  calendar.forEach((d, i) => {
    const next = calendar[i + 1] ?? dates[replay.end + 1];
    if (next && next.slice(0, 7) !== d.slice(0, 7)) months.push(i);
  });
  function floor(list, target) {
    let l = 0,
      r = list.length;
    while (l < r) {
      const m = (l + r) >>> 1;
      if (list[m] <= target) l = m + 1;
      else r = m;
    }
    return l - 1;
  }
  function snap(d) {
    ensure(
      /^\d{4}-\d\d-\d\d$/.test(d) &&
        d >= first &&
        d <= last &&
        Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().slice(0, 10) === d,
      "Outside available dates",
    );
    return calendar[floor(calendar, d)];
  }
  function steps(day) {
    const i = floor(calendar, day),
      j = floor(months, i);
    return {
      prevDay: calendar[i - 1],
      nextDay: calendar[i + 1],
      prevMonth: calendar[months[months[j] === i ? j - 1 : j]],
      nextMonth: calendar[months[j + 1]],
    };
  }
  const rate = (i, key) => {
    const a = seed.slope[i];
    return (
      a && {
        date: calendar[i - a[key + 3]],
        value: a[key] / (key === 2 ? 1000 : 100),
      }
    );
  };
  const path = (i) =>
    seed.slope[i] && {
      date: calendar[i],
      dc: seed.slope[i][6] / 100,
      dr: seed.slope[i][7] / 1000,
    };
  function yieldCurve(i) {
    const now = path(i),
      start = i - 63;
    if (!now || !seed.slope[start]) return null;
    const T10Y2Y = rate(i, 0),
      T10Y3M = rate(i, 1),
      TNX = rate(i, 2);
    const tail = [];
    for (let k = i - 62; k <= i; k++) if (seed.slope[k]) tail.push(path(k));
    const { dc, dr, date } = now;
    return {
      as_of: date,
      checked_through: date,
      T10Y2Y,
      T10Y3M,
      TNX,
      dc,
      dr,
      tail,
      baseline: {
        session: calendar[start],
        T10Y2Y: rate(start, 0),
        TNX: rate(start, 2),
      },
      quadrant: slopeQuadrant(dc, dr),
      shape: slopeShape(T10Y2Y.value, T10Y3M.value),
    };
  }
  function ratio(i) {
    const p = seed.curve[i];
    return p && p[0] > 0 && p[1] > 0
      ? curveRatio(p[0] / 100, p[1] / 100)
      : null;
  }
  function fastCrash(i, me) {
    const r = ratio(i);
    if (!r) return null;
    const prev = ratio(i - 5),
      [spot, term, s1, s2] = seed.curve[i],
      trailing_30d = [];
    for (let j = i - 29; j <= i; j++) {
      const n = ratio(j);
      if (n) trailing_30d.push({ date: calendar[j], ratio: n });
    }
    const lights = replay.baseLights(calendar[i]);
    return {
      live_state: curveState(r),
      month_end_state: curveState(ratio(me)),
      core_lights: lights,
      cross_read_key: curveCross(r, lights),
      trailing_30d,
      sources: {
        vix_close: s1 === 2 ? "FRED VIXCLS" : s1 ? "Cboe" : "Yahoo Finance",
        vix3m_close: s2 ? "Cboe" : "Yahoo Finance",
      },
      metrics: {
        vix_close: spot / 100,
        vix3m_close: term / 100,
        vix_ratio: r,
        delta_5d: prev ? r - prev : null,
      },
    };
  }
  const month = (j) => calendar[j].slice(0, 7);
  function growth(i, me, closes) {
    const a = seed.growth[i];
    if (!a) return null;
    const quad = (j) => (seed.growth[j] ? "Q" + seed.growth[j][0] : null);
    return {
      live_quad: quad(i),
      month_end_quad: quad(me),
      dollar: a[3] ? "Tiingo" : "Yahoo Finance",
      metrics: {
        xli_xlu_63d_pct: a[1] / 1e4,
        uup_dist_ma126_pct: a[2] / 1e4,
        cyc_up: a[0] <= 2,
        usd_up: a[0] === 2 || a[0] === 4,
      },
      last_12_month_ends: closes
        .filter(quad)
        .map((j) => ({ month: month(j), quad: quad(j) })),
    };
  }
  function triangle(i, me, closes) {
    const a = seed.triangle[i],
      prev = seed.triangle[i - 63];
    if (!a) return null;
    function point(j) {
      const t = seed.triangle[j];
      const asset = (k) => ({
        beta: t[k] == null ? null : t[k] / 1e4,
        worst_mean_pct: t[k + 1] / 1e4,
        cash_wins: t[k + 2],
      });
      return {
        month: month(j),
        state: t[13],
        corr_spy_ief: t[0] / 1e4,
        corr_spy_gld: t[1] / 1e4,
        corr_ief_gld: t[2] / 1e4,
        downside: {
          down_sessions: t[3],
          worst_sessions: 7,
          matched_months: t[4],
          down_months: t[5],
          IEF: asset(6),
          GLD: asset(9),
        },
      };
    }
    const metrics = {};
    for (const [k, pair] of ["spy_ief", "spy_gld", "ief_gld"].entries()) {
      metrics["corr_" + pair + "_63d"] = a[k] / 1e4;
      metrics["delta_" + pair + "_vs_63d_ago"] = prev
        ? (a[k] - prev[k]) / 1e4
        : null;
    }
    // Keep the handoff's three-way export separate from the audited five-way display.
    return {
      metrics,
      live_state: a[13],
      state: ["BOND_HEDGE", "GOLD_HEDGE", "CO_MOVE"][a[14]],
      source: a[12] ? "Tiingo" : "Yahoo Finance",
      month_end_state: seed.triangle[me]?.[13] ?? null,
      downside: point(i).downside,
      last_12_month_ends: closes.filter((j) => seed.triangle[j]).map(point),
    };
  }
  function getObservationalPanelsAtDate(selectedDate) {
    const d = snap(selectedDate),
      i = floor(calendar, d),
      m = floor(months, i),
      me = months[m];
    const closes = months.slice(Math.max(0, m - 11), m + 1);
    const common = {
      available: true,
      as_of_live: d,
      as_of_month_end: calendar[me],
      stale: false,
      stale_days: 0,
      status: "ok",
      allocation_authority_pct: 0,
    };
    const wrap = (o) =>
      o ? { ...common, ...o, ...o.metrics } : { available: false };
    const tile6 = wrap(growth(i, me, closes)),
      tile7 = wrap(triangle(i, me, closes)),
      tile8 = wrap(fastCrash(i, me)),
      tile9 = wrap(yieldCurve(i));
    if (tile7.available)
      Object.assign(tile7, {
        delta_spy_ief_63d: tile7.delta_spy_ief_vs_63d_ago,
        delta_spy_gld_63d: tile7.delta_spy_gld_vs_63d_ago,
      });
    if (tile8.available) tile8.state = tile8.live_state;
    return {
      as_of_date: d,
      month_end_date: calendar[me],
      tile6,
      tile7,
      tile8,
      tile9,
      tile6_growth_dollar: tile6,
      tile7_corr_triangle: tile7,
      tile8_fast_crash_radar: tile8,
      tile9_yield_curve_ca127: !tile9.available
        ? tile9
        : {
            available: true,
            quadrant: tile9.quadrant
              .toLowerCase()
              .split("_")
              .map((s) => s[0].toUpperCase() + s.slice(1))
              .join(" "),
            curve_pill: tile9.shape.split(" ")[0],
            t10y2y_pct: tile9.T10Y2Y.value,
            t10y2y_dc_63d_pp: tile9.dc,
            tnx_pct: tile9.TNX.value,
            tnx_dr_63d_pp: tile9.dr,
            t10y3m_pct: tile9.T10Y3M.value,
            trailing_63d_tail: tile9.tail,
          },
    };
  }
  return {
    first,
    last,
    snap,
    steps,
    index: new Map(calendar.map((d, i) => [d, i])),
    getObservationalPanelsAtDate,
  };
}
