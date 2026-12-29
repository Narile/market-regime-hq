// Read-only references for comparison. Never fill absent ledger observations
// with reconstructed prices, and never promote a chart value to a decision.
async function decisionReference(db, now) {
  const through = sectorDay(now);
  const keys = [
    "CORE_TREND",
    "CORE_CREDIT",
    "EP",
    "T11",
    "T65",
    "C06",
    "SCORE",
    "SCORE_EP",
    "CALENDAR",
  ];
  const recent = Object.fromEntries(
    await Promise.all(
      keys.map(async (k) => [
        k,
        (await chartHistory(db, k, through, true)).slice(-63),
      ]),
    ),
  );
  const verification = await verifyLedger(db);
  if (
    !verification.verified ||
    !verification.chain_valid ||
    verification.rows !== verification.rows_verified
  )
    return send({ through, recent, ledger: null });
  const fields =
    "row_id mode reading_date_et decision_date_et share_in_force_pct projected_share_pct score_secondary effective_date spy_close sma200 ep_pct_126d credit_spread hyg_63d_tr lqd_63d_tr t11_state t65_range_pct t18_active t62_h1_active tnx_yield entryType correction_of_row_id crossCheckStatus write_timestamp_utc row_sha256".split(
      " ",
    );
  // Pin the query to the verified chain head even during settlement. Limit the
  // compact timeline to the five-year chart horizon, including both modes.
  const from = dates[Math.max(0, indexByDay.get(through) - 1260)];
  const statusFor=await closingLabels(db,now);
  const records = [];
  const n = verification.rows;
  for (let start = 0; start < n; start += 250) {
    const { results } = await db
      .prepare(
        "SELECT * FROM journal465 WHERE audit_id>=? AND audit_id<? ORDER BY audit_id",
      )
      .bind(start, Math.min(start + 250, n))
      .all();
    ensure(results.length === Math.min(n - start, 250));
    for (const row of results) {
      const entry = recordOf(row);
      if (entry.reading_date_et < from) continue;
      const reference = Object.fromEntries(fields.map((k) => [k, entry[k] ?? null]));
      // The original seal used effectiveFrom. Alias it only in this read model.
      if (entry.entryType === "GENESIS_HANDOFF" && entry.effectiveFrom)
        reference.effective_date ??= entry.effectiveFrom;
      reference.month_end_verification=statusFor(entry.reading_date_et,entry);
      records.push(reference);
    }
  }
  const notes = await db
    .prepare(
      "SELECT original_sha256,reason,recorded_at FROM display_notes482 ORDER BY id",
    )
    .all();
  return send({
    through,
    recent,
    ledger: {
      count: n,
      head: verification.head_sha256,
      records,
      notes: notes.results,
    },
  });
}
