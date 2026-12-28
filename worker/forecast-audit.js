// Append-only prospective observations. No change to the settlement chain or its byte range.
const forecastFields = [
  "raw_features",
  "data_vintage",
  "app_version",
  "frozen_forecasts",
  "matured_outcomes",
];
function forecastPayload(record, snap, now) {
  const s = record.inputs,
    day = record.day,
    macro = snap.macro;
  const vintage = {};
  const capture = (name, value, asOf = day) => {
    const stamp =
      asOf && (Number.isFinite(value) || asOf !== day) ? asOf : null;
    vintage[name] = {
      as_of: stamp,
      lag_sessions: stamp ? indexByDay.get(day) - indexByDay.get(stamp) : null,
    };
  };
  const prices = record.prints || {};
  for (const [key, name] of Object.entries({
    spy: "SPY",
    hyg: "HYG",
    lqd: "LQD",
    vix: "VIX",
    move: "MOVE",
    y10: "TNX",
    vix3m: "VIX3M",
  }))
    capture(name, prices[key], record.asOf?.[key] ?? day);
  capture("T10Y3M", s.t10y3m, record.asOf?.t10y3m ?? day);
  capture("sectors", s.c06_cnt);
  capture("XLI_XLU", s.xli_xlu);
  capture("IWM_SPY", s.iwm_spy);
  capture("hedge_triangle", s.spy_ief);
  capture("rv20", s.rv20);
  vintage.vb2 = {
    as_of: null,
    lag_sessions: null,
    status: "UNAVAILABLE / EXCLUDED",
  };
  for (const [name, x] of Object.entries(macro?.sources ?? {}))
    vintage[name] = {
      as_of: x.date,
      lag_sessions: x.lag,
      shift_sessions: x.shift,
      limit_sessions: x.limit_sessions,
      baseline_lag: x.baseline_lag,
      usable: x.usable,
    };
  return [
    JSON.stringify({
      ...s,
      ...prices,
      real_yield: macro?.sources.DFII10.value ?? null,
      real_date: macro?.sources.DFII10.date ?? null,
      real_lag: macro?.sources.DFII10.lag ?? null,
      macro: record.macro?.[0] ?? null,
      term_premium: macro?.sources.THREEFYTP10.value ?? null,
      macro_endpoints: record.endpoints ?? null,
    }),
    JSON.stringify(vintage),
    [spec.uiVersion, spec.engineVersion, spec.releaseVersion].join("/"),
    JSON.stringify({
      as_of_et: day,
      recorded_at_utc: stamp(now),
      attention: snap.attention,
      active_flags: snap.active_flags,
      macro: macro?.matrix ?? null,
      allocation_authority_pct: 0,
      evidence_status: snap.evidence_status,
      missing_inputs: snap.missing_inputs,
      stale_sources: snap.stale_sources,
    }),
  ];
}
function forecastPerformance(path) {
  if (!path.length || path.some((p) => !Number.isFinite(p) || p <= 0))
    return null;
  let max = path[0],
    dd = 0;
  for (const p of path) {
    max = Math.max(max, p);
    dd = Math.min(dd, p / max - 1);
  }
  return {
    spy_price_return_pct: +((path.at(-1) / path[0] - 1) * 100).toFixed(6),
    max_drawdown_pct: +(dd * 100).toFixed(6),
  };
}
async function matureForecasts(db, day, now) {
  // Use actual exchange session offsets. Missing observations cannot shorten a horizon.
  const end = indexByDay.get(day);
  if (end == null || dates[end - 21] < "2027-01-01") return;
  const rows = (
    await db
      .prepare(
        "SELECT market_date, json_extract(raw_features,'$.spy') spy FROM intelligence_shadow_log WHERE market_date>=? AND market_date<=? ORDER BY market_date",
      )
      .bind(dates[end - 63] ?? dates[0], day)
      .all()
  ).results;
  const prices = new Map(rows.map((r) => [r.market_date, r.spy]));
  for (const h of [21, 63]) {
    const begin = dates[end - h];
    if (!begin || !prices.has(begin)) continue;
    const result = forecastPerformance(
      dates.slice(end - h, end + 1).map((d) => prices.get(d)),
    );
    if (!result) continue;
    await db
      .prepare(
        "INSERT INTO attention_outcomes(forecast_date,horizon,through_date,observed_utc,outcome) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM attention_outcomes WHERE forecast_date=? AND horizon=?)",
      )
      .bind(begin, h, day, stamp(now), JSON.stringify(result), begin, h)
      .run();
  }
}
async function forecastRows(db, from, through) {
  const frozen = (
    await db
      .prepare(
        "SELECT market_date,raw_features,data_vintage,app_version,frozen_forecasts FROM intelligence_shadow_log WHERE market_date BETWEEN ? AND ?",
      )
      .bind(from, through)
      .all()
  ).results;
  const matured = (
    await db
      .prepare(
        "SELECT * FROM attention_outcomes WHERE forecast_date BETWEEN ? AND ? ORDER BY horizon",
      )
      .bind(from, through)
      .all()
  ).results;
  const map = new Map(
    frozen.map((r) => [r.market_date, { ...r, matured_outcomes: null }]),
  );
  for (const m of matured) {
    const r = map.get(m.forecast_date);
    if (r)
      (r.matured_outcomes ??= {})["+" + m.horizon] = {
        through_date: m.through_date,
        recorded_at_utc: m.observed_utc,
        ...JSON.parse(m.outcome),
      };
  }
  return map;
}
function forecastCSV(record, byDay) {
  const frozen = byDay.get(record.reading_date_et);
  if (!frozen || record.entryType === "GENESIS_HANDOFF")
    return "null,null,,null,null";
  return forecastFields
    .map((k) =>
      csvCell(
        k === "matured_outcomes"
          ? JSON.stringify(frozen[k])
          : (frozen[k] ?? "null"),
      ),
    )
    .join(",");
}
async function archivedIntelligence() {
  const body = new Response(
    Uint8Array.from(atob(intelSeed.tape), (x) => x.charCodeAt(0)),
  ).body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(body).json();
}
async function attentionEpisodes(db) {
  const rows = await archivedIntelligence();
  const data = await new Response(
    new Response((await archivedFile(db)).archive).body.pipeThrough(
      new DecompressionStream("gzip"),
    ),
  ).json();
  const prices = new Map(data.days.map((day, i) => [day, data.spy[i]]));
  for (const row of data.captured) {
    if (row.day <= initial.day) continue;
    prices.set(row.day, row.inputs.spy);
    if (row.intelligence?.day === row.day) rows.push(row.intelligence);
  }
  const grid = data.days.concat(
    data.captured.filter((c) => c.day > initial.day).map((c) => c.day),
  );
  const ranges = [];
  for (const r of rows) {
    let g = ranges.at(-1);
    if (
      !g ||
      r.state.level !== g.level ||
      (r.day > initial.day && dates[indexByDay.get(r.day) - 1] !== g.last)
    ) {
      g = {
        start: r.day,
        level: r.state.level,
        flags: new Set(),
        missing: new Set(),
        count: 0,
      };
      ranges.push(g);
    }
    g.last = r.day;
    g.count++;
    for (const f of intelligenceTriggers(r.inputs)) g.flags.add(f);
    const e = intelligenceEvidence(
      r.inputs,
      macroUnpack(r.day, r.macro),
      r.delays,
    );
    for (const f of [
      ...e.missing_inputs,
      ...e.stale_sources.map((s) => s.id + ".stale"),
    ])
      g.missing.add(f);
  }
  const out = [
    "start_date,end_date,through_date,status,attention,sessions,active_flags,missing_inputs,spy_max_drawdown_21d_pct,spy_max_drawdown_63d_pct",
  ];
  for (const g of ranges) {
    const start = grid.indexOf(g.start);
    const draw = (h) => {
      const window = grid.slice(start, start + h + 1);
      if (
        window.length !== h + 1 ||
        window.at(-1) > rows.at(-1).day ||
        window.some(
          (d, k) =>
            k &&
            d > initial.day &&
            dates[indexByDay.get(d) - 1] !== window[k - 1],
        )
      )
        return null;
      return (
        forecastPerformance(window.map((d) => prices.get(d)))
          ?.max_drawdown_pct ?? null
      );
    };
    const open = g === ranges.at(-1);
    out.push(
      [
        g.start,
        open ? null : g.last,
        g.last,
        open ? "open" : "closed",
        attentionNames[g.level],
        g.count,
        [...g.flags].join("|") || "none",
        [...g.missing].join("|") || "none",
        draw(21),
        draw(63),
      ]
        .map((x) => (x == null ? "" : csvCell(x)))
        .join(","),
    );
  }
  return new Response(out.join("\r\n") + "\r\n", {
    headers: {
      ...safeHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="attention-episodes.csv"',
    },
  });
}
