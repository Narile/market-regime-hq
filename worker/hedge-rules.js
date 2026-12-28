// Independent research only. Returns and errors are in decimal total-return units.
const hedgeVersion = "hedge-reliability-1.0.0";
const hedgeStart = "2026-12-31";
const hedgePenalty = 10;
const hedgeModel = {
  allocation_authority_pct: 0,
  model_version: hedgeVersion,
  penalty: hedgePenalty,
  minimum_test_months: 36,
  blend_weights: [0.5, 0.5],
};
function hedgeCheck(ok, reason) {
  if (!ok) throw new Error(reason);
}
function hedgePeriod(day) {
  const following = nextME(day);
  const start = indexByDay.get(day) + 1;
  const end = indexByDay.get(following) + 1;
  hedgeCheck(
    isME(day) && sessions[start] && sessions[end],
    "Unknown execution calendar",
  );
  return {
    month_end: day,
    execution_date: dates[start],
    execution_close_utc: stamp(sessions[start][2]),
    maturity_date: dates[end],
    maturity_close_utc: stamp(sessions[end][2]),
  };
}

// Reject malformed/ambiguous input. Ignore all extra predictor columns, even if populated.
function hedgeCSV(text) {
  const parse = (line) => {
    const cells = [];
    let value = "",
      quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (quoted && line[i + 1] === '"') {
          value += c;
          i++;
        } else quoted = !quoted;
      } else if (!quoted && c === ",") {
        cells.push(value.trim());
        value = "";
      } else value += c;
    }
    hedgeCheck(!quoted, "Malformed monthly panel");
    return [...cells, value.trim()];
  };
  hedgeCheck(
    typeof text === "string" && text.trim(),
    "monthly_features.csv unavailable",
  );
  const lines = text.trim().split(/\r?\n/);
  const header = parse(lines.shift());
  const names = header.slice(1, 14);
  hedgeCheck(
    header[0]?.toLowerCase() === "date" &&
      names.length === 13 &&
      new Set(names).size === 13 &&
      names.every((x) => x && x !== "available_at_utc"),
    "Expected date and 13 original predictors",
  );
  const at = header.indexOf("available_at_utc", 14);
  const rows = new Map();
  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = parse(line);
    const day = cells[0];
    hedgeCheck(
      /^\d{4}-\d{2}-\d{2}$/.test(day) && !rows.has(day),
      "Invalid or duplicate monthly date",
    );
    const values = names.map((_, i) => {
      const v = cells[i + 1] ?? "";
      return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[Ee][-+]?\d+)?$/.test(v) &&
        Number.isFinite(+v)
        ? +v
        : null;
    });
    rows.set(day, {
      values,
      available_at_utc: at < 0 ? null : (cells[at] ?? ""),
    });
  }
  return { names, rows };
}
function hedgeReturns(bars) {
  return bars.slice(1).map(([day, s, b], i) => {
    const [, s0, b0] = bars[i];
    hedgeCheck([s, b, s0, b0].every(positive), "Invalid adjusted close");
    return { day, spy: s / s0 - 1, ief: b / b0 - 1 };
  });
}
function hedgeTail(returns, count) {
  hedgeCheck(count > 0 && returns.length >= count, "Empty return window");
  const worst = returns
    .slice()
    .sort((a, b) => a.spy - b.spy || a.day.localeCompare(b.day))
    .slice(0, count);
  return {
    days: worst.map((x) => x.day),
    mean: worst.reduce((s, x) => s + x.ief, 0) / count,
  };
}
function hedgeReference(bars) {
  hedgeCheck(bars.length === 65, "Need 65 consecutive closes");
  const returns = hedgeReturns(bars);
  const corr = trianglePearson(
    returns.map((x) => x.spy),
    returns.map((x) => x.ief),
  );
  hedgeCheck(Number.isFinite(corr), "Undefined 64-session correlation");
  return [corr, hedgeTail(returns, 7).mean];
}
function hedgeOutcome(bars) {
  // bars[0] is the execution close. The return into that close is never scored.
  const daily = hedgeReturns(bars);
  return hedgeTail(daily, Math.ceil(daily.length / 10));
}

// Center the response. Scale each feature by population SD, with zero slope
// for a constant training column. Solve the positive-definite system by Cholesky.
function hedgeRidge(X, y, query) {
  const n = X.length,
    k = query.length;
  hedgeCheck(
    n > 0 &&
      n === y.length &&
      y.every(Number.isFinite) &&
      [query, ...X].every(
        (row) => row.length === k && row.every(Number.isFinite),
      ),
    "Incomplete ridge sample",
  );
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const mean = query.map((_, j) => avg(X.map((x) => x[j])));
  const sd = mean.map((m, j) =>
    X.every((x) => x[j] === X[0][j])
      ? 0
      : Math.sqrt(avg(X.map((x) => (x[j] - m) ** 2))),
  );
  const standard = (x) => x.map((v, j) => (sd[j] ? (v - mean[j]) / sd[j] : 0));
  const z = X.map(standard),
    intercept = avg(y);
  const L = mean.map(() => Array(k).fill(0));
  const weights = Array(k).fill(0);
  for (let a = 0; a < k; a++) {
    for (let b = 0; b <= a; b++) {
      let v = a === b ? hedgePenalty : 0;
      for (const x of z) v += x[a] * x[b];
      for (let j = 0; j < b; j++) v -= L[a][j] * L[b][j];
      L[a][b] = a === b ? Math.sqrt(v) : v / L[b][b];
    }
    let rhs = z.reduce((s, x, i) => s + x[a] * (y[i] - intercept), 0);
    for (let j = 0; j < a; j++) rhs -= L[a][j] * weights[j];
    weights[a] = rhs / L[a][a];
  }
  for (let i = k - 1; i >= 0; i--) {
    for (let j = i + 1; j < k; j++) weights[i] -= L[j][i] * weights[j];
    weights[i] /= L[i][i];
  }
  const prediction = standard(query).reduce(
    (s, x, j) => s + x * weights[j],
    intercept,
  );
  hedgeCheck(Number.isFinite(prediction), "Unusable regression");
  return prediction;
}
function hedgeFit(samples, inputs, cutoff) {
  const rows = samples.filter(
    (x) =>
      instant(x.matured_at_utc) < instant(cutoff) &&
      instant(x.observed_at_utc) <= instant(cutoff),
  );
  hedgeCheck(
    rows.length && new Set(rows.map((x) => x.day)).size === rows.length,
    "No distinct matured training rows",
  );
  const y = rows.map((r) => r.y);
  const fit = (key) =>
    hedgeRidge(
      rows.map((r) => r[key]),
      y,
      inputs[key],
    );
  const R = fit("reference"),
    P = fit("panel");
  return { R, P, B: (R + P) / 2, training_count: rows.length };
}
function hedgeErrors(prediction, outcome) {
  if (prediction.status !== "forecast") return null;
  return Object.fromEntries(
    ["R", "P", "B"].map((k) => {
      const e = prediction[k] - outcome;
      return [k, { squared_error: e * e, absolute_error: Math.abs(e) }];
    }),
  );
}
