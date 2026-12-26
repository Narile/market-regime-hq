// Read-only projection of existing measurements. No history is fed into model().
function historyPoint(key, s, r, diagnostics) {
  switch (key) {
    case "CORE_TREND":
      return [r.trend_diff, s.spy, s.sma];
    case "CORE_CREDIT":
      return [r.credit_spread];
    case "EP":
      return [s.epPct];
    case "T11":
      return [s.move, s.vix, s.moveMA, s.vixMA];
    case "T65":
      return [s.t65, s.y10, diagnostics.rates_min, diagnostics.rates_max];
    case "SCORE":
    case "SCORE_EP":
      return [r.score];
    case "CALENDAR":
      return [r.calPts];
  }
}

async function chartHistory(db, key, through, extended) {
  const map = new Map(
    charts[key]
      .filter(([day]) => day <= through)
      .map(([day, ...point]) => [day, point]),
  );
  const end = indexByDay.get(through);
  const first = dates[Math.max(0, end - 1259)];
  // Query only the latest correction for each session. Never page the ledger by
  // row count, since a corrected close can have several records.
  if (key === "C06") {
    const rows = await db
      .prepare(
        "SELECT day, count_above FROM chart_breadth WHERE day BETWEEN ? AND ? ORDER BY day",
      )
      .bind(first, through)
      .all();
    for (const row of rows.results) map.set(row.day, [row.count_above]);
  } else {
    const mode = key === "SCORE_EP" ? "extra_patient_me" : "base_me";
    const rows = await db
      .prepare(
        "SELECT snapshot FROM book45 WHERE row_id IN (SELECT max(row_id) FROM book45 WHERE mode=? AND reading_date_et BETWEEN ? AND ? GROUP BY reading_date_et)",
      )
      .bind(mode, first, through)
      .all();
    for (const row of rows.results) {
      const snap = JSON.parse(row.snapshot);
      // The original baseline predates the 756-session fields. Use the
      // dashboard's existing read-only projection for that close only.
      const source =
        key === "T11" && snap.day === initial.day ? currentPayload(snap) : snap;
      map.set(
        snap.inputs.day,
        historyPoint(key, source.inputs, snap.recorded, snap.diagnostics),
      );
    }
  }
  if (!map.size) return [];
  const ids = Array.from(map.keys(), (day) => indexByDay.get(day));
  const last = Math.max(...ids);
  const days = dates.slice(
    Math.max(Math.min(...ids), last - (extended ? 1259 : 251)),
    last + 1,
  );
  const gap = Array(charts[key][0].length - 1).fill(null);
  return days.map((day) =>
    extended
      ? [day, ...(map.get(day) ?? gap)]
      : [day, map.get(day)?.[0] ?? null],
  );
}

// Reuse the already-fetched sector bars to fill days without visitors.
// This disposable chart table is independent of the ledger and live signals.
async function archiveBreadth(db, day, series, count) {
  const end = indexByDay.get(day);
  const previous = await db
    .prepare("SELECT MAX(day) AS day FROM chart_breadth WHERE day<?")
    .bind(day)
    .first();
  const since = previous?.day ?? initial.day;
  const records = [];
  for (const d of dates.slice(
    Math.max(indexByDay.get(since) + 1, end - 60),
    end + 1,
  )) {
    const v = d === day ? count : sectorResult(d, series).count;
    if (v != null) records.push([d, v]);
  }
  if (!records.length) return;
  await db
    .prepare(
      "INSERT OR REPLACE INTO chart_breadth(day,count_above) SELECT value->>0,value->>1 FROM json_each(?)",
    )
    .bind(JSON.stringify(records))
    .run();
}
