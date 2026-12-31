// HQ/ledger/1 remains the immutable Core observation book. The settled public
// chain links its original digests and adds the independent ETF evidence.
const legacyVersion = "HQ/ledger/2",
  chainVersion = "HQ/ledger/3";
const parking = (share) =>
  share +
  "% Equity / " +
  (100 - share) +
  "% FDRXX (Fidelity Government Cash Reserves)";
const parallelHandoff = {
  entryType: "GENESIS_HANDOFF",
  mode: "extra_patient_me",
  reading_date_et: "2026-11-30",
  decision_date_et: "2026-11-30",
  decision_date: "2026-11-30",
  effective_date: "2026-12-01",
  effectiveFrom: "2026-12-01",
  next_decision_date_et: "2026-12-31",
  confirmed_share: 50,
  share_in_force_pct: 50,
  allocation: parking(50),
  provenance: "manual_handoff",
  source: "manual_handoff",
  version: "v4.6.5",
  correction_reason:
    "Added parallel Extra-Patient Nov 30 genesis handoff without altering prior Base chain",
  note: "Parallel record only. Base remains the sole live authority.",
};
async function ensureParallel(db, now) {
  if (
    await db
      .prepare("SELECT 1 FROM audit465 WHERE core_id IS NULL AND audit_id>0")
      .first()
  )
    return;
  const current = await verifyLedger(db, true);
  ensure(current.verified, "Cannot extend an invalid ledger");
  const head = await auditTip(db);
  if (head.row_sha256 !== current.head_sha256) {
    ensure((await verifyLedger(db)).verified, "Concurrent migration");
    return;
  }
  await appendAudit(db, head, [
    { ...parallelHandoff, write_timestamp_utc: stamp(now) },
  ]);
}
const migrationNote =
  "The November handoff anchors the settlement chain. Original Core rows and HQ/ledger/1 seals are preserved. Later checks never restate a decision.";
const handoff = {
  entryType: "GENESIS_HANDOFF",
  reading_date_et: "2026-11-30",
  decision_date_et: "2026-11-30",
  next_decision_date_et: "2026-12-31",
  effectiveFrom: "2026-12-01",
  mode: "base_me",
  share_in_force_pct: 0,
  allocation: "0% Equity / 100% T-Bills",
  source: "manual_genesis_handoff",
  note: "Pre-launch confirmed state carried into Dec 31, 2026 Day Zero",
  migrationNote,
};
const auditFields = [
  ...ledgerFields,
  "spy_close",
  "sma200",
  "ep_pct_126d",
  "hyg_63d_tr",
  "lqd_63d_tr",
  "credit_spread",
  "tnx_yield",
  "t65_range_pct",
  "t18_active",
  "t62_h1_active",
  "t11_state",
  "previous_sha256",
  "tnx_timestamp_utc",
  "correction_reason",
  "entryType",
  "version",
  "vendors",
  "indexVendor",
  "crossCheckStatus",
  "maxCrossCheckBps",
  "exDivSyncStatus",
  "maxAllEtfBps",
  "checkedAt",
  "etfExceptions",
  "etfChecks",
  "fredStatus",
  "fredDate",
  "dgs10",
  "priorTnx",
  "fredDeltaBps",
  "source",
  "effectiveFrom",
  "allocation",
  "note",
  "chainVersion",
  "migrationNote",
  "coreRowId",
  "coreVersion",
  "coreWriteUtc",
  "coreSha256",
  "corePreviousSha256",
  "nearTieCheck",
  "checkSlot",
  "write_timestamp_et",
  "decision_date",
  "effective_date",
  "confirmed_share",
  "provenance",
  "near_tie_quotes",
];
const etTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const writtenET = (utc) =>
  etTime.format(new Date(utc)) + utc.slice(19, 23) + " ET";
function ledgerSlot(day, now) {
  if (!indexByDay.has(day) || day > et(now).day) return 0;
  if (day < et(now).day) return 2;
  const clock = eodClock.format(new Date(now * 1000));
  return clock >= "20:15" ? 2 : clock >= "17:45" ? 1 : 0;
}
// Compare two observations for the same preceding NYSE session. Never
// substitute the lagged Treasury series for the decision-day Yahoo quote.
async function priorYield(db, day, fallback) {
  const date = dates[indexByDay.get(day) - 1];
  if (!date) return null;
  const saved = await db.prepare(
    "SELECT json_extract(snapshot,'$.inputs.y10') AS rate FROM book45 WHERE mode='base_me' AND reading_date_et=? ORDER BY row_id DESC LIMIT 1"
  ).bind(date).first();
  const value = saved ? saved.rate : fallback;
  return validPrice(value) ? Number(value.toFixed(3)) : null;
}
async function rateComparison(env, day, snap) {
  const key = env.FRED_API_KEY?.trim();
  if (!key) return { fredStatus: "disabled" };
  const fredDate = dates[indexByDay.get(day) - 1];
  const result = { fredDate, fredStatus: "unavailable" };
  try {
    const prior = await priorYield(env.DB, day, snap.diagnostics.tnx_prior);
    if (validPrice(prior)) result.priorTnx = prior;
    const params = new URLSearchParams({
      series_id: "DGS10",
      api_key: key,
      file_type: "json",
      observation_start: fredDate,
      observation_end: fredDate,
    });
    const res = await fetch(
      "https://api.stlouisfed.org/fred/series/observations?" + params,
      { redirect: "error", signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return result;
    const obs = (await res.json()).observations?.find(
      (o) => o.date === fredDate,
    );
    if (!validPrice(Number(obs?.value))) return result;
    result.dgs10 = Number(obs.value);
    if (result.priorTnx != null) {
      result.fredDeltaBps = Number(
        ((result.priorTnx - result.dgs10) * 100).toFixed(6),
      );
      result.fredStatus = "compared";
    } else result.fredStatus = "missing-yahoo-prior";
  } catch {
    /* Vendor failures and request URLs stay out of the journal. */
  }
  return result;
}
function provenance(check, day, now) {
  if (check?.state === "verified" || check?.state === "warning") {
    try {
      validateComparison(check, day, now);
    } catch {
      check = null;
    }
  }
  if(primary717.active(check)){
    validateComparison(check,day,now);
    const q=check,valid=q.state==="verified";
    return {vendors:q.yahoo_missing.length===12?"tiingo":"tiingo+yahoo",indexVendor:"yahoo",
      crossCheckStatus:valid?"verified":q.missing.length?"primary-incomplete":"divergence",
      maxCrossCheckBps:q.max_core_bps,exDivSyncStatus:q.pending.length?"pending":q.yahoo_missing.length?"primary-only":"in-sync",
      maxAllEtfBps:q.yahoo_missing.length||!valid?null:Math.max(...q.checks.map(x=>x.bps)),checkedAt:q.checked_at,
      etfChecks:JSON.stringify(q.checks),etfExceptions:JSON.stringify({missing:q.missing,divergent:q.divergent,
        pending:q.pending,yahoo_missing:q.yahoo_missing,secondary_status:q.secondary_status,policy:q.policy})};
  }
  const quotes = check?.checks || [];
  const complete =
    quotes.length === 12 &&
    !check.missing?.length &&
    etfs.every((symbol) =>
      quotes.some((q) => q.symbol === symbol && sameSession(q, check.day)),
    );
  const pending = check?.pending?.length > 0;
  const crossCheckStatus =
    !complete || check.state === "single"
      ? "1-feed-degraded"
      : check.state === "verified" && !pending && !check.divergent?.length
        ? "verified"
        : "divergence";
  return {
    vendors: crossCheckStatus === "1-feed-degraded" ? "yahoo" : "yahoo+tiingo",
    indexVendor: "yahoo",
    crossCheckStatus,
    maxCrossCheckBps: check?.max_core_bps ?? null,
    exDivSyncStatus: pending ? "pending" : complete ? "in-sync" : "unverified",
    maxAllEtfBps: complete ? Math.max(...quotes.map((q) => q.bps)) : null,
    checkedAt: check?.checked_at,
    etfChecks: JSON.stringify(
      Object.fromEntries(
        quotes.map((q) => [
          q.symbol,
          [
            q.status,
            q.bps,
            q.yahooDate,
            q.tiingoDate,
            q.yahooSource,
            q.tiingoSource,
          ],
        ]),
      ),
    ),
    etfExceptions: JSON.stringify({
      missing: check?.missing || [],
      divergent: check?.divergent || [],
      pending: check?.pending || [],
    }),
  };
}
function fromCore(row) {
  const snap = JSON.parse(row.snapshot),
    s = snap.inputs,
    r = snap.recorded;
  return {
    reading_date_et: row.reading_date_et,
    mode: row.mode,
    share_in_force_pct: row.share_in_force_pct,
    decision_date_et: row.decision_date_et,
    next_decision_date_et: row.next_decision_date_et,
    projected_share_pct: row.projected_share_pct,
    score_secondary: r.score === null ? null : row.score_secondary,
    primary_vendor: row.primary_vendor,
    data_sources: JSON.stringify(activeSources(JSON.parse(row.data_sources))),
    spy_close: s.spy,
    sma200: s.sma,
    ep_pct_126d: s.epPct,
    hyg_63d_tr: s.hyg,
    lqd_63d_tr: s.lqd,
    credit_spread: r.credit_spread ?? adjustedSpread(s.hyg, s.lqd),
    tnx_yield: s.y10,
    t65_range_pct: s.t65,
    t18_active: r.t18,
    t62_h1_active: r.t62,
    t11_state: r.move_status,
    tnx_timestamp_utc: snap.diagnostics.tnx_at,
    correction_reason: (row.reason || "").replace(/^[\s=+\-@]+/, ""),
    coreRowId: row.row_id,
    coreVersion: row.release_version,
    coreWriteUtc: row.write_timestamp_utc,
    coreSha256: row.row_sha256,
    corePreviousSha256: row.previous_sha256,
    allocation: shareValid(row.share_in_force_pct)
      ? parking(row.share_in_force_pct)
      : null,
    near_tie_quotes: snap.diagnostics.near_tie_quotes
      ? JSON.stringify(snap.diagnostics.near_tie_quotes)
      : null,
    nearTieCheck:
      row.secondary_crosscheck_status === "not required"
        ? "not-triggered"
        : row.secondary_crosscheck_status,
  };
}
// Hash exactly the exported UTF-8 CSV record (no CRLF, omit row_sha256).
// This permits independent verification without exporting private snapshots.
function auditLine(data, withDigest = true) {
  return (
    !withDigest && data.chainVersion === legacyVersion
      ? auditFields.slice(0, auditFields.indexOf("write_timestamp_et") + 1)
      : auditFields
  )
    .filter((k) => withDigest || k !== "row_sha256")
    .map((k) => {
      const v = data[k];
      return v == null || v === "" ? "" : csvCell(v);
    })
    .join(",");
}
async function auditHash(data) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(auditLine(data, false)),
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
async function auditTip(db) {
  return db
    .prepare("SELECT * FROM journal465 ORDER BY audit_id DESC LIMIT 1")
    .first();
}
async function appendAudit(db, head, entries) {
  let id = head?.audit_id ?? -1,
    previous = head?.row_sha256 || genesis;
  const jobs = [];
  for (const fields of entries) {
    const record = {
      ...fields,
      row_id: ++id,
      previous_sha256: previous,
      chainVersion,
      release_version: fields.version,
      write_timestamp_et: writtenET(fields.write_timestamp_utc),
    };
    const hash = await auditHash(record);
    jobs.push(
      db
        .prepare(
          "INSERT INTO audit465(audit_id,core_id,slot,payload,previous_sha256,row_sha256) VALUES(?,?,?,?,?,?)",
        )
        .bind(
          id,
          record.coreRowId ?? null,
          record.checkSlot ?? 0,
          JSON.stringify(record),
          previous,
          hash,
        ),
    );
    previous = hash;
  }
  if (!jobs.length) return;
  try {
    await db.batch(jobs);
  } catch (err) {
    // A racing isolate may have atomically committed the same pair.
    const latest = await auditTip(db);
    if (!latest || latest.audit_id < id) throw err;
    for (const item of entries) {
      if (
        item.coreRowId &&
        !(await db
          .prepare("SELECT 1 FROM journal465 WHERE core_id=? AND slot=?")
          .bind(item.coreRowId, item.checkSlot)
          .first())
      )
        throw err;
    }
  }
}
async function anchorAudit(db, now) {
  if (await auditTip(db)) return;
  const core = await verifyCore(db);
  ensure(core.verified, "Core seals invalid");
  const entries = [
    {
      ...handoff,
      allocation: parking(0),
      version: VERSION,
      write_timestamp_utc: stamp(now),
    },
  ];
  // Only the original pre-Day-Zero seals are archived. New observations
  // first enter this chain at settlement, including on shortened days.
  const old = (
    await db
      .prepare(
        "SELECT * FROM ledger46 WHERE release_version='4.5.0' AND reading_date_et=? ORDER BY row_id",
      )
      .bind(initial.day)
      .all()
  ).results;
  for (const row of old)
    entries.push({
      ...fromCore(row),
      entryType: "ARCHIVED_CORE",
      checkSlot: -1,
      version: row.release_version,
      write_timestamp_utc: row.write_timestamp_utc,
      vendors: "yahoo",
      indexVendor: "yahoo",
      crossCheckStatus: "1-feed-degraded",
      exDivSyncStatus: "unverified",
      secondary_crosscheck_status: row.secondary_crosscheck_status,
      source: "sealed_core",
    });
  await appendAudit(db, null, entries);
}
async function cachedCheck(db, day, slot) {
  const row = await db
    .prepare(
      "SELECT payload FROM eod_checks WHERE day=? AND slot<=? ORDER BY slot DESC LIMIT 1",
    )
    .bind(day, slot)
    .first();
  if (!row?.payload) return null;
  const result = JSON.parse(row.payload);
  return result.day === day ? result : null;
}
// The Core observation and its decisions stay locked at close+15. Only
// verified server-side inputs can reach this separate, paired EOD journal.
async function settleLedger(env, now, day, check, clock = () => now) {
  const db = env.DB,
    due = ledgerSlot(day, now);
  if (!due) return "waiting";
  const rows = (
    await db
      .prepare(
        "SELECT * FROM ledger46 WHERE reading_date_et=? ORDER BY row_id DESC LIMIT 2",
      )
      .bind(day)
      .all()
  ).results.reverse();
  if (!rows.length) return "missing-close";
  ensure(
    rows.length === 2 &&
      rows[0].mode !== rows[1].mode &&
      rows.every((r) => r.row_sha256),
  );
  await anchorAudit(db, now);
  await ensureParallel(db, clock());
  if (check?.state === "checking") return "checking";
  if (check?.slot > due) return "waiting";
  if (!check || check.day !== day) check = await cachedCheck(db, day, due);
  // A missing second comparison must not silently reuse the first slot.
  // During an in-flight request the checking branch above leaves the lock alone.
  if (isME(day) && due === 2 && now < fillTime(day) && check?.slot !== 2)
    check = {day, slot:2, state:"single", missing:coreSymbols};
  const slot = check?.proof
    ? 3
    : (check?.slot ?? (env.TIINGO_API_KEY?.trim() ? due : 0));
  const prior = await db
    .prepare(
      "SELECT slot,payload FROM journal465 WHERE core_id=? ORDER BY slot DESC LIMIT 1",
    )
    .bind(rows[1].row_id)
    .first();
  if (prior && prior.slot >= slot) return "current";
  const locked = JSON.parse(rows[0].snapshot);
  let correction = null,
    disputed = false;
  if (
    (locked.diagnostics.yahoo_prints || primary717.tagged(locked) || isME(day)) &&
    check?.slot > (locked.diagnostics.near_tie_quotes?.slot ?? 0) &&
    (!isME(day) || now < fillTime(day))
  ) {
    try {
      await recordTie(db, locked, check, now);
      correction = locked.diagnostics.near_tie_quotes;
    } catch (e) {
      if (e.code === "POLARITY") {
        correction = e.details.near_tie_quotes;
        disputed = true;
      } else if (isME(day) || primary717.tagged(locked)) {
        // An evidence or storage error can never create a verified seal.
        throw e;
      }
    }
  }
  const prev = prior && JSON.parse(prior.payload),
    meta = provenance(check, day, now);
  if (disputed) meta.crossCheckStatus = "divergence";
  if (
    prev &&
    !correction &&
    prev.version === VERSION &&
    prior.slot >= 0 &&
    Object.keys(meta).every((k) => k === "checkedAt" || prev[k] === meta[k])
  )
    return "unchanged";
  const rates =
    prior && prev.fredStatus === "compared"
      ? {
          fredStatus: prev.fredStatus,
          fredDate: prev.fredDate,
          priorTnx: prev.priorTnx,
          dgs10: prev.dgs10,
          fredDeltaBps: prev.fredDeltaBps,
        }
      : await rateComparison(env, day, JSON.parse(rows[0].snapshot));
  const head = await auditTip(db);
  // Read the actual clock at the write, after the provider work, retaining
  // the injected clock for deterministic historical replays.
  const entries = [];
  for (const row of rows) {
    const parent = await db
      .prepare(
        "SELECT audit_id FROM journal465 WHERE core_id=? ORDER BY audit_id DESC LIMIT 1",
      )
      .bind(prior ? row.row_id : (row.correction_of_row_id ?? row.row_id))
      .first();
    const archived = prior?.slot === -1 || (prev && prev.version !== VERSION);
    const type = archived
      ? "EOD_VERIFICATION"
      : prior
        ? "EOD_CORRECTION"
        : row.correction_of_row_id
          ? "CORE_CORRECTION"
          : "EOD_CLOSE";
    const coreFields = fromCore(row);
    if (correction) coreFields.near_tie_quotes = JSON.stringify(correction);
    if (archived)
      coreFields.t11_state = dailyState(
        currentPayload(JSON.parse(row.snapshot)).inputs,
      ).watch.T11;
    entries.push({
      ...coreFields,
      ...meta,
      ...rates,
      entryType: type,
      version: VERSION,
      secondary_crosscheck_status: meta.crossCheckStatus,
      source: "locked_core",
      correction_of_row_id: parent?.audit_id,
      checkSlot: slot,
      note: disputed
        ? correction?.decision_review?.missing.length
          ? "Incomplete decision evidence. Pending activation suspended."
          : "Vendor decision changed or requires review. Pending activation suspended."
        : archived
          ? "Post-lock ETF verification and T11 replay. Original Core inputs and decisions unchanged."
          : prior
            ? "Updated ETF comparison only. Core decision unchanged."
            : "",
    });
  }
  const utc = stamp(clock());
  await appendAudit(
    db,
    head,
    entries.map((e) => ({ ...e, write_timestamp_utc: utc })),
  );
  return entries[0].entryType;
}
function recordOf(r) {
  return { ...JSON.parse(r.payload), row_sha256: r.row_sha256 };
}
// Keep the entire historic CSV byte-for-byte sealed, including the handoff's v prefix.
const publicVersion = v => v?.replace(/^v/, "");
function ledgerView(report) {
  const normalized = row => row && ({...row, release_version:publicVersion(row.release_version)});
  const governing = normalized(report.latestGoverning);
  const shadow = normalized(report.latestShadow);
  return {...report, latest:governing, latest_governing:governing, latest_shadow:shadow,
    latestGoverning:governing, latestShadow:shadow, release_version:governing?.release_version,
    chain_head:report.latest};
}
async function auditCSV(db, latestOnly = false, now = Date.now()/1000) {
  const statusFor=await closingLabels(db,now);
  const lines = [[...auditFields,"month_end_verification",...forecastFields].join(",")];
  // Match the verifier's date-first governing selector, including later corrections.
  const head = latestOnly
    ? await db.prepare("SELECT audit_id FROM journal465 WHERE json_extract(payload,'$.mode')='base_me' ORDER BY json_extract(payload,'$.reading_date_et') DESC,audit_id DESC LIMIT 1").first()
    : await auditTip(db);
  let after = latestOnly && head ? head.audit_id - 1 : -1;
  while (head && after < head.audit_id) {
    const batch = (
      await db
        .prepare(
          "SELECT * FROM journal465 WHERE audit_id>? AND audit_id<=? ORDER BY audit_id LIMIT 250",
        )
        .bind(after, head.audit_id)
        .all()
    ).results;
    ensure(batch.length);
    const days=batch.map(r=>recordOf(r).reading_date_et).sort();
    const observations=await forecastRows(db,days[0],days.at(-1));
    for (const r of batch) {
      ensure(r.audit_id === after + 1);
      const entry=recordOf(r);
      if (latestOnly) entry.release_version = publicVersion(entry.release_version);
      lines.push(auditLine(entry)+","+statusFor(entry.reading_date_et,entry)+","+forecastCSV(entry,observations));
      after = r.audit_id;
    }
  }
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      ...safeHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="Market-Regime-Ledger-v' + VERSION + '.csv"',
    },
  });
}
async function verifyLedger(db, allowInitial = false) {
  const core = await verifyCore(db);
  const guards = (
    await db
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('audit464','audit465')",
      )
      .all()
  ).results;
  const protectedWrites =
    core.append_only_triggers &&
    [
      "sequence465",
      "immutable_update465",
      "immutable_delete465",
      "freeze464",
    ].every((name) =>
      guards.some((g) => g.name === name && /RAISE\s*\(/i.test(g.sql)),
    ) &&
    ["sequence464", "immutable_update464", "immutable_delete464"].every(
      (name, i) =>
        guards.some(
          (g) =>
            g.name === name &&
            g.sql.includes(
              "BEFORE " + ["INSERT", "UPDATE", "DELETE"][i] + " ON audit464",
            ) &&
            /RAISE\s*\(/i.test(g.sql),
        ),
    );
  const head = await auditTip(db);
  const rows = (head?.audit_id ?? -1) + 1;
  let n = 0,
    previous = genesis,
    root = null,
    parallel = null,
    latestGoverning = null,
    latestShadow = null,
    latestEntry = null;
  const result = (problem = null) => ({
    chainVersion,
    migrationNote,
    verified: !problem && protectedWrites && core.verified,
    rows_verified: n,
    rows,
    chain_valid: !problem && core.chain_valid,
    head_sha256: head?.row_sha256 ?? null,
    extra_patient_genesis: parallel,
    genesis: root,
    latest: latestEntry, // Physical chain head, never a policy selector.
    governingPolicy: "base_me",
    latestGoverning,
    latestShadow,
    core,
    append_only_triggers: protectedWrites,
    role_grants: false,
    storage: core.storage,
    problem:
      problem ||
      core.problem ||
      (!protectedWrites ? "Missing settlement guard" : null),
    first_invalid_id: core.first_invalid_id ?? (problem ? n : undefined),
  });
  if (!rows) return result("Missing handoff");
  while (n < rows) {
    const batch = (
      await db
        .prepare(
          "SELECT a.*,s.row_sha256 AS original FROM journal465 a LEFT JOIN seals46 s ON a.core_id=s.row_id WHERE a.audit_id>=? AND a.audit_id<? ORDER BY a.audit_id LIMIT 250",
        )
        .bind(n, rows)
        .all()
    ).results;
    if (!batch.length) return result("Missing entry");
    for (const r of batch) {
      try {
        const item = recordOf(r);
        const isParallel = n > 0 && r.core_id === null;
        const expected =
          item.chainVersion === legacyVersion
            ? handoff
            : { ...handoff, allocation: parking(0) };
        if (
          r.audit_id !== n ||
          item.row_id !== n ||
          ![legacyVersion, chainVersion].includes(item.chainVersion) ||
          (parallel && item.chainVersion === legacyVersion) ||
          item.previous_sha256 !== previous ||
          r.previous_sha256 !== previous ||
          (n === 0
            ? Object.keys(expected).some((k) => item[k] !== expected[k])
            : isParallel
              ? parallel !== null ||
                item.chainVersion !== chainVersion ||
                n % 2 !== 1 ||
                Object.keys(parallelHandoff).some(
                  (k) => item[k] !== parallelHandoff[k],
                )
              : !r.original ||
                item.coreSha256 !== r.original ||
                item.coreRowId !== r.core_id ||
                item.checkSlot !== r.slot) ||
          (await auditHash(item)) !== r.row_sha256
        )
          return result("Settlement link or digest mismatch");
        if (!n) root = item;
        if (isParallel) parallel = item;
        else latestEntry = item;
        if (
          item.mode === "base_me" &&
          (!latestGoverning ||
            item.reading_date_et >= latestGoverning.reading_date_et)
        )
          latestGoverning = item;
        if (
          item.mode === "extra_patient_me" &&
          (!latestShadow ||
            item.reading_date_et >= latestShadow.reading_date_et)
        )
          latestShadow = item;
        previous = r.row_sha256;
        n++;
      } catch {
        return result("Invalid settlement record");
      }
    }
  }
  if (!parallel && !allowInitial)
    return result("Missing Extra-Patient handoff");
  if ((n - Number(!!parallel)) % 2 !== 1)
    return result("Incomplete settlement pair");
  return result();
}
async function settlementRun(env, now, ctx, clock) {
  // Authenticate and reserve the normal vendor slot first. When Tiingo was
  // late at close+15, reuse this very batch to construct the first valid lock.
  let acquired;
  if(env[verificationRun]&&await primary717.enabled(env.DB,sectorDay(now))){
    env={...env,primaryFrames:{}};
    acquired=await eodCheck(env,now,ctx);
  }
  const status = await marketStatus(env, now, clock),
    day = sectorDay(now);
  if (ledgerSlot(day, now) && status.session === day) {
    const check = acquired??await eodCheck(env, now, ctx);
    status.etfCheck = {
      state: check.state,
      slot: check.slot,
      checkedAt: check.checked_at,
      day: check.day,
    };
    if (status.ledger.last !== day && isME(day) && check?.tiingoPrints) {
      const held = await env.DB.prepare(
        "SELECT snapshot FROM staged465 WHERE day=?",
      )
        .bind(day)
        .first();
      if (held)
        try {
          if(!primary717.active(check))await recordTie(env.DB, JSON.parse(held.snapshot), check, now);
        } catch (e) {
          status.fault =
            e.code === "POLARITY"
              ? mismatchMessage
              : "NEAR-TIE · Awaiting dual quotes";
        }
    }
    status.settlement = await settleLedger(env, now, day, check, clock);
  }
  const head = await auditTip(env.DB);
  if (head) {
    const item = recordOf(head);
    status.audit = {
      day: item.reading_date_et,
      entryType: item.entryType,
      version: item.version,
      vendors: item.vendors,
      crossCheckStatus: item.crossCheckStatus,
      write_timestamp_utc: item.write_timestamp_utc,
      head_sha256: item.row_sha256,
    };
  }
  return status;
}
function auditReport(report) {
  const { genesis: root, latestGoverning: r, verified } = report;
  const badge = verified ? "SHA-256 verified" : "Verification incomplete";
  const item = (name, value) =>
    "<div><dt>" + name + "</dt><dd>" + escapeText(value) + "</dd></div>";
  const data =
    verified && r?.coreRowId
      ? [
          item("Reading", r.reading_date_et + " · v" + r.version),
          item(
            "ETF cross-check",
            r.crossCheckStatus +
              (r.maxCrossCheckBps != null
                ? " · " + r.maxCrossCheckBps.toFixed(5) + " bps max Core"
                : ""),
          ),
          item("Written in New York", r.write_timestamp_et),
          item("Written in UTC", r.write_timestamp_utc),
          item("Ex-dividend sync", r.exDivSyncStatus),
          item(
            "Prior-day rate comparison",
            r.fredStatus === "compared"
              ? r.fredDate +
                  " · DGS10 " +
                  r.dgs10 +
                  "% · Δ " +
                  r.fredDeltaBps +
                  " bps"
              : r.fredStatus === "disabled"
                ? "Yahoo only"
                : "Unavailable",
          ),
        ].join("")
      : "";
  return (
    '<div class="line"><h2>Settlement ledger</h2><span class="pill ' +
    (verified ? "green" : "amber") +
    '">' +
    badge +
    "</span></div>" +
    (data
      ? '<dl class="audit-grid">' + data + "</dl>"
      : '<p class="amber">' +
        escapeText(report.problem || "Awaiting settlement") +
        "</p>") +
    '<p class="sub">' +
    report.rows_verified +
    "/" +
    report.rows +
    " entries verified · " +
    chainVersion +
    " · " +
    report.core.rows_verified +
    " original Core seals checked</p>" +
    (verified
      ? "<details><summary>Chain head and migration</summary><p>" +
        migrationNote +
        "</p><code>" +
        report.head_sha256 +
        "</code></details>"
      : "") +
    (root
      ? '<div class="handoff"><div class="line"><strong>' +
        escapeText(root.reading_date_et) +
        '</strong><span class="eyebrow sky">GENESIS_HANDOFF</span></div>' +
        "<p>Base · " +
        escapeText(parking(0)) +
        " · Effective " +
        escapeText(root.effectiveFrom) +
        '</p><p class="sub">' +
        escapeText(root.note) +
        "</p>" +
        '<p class="sub">Source · ' +
        escapeText(root.source) +
        "</p><p>Extra-Patient · 50% Equity / 50% FDRXX · Effective 2026-12-01</p><p class='sub'>Manual handoff · Parallel tracking only. Base is the sole live authority.</p></div>"
      : "")
  );
}
