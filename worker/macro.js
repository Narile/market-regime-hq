// OT-1.0. Independent end-of-day observations. No core model imports.
export function macroFred(text, symbol) {
  const series = new Map();
  if (typeof text !== "string") return series;
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (!["observation_date," + symbol, "DATE," + symbol].includes(header))
    return series;
  for (const line of lines) {
    const [day,x,...extra] = line.split(",");
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0,10)!==day) continue;
    if ((x==='.'||x==='')&&!extra.length) continue;
    const valid=!extra.length && /^[-+]?\d+(\.\d+)?$/.test(x) && Number.isFinite(+x);
    // Keep a rejected endpoint distinct from a scheduled blank. A later
    // duplicate may not erase the first conflict or fall back one more day.
    if(!valid || (series.has(day)&&series.get(day)!==+x))series.set(day,null);
    else series.set(day,+x);
  }
  return series;
}
// Offset the observation before aligning both ends of the 126-session window.
// Missing lag is distinct from a valid zero. No look-ahead or calendar-day offsets.
export function macroSample(calendar, t, sources, clock=null) {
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
        if(series?.has(date)&&(!Number.isFinite(value)||(!fred && value<=0)))
          return {value:null,age,date,rejection:"invalid_or_disputed"};
        if (Number.isFinite(value) && (fred || value > 0))
          return { value, age, date };
      }
      return { age: null, date: null, value: null };
    }
    const end = t - Number(fred),
      now = at(end),
      base = at(end - 126);
    // New reads use the expected print after the one-session offset.
    // A missing market close can never be a valid return anchor. For real
    // yields only documented nonpublication may move a required endpoint.
    function issue(point,ix) {
      if(point.rejection)return point.rejection;
      if(point.age==null)return "missing";
      if(k===1){
        if(point.age>7 || (ix===end && (Date.parse(calendar[t])-Date.parse(point.date))/86400000>10))
          return "stale";
        return null;
      }
      let missed=0;
      for(let n=0;n<point.age;n++)
        if(k!==0 || !clock.closed?.(calendar[ix-n]))missed++;
      if(missed)return missed>=2?"stale":"overdue";
      return point.age>2?"stale":null;
    }
    const reason=clock?(issue(now,end) || issue(base,end-126)):null;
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
      ...(clock?{reason,expected:calendar[end],expected_base:calendar[end-126]}:{}),
    });
    ages.push(now.age);
    anchors.push(base.age);
    observed.push(now.date);
    const ready = !reason && now.value != null && base.value != null;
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
    d_dfii126: macroFresh(input,[0])?d_dfii126:null,
    d_tp126: macroFresh(input,[1])?d_tp126:null,
    premium_streak: premium,
    premium_raw: valid10 ? (d_tp126 >= 0.35 ? "Tantrum" : "Calm") : null,
    termPremBadge: !valid10 ? null : premium === 3 ? "Tantrum" : "Calm",
    halted: !valid10,
  };
  const tile11 = {
    ...forecastState(inflation, prior?.tile11, 5, positives < 2),
    gld_126: macroFresh(input,[2])?gld_126:null,
    dbc_126: macroFresh(input,[3])?dbc_126:null,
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
