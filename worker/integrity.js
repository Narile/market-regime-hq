// The original payload is included verbatim. Reading it never re-scores old data.
const genesis = "0".repeat(64);
const ledgerFields = spec.data_hygiene_and_controls.immutable_ledger.columns;
const baseFields = ledgerFields.filter(
  (k) =>
    !["primary_vendor", "secondary_crosscheck_status", "row_sha256"].includes(
      k,
    ),
);
const storedKeys = [...baseFields, "snapshot", "decision", "reason"];
const enc = new TextEncoder();
async function digestRow(row, previous) {
  const canonical = [
    "HQ/ledger/1",
    previous,
    ...ledgerFields.slice(0, -1).map((k) => row[k]),
    row.snapshot,
    row.decision,
    row.reason,
  ];
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(JSON.stringify(canonical)),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
async function tip(db) {
  return (
    (await db
      .prepare(
        "SELECT row_id,row_sha256 FROM seals46 ORDER BY row_id DESC LIMIT 1",
      )
      .first()) || { row_id: 0, row_sha256: genesis }
  );
}
async function seal(db, row, previous) {
  const snap = JSON.parse(row.snapshot);
  const vendor = snap.diagnostics.sources.HYG;
  const status = snap.diagnostics.cross_check.status;
  ensure(vendor && status);
  const hash = await digestRow(
    { ...row, primary_vendor: vendor, secondary_crosscheck_status: status },
    previous,
  );
  const query = db
    .prepare(
      "INSERT INTO seals46(row_id,primary_vendor,secondary_crosscheck_status,previous_sha256,row_sha256) VALUES(?,?,?,?,?)",
    )
    .bind(row.row_id, vendor, status, previous, hash);
  return { hash, query };
}
// Only initialize the pre-upgrade history. A missing v4.6 digest is an error.
async function anchorLegacy(db) {
  let head = await tip(db);
  const max = (await db.prepare("SELECT max(row_id) AS n FROM book45").first())
    .n;
  while (head.row_id < max) {
    const rows = (
      await db
        .prepare(
          "SELECT * FROM book45 WHERE row_id>? AND row_id<=? ORDER BY row_id LIMIT 40",
        )
        .bind(head.row_id, max)
        .all()
    ).results;
    let prev = head.row_sha256;
    const queries = [];
    for (const row of rows) {
      ensure(row.release_version === "4.5.0", "Unsealed reading");
      const item = await seal(db, row, prev);
      queries.push(item.query);
      prev = item.hash;
    }
    ensure(queries.length);
    try {
      await db.batch(queries);
    } catch (e) {
      if ((await tip(db)).row_id <= head.row_id) throw e;
    }
    head = await tip(db);
  }
}
async function appendPair(db, records) {
  let { row_id: id, row_sha256: prev } = await tip(db);
  const jobs = [];
  ensure(records.length === 2 && records[0].mode !== records[1].mode);
  for (const record of records) {
    const row = { ...record, row_id: ++id };
    const item = await seal(db, row, prev);
    jobs.push(
      db
        .prepare(
          "INSERT INTO book45(" +
            storedKeys.join(",") +
            ") VALUES(" +
            storedKeys.map(() => "?").join(",") +
            ")",
        )
        .bind(...storedKeys.map((k) => row[k])),
      item.query,
    );
    prev = item.hash;
  }
  return jobs;
}
async function verifyLedger(db) {
  const guards = (
    await db
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('book45','seals46')",
      )
      .all()
  ).results;
  const requirements = {
    no_updates45: "UPDATE ON book45",
    no_deletes45: "DELETE ON book45",
    no_replace45: "INSERT ON book45",
    immutable_update46: "UPDATE ON seals46",
    immutable_delete46: "DELETE ON seals46",
    sequence46: "INSERT ON seals46",
    freeze_decision46: "INSERT ON book45",
  };
  const protectedWrites = Object.entries(requirements).every(([name, clause]) =>
    guards.some(
      (g) =>
        g.name === name &&
        g.sql.includes("BEFORE " + clause) &&
        /RAISE\s*\(/i.test(g.sql),
    ),
  );
  const max =
    (await db.prepare("SELECT max(row_id) AS n FROM book45").first()).n || 0;
  let last = 0,
    hash = genesis;
  const result = (valid, problem) => ({
    verified: valid && protectedWrites && last > 0,
    rows_verified: last,
    rows: max,
    chain_valid: valid,
    head_sha256: last ? hash : null,
    append_only_triggers: protectedWrites,
    role_grants: false,
    storage: "D1 · database triggers",
    problem:
      problem ||
      (!protectedWrites
        ? "Missing database guard"
        : !last
          ? "No sealed records"
          : null),
  });
  while (last < max) {
    const rows = (
      await db
        .prepare(
          "SELECT * FROM ledger46 WHERE row_id>? AND row_id<=? ORDER BY row_id LIMIT 250",
        )
        .bind(last, max)
        .all()
    ).results;
    if (!rows.length) return result(false, "Missing row");
    for (const row of rows) {
      if (
        row.row_id !== last + 1 ||
        row.previous_sha256 !== hash ||
        (await digestRow(row, hash)) !== row.row_sha256
      )
        return {
          ...result(false, "Sequence or digest mismatch"),
          first_invalid_id: last + 1,
        };
      last = row.row_id;
      hash = row.row_sha256;
    }
  }
  return result(true);
}
