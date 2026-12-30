// Quant-only scenario. This window is independent of activeDecision and model.
// Each later capture records 63-session total returns, rather than raw fund prices.
// Chain them to the archived adjusted observations on the same return basis.
function forwardWindow(seed, captures, i) {
  const spy = seed.spy.slice(),
    hyg = seed.hyg.slice(),
    lqd = seed.lqd.slice();
  const positive = (n) => Number.isFinite(n) && n > 0;
  let pos = indexByDay.get(seed.day);
  ensure(
    spy.length === 200 &&
      hyg.length === 64 &&
      lqd.length === 64 &&
      [...spy, ...hyg, ...lqd].every(positive) &&
      pos <= indexByDay.get(i.day),
  );
  for (const row of captures) {
    if (row.day > i.day) break;
    ensure(row.day === dates[++pos] && positive(row.spy));
    spy.push(row.spy);
    for (const [series, ret] of [
      [hyg, row.hyg],
      [lqd, row.lqd],
    ]) {
      ensure(Number.isFinite(ret) && ret > -100);
      series.push(series.at(-63) * (1 + ret / 100));
    }
  }
  ensure(dates[pos] === i.day && spy.at(-1) === i.spy);
  const avg = spy.slice(-200).reduce((a, b) => a + b, 0) / 200;
  ensure(Math.abs(avg - i.sma) < 1e-7);
  for (const [series, ret] of [
    [hyg, i.hyg],
    [lqd, i.lqd],
  ])
    ensure(Math.abs(percentChange(series.at(-1), series.at(-64)) - ret) < 1e-7);
  return { spy: spy.slice(-200), hyg: hyg.slice(-64), lqd: lqd.slice(-64) };
}

function creditReview(bps) {
  return Math.abs(bps) <= 15 ? "Near tie" : "Outside band";
}

function forwardRows(s, window, edits) {
  const first = indexByDay.get(s.day);
  const last = indexByDay.get(isME(s.day) ? s.day : nextME(s.day));
  ensure(first <= last && dates[last].slice(0, 7) === s.day.slice(0, 7));
  const rows = [],
    spy = window.spy.slice();
  for (let j = 0; j <= last - first; j++) {
    // Shocks start with the first future session. Never shock the observed row.
    if (j) spy.push(s.i.spy * (1 + edits.spy / 100));
    const avg = spy.slice(-200).reduce((a, b) => a + b, 0) / 200;
    const tr = (series) => percentChange(series.at(-1), series[j]);
    const spread = j
      ? adjustedSpread(tr(window.hyg), tr(window.lqd)) * 100 + edits.credit
      : s.r.credit_bps;
    const trend = j ? percentChange(spy.at(-1), avg) : s.r.trend_diff;
    ensure(Number.isFinite(trend) && Number.isFinite(spread));
    rows.push({
      day: dates[first + j],
      trend,
      spread,
      review: creditReview(spread),
      target: 50 * (Number(trend >= 0) + Number(spread > 0)),
    });
  }
  return rows;
}

const forward = (() => {
  let cache,
    pending,
    current = 0;
  async function captures(s) {
    if (cache?.id === s.id) return cache.data;
    if (pending?.id === s.id) return pending.request;
    const request = fetch("/api/projection-history", {
      cache: "no-store",
    }).then(async (res) => {
      ensure(res.ok);
      const a = await res.json();
      ensure(
        a.engine === spec.engineVersion &&
          a.through === s.day &&
          Array.isArray(a.captures),
      );
      return a.captures;
    });
    pending = { id: s.id, request };
    try {
      const data = await request;
      if (pending?.request === request) cache = { id: s.id, data };
      return data;
    } finally {
      if (pending?.request === request) pending = null;
    }
  }
  function clear() {
    current++;
    $("forwardHead").replaceChildren();
    $("rolloff").replaceChildren();
  }
  function paint(rows, edits) {
    const last = rows.at(-1),
      edited = edits.spy || edits.credit;
    const label =
      rows.length === 1
        ? "Month-end observed · No sessions remaining"
        : edited
          ? "Sandbox shifts held from next close"
          : "Prices held flat";
    const number = (n) =>
      (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n).toFixed(2);
    const tie = rows.find((r, j) => j && r.review === "Near tie");
    $("rolloff").innerHTML =
      '<div class="roll-title"><h3>Forward month-end projection</h3>' +
      (rows.length > 1 ? "<strong>" + last.target + "% equity</strong>" : "") +
      "</div>" +
      '<p class="roll-caption">' +
      label +
      (tie ? " · First projected near tie " + briefDate(tie.day, false) : "") +
      "</p>" +
      '<div class="roll-table" role="region" aria-label="Projected trading sessions" tabindex="0">' +
      '<table aria-label="Month-End scenario by session"><thead><tr>' +
      '<th scope="col">Session</th><th scope="col">SPY vs.<br>200-day</th>' +
      '<th scope="col">Credit<br>spread</th><th scope="col">Credit<br>review</th></tr></thead><tbody>' +
      rows
        .map(
          (row, j) =>
            '<tr><th scope="row">' +
            briefDate(row.day, false) +
            (j === 0
              ? "<small>Observed</small>"
              : j === rows.length - 1
                ? "<small>Month-end</small>"
                : "") +
            "</th><td>" +
            number(row.trend) +
            "%</td><td>" +
            number(row.spread) +
            " bps</td>" +
            '<td><span class="' +
            (row.review === "Near tie" ? "roll-tie" : "") +
            '">' +
            row.review +
            "</span></td></tr>",
        )
        .join("") +
      "</tbody></table></div>" +
      '<p class="roll-method">After the observed close, each row rolls the 200-session SPY average and 63-session adjusted HYG/LQD returns forward. Near tie means credit is within ±15 bps of zero.</p><p class="roll-method">Wrong in 34 of 233 months 4 sessions before month-end (Low-Turnover: 27).</p>';
  }
  async function render(s, fresh, edits, allowed) {
    const key = ++current;
    const head = $("forwardHead"),
      body = $("rolloff");
    if (s.shadow || !allowed || fresh.id !== s.id) {
      clear();
      head.textContent = !allowed
        ? "Projection paused until the close is verified."
        : s.shadow
          ? "Switch to the governing Month-End model for the forward projection."
          : "Rebase to the latest verified close for the forward projection.";
      return;
    }
    head.innerHTML =
      '<div class="roll-status"><span>Active target<strong>' +
      s.share +
      "% equity</strong></span><span>Next review<strong>" +
      briefDate(s.review) +
      "</strong></span></div><p>Scenario projection only — only a verified Month-End close can reset the active target.</p>";
    try {
      let extra = [];
      if (s.day !== forwardSeed.day) {
        if (cache?.id !== s.id) body.textContent = "Checking archived closes…";
        extra = await captures(s);
      }
      if (key !== current) return;
      const history = forwardWindow(forwardSeed, extra, s.i);
      paint(forwardRows(s, history, edits), edits);
    } catch {
      if (key === current)
        body.textContent =
          "Forward projection unavailable. The archive and verified close must match.";
    }
  }
  return { render, clear, captures };
})();
