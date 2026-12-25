// NYSE opens and closes are generated from exchange_calendars, including holidays and half days.
const dates = sessions.map((s) => s[0]);
const sectorNames = [
  "XLB",
  "XLE",
  "XLF",
  "XLI",
  "XLK",
  "XLP",
  "XLU",
  "XLV",
  "XLY",
];
const symbols = [
  "SPY",
  "HYG",
  "LQD",
  "RSP",
  ...sectorNames,
  "^GSPC",
  "^VIX",
  "^MOVE",
  "^TNX",
  "^VIX3M",
];
const macroNames = ["PAYEMS", "USGOVT", "USEHS"];
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const rounded = (x) => Number(x.toFixed(10));
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const roc = (a, b) => (a / b - 1) * 100;
function ensure(value, msg = "Some market inputs could not be verified.") {
  if (!value) throw Error(msg);
  return value;
}
function target(now) {
  const i = sessions.findLastIndex((row) => row[1] <= now);
  ensure(i >= 0 && i + 3 < sessions.length, "Exchange calendar unavailable.");
  // The v4.2 daily lock remains 16:15 New York even on early closes.
  return {
    i,
    day: dates[i],
    locked: now >= sessions[i][1] + (6 * 60 + 45) * 60,
  };
}
function health(snap, now) {
  const idx = dates.indexOf(snap.day),
    last = sessions.findLastIndex((v) => v[2] <= now);
  const exp = sessions[idx + 3]?.[2] || 0;
  const invalid =
    idx < 0 || snap.day > iso(now) || now < sessions[idx][1] || !exp;
  const stale = invalid || exp <= now;
  return {
    ...snap,
    stale,
    age_sessions: invalid ? null : Math.max(0, last - idx),
    expires_at: exp,
    oldest_day: snap.day,
    alerts_paused: !!snap.fault || stale,
  };
}
async function fetchVendor(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Market-Regime-HQ/4.2 (market data verification)",
    },
    signal: AbortSignal.timeout(7200),
  });
  ensure(res.ok, "A data provider is unavailable.");
  return res;
}
function decodePrices(payload, symbol) {
  const r = payload.chart.result[0];
  ensure(r.meta.symbol === symbol);
  const div = {},
    bond = symbol === "HYG" || symbol === "LQD";
  if (bond) {
    ensure(
      !Object.keys(r.events?.splits || {}).length &&
        r.indicators.adjclose?.[0]?.adjclose,
      "Dividend-adjusted prices unavailable.",
    );
    for (const d of Object.values(r.events?.dividends || {})) {
      ensure(Number.isFinite(d.amount) && d.amount >= 0);
      const day = iso(d.date);
      div[day] = (div[day] || 0) + d.amount;
    }
  }
  const q = r.indicators.quote[0],
    rows = new Map();
  let prev = "";
  for (const [i, t] of r.timestamp.entries()) {
    const day = iso(t);
    ensure(day > prev);
    prev = day;
    if (!Number.isFinite(q.close[i])) continue;
    rows.set(day, {
      close: q.close[i],
      high: q.high?.[i],
      low: q.low?.[i],
      adj: r.indicators.adjclose?.[0]?.adjclose?.[i],
      div: div[day] || 0,
    });
  }
  ensure(Object.keys(div).every((d) => rows.has(d)));
  return rows;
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
    source: "Yahoo Finance",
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
function step(p, date, exp, momentum, bull, danger) {
  const fired = !!p.armed && exp >= 30,
    armed = !!(p.armed || exp <= 25) && !fired,
    cd = p.remaining || 0;
  const thrust = momentum >= 16 && !cd && !p.above;
  const held = p.held > 0 && p.held < 63 ? p.held + 1 : bull ? 1 : 0;
  return {
    date,
    armed,
    vt: fired ? "FIRED" : armed ? "ARMED" : "IDLE",
    last74: fired ? date : p.last74 || null,
    above: momentum >= 16,
    last02: thrust ? date : p.last02 || null,
    remaining: thrust ? 63 : Math.max(0, cd - 1),
    cooldown: thrust ? 0 : cd || Number(momentum >= 16),
    held,
    vm: danger ? "DANGER" : held ? "ACTIVE" : "IDLE",
  };
}
function calculate(frames, current, prior, macro, now) {
  const { day, i, locked } = current;
  const close = (symbol, n) =>
    dayWindow(frames[symbol], i, n).map((x) => x.close);
  const spy = close("SPY", 325),
    sma = mean(spy.slice(-200));
  let ep = 0;
  for (let k = 199; k < 325; k++)
    ep += Number(spy[k] >= mean(spy.slice(k - 199, k + 1)));
  const HYG = creditCheck(frames.HYG, i),
    LQD = creditCheck(frames.LQD, i);
  const credit = {
    sessions: 63,
    start: dates[i - 63],
    end: day,
    funds: { HYG, LQD },
    spread_pct: adjustedSpread(HYG.adjusted_pct, LQD.adjusted_pct),
  };
  const rates = close("^TNX", 63),
    y10 = rates.at(-1),
    rates_min = Math.min(...rates),
    rates_max = Math.max(...rates);
  ensure(rates_max > rates_min);
  const vix = close("^VIX", 900),
    move = dates
      .slice(i - 899, i + 1)
      .map((d) => frames["^MOVE"].get(d)?.close);
  ensure(
    move.at(-1) > 0 &&
      move.filter(Number.isFinite).length >= 504 &&
      move.every((x) => x === undefined || (Number.isFinite(x) && x > 0)),
  );
  const year = Number(day.slice(0, 4)),
    month = Number(day.slice(5, 7));
  const cutoff = String(year - 10) + day.slice(4);
  const start = dates.findIndex((d) => d > cutoff);
  const px = dayWindow(frames["^GSPC"], i, i - start + 63);
  const widths = [];
  let hi = [],
    lo = [];
  for (let j = 0; j < px.length; j++) {
    const p = px[j];
    ensure(p.low > 0 && Number.isFinite(p.high) && p.high >= p.low);
    while (hi.length && px[hi.at(-1)].high <= p.high) hi.pop();
    while (lo.length && px[lo.at(-1)].low >= p.low) lo.pop();
    hi.push(j);
    lo.push(j);
    if (hi[0] <= j - 63) hi.shift();
    if (lo[0] <= j - 63) lo.shift();
    if (j >= 62) widths.push(px[hi[0]].high / px[lo[0]].low - 1);
  }
  const w = widths.at(-1);
  const t63 =
    (100 *
      (widths.filter((x) => x < w).length +
        (1 + widths.filter((x) => x === w).length) / 2)) /
    widths.length;
  const gap = prior ? i - dates.indexOf(prior.date) : 500;
  ensure(gap > 0 && gap <= 500);
  let state = prior || {},
    move_avg,
    vix_avg,
    rv20,
    rv40,
    vtExp,
    t02;
  for (let lag = gap - 1; lag >= 0; lag--) {
    const last = px.length - lag,
      spx = px.slice(last - 41, last).map((x) => x.close);
    rv20 = vol(spx, 20);
    rv40 = vol(spx, 40);
    vtExp = 1000 / Math.max(rv20, rv40);
    t02 = rounded(roc(spx.at(-1), spx.at(-29)));
    ensure(Number.isFinite(vtExp) && vtExp > 0);
    const end = vix.length - lag,
      observed = move.slice(0, end).filter(Number.isFinite).slice(-252);
    vix_avg = mean(vix.slice(end - 252, end));
    move_avg = mean(observed);
    const high = vix[end - 1] > vix_avg && observed.length === 252;
    state = step(
      state,
      dates[i - lag],
      vtExp,
      t02,
      high && move[end - 1] < move_avg,
      high && move[end - 1] > move_avg,
    );
  }
  const sectors_above = sectorNames.filter((sym) => {
    const a = close(sym, 50);
    return a.at(-1) > mean(a);
  });
  const rsp = close("RSP", 64),
    t = dates.slice(i + 1).findIndex((d) => !d.startsWith(day.slice(0, 7)));
  const inputs = checked({
    mode: "base",
    spy: spy.at(-1),
    sma,
    epPct: (100 * ep) / 126,
    hyg: HYG.adjusted_pct,
    lqd: LQD.adjusted_pct,
    t65: rounded((100 * (y10 - rates_min)) / (rates_max - rates_min)),
    y10,
    t18: Number(month === 9),
    t62: Number(year % 4 === 3),
    arming: year % 4 === 2 && month === 12 && Number(day.slice(-2)) >= 15,
    vm: state.vm,
    vmDays: state.held,
    t63,
    vt: state.vt,
    vtExp,
    t02,
    cooldown: state.cooldown,
    t44: macro.first.yoy_pct,
    rv20,
    rv40,
    rvol: vol(spy, 20),
    vix: vix.at(-1),
    vix3m: close("^VIX3M", 1)[0],
    rspSpyRoc: roc(rsp.at(-1) / spy.at(-1), rsp[0] / spy.at(-64)),
    sec: sectors_above.length,
    t,
  });
  ensure(inputs);
  const result = model(inputs);
  if (
    locked &&
    (t === 0 || t === 10) &&
    Math.min(Math.abs(result.credit_spread), Math.abs(result.trend_diff)) <=
      0.15
  )
    throw Error("A second vendor must confirm this close.");
  const sources = Object.fromEntries(symbols.map((s) => [s, "Yahoo Finance"]));
  return {
    day,
    locked,
    execution: dates[i + 1],
    inputs,
    result,
    state,
    as_of: new Date(now * 1000).toISOString(),
    diagnostics: {
      credit,
      macro,
      move: move.at(-1),
      move_avg,
      vix_avg,
      rates_min,
      rates_max,
      spx: px.at(-1).close,
      sectors_above,
      sources,
    },
    cross_check: { status: locked ? "not required" : "provisional" },
  };
}
async function quotes() {
  const frames = {};
  let next = 0;
  async function run() {
    while (next < symbols.length) {
      const s = symbols[next++];
      const range =
        { SPY: "2y", "^GSPC": "15y", "^VIX": "4y", "^MOVE": "4y" }[s] || "6mo";
      const r = await fetchVendor(
        "https://query1.finance.yahoo.com/v8/finance/chart/" +
          encodeURIComponent(s) +
          "?range=" +
          range +
          "&interval=1d&includeAdjustedClose=true&events=div%2Csplits",
      );
      frames[s] = decodePrices(await r.json(), s);
    }
  }
  await Promise.all([run(), run(), run(), run()]);
  return frames;
}
async function fred(code, asOf) {
  const url = asOf
    ? "https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=" +
      code +
      "&vintage_date=" +
      asOf
    : "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + code;
  const csv = (await (await fetchVendor(url)).text()).trim().split(/\r?\n/);
  const head = csv.shift().split(",")[1] || "";
  if (asOf)
    ensure(
      head.startsWith(code + "_") &&
        /^\d{8}$/.test(head.slice(code.length + 1)) &&
        head.slice(code.length + 1) <= asOf.replaceAll("-", ""),
    );
  else ensure(head === code);
  const data = {};
  for (const line of csv) {
    const [k, v] = line.split(",");
    if (/^\d{4}-\d\d-\d\d$/.test(k) && Number(v) > 0) data[k] = Number(v);
  }
  ensure(Object.keys(data).length > 12);
  return data;
}
function payroll(values, month) {
  const yearAgo = String(+month.slice(0, 4) - 1) + month.slice(4);
  const levels = Object.fromEntries(
    macroNames.map((k, i) => [k, [values[i][yearAgo], values[i][month]]]),
  );
  const privateOnly = (k) =>
    levels.PAYEMS[k] - levels.USGOVT[k] - levels.USEHS[k];
  ensure(privateOnly(0) > 0 && privateOnly(1) > 0);
  return { levels, yoy_pct: rounded(roc(privateOnly(1), privateOnly(0))) };
}
async function payrollUpdate(known, now) {
  const series = await Promise.all(macroNames.map((s) => fred(s)));
  const months = series.map((v) => Object.keys(v).at(-1)),
    month = months[0];
  ensure(
    months.every((m) => m === month) &&
      month >= known.month &&
      month.slice(0, 7) < iso(now).slice(0, 7) &&
      now - Date.parse(month) / 1000 <= 75 * 86400,
  );
  const revised = payroll(series, month);
  if (month === known.month) return { ...known, revised };
  let lo = Date.parse(month) / 86400000 + 32,
    hi = Math.floor(now / 86400);
  lo -= new Date(lo * 86400000).getUTCDate() - 1;
  const vintage = (d) => fred("PAYEMS", iso(d * 86400));
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((await vintage(mid))[month]) hi = mid;
    else lo = mid + 1;
  }
  ensure(!(await vintage(lo - 1))[month]);
  const day = iso(lo * 86400),
    first = payroll(
      await Promise.all(macroNames.map((s) => fred(s, day))),
      month,
    );
  return { month, vintage: day, first, revised };
}
