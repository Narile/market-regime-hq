// One prebuilt file, served without vendor calls. Only verified EOD jobs can
// replace the cache. Historical requests never initiate live settlement.
const replayPath = "/data/history_daily_v465.json.gz";
async function archivedFile(db) {
  const row = await db
    .prepare("SELECT through,revision,archive FROM replay510 WHERE id=1")
    .first();
  return row
    ? { ...row, archive: new Uint8Array(row.archive) }
    : {
        through: initial.day,
        revision: -1,
        archive: Uint8Array.from(atob(publicFiles[replayPath][1]), (c) =>
          c.charCodeAt(0),
        ),
      };
}
async function replayFile(request, db, now) {
  const { through, revision, archive } = await archivedFile(db);
  // The price archive remains byte-for-byte unchanged. Include authorized
  // dates and shares separately, so a later correction invalidates the cache.
  const {accepted}=await officialBook(db,now,through);
  const history=[...accepted.values()].filter(([r])=>fillTime(r.day)<=now)
    .map(pair=>[pair[0].day,...pair.map(r=>r.projected_share_pct)]);
  if(await provenHandoff(db))history.push([handoff.decision_date_et,handoff.share_in_force_pct,parallelHandoff.share_in_force_pct]);
  const timeline=JSON.stringify(history);
  const tag=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(timeline))),x=>x.toString(16).padStart(2,"0")).join("");
  const etag = '"' + spec.uiVersion + "-" + through + "-" + revision + '-' + tag + '"';
  const headers = {
    ...safeHeaders,
    "Content-Type": "application/gzip",
    "Cache-Control": "private, no-cache",
    ETag: etag,
    "X-HQ-Authorized":timeline,
  };
  if (request.headers.get("If-None-Match") === etag)
    return new Response(null, { headers, status: 304 });
  return new Response(request.method === "HEAD" ? null : archive, { headers });
}
async function publishReplay(db, snap, breadth, revision, proof = null, panels = null, intelligence = null) {
  const day = snap.day;
  ensure(
    day > initial.day &&
      snap.locked &&
      snap.inputs.day === day &&
      indexByDay.has(day),
    "Replay close",
  );
  validateInputs(snap.inputs, snap.diagnostics, day);
  const prev = await archivedFile(db);
  if (prev.through > day || prev.revision >= revision) return;
  const source = new Response(prev.archive).body.pipeThrough(
    new DecompressionStream("gzip"),
  );
  const data = await new Response(source).json();
  ensure(
    data.captured.at(-1).day === prev.through &&
      data.version === spec.engineVersion,
    "Replay sequence",
  );
  const { rates_min: lo, rates_max: hi } = snap.diagnostics;
  // Allowlist display fields. No raw ledger rows, credentials or order data.
  const fields =
    "day spy sma epPct epPassCount hyg lqd t65 y10 vix move vixMA moveMA t11Start t11LastTrigger".split(
      " ",
    );
  const inputs = Object.fromEntries(fields.map((k) => [k, snap.inputs[k]]));
  if (prev.through === day) data.captured.pop();
  data.captured.push({ day, inputs, lo, hi, breadth, proof, ...(panels ? {panels} : {}), ...(intelligence ? {intelligence} : {}) });
  const compressed = new Response(JSON.stringify(data)).body.pipeThrough(
    new CompressionStream("gzip"),
  );
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  await db
    .prepare(
      "INSERT INTO replay510(id,through,revision,archive) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET through=excluded.through,revision=excluded.revision,archive=excluded.archive WHERE replay510.through<=excluded.through AND replay510.revision<excluded.revision",
    )
    .bind(day, revision, bytes)
    .run();
}
async function refreshReplay(env, now, day) {
  const snap = await latest(env.DB);
  ensure(snap?.day === day);
  let sector=null;
  // Uses the existing sector cache. A gap affects only the breadth card.
  let breadth = null;
  try {
    sector = await sectorReading(env, now);
    if (sector?.day === day) breadth = recount(sector, day).count;
  } catch {
    /* Unavailable is distinct from zero sectors above trend. */
  }
  const tip = await auditTip(env.DB);
  const record = recordOf(tip);
  ensure(
    record.reading_date_et === day && record.crossCheckStatus === "verified",
  );
  // Keep the same evidence on replay, including corrected closes. The
  // settlement at the tip is the shadow row of an atomic Base/shadow pair.
  const vintage = await closeVintage(env.DB, snap, now);
  const proof = {
    asOf: snap.as_of,
    checked: record.checkedAt ?? null,
    settled: record.write_timestamp_utc,
    max: record.maxCrossCheckBps,
    versions: Object.fromEntries(
      modes.map((mode) => {
        const { revision, previous } = vintage.versions[mode];
        return [mode, { revision, previous }];
      }),
    ),
  };
  // Reuse the same leased observation caches as the dashboard. Never
  // substitute a prior close or hold up settlement for an optional series.
  const observations=await Promise.all([growthReading,triangleReading,curveReading,slopeReading]
    .map(read=>read(env,now).catch(()=>null)));
  let panels;
  try { panels=packObservations(day,observations); } catch { panels=null; }
  const intelligence=await captureIntelligence(env,snap,tip.audit_id,breadth,observations,now).catch(()=>null);
  await publishReplay(env.DB, snap, breadth, tip.audit_id, proof, panels,intelligence);
  try {
    await refreshStress(env, day, tip.audit_id);
  } catch {
    // Do not affect live locks or Time Machine if research data is late.
    console.warn("Stress Test cache update deferred", day);
  }
  return {day, record:intelligence, revision:tip.audit_id, proof, observations, sector};
}
