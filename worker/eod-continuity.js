// Presentation only. Never pass a fallback into the settlement, tie or lock
// paths. Older receipts may not contain the raw sector prices needed to
// replay a late comparison. Preserve that failure and the earlier check.
async function closeContinuity(db, q, now) {
  const day = sectorDay(now);
  if (q.day !== day || q.slot !== 2 || q.state !== "single" ||
      q.yahoo_unresolved?.length || !q.missing?.length || q.quarantine || isME(day)) return q;
  try {
    const [first, snap, ledger] = await Promise.all([
      cachedCheck(db, day, 1), latest(db), verifyLedger(db)
    ]);
    const last = ledger.latestGoverning;
    if (!ledger.verified || last.reading_date_et !== day ||
        last.checkSlot !== 2 || last.crossCheckStatus !== "1-feed-degraded" ||
        last.checkedAt !== q.checked_at || last.etfChecks !== provenance(q,day,now).etfChecks ||
        snap?.day !== day || !snap.locked || snap.issues?.length) return q;
    const prior = await db.prepare(
      "SELECT payload FROM journal465 WHERE core_id=? AND slot=1"
    ).bind(last.coreRowId).first();
    const sealed = JSON.parse(prior.payload);
    if (sealed.crossCheckStatus !== "verified" || sealed.checkedAt !== first.checked_at ||
        sealed.etfChecks !== provenance(first,day,now).etfChecks ||
        sealed.coreSha256 !== last.coreSha256) return q;
    validateInputs(snap.inputs, snap.diagnostics, day);
    checkObservation(snap);
    verifyTie(snap, nearTieEvidence(snap, q), now);
    const sealedPrints = JSON.parse(sealed.near_tie_quotes);
    if (sealedPrints.day !== day || sealedPrints.slot !== 1) return q;
    const evidence = { ...q, earlier_check: { ...first, tiingoPrints: sealedPrints.tiingo } };
    validateEarlierClose(evidence, day, now, snap);
    return evidence;
  } catch {
    return q;
  }
}
