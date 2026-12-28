// Presentation provenance for the shadow pilot. No inference from the last
// physical journal entry: each close has independent governing and shadow rows.
async function closeVintage(db, snap, now) {
  const { day } = snap;
  const { results } = await db
    .prepare(
      "SELECT row_id,reading_date_et AS day,mode,share_in_force_pct AS share,projected_share_pct AS projection,score_secondary AS score,write_timestamp_utc AS written,snapshot FROM book45 WHERE reading_date_et IN (?,(SELECT MAX(reading_date_et) FROM book45 WHERE reading_date_et<?)) ORDER BY row_id",
    )
    .bind(day, day)
    .all();
  const verified = await db
    .prepare(
      "SELECT MAX(reading_date_et) AS day FROM book45 b WHERE b.mode='base_me' AND NOT EXISTS (SELECT 1 FROM discrepancies46 d WHERE d.day=b.reading_date_et AND d.reviewed IS NULL) AND EXISTS (SELECT 1 FROM journal465 j WHERE j.core_id=b.row_id AND json_extract(j.payload,'$.crossCheckStatus')='verified' AND j.audit_id=(SELECT MAX(k.audit_id) FROM journal465 k WHERE k.core_id=b.row_id))",
    )
    .first();
  const versions = {};
  for (const mode of modes) {
    const dated = results.filter((r) => r.mode === mode);
    const prior = dated.filter((r) => r.day < day).at(-1);
    const rows = dated.filter((r) => r.day === day);
    const latest = rows.at(-1);
    if (snap.locked) {
      check(
        latest && JSON.parse(latest.snapshot).as_of === snap.as_of,
        "Close changed during read",
      );
    }
    function describe(row) {
      if (!row) return null;
      const old = currentPayload(JSON.parse(row.snapshot));
      const r = dailyState(old.inputs).results[mode];
      return {
        day: row.day,
        share: row.share,
        projection: row.projection,
        score: r.score === null ? null : row.score,
        trend: r.trend_diff,
        count: old.inputs.epPassCount,
        credit: r.credit_bps,
        cal: r.calPts,
        rate: r.ratePts,
        at: row.written,
      };
    }
    // The initial archive predates daily ledger coverage. A dated chart
    // point can describe a market difference but can never supply a target.
    function archiveReference() {
      if (day !== initial.day) return null;
      const previous = dates[indexByDay.get(day) - 1];
      const get = (key) => charts[key]?.find((row) => row[0] === previous)?.[1];
      const [trend, credit, count, score, cal] = [
        "CORE_TREND",
        "CORE_CREDIT",
        "EP",
        mode === "base_me" ? "SCORE" : "SCORE_EP",
        "CALENDAR",
      ].map(get);
      if (![trend, credit, count, score, cal].every(Number.isFinite))
        return null;
      return {
        day: previous,
        archive: true,
        trend,
        credit: credit * 100,
        count: Math.round((count * 126) / 100),
        score,
        cal,
        rate: null,
        share: null,
        projection: null,
        at: null,
      };
    }
    const atClose = describe(latest);
    const rollover =
      atClose &&
      dailyState(snap.inputs, et(now).day).results[mode].calPts !== atClose.cal;
    versions[mode] = {
      revision: rows.length || 1,
      prior: rollover ? atClose : (describe(prior) ?? archiveReference()),
      previous: describe(rows.at(-2)),
    };
  }
  return { versions, verified: verified?.day || null };
}

function orderedNotices(rows, snapshot) {
  const seen = new Set();
  return rows
    .map(({ id, body }) => ({ id, ...activeNotice(JSON.parse(body)) }))
    .sort(
      (a, b) =>
        b.day.localeCompare(a.day) ||
        Date.parse(b.stamp) - Date.parse(a.stamp) ||
        b.id - a.id,
    )
    .filter((event) => {
      const key =
        event.snapshot_id || [event.day, event.phase, event.stamp].join("/");
      if (seen.has(key) || !event.changes.length) return false;
      seen.add(key);
      // Don't announce an older state after a correction to the same close.
      if (
        event.day === snapshot.day &&
        event.phase === "Close" &&
        snapshot.vintage?.versions.base_me.previous &&
        Date.parse(event.stamp) < Date.parse(snapshot.lockedAt)
      )
        return false;
      return true;
    });
}
