// Signed scheduled jobs only. No handlers for dashboard requests or trading signals.
async function hedgeAppend(db, entry) {
  const result = await db
    .prepare(
      "INSERT INTO hedge_forecast_log(month_end,event,recorded_at_utc,model_version,payload) " +
        "SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM hedge_forecast_log WHERE month_end=? AND event=?)",
    )
    .bind(
      entry.month_end,
      entry.event,
      entry.recorded_at_utc,
      entry.model_version,
      JSON.stringify(entry),
      entry.month_end,
      entry.event,
    )
    .run();
  return result.meta.changes;
}
function hedgeAbstention(day, cutoff, reasons) {
  return {
    ...hedgeModel,
    ...hedgePeriod(day),
    event: "freeze",
    status: "abstention",
    cutoff_utc: stamp(cutoff),
    recorded_at_utc: stamp(cutoff),
    reasons,
    raw_inputs: null,
    source_timestamps: null,
    stress_flag: null,
    dollar_gold: null,
    bitcoin: null,
    training_count: 0,
    R: null,
    P: null,
    B: null,
  };
}
function hedgeFreeze(day, at, sources, prior, closed) {
  const entry = hedgeAbstention(day, at, []);
  const { panel, spy, ief, metal, coin, observed } = sources;
  const csv = panel?.rows.get(day);
  const tape = hedgeTape(spy, ief);
  const raw = (entry.raw_inputs = {
    feature_names: panel?.names ?? null,
    panel: csv?.values ?? null,
    reference: null,
    bar_columns: [
      "session",
      "spy_adjusted",
      "ief_adjusted",
      "spy_bar_utc",
      "ief_bar_utc",
    ],
    bars: [],
    spy_running_peak: null,
  });
  const open = sessions[indexByDay.get(day)][2];
  const sourceTimes = (entry.source_timestamps = {
    observed_at_utc: observed,
    panel_as_of: csv ? day : null,
    panel_available_at_utc:
      csv?.available_at_utc ?? (csv ? observed.monthly_features : null),
    SPY: spy?.get(day)?.bar_at ?? null,
    IEF: ief?.get(day)?.bar_at ?? null,
  });
  const reject = (x) => entry.reasons.push(x);
  if (!spy || !ief) reject("SPY or IEF vendor unavailable");
  if (at < open || at >= fillTime(day)) reject("Outside pre-execution window");
  for (const id of [
    "SPY",
    "IEF",
    "monthly_features",
    "bitcoin",
    "dollar_gold",
  ]) {
    const t = instant(observed[id]);
    if (!(t >= open && t <= at))
      reject("Missing or invalid observation timestamp for " + id);
  }
  if (!panel) reject("monthly_features.csv unavailable or invalid");
  else if (!csv) reject("No monthly_features.csv row for " + day);
  else {
    if (!csv.values.every(Number.isFinite))
      reject(
        "Missing monthly features: " +
          panel.names
            .filter((_, i) => !Number.isFinite(csv.values[i]))
            .join(", "),
      );
    const vintage = instant(sourceTimes.panel_available_at_utc);
    if (!(vintage >= open && vintage <= instant(observed.monthly_features)))
      reject("Stale or future panel vintage");
  }
  try {
    const i = tape.index.get(day);
    raw.bars = tape.bars(i - 64, i);
    raw.reference = hedgeReference(raw.bars);
  } catch (e) {
    reject(e.message);
  }
  try {
    raw.spy_running_peak = tape.peak(day);
    entry.stress_flag =
      spy.get(day).adj <= 0.9 * raw.spy_running_peak.adjusted_close;
  } catch (e) {
    reject(e.message);
  }

  if (metal)
    entry.dollar_gold = { ...metal, available_at_utc: observed.dollar_gold };
  if (
    !metal ||
    metal.halted ||
    metal.as_of_live !== day ||
    ![
      metal.metrics?.uup_dist_ma126_pct,
      metal.metrics?.gld_dist_ma126_pct,
    ].every(Number.isFinite) ||
    !["Q1", "Q2", "Q3", "Q4"].includes(metal.live_quad)
  )
    reject("Missing or stale dollar and gold observation");
  entry.bitcoin = coin ?? null;
  const utc = iso(at),
    expected = dates.findLast((d) => d <= day && dateShift67(d, 1) < utc);
  if (
    !coin ||
    coin.halted ||
    coin.as_of_live !== expected ||
    coin.bar_date_utc !== dateShift67(expected, 1) ||
    coin.available_at_utc !==
      dateShift67(coin.bar_date_utc, 1) + "T00:00:00Z" ||
    !(instant(coin.available_at_utc) <= instant(observed.bitcoin)) ||
    !Number.isFinite(coin.metrics?.btc_dist_ma200_pct)
  )
    reject("Missing or stale Bitcoin observation");

  if (!entry.reasons.length) {
    try {
      const samples = hedgeTraining(
        tape,
        panel,
        prior,
        closed,
        day,
        entry.cutoff_utc,
      );
      const fit = hedgeFit(samples, raw, entry.cutoff_utc);
      Object.assign(entry, fit, { status: "forecast", training_rows: samples });
    } catch (e) {
      reject(e.message);
    }
  }
  return entry;
}
async function matureHedges(db, day, clock, load = hedgePriceSource) {
  const { results } = await db
    .prepare(
      "SELECT f.payload FROM hedge_forecast_log f WHERE f.event='freeze' " +
        "AND json_extract(f.payload,'$.maturity_date')<=? AND NOT EXISTS " +
        "(SELECT 1 FROM hedge_forecast_log o WHERE o.month_end=f.month_end AND o.event='outcome')",
    )
    .bind(day)
    .all();
  if (!results.length) return;
  const read = async (id) => {
    try {
      return await load(id, day);
    } catch {
      return null;
    }
  };
  const tape = hedgeTape(...(await Promise.all([read("SPY"), read("IEF")])));
  for (const row of results) {
    const f = JSON.parse(row.payload),
      at = clock();
    if (at < instant(f.maturity_close_utc)) continue;
    const base = {
      ...hedgeModel,
      month_end: f.month_end,
      execution_date: f.execution_date,
      maturity_date: f.maturity_date,
      recorded_at_utc: stamp(at),
      model_version: f.model_version,
    };
    let result;
    try {
      const bars = tape.bars(
        tape.index.get(f.execution_date),
        tape.index.get(f.maturity_date),
      );
      const outcome = hedgeOutcome(bars);
      result = {
        ...base,
        event: "outcome",
        status: "matured",
        sessions: bars.length - 1,
        worst_spy_sessions: outcome.days,
        realized_ief_return: outcome.mean,
        errors: hedgeErrors(f, outcome.mean),
        bars,
      };
    } catch (e) {
      // Record the outage once. A later job can append a complete outcome, never overwrite it.
      result = {
        ...base,
        event: "outcome_pending",
        status: "abstention",
        reasons: [e.message],
      };
    }
    await hedgeAppend(db, result);
  }
}
async function runHedgeResearch(
  env,
  now,
  clock,
  job,
  sources = hedgeInputs,
  prices = hedgePriceSource,
) {
  const day = et(now).day,
    db = env.DB;
  if (!indexByDay.has(day)) return;
  if (day < hedgeStart || now < sessions[indexByDay.get(day)][2]) return;
  await matureHedges(db, day, clock, prices);
  // A missed cutoff cannot be reconstructed from subsequently corrected files.
  const due = monthEnds.filter(
    (d) => d >= hedgeStart && d < day && fillTime(d) <= now,
  );
  const priorRows = await db
    .prepare("SELECT month_end FROM hedge_forecast_log WHERE event='freeze'")
    .all();
  const existing = new Set(priorRows.results.map((r) => r.month_end));
  for (const d of due)
    if (!existing.has(d))
      await hedgeAppend(
        db,
        hedgeAbstention(d, clock(), ["Pre-execution freeze missed"]),
      );
  if (job !== "correction_verification" || !isME(day) || existing.has(day))
    return;
  let entry;
  try {
    const latest = await db
      .prepare(
        "SELECT payload FROM hedge_forecast_log WHERE event='freeze' AND month_end<? " +
          "AND json_extract(payload,'$.status')='forecast' ORDER BY month_end DESC LIMIT 1",
      )
      .bind(day)
      .first();
    const previous = latest ? JSON.parse(latest.payload) : null;
    const { results } = await db
      .prepare(
        "SELECT json_remove(f.payload,'$.training_rows','$.raw_inputs.bars') f," +
          "json_remove(o.payload,'$.bars') o FROM hedge_forecast_log f JOIN hedge_forecast_log o " +
          "ON f.month_end=o.month_end WHERE f.event='freeze' AND o.event='outcome' " +
          "AND f.month_end<? AND json_extract(f.payload,'$.status')='forecast' " +
          "AND o.recorded_at_utc<=? ORDER BY f.month_end",
      )
      .bind(day, stamp(clock()))
      .all();
    const closed = results.map((r) => ({
      freeze: JSON.parse(r.f),
      outcome: JSON.parse(r.o),
    }));
    const inputs = await sources(env, day, now, clock);
    entry = hedgeFreeze(day, clock(), inputs, previous, closed);
  } catch {
    entry = hedgeAbstention(day, clock(), [
      "Unavailable research data or training history",
    ]);
  }
  if (clock() >= fillTime(day))
    entry = hedgeAbstention(day, clock(), ["Pre-execution freeze missed"]);
  await hedgeAppend(db, entry);
}
