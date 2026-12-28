// Neither the CSV nor its location is served to browsers. A changing server-side
// file can be supplied without a code release. Never log URLs or upstream bodies.
async function hedgePanelSource(env) {
  if (env.HQ_MONTHLY_FEATURES_CSV) return hedgeCSV(env.HQ_MONTHLY_FEATURES_CSV);
  if (!env.HQ_MONTHLY_FEATURES_URL) return null;
  const url = new URL(env.HQ_MONTHLY_FEATURES_URL);
  hedgeCheck(
    url.protocol === "https:" && !url.username && !url.password,
    "Invalid panel source",
  );
  const res = await fetch(url.href, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
    headers: { Accept: "text/csv" },
  });
  hedgeCheck(res.ok, "Monthly feature source unavailable");
  return hedgeCSV(await res.text());
}
async function hedgePriceSource(ticker, through) {
  hedgeCheck(["SPY", "IEF"].includes(ticker), "Unknown research series");
  const end = Date.parse(through) / 1000 + 86400;
  const res = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
      ticker +
      "?period1=725846400&period2=" +
      end +
      "&interval=1d&includeAdjustedClose=true&events=div%2Csplits",
  );
  const rows = decodePrices(await res.json(), ticker);
  // No raw-close fallback, including for SPY. The operational trend input is separate.
  return new Map([...rows].filter(([d]) => d <= through));
}
async function hedgeInputs(env, day, now, clock, publish, bitcoin) {
  const observed = {};
  const read = async (name, load) => {
    try {
      return await load();
    } catch {
      return null;
    } finally {
      observed[name] = stamp(clock());
    }
  };
  const [spy, ief, panel, metal, coin] = await Promise.all([
    read("SPY", () => hedgePriceSource("SPY", day)),
    read("IEF", () => hedgePriceSource("IEF", day)),
    read("monthly_features", () => hedgePanelSource(env)),
    read("dollar_gold", async () => {
      // Consume a same-day recorded observation only. Never request a second vendor pass.
      if (publish)
        await Promise.race([
          publish,
          new Promise((resolve) => setTimeout(resolve, 11000)),
        ]);
      const row = await env.DB.prepare(
        "SELECT record FROM intelligence_daily WHERE day=?",
      )
        .bind(day)
        .first();
      const v = row && JSON.parse(row.record).context67;
      if (
        !Number.isFinite(v?.usdDistance) ||
        typeof v.usd !== "boolean" ||
        !Number.isFinite(v.gold)
      )
        return null;
      return metalPanel(
        day,
        { usd_up: v.usd, uup_dist_ma126_pct: v.usdDistance },
        v.gold,
        null,
      );
    }),
    read("bitcoin", () => bitcoin || liquidityReading(env.DB, now)),
  ]);
  return { spy, ief, panel, metal, coin, observed };
}
function hedgeTape(spy, ief) {
  // Before the archived calendar begins, use actual SPY session dates.
  // Never form a return over a gap in the pinned archive or exchange calendar.
  const days = [
    ...[...(spy?.keys() ?? [])].filter((d) => d < stressSeed.dates[0]).sort(),
    ...stressSeed.dates,
    ...dates.filter((d) => d > stressSeed.dates.at(-1)),
  ];
  const index = new Map(days.map((d, i) => [d, i]));
  function bars(first, last) {
    hedgeCheck(first >= 0 && last > first && days[last], "Missing NYSE range");
    return days.slice(first, last + 1).map((day) => {
      const a = spy?.get(day),
        b = ief?.get(day);
      for (const [symbol, q] of [
        ["SPY", a],
        ["IEF", b],
      ])
        hedgeCheck(
          positive(q?.adj) &&
            Number.isFinite(instant(q.bar_at)) &&
            q.bar_at.slice(0, 10) === day,
          "Missing or stale " + symbol + " adjusted close " + day,
        );
      return [day, a.adj, b.adj, a.bar_at, b.bar_at];
    });
  }
  function peak(day) {
    let value = 0,
      peakDay;
    hedgeCheck(days[0] === "1993-01-29", "Incomplete SPY peak history");
    for (const d of days) {
      if (d > day) break;
      const v = spy?.get(d)?.adj;
      hedgeCheck(positive(v), "Missing SPY peak input " + d);
      if (v > value) {
        value = v;
        peakDay = d;
      }
    }
    return { day: peakDay, adjusted_close: value };
  }
  return { days, index, bars, peak };
}
// The first available training vintage is retained inside the immutable freeze.
// Subsequent refits reuse its original matured rows and add only new outcomes.
function hedgeTraining(tape, panel, prior, closed, day, observed) {
  const history = new Map((prior?.training_rows || []).map((x) => [x.day, x]));
  if (prior)
    hedgeCheck(
      JSON.stringify(panel.names) ===
        JSON.stringify(prior.raw_inputs.feature_names),
      "Monthly feature order changed",
    );
  const { days, index, bars } = tape;
  for (const [d, row] of panel.rows) {
    if (d >= hedgeStart || history.has(d)) continue;
    const i = index.get(d);
    hedgeCheck(
      i != null && days[i + 1] && d.slice(0, 7) !== days[i + 1].slice(0, 7),
      "Non-month-end panel date " + d,
    );
    let end = i + 2;
    while (days[end]?.slice(0, 7) === days[i + 1].slice(0, 7)) end++;
    if (!days[end] || days[end] > day) continue;
    // A research sample before the first possible lookback is not observable.
    if (i < 64 || days[i - 64] < "2002-07-30") continue;
    hedgeCheck(
      row.values.every(Number.isFinite),
      "Incomplete historical panel " + d,
    );
    if (row.available_at_utc != null)
      hedgeCheck(
        instant(row.available_at_utc) <= instant(observed),
        "Invalid historical vintage " + d,
      );
    const maturity = sessions[indexByDay.get(days[end])];
    history.set(d, {
      day: d,
      reference: hedgeReference(bars(i - 64, i)),
      panel: row.values,
      y: hedgeOutcome(bars(i + 1, end)).mean,
      matured_at_utc: maturity
        ? stamp(maturity[2])
        : dateShift67(days[end], 1) + "T00:00:00.000Z",
      observed_at_utc: observed,
      source: "historical",
    });
  }
  for (const { freeze, outcome } of closed) {
    if (freeze.status !== "forecast" || history.has(freeze.month_end)) continue;
    hedgeCheck(
      JSON.stringify(panel.names) ===
        JSON.stringify(freeze.raw_inputs.feature_names),
      "Prospective feature order changed",
    );
    history.set(freeze.month_end, {
      day: freeze.month_end,
      reference: freeze.raw_inputs.reference,
      panel: freeze.raw_inputs.panel,
      y: outcome.realized_ief_return,
      matured_at_utc: freeze.maturity_close_utc,
      observed_at_utc: outcome.recorded_at_utc,
      source: "prospective",
    });
  }
  return [...history.values()].sort((a, b) => a.day.localeCompare(b.day));
}
