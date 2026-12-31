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
  const day = dates[i];
  for (const d of dates.slice(i - 63, i + 1)) {
    const x = rows.get(d);
    ensure((x.split === undefined || x.split === 1) &&
      (x.splitFactor === undefined || x.splitFactor === 1), "Unsupported bond split");
  }
  ensure(events && typeof events === "object", symbol + " issuer evidence unavailable");
  if (events.navDay !== undefined)
    ensure(events.navDay >= dates[i - 1] && events.navDay <= day,
      symbol + " issuer page stale or ahead of close");
  const ex = Object.keys(events).filter((d) => dates[i - 63] < d && d <= day);
  // Compare each declared payment, including the second December ex-date.
  ensure(
    ex.length &&
      ex.every(
        (d) => Number.isFinite(events[d]) && events[d] > 0 &&
          Math.abs(record.distributions[d]?.amount - events[d]) <= 0.000501,
      ) &&
      Object.keys(record.distributions).every((d) => ex.includes(d)),
    symbol + " ex-date mismatch",
  );
  // First new session after calendar verification. Preserve the in-flight
  // Dec 31 close and its retries under their original admission contract.
  if (day < "2027-01-04") {
    ensure(ex.some(d => d.startsWith(day.slice(0, 7))),
      symbol + " current-month dividend unverified");
  } else {
    const plan = issuerWindow(symbol, day, dates[i - 63]);
    if (plan.expiryWarning) console.warn(symbol + " issuer calendar renewal due");
    ensure(plan.required.length && plan.required.every(d => ex.includes(d)),
      symbol + " scheduled dividend missing");
    ensure(ex.every(d => plan.required.includes(d) || plan.contingent.includes(d)),
      symbol + " unexplained ex-date");
  }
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
// The live close and the read-only replay use the same range calculation.
function rateBand(yields) {
  const y10 = yields.at(-1),
    lo = Math.min(...yields),
    hi = Math.max(...yields);
  ensure(hi > lo, "^TNX range unavailable");
  return {
    lo,
    hi,
    y10,
    t65: Math.round(((y10 - lo) / (hi - lo)) * 1e12) / 1e10,
  };
}
function calculate(frames, day, now, events, prior) {
  const i = indexByDay.get(day);
  const price_dates = Object.fromEntries(
    symbols.map((k) => [
      k,
      [...(frames[k]?.keys() ?? [])]
        .filter((date) => date <= day && positive(frames[k].get(date)?.close))
        .map((date) => frames[k].get(date).bar_at?.slice(0, 10) ?? date)
        .reduce((latest, d) => (!latest || d > latest ? d : latest), null),
    ]),
  );
  const staleSeries = lagging(price_dates, day);
  if (staleSeries.some(x => coreSymbols.includes(x.ticker))) {
    const message = staleSeries.map(lagLabel).join(" · ");
    throw Object.assign(Error(message), { staleSeries, invalidPayload: true });
  }
  const issues = [...frames.issues];
  const critical = issues.filter((v) => !/^\^(MOVE|VIX|TNX)/.test(v));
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
  const dated = (k) => price_dates[k] === day && frames[k]?.source === "Yahoo Finance";
  let yields = [], rates = {lo:null, hi:null, y10:null, t65:null};
  if (dated("^TNX") && validRate(frames["^TNX"].stamp, frames["^TNX"].get(day)?.close, day, now)) {
    try {
      yields = value("^TNX", 63);
      rates = rateBand(yields);
    } catch { /* No substitute for an incomplete same-day rate window. */ }
  }
  const {lo, hi, y10, t65} = rates;
  const radar = replayRadar(day, dated("^VIX") ? frames["^VIX"] : null,
    dated("^MOVE") ? frames["^MOVE"] : null, prior);
  const { vix: vixSeries, move: moveSeries } = radar;
  const inputs = {
    day,
    ...trend(frames.SPY, i),
    hyg: credit.HYG.adjusted_pct,
    lqd: credit.LQD.adjusted_pct,
    t65,
    y10,
    vix: vixSeries.level,
    vixMA: vixSeries.ma,
    move: moveSeries.level,
    moveMA: moveSeries.ma,
    ...radar.window,
  };
  // Assert the existing adapters' price basis without substituting either series.
  check(inputs.spy === frames.SPY.get(day).close, "SPY unadjusted close");
  for (const k of coreSymbols.slice(1)) {
    check(
      credit[k].end_adj === frames[k].get(day).adj &&
        credit[k].start_adj === frames[k].get(dates[i - 63]).adj,
      k + " total-return anchors",
    );
  }
  return {
    day,
    inputs,
    issues: critical,
    as_of: stamp(now),
    diagnostics: {
      credit,
      tnx_at: y10 == null ? null : stamp(frames["^TNX"].stamp),
      radar: { vix: vixSeries, move: moveSeries, scan: radar.scan },
      rates_min: lo,
      tnx_prior: y10 == null ? null : yields.at(-2),
      rates_max: hi,
      sources: Object.fromEntries(
        symbols.map((s) => [s, frames[s]?.source ?? "missing"]),
      ),
      price_dates,
      observedAt: Object.fromEntries(
        symbols.map((k) => [
          k,
          !dated(k) ? null : k === "^TNX" ? (y10 == null ? null : stamp(frames[k].stamp)) : frames[k].get(day)?.bar_at,
        ]),
      ),
      cross_check: { status: "not required" },
    },
  };
}
// Keep the original independent Yahoo tape for the decision-day radar.
// Retry MOVE three times on missing, stale or malformed data. Bound the
// whole attempt sequence so the optional index cannot strand the lock.
async function moveHistory(day,get=fetch,delay=ms=>new Promise(r=>setTimeout(r,ms))) {
  let best;
  for(let attempt=0;attempt<=3;attempt++){
    if(attempt)await delay(50*2**(attempt-1));
    try {
      const response=await get("https://query"+(1+attempt%2)+
        ".finance.yahoo.com/v8/finance/chart/%5EMOVE?range=4y&interval=1d&includeAdjustedClose=true&events=div%2Csplits",
        {headers:{"User-Agent":"Market-Regime-HQ/7.0.4"},redirect:"error",signal:AbortSignal.timeout(2600)});
      if(!response.ok)continue;
      const rows=decodePrices(await response.json(),"^MOVE");
      const complete=positive(rows.get(day)?.close);
      if(complete && radarHistory(rows,day).observations===756)return rows;
      if(!best || complete || !positive(best.get(day)?.close))best=rows;
    } catch { /* continue with the other Yahoo endpoint */ }
  }
  if(best)return best;
  throw Error("MOVE unavailable");
}
function resilientQuotes(env) {
  const provider=providerFor(env);
  const original=provider.getVolatilityAndRates.bind(provider);
  provider.getVolatilityAndRates=(symbol,day)=>symbol==="^MOVE"?moveHistory(day):original(symbol,day);
  return provider;
}
async function observe(env, day, now, prior, locked, manual = false) {
  if(locked&&await primary717.enabled(env.DB,day))
    return primary717.observeClose(env,day,now,prior,manual);
  const [frames, events] = await Promise.all([
    quotes(day, now, resilientQuotes(env)),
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
  if (locked) {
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

function watchFromResults(a, b) {
  return {
    T65: a.t65_gate == null ? "Unavailable" : a.t65_gate ? "ACTIVE" : "CLEAR",
    "T65 · Extra-Patient": b.t65_gate ? "ACTIVE" : "CLEAR",
    September: a.t18 ? "FLOOR" : "OFF",
    T62: a.t62 ? "ON" : "OFF",
    T11: a.move_status,
    Base: a.trend ? "PASS" : "FAIL",
    "Extra-Patient": b.trend ? "PASS" : "FAIL",
    Credit: a.credit ? "PASS" : "FAIL",
  };
}
// Only the server builds daily states. Simulator fixtures keep using model().
const dailyCache = new WeakMap();
function dailyState(s, calendarDate = s.day, recordedRadar) {
  const key = calendarDate + JSON.stringify(s);
  const cached = dailyCache.get(s);
  if (cached?.key === key) return cached.state;
  const radar = recordedRadar ?? t11(s);
  const results = Object.fromEntries(
    modes.map((m) => [m, model(s, m, calendarDate, radar)]),
  );
  // A missing yield has no score. Keep both price-based lights exactly as computed.
  if (!Number.isFinite(s.t65)) for (const r of Object.values(results)) {
    for (const k of ["ratePts","score","rawCtx","bonus","t65_gate","t11_tailwind"]) r[k]=null;
  }
  const a = results.base_me;
  const state = {
    day: s.day,
    calendarDate,
    results,
    radar,
    watch: watchFromResults(a, results.extra_patient_me),
    previewRate: s.t65 == null ? null : s.t65 > 80 ? 40 : 92,
    nearTies: {
      base_me: Math.abs(a.trend_diff) <= 0.15,
      extra_patient_me: [25, 26].includes(s.epPassCount),
      credit: Math.abs(a.credit_spread) <= 0.15,
    },
    preClose: {
      trend: Math.abs(a.trend_diff) <= 0.5,
      ep: Math.abs(s.epPct - 20) <= 0.5,
      credit: Math.abs(a.credit_spread) <= 0.5,
    },
  };
  dailyCache.set(s, { key, state });
  return state;
}
function watch(s) {
  return dailyState(s).watch;
}
function changes(old, s, daily = dailyState(s)) {
  const prior = dailyState(old), a = prior.watch,
    b = daily.watch,
    m = daily.results.base_me;
  const desc = {
    T65: s.t65 == null ? "Unavailable" : s.t65.toFixed(2) + "% of 63-day range",
    September: "September floor",
    Base: signed(m.trend_diff) + "% vs 200d SMA",
    Credit: signed(m.credit_bps) + " bps",
    T11:
      m.move_gap == null || m.vix_gap == null
        ? m.move_status
        : "756d gaps · VIX " +
          signed(m.vix_gap) +
          " · MOVE " +
          signed(m.move_gap) +
          " · informational only",
  };
  const before = visibleWatch(prior), after = visibleWatch(daily);
  return alertSignals
    .filter((k) => a[k] !== b[k] && before[k] !== "Unavailable" && after[k] !== "Unavailable")
    .filter(k => k !== "T65" || (s.t65 != null && old.t65 != null))
    .map((signal) => ({
      signal,
      before: before[signal],
      after: after[signal],
      reading: desc[signal],
    }));
}
