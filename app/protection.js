// Descriptive statistics only. Always compare the two unrounded wealth paths
// from the same replay, independent of checkbox visibility or chart scale.
function protectionReport({ dates, base_equity: base, spy_equity: spy }) {
  const n = dates.length,
    span = 252,
    eps = 1e-10;
  const valid = (x) => Number.isFinite(x) && x > 0;
  if (!n || [base, spy].some((s) => s.length !== n || !s.every(valid)))
    throw Error("Incomplete wealth path");
  const counts = { behind: 0, ahead: 0, tied: 0 };
  let missed = null,
    avoided = null;
  for (let end = span; end < n; end++) {
    const start = end - span;
    const b = base[end] / base[start] - 1,
      s = spy[end] / spy[start] - 1;
    counts[Math.abs(b - s) <= eps ? "tied" : b < s ? "behind" : "ahead"]++;
    // Compare like portions only. If Month-End lost 5% and SPY gained 10%,
    // missed upside is 10 pp, not the entire 15 pp relative gap.
    const gain = s - Math.max(0, b),
      loss = Math.min(0, b) - s;
    if (gain > (missed?.gap ?? 0) + eps)
      missed = { gap: gain, from: dates[start], to: dates[end] };
    if (loss > (avoided?.gap ?? 0) + eps)
      avoided = { gap: loss, from: dates[start], to: dates[end] };
  }
  // Partition SPY at each high-water mark. Troughs are ex post and never
  // signals. Start at most one lag per decline, including the final partial one.
  const episodes = [];
  let peak = 0,
    low = 0;
  for (let j = 1; j <= n; j++) {
    if (j < n && spy[j] < spy[peak]) {
      if (spy[j] < spy[low]) low = j;
      continue;
    }
    if (low > peak) {
      const trails = (i) => base[i] / base[low] < spy[i] / spy[low] - eps;
      let lag = low + 1;
      while (lag < n && lag <= j && !trails(lag)) lag++;
      if (lag < n && lag <= j) {
        let k = lag + 1;
        while (k < n && trails(k)) k++;
        episodes.push({
          low: dates[low],
          depth: spy[low] / spy[peak] - 1,
          lag: dates[lag],
          caught: k < n ? dates[k] : null,
          sessions: Math.min(k, n - 1) - lag,
        });
      }
    }
    peak = low = j;
  }
  episodes.sort((a, b) => a.depth - b.depth);
  return { total: Math.max(0, n - span), counts, missed, avoided, episodes };
}

function showProtection(data, windowText) {
  const { total, counts, missed, avoided, episodes } = protectionReport(
    data.series,
  );
  const count = (n) => n.toLocaleString("en-US");
  const put = (id, text) => ($(id).textContent = text);
  put("protectionDates", windowText);
  $("studyAll").hidden =
    data.meta.effective_start === presets.at(-1)[1] &&
    data.meta.effective_end === data.meta.latest_date;
  for (const k of ["base", "spy"]) {
    const dd = data.metrics[k].max_dd;
    if (!Number.isFinite(dd)) throw Error("Missing peak loss");
    put(k + "PeakLoss", percent(dd));
    $(k + "Depth").style.width = percent(-dd);
  }
  $("hitRate").hidden = $("extremes").hidden = !total;
  $("shortStudy").hidden = Boolean(total);
  if (total) {
    put(
      "windowCount",
      count(total) +
        " rolling " +
        (total === 1 ? "window" : "windows") +
        " · 252 sessions each",
    );
    for (const [key, num] of Object.entries(counts)) {
      put(key + "Rate", percent(num / total, 1));
      put(key + "Count", count(num));
      $(key + "Bar").style.width = percent(num / total, 5);
    }
    for (const [id, period] of Object.entries({ missed, avoided })) {
      put(
        id + "Gap",
        period ? (100 * period.gap).toFixed(2) + " pp" : "0.00 pp",
      );
      put(
        id + "Dates",
        period
          ? date(period.from) + " – " + date(period.to)
          : "None in this window",
      );
    }
  }
  $("lagDetails").open = false;
  $("lagDetails").hidden = !episodes.length;
  $("noLag").hidden = Boolean(episodes.length);
  const caught = episodes.filter((x) => x.caught).length;
  put(
    "lagCounts",
    caught + " caught up · " + (episodes.length - caught) + " still behind",
  );
  const body = $("lagRows");
  body.replaceChildren();
  for (const e of episodes) {
    const tr = row(body, [
      date(e.low),
      percent(e.depth),
      date(e.lag),
      e.caught ? date(e.caught) : "Still behind",
      count(e.sessions),
    ]);
    Array.from(tr.cells).forEach(
      (cell, i) =>
        (cell.dataset.field =
          body.parentNode.tHead.rows[0].cells[i].textContent),
    );
  }
}
