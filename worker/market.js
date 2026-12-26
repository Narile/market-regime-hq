const symbols = ["SPY", "HYG", "LQD", "^TNX", "^VIX", "^MOVE"];
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const roc = (a, b) => 100 * (a / b - 1);
function target(now) {
  const i = sessions.findLastIndex((row) => row[1] <= now);
  ensure(i >= 0 && i + 2 < sessions.length, "Exchange calendar unavailable");
  return { day: dates[i], i, locked: now >= sessions[i][2] + 900 };
}
function validRate(t, v, day, now) {
  const row = sessions[indexByDay.get(day)];
  return (
    !!row &&
    Number.isFinite(t) &&
    Number.isFinite(v) &&
    v > 0 &&
    t <= now &&
    t >= row[1] &&
    t < row[2]
  );
}
function dayWindow(rows, i, n) {
  const days = dates.slice(i + 1 - n, i + 1);
  ensure(days.length === n);
  return days.map((d) => {
    const row = rows.get(d);
    ensure(
      row && Number.isFinite(row.close) && row.close > 0,
      "A primary price is missing. Showing the last verified reading.",
    );
    return row;
  });
}
function creditCheck(rows, i) {
  const data = dayWindow(rows, i, 64),
    distributions = {};
  for (const [j, x] of data.entries()) {
    ensure(Number.isFinite(x.adj) && x.adj > 0);
    if (!j) continue;
    const prior = data[j - 1],
      a = prior.adj / prior.close,
      b = x.adj / x.close;
    const implied = prior.close * (1 - a / b),
      reinvested = x.close * (b / a - 1);
    ensure(
      Math.min(Math.abs(implied - x.div), Math.abs(reinvested - x.div)) <=
        0.0006,
      "Dividend reconciliation failed.",
    );
    if (x.div)
      distributions[dates[i + j - 63]] = { amount: x.div, implied, reinvested };
  }
  ensure(Object.keys(distributions).length, "Dividend history incomplete.");
  return {
    source: rows.source,
    distributions,
    start_adj: data[0].adj,
    end_adj: data.at(-1).adj,
    adjusted_pct: roc(data.at(-1).adj, data[0].adj),
    price_only_pct: roc(data.at(-1).close, data[0].close),
  };
}
function trend(rows, i) {
  const spy = dayWindow(rows, i, 325).map((v) => v.close);
  let pass = 0;
  for (let k = 199; k < 325; k++)
    if (spy[k] >= mean(spy.slice(k - 199, k + 1))) pass++;
  return {
    spy: spy.at(-1),
    sma: mean(spy.slice(-200)),
    epPct: (pass * 100) / 126,
    epPassCount: pass,
  };
}
function auditCredit(symbol, rows, i, events) {
  const record = creditCheck(rows, i);
  const day = dates[i],
    month = day.slice(0, 7);
  const ex = Object.keys(events).filter((d) => dates[i - 63] < d && d <= day);
  // Compare each declared payment, including the second December ex-date.
  ensure(
    ex.length &&
      ex.every(
        (d) =>
          Math.abs(record.distributions[d]?.amount - events[d]) <= 0.000501,
      ) &&
      Object.keys(record.distributions).every((d) => ex.includes(d)),
    symbol + " ex-date mismatch",
  );
  ensure(
    ex.some((d) => d.startsWith(month)),
    symbol + " current-month dividend unverified",
  );
  return record;
}
// Build each average on its own publication calendar before joining on NYSE dates.
// No forward fills enter a mean. A missing close cannot create a trigger.
function radarHistory(rows, day, timeline = null) {
  const valid = (x) => Number.isFinite(x) && x > 0;
  const data = Array.from(rows || [])
    .filter(([d, x]) => d <= day && valid(x.close))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const end = indexByDay.get(day);
  const gaps = dates
    .slice(end - 251, end)
    .filter((d) => !valid(rows?.get(d)?.close));
  let sum = 0;
  for (let j = 0; j < data.length; j++) {
    const [d, { close }] = data[j];
    sum += close;
    if (j >= 756) sum -= data[j - 756][1].close;
    if (timeline && j >= 755 && indexByDay.has(d))
      timeline.set(d, { level: close, ma: sum / 756 });
  }
  const latest = rows?.get(day)?.close;
  return {
    level: valid(latest) ? latest : null,
    ma: data.length >= 756 ? sum / 756 : null,
    gaps,
    observations: Math.min(data.length, 756),
  };
}
function replayRadar(day, vixRows, moveRows, prior = null) {
  const vs = new Map(),
    ms = new Map();
  const vix = radarHistory(vixRows, day, vs),
    move = radarHistory(moveRows, day, ms);
  const end = indexByDay.get(day),
    first = Math.max(0, end - T11_HOLD + 1);
  // A hold entering the left edge can consume a repeat inside the scan.
  // Warm up with available older signals when there is no confirmed anchor.
  // Before the back-scan a stored trigger could itself be a repeat. Recover
  // its true origin from the histories if both series cover that date.
  const anchor =
    prior?.day < day &&
    prior.t11Start <= prior.day &&
    (prior.t11SessionsRemaining > 0 ||
      !vs.has(prior.t11Start) ||
      !ms.has(prior.t11Start))
      ? indexByDay.get(prior.t11Start)
      : undefined;
  let start = anchor,
    last = anchor == null ? null : prior.t11LastTrigger || prior.t11Start;
  const triggers = [];
  for (const [d, v] of vs) {
    const i = indexByDay.get(d),
      m = ms.get(d);
    if (!m) continue;
    const signal = t11Signal({
      vix: v.level,
      vixMA: v.ma,
      move: m.level,
      moveMA: m.ma,
    });
    if (i >= first && (signal === T11_ACTIVE || signal === "DANGER"))
      triggers.push({ day: d, signal });
    if (signal !== T11_ACTIVE || (anchor != null && i < anchor)) continue;
    if (start == null || i - start >= T11_HOLD) start = i;
    if (!last || d > last) last = d;
  }
  const window = t11Window(day, dates[start], last);
  return {
    vix,
    move,
    window,
    scan: { first: dates[first], through: day, triggers },
  };
}
function calculate(frames, day, now, events, prior) {
  const i = indexByDay.get(day);
  const issues = [...frames.issues];
  const critical = issues.filter((v) => !/^\^(MOVE|VIX)/.test(v));
  if (critical.length) throw Error(issues.join(" · "));
  let credit = {};
  for (const sym of ["HYG", "LQD"]) {
    try {
      credit[sym] = auditCredit(sym, frames[sym], i, events[sym]);
    } catch {
      critical.push(sym + " dividend or adjusted close unverified");
    }
  }
  if (critical.length) throw Error(critical.join(" · "));
  const value = (s, n) => {
    try {
      return dayWindow(frames[s], i, n).map((v) => v.close);
    } catch {
      throw Error(s + " history incomplete");
    }
  };
  ensure(
    validRate(frames["^TNX"].stamp, value("^TNX", 1)[0], day, now),
    "^TNX MISSING before close",
  );
  const yields = value("^TNX", 63),
    y10 = yields.at(-1),
    lo = Math.min(...yields),
    hi = Math.max(...yields);
  ensure(hi > lo, "^TNX range unavailable");
  const radar = replayRadar(day, frames["^VIX"], frames["^MOVE"], prior);
  const { vix: vixSeries, move: moveSeries } = radar;
  const inputs = {
    day,
    ...trend(frames.SPY, i),
    hyg: credit.HYG.adjusted_pct,
    lqd: credit.LQD.adjusted_pct,
    t65: Math.round(((y10 - lo) / (hi - lo)) * 1e12) / 1e10,
    y10,
    vix: vixSeries.level,
    vixMA: vixSeries.ma,
    move: moveSeries.level,
    moveMA: moveSeries.ma,
    ...radar.window,
  };
  return {
    day,
    inputs,
    issues: critical,
    as_of: stamp(now),
    diagnostics: {
      credit,
      tnx_at: stamp(frames["^TNX"].stamp),
      radar: { vix: vixSeries, move: moveSeries, scan: radar.scan },
      rates_min: lo,
      tnx_prior: yields.at(-2),
      rates_max: hi,
      sources: Object.fromEntries(
        symbols.map((s) => [s, frames[s]?.source ?? "missing"]),
      ),
      price_dates: Object.fromEntries(
        symbols.map((s) => [s, frames[s]?.has(day) ? day : null]),
      ),
      cross_check: { status: "not required" },
    },
  };
}
async function observe(env, day, now, prior, locked, manual = false) {
  const [frames, events] = await Promise.all([
    quotes(day, now, providerFor(env)),
    Promise.all(
      ["HYG", "LQD"].map(async (s) => {
        try {
          return [s, await issuerDates(s)];
        } catch {
          throw Error(s + " issuer verification unavailable");
        }
      }),
    ).then(Object.fromEntries),
  ]);
  const snapshot = calculate(frames, day, now, events, prior);
  if (locked && isME(day) && (manual || model(snapshot.inputs).near_tie)) {
    snapshot.diagnostics.yahoo_prints = Object.fromEntries(
      coreSymbols.map((k) => [
        k,
        observedPrint(k, frames[k], day, snapshot.as_of),
      ]),
    );
  }
  try {
    await confirmPrices(snapshot, events, locked, crossCheck, manual);
  } catch (err) {
    // Preserve the original dated prints even when the additional independent
    // source puts a decision on hold before the Tiingo publication window.
    if (!manual && locked && snapshot.diagnostics.yahoo_prints) {
      snapshot.diagnostics.cross_check = {
        status: err.code === "POLARITY" ? "discrepancy" : "pending",
      };
      validateInputs(snapshot.inputs, snapshot.diagnostics, day);
      await env.DB.prepare(
        "INSERT OR IGNORE INTO staged465(day,snapshot) VALUES(?,?)",
      )
        .bind(day, JSON.stringify({ ...snapshot, locked }))
        .run();
    }
    throw err;
  }
  return { ...snapshot, locked };
}
