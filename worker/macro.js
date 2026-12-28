// OT-1.0. Independent end-of-day observations. No core model imports.
export function macroFred(text, symbol) {
  const series = new Map();
  if (typeof text !== "string") return series;
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (!["observation_date," + symbol, "DATE," + symbol].includes(header))
    return series;
  for (const line of lines) {
    const [day, x] = line.split(",");
    if (
      /^\d{4}-\d\d-\d\d$/.test(day) &&
      /^[-+]?\d+(\.\d+)?$/.test(x) &&
      Number.isFinite(+x)
    )
      series.set(day, +x);
  }
  return series;
}
// Offset the observation before aligning both ends of the 126-session window.
// Missing lag is distinct from a valid zero. No look-ahead or calendar-day offsets.
export function macroSample(calendar, t, sources) {
  const values = [],
    ages = [],
    anchors = [],
    observed = [],
    endpoints = [];
  let real = null,
    premium = null,
    premiumAge = null;
  for (const [k, key] of ["DFII10", "THREEFYTP10", "GLD", "DBC"].entries()) {
    const series = sources[key],
      fred = k < 2;
    function at(i) {
      for (let age = 0; age <= 60 && i - age >= 0; age++) {
        const date = calendar[i - age],
          value = series?.get(date);
        if (Number.isFinite(value) && (fred || value > 0))
          return { value, age, date };
      }
      return { age: null, date: null, value: null };
    }
    const end = t - Number(fred),
      now = at(end),
      base = at(end - 126);
    if (k === 0) real = now.value;
    if (k === 1) {
      premium = now.value;
      premiumAge = now.date
        ? Math.round(
            (Date.parse(calendar[t]) - Date.parse(now.date)) / 86400000,
          )
        : null;
    }
    endpoints.push({
      as_of: now.date,
      level: now.value,
      baseline: base.date,
      baseline_level: base.value,
    });
    ages.push(now.age);
    anchors.push(base.age);
    observed.push(now.date);
    const ready = now.value != null && base.value != null;
    values.push(
      !ready
        ? null
        : fred
          ? Number((now.value - base.value).toFixed(8))
          : Number((now.value / base.value - 1).toFixed(12)),
    );
  }
  return {
    values,
    ages,
    anchors,
    observed,
    real,
    premium,
    premiumAge,
    endpoints,
  };
}
function macroFresh(input, idx) {
  return idx.every(
    (k) =>
      !!input.observed[k] &&
      Number.isFinite(input.values[k]) &&
      [input.ages[k], input.anchors[k]].every(
        (age) => Number.isInteger(age) && age >= 0 && age <= (k === 1 ? 7 : 2),
      ) &&
      (k !== 1 ||
        input.premiumAge == null ||
        (input.premiumAge >= 0 && input.premiumAge <= 10)),
  );
}
function forecastState(raw, prev, n, reset) {
  if (!raw) return { raw: null, state: "STALE — HALTED", up: 0, down: 0 };
  const up = raw === "Alert" ? Math.min(n, (prev?.up || 0) + 1) : 0;
  const down = reset ? Math.min(n, (prev?.down || 0) + 1) : 0;
  let state;
  if (up === n || (prev?.state === "Alert" && down < n)) state = "Alert";
  else if (raw === "Alert") state = "Watch";
  else if (raw === "Watch")
    state = prev?.state === "Alert" && down === n ? "Calm" : "Watch";
  else
    state = prev?.state === "Watch" && down < n && n === 3 ? "Watch" : "Calm";
  return { raw, state, up, down };
}
export function macroStep(day, input, prior = null) {
  if (input.observed[1])
    input = {
      ...input,
      premiumAge: (Date.parse(day) - Date.parse(input.observed[1])) / 86400000,
    };
  const [d_dfii126, d_tp126, gld_126, dbc_126] = input.values;
  const valid10 = macroFresh(input, [0, 1]),
    valid11 = macroFresh(input, [2, 3]);
  const rate = !valid10
    ? null
    : d_dfii126 > 0.25
      ? "Alert"
      : d_dfii126 > 0.1
        ? "Watch"
        : "Calm";
  const positives = +(gld_126 > 0) + +(dbc_126 > 0);
  const inflation = !valid11 ? null : ["Calm", "Watch", "Alert"][positives];
  const premium =
    valid10 && d_tp126 >= 0.35
      ? Math.min(3, (prior?.tile10?.premium_streak || 0) + 1)
      : 0;
  const tile10 = {
    ...forecastState(rate, prior?.tile10, 3, rate === "Calm"),
    d_dfii126,
    d_tp126,
    premium_streak: premium,
    premium_raw: valid10 ? (d_tp126 >= 0.35 ? "Tantrum" : "Calm") : null,
    termPremBadge: !valid10 ? null : premium === 3 ? "Tantrum" : "Calm",
    halted: !valid10,
  };
  const tile11 = {
    ...forecastState(inflation, prior?.tile11, 5, positives < 2),
    gld_126,
    dbc_126,
    halted: !valid11,
  };
  const sources = {};
  ["DFII10", "THREEFYTP10", "GLD", "DBC"].forEach((k, i) => {
    sources[k] = {
      date: input.observed[i],
      limit_sessions: i === 1 ? 7 : 2,
      ...(i === 1
        ? {
            value: input.premium ?? null,
            lag_calendar_days: input.premiumAge ?? null,
            limit_calendar_days: 10,
          }
        : i === 0
          ? { value: input.real ?? null }
          : {}),
      shift: i < 2 ? 1 : 0,
      lag: input.ages[i],
      baseline_lag: input.anchors[i],
      usable: macroFresh(input, [i]),
    };
  });
  const rateRepricingVote = valid10 ? +(tile10.state === "Alert") : null;
  const inflationVote = valid11 ? +(tile11.state === "Alert") : null;
  return {
    day,
    allocation_authority_pct: 0,
    tile10,
    tile11,
    sources,
    matrix: {
      rateRepricingVote,
      inflationVote,
      tantrumQualifier:
        rateRepricingVote === 1 && tile10.termPremBadge === "Tantrum",
    },
  };
}
// The bootstrap contains only derived changes, lags and preceding counters.
// Reconstructing a date reads one row, without replaying future observations.
export function macroPack(input, prior) {
  function counters(p) {
    return p ? [p.state, p.up, p.down, p.premium_streak ?? 0] : null;
  }
  return [
    input.values,
    input.ages,
    input.anchors,
    input.observed,
    counters(prior?.tile10),
    counters(prior?.tile11),
    input.real ?? null,
    input.premium ?? null,
  ];
}
export function macroUnpack(day, row) {
  if (!row) return null;
  const [values, ages, anchors, observed, a, b] = row;
  const restore = (p) =>
    p && { state: p[0], up: p[1], down: p[2], premium_streak: p[3] };
  return macroStep(
    day,
    { values, ages, anchors, observed, real: row[6], premium: row[7] },
    { tile10: restore(a), tile11: restore(b) },
  );
}
