const symbols = ["SPY", "HYG", "LQD", "^TNX", "^VIX", "^VIX3M", "^MOVE"];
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
function vol(arr, n) {
  const end = arr.length - 1,
    returns = [];
  for (let j = end - n + 1; j <= end; j++)
    returns.push(Math.log(arr[j]) - Math.log(arr[j - 1]));
  const m = mean(returns);
  return (
    Math.sqrt((252 * returns.reduce((a, x) => a + (x - m) ** 2, 0)) / (n - 1)) *
    100
  );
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
function washout(prices, state) {
  const rv20 = vol(prices, 20),
    rv40 = vol(prices, 40),
    rv = Math.max(rv20, rv40);
  const fired = !!state?.armed && rv <= 100 / 3;
  const armed = rv >= 40 || (!!state?.armed && !fired);
  return {
    rv20,
    rv40,
    armed,
    vt: fired ? "FIRED" : armed ? "ARMED" : "QUIET",
    shadowDays: fired ? 63 : Math.max(0, (state?.shadowDays || 0) - 1),
  };
}
function calculate(frames, day, now, events, prior) {
  const i = indexByDay.get(day);
  const issues = [...frames.issues];
  const critical = issues.filter((v) => !v.startsWith("^MOVE"));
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
  const bars = value("SPY", 325),
    prices = value("SPY", 541);
  let state = prior;
  const gap = prior ? i - indexByDay.get(prior.day) : 500;
  ensure(gap >= 1 && gap <= 500, "SPY history discontinuity");
  for (let lag = gap - 1; lag >= 0; lag--)
    state = washout(prices.slice(-lag - 41, prices.length - lag), state);
  const move = frames["^MOVE"]?.get(day)?.close ?? null;
  const priorMove = frames["^MOVE"]?.get(dates[i - 10])?.close;
  const moveRoc = move > 0 && priorMove > 0 ? roc(move, priorMove) : null;
  if (moveRoc == null && !issues.some((x) => x.includes("MOVE")))
    issues.push("MOVE MISSING · 10-session comparison");
  const inputs = {
    day,
    ...trend(frames.SPY, i),
    hyg: credit.HYG.adjusted_pct,
    lqd: credit.LQD.adjusted_pct,
    t65: Math.round(((y10 - lo) / (hi - lo)) * 1e12) / 1e10,
    y10,
    ...state,
    vix: value("^VIX", 1)[0],
    vix3m: value("^VIX3M", 1)[0],
    move,
    moveRoc,
    t02: roc(bars.at(-1), bars.at(-29)),
  };
  return {
    day,
    inputs,
    issues,
    as_of: stamp(now),
    diagnostics: {
      credit,
      tnx_at: stamp(frames["^TNX"].stamp),
      rates_min: lo,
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
async function observe(env, day, now, prior, locked) {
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
  if (isME(day) && model(snapshot.inputs).near_tie) {
    try {
      snapshot.diagnostics.cross_check = await crossCheck(
        day,
        snapshot.inputs,
        events,
      );
    } catch {
      if (locked)
        throw Error(
          "NEAR-TIE · VERIFY QUOTE · Independent prices unavailable or conflicting",
        );
      snapshot.diagnostics.cross_check = { status: "pending" };
    }
  }
  return { ...snapshot, locked };
}
