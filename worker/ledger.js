// All user-facing modes read the same observed inputs. Only locked month ends
// generate future decisions. No intraday or simulated read may change them.

// Limit public exports of historical metadata to currently supported feeds.
// Original snapshots and the hash chain are never rewritten.
function activeSources(sources) {
  return Object.fromEntries(
    Object.entries(sources).filter(([s]) => symbols.includes(s)),
  );
}
function currentPayload(snap) {
  const { recorded, ...rest } = snap;
  const keys = [
    "day",
    "spy",
    "sma",
    "epPct",
    "epPassCount",
    "hyg",
    "lqd",
    "t65",
    "y10",
    "vix",
    "move",
    "vixMA",
    "moveMA",
    "t11Start",
    "t11LastTrigger",
    "t11SessionsElapsed",
    "t11SessionsRemaining",
  ];
  // Project the replay on pre-scan baseline rows, including rows with a
  // null start. Never rewrite sealed snapshots, closing prices or hashes.
  const legacy =
    snap.day === initial.day &&
    !Object.hasOwn(snap.inputs, "t11SessionsRemaining");
  const inputs = legacy
    ? {
        ...initial.inputs,
        ...snap.inputs,
        ...t11Window(
          snap.day,
          initial.inputs.t11Start,
          initial.inputs.t11LastTrigger,
        ),
      }
    : snap.inputs;
  return {
    ...rest,
    diagnostics: {
      ...snap.diagnostics,
      sources: activeSources(snap.diagnostics.sources),
      price_dates: activeSources(snap.diagnostics.price_dates || {}),
      radar: legacy ? initial.diagnostics.radar : snap.diagnostics.radar,
    },
    inputs: {
      ...Object.fromEntries(keys.map((k) => [k, inputs[k]])),
      epPassCount:
        inputs.epPassCount ??
        (snap.day === initial.day
          ? Math.round((inputs.epPct * 126) / 100)
          : undefined),
    },
  };
}
const baseline = spec.tier_1_share_in_force_baseline_2026_12_24;
function startingDecisions() {
  return Object.fromEntries(
    modes.map((m) => [
      m,
      {
        share_in_force_pct: baseline[m].share_in_force_pct,
        decision_date_et: baseline[m].decision_date,
        next_decision_date_et: baseline[m].next_decision_date,
      },
    ]),
  );
}
async function decisionsAt(db, t, evidence = {}) {
  const book = await officialBook(db,t);
  const rowsByDay = [...book.accepted.values()].flat().map(row=>({
    ...row, share:row.projected_share_pct, lockedAt:row.write_timestamp_utc,
  }));
  const hasHandoff=await provenHandoff(db);
  const out = startingDecisions();
  for (const m of modes) {
    const rows = rowsByDay.filter(
      (row) => row.mode === m && sessions[indexByDay.get(row.day)][2] <= t,
    );
    const active = rows.find((row) => fillTime(row.day) <= t);
    check(active || hasHandoff, "Official holding unavailable · no proven decision");
    evidence[m] = {
      active: { day: "2026-11-30", provenance: "manual_handoff" },
    };
    // Only the audited manual November handoff predates the stored input snapshots.
    for (const row of new Set([active, rows[0]]))
      if (row) {
        const snap = JSON.parse(row.snapshot);
        check(
          snap.locked &&
            snap.day === row.day &&
            isME(row.day) &&
            instant(row.lockedAt) >=
              sessions[indexByDay.get(row.day)][2] + 900 &&
            instant(row.lockedAt) < fillTime(row.day),
          "decision date or lock",
        );
        validateInputs(snap.inputs, snap.diagnostics, row.day);
        check(
          shareValid(row.share) &&
            row.share === snap.recorded?.projected_share_pct,
          "decision targetEquityPct",
        );
        const { spy, sma, hyg, lqd, epPassCount } = snap.inputs;
        evidence[m][row === active ? "active" : "pending"] = {
          day: row.day,
          provenance: "locked_core",
          spy,
          sma,
          hyg,
          lqd,
          epPassCount,
          dates: Object.fromEntries(
            coreSymbols.map((k) => [k, snap.diagnostics.price_dates[k]]),
          ),
          targetEquityPct: row.share,
        };
      }
    const prior = active && rows.find(row => row.day < active.day);
    if (active && (prior || hasHandoff)) {
      evidence[m].active.priorEquityPct = prior?.share ?? startingDecisions()[m].share_in_force_pct;
      evidence[m].active.priorDecisionDate = prior?.day ?? "2026-11-30";
    }
    if (active)
      out[m] = {
        share_in_force_pct: active.share,
        decision_date_et: active.day,
        lockedAt: active.lockedAt,
        next_decision_date_et: nextME(active.day),
      };
    const top = rows[0];
    if (top && fillTime(top.day) > t)
      out[m].pending = {
        day: top.day,
        share: top.share,
        at: fillTime(top.day),
        lockedAt: top.lockedAt,
      };
  }
  return out;
}
async function latest(db, before = "9999-12-31") {
  const r = await db
    .prepare(
      "SELECT snapshot FROM book45 WHERE mode='base_me' AND reading_date_et<? ORDER BY reading_date_et DESC,row_id DESC LIMIT 1",
    )
    .bind(before)
    .first();
  return r ? currentPayload(JSON.parse(r.snapshot)) : null;
}
function bookRow(db, snap, mode, d, now, parent = null, reason = null) {
  ensure(
    snap.locked && snap.day === snap.inputs.day && indexByDay.has(snap.day),
  );
  const i = indexByDay.get(snap.day);
  ensure(now >= sessions[i][2] + 900);
  const daily = dailyState(snap.inputs);
  const r = daily.results[mode];
  check(
    shareValid(d.share_in_force_pct) && shareValid(r.projected_share_pct),
    "decision allocation",
  );
  if (isME(snap.day)) validateInputs(snap.inputs, snap.diagnostics, snap.day);
  const decision = isME(snap.day);
  if (decision)
    ensure(now < fillTime(snap.day), "Decision activation deadline");
  if (decision && snap.diagnostics.yahoo_prints)
    verifyTie(snap, snap.diagnostics.near_tie_quotes, now);
  if (decision && r.near_tie) {
    ensure(
      snap.diagnostics.cross_check.status === "verified",
      "Secondary confirmation missing",
    );
    verifyTie(snap, snap.diagnostics.near_tie_quotes, now);
  }
  // A skipped month has no replacement authority. Keep the last sealed target.
  const share = d.share_in_force_pct;
  const args = [
    snap.day,
    mode,
    share,
    d.decision_date_et,
    d.next_decision_date_et,
    r.projected_share_pct,
    // Legacy book45 requires an integer. A null recorded.score in the sealed
    // snapshot is authoritative and all read models preserve that absence.
    r.score ?? 0,
    stamp(now),
    VERSION,
    JSON.stringify(snap.diagnostics.sources),
    parent,
    JSON.stringify({ ...snap, daily, recorded: r }),
    Number(decision),
    reason,
  ];
  return Object.fromEntries(
    storedKeys.slice(1).map((key, i) => [key, args[i]]),
  );
}
async function seedClose(db, now, env = { DB: db }, clock = () => now) {
  await seedCore(db, now);
  const seeded = !!(await auditTip(db));
  if (!seeded) await anchorAudit(db, clock());
  await ensureParallel(db, clock());
  if (seeded) return;
  const cached = await cachedCheck(
    db,
    initial.day,
    ledgerSlot(initial.day, now),
  );
  if (cached || !env.TIINGO_API_KEY?.trim())
    await settleLedger(env, now, initial.day, cached, clock);
}
async function seedCore(db, now) {
  if (await db.prepare("SELECT row_id FROM book45 LIMIT 1").first())
    return anchorLegacy(db);
  try {
    await db.batch(
      await appendPair(
        db,
        modes.map((m) => bookRow(db, initial, m, startingDecisions()[m], now)),
      ),
    );
  } catch (err) {
    if ((await tip(db)).row_id < 2) throw err;
  }
}
async function appendCorrection(
  db,
  snap,
  now,
  reason,
  expectedRow,
  review = false,
) {
  // Only fresh verified vendor replay is allowed from the authenticated operator route.
  ensure(
    typeof reason === "string" &&
      reason.trim().length >= 3 &&
      reason.length <= 220,
  );
  const changes = [];
  for (const mode of modes) {
    const row = await db
      .prepare(
        "SELECT * FROM book45 WHERE reading_date_et=? AND mode=? ORDER BY row_id DESC LIMIT 1",
      )
      .bind(snap.day, mode)
      .first();
    ensure(
      row && (mode !== "base_me" || row.row_id === expectedRow),
      "Outdated correction request",
    );
    checkObservation(snap, JSON.parse(row.snapshot));
    changes.push(bookRow(db, snap, mode, row, now, row.row_id, reason.trim()));
  }
  const jobs = await appendPair(db, changes);
  if (review)
    jobs.unshift(
      db
        .prepare(
          "UPDATE discrepancies46 SET reviewed=?,reason=? WHERE day=? AND reviewed IS NULL",
        )
        .bind(now, reason, snap.day),
    );
  const results = await db.batch(jobs);
  ensure(
    results.every((r) => r.meta.changes === 1),
    "Concurrent correction",
  );
}
async function ledgerCSV(db, archive = false) {
  const fields = archive ? baseFields : ledgerFields;
  const extra = [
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
    ...(archive ? ["t02_28d_ret"] : ["previous_sha256"]),
    "tnx_timestamp_utc",
    "correction_reason",
  ];
  const lines = [[...fields, ...extra].join(",")];
  const max = (
    await db
      .prepare(
        "SELECT MAX(row_id) AS id FROM book45" +
          (archive ? " WHERE release_version='4.5.0'" : ""),
      )
      .first()
  ).id;
  let after = 0;
  while (after < max) {
    const q = await db
      .prepare(
        "SELECT * FROM ledger46 WHERE row_id>? AND row_id<=? " +
          (archive ? "AND release_version='4.5.0' " : "") +
          "ORDER BY row_id LIMIT 350",
      )
      .bind(after, max)
      .all();
    ensure(q.results.length);
    for (const row of q.results) {
      const snap = JSON.parse(row.snapshot),
        s = snap.inputs;
      const r = snap.recorded || model(s, row.mode);
      const reason = (row.reason || "").replace(/^[\s=+\-@]+/, "");
      const values = [
        ...fields.map((k) =>
          k === "data_sources"
            ? JSON.stringify(activeSources(JSON.parse(row[k])))
            : k === "score_secondary" && r.score == null ? "" : row[k],
        ),
        s.spy,
        s.sma,
        s.epPct,
        s.hyg,
        s.lqd,
        adjustedSpread(s.hyg, s.lqd),
        s.y10,
        s.t65,
        r.t18,
        r.t62,
        r.move_status,
        ...(archive ? [s.t02] : [row.previous_sha256]),
        snap.diagnostics.tnx_at,
        reason,
      ];
      lines.push(
        values.map((v) => (v == null || v === "" ? "" : csvCell(v))).join(","),
      );
      after = row.row_id;
    }
  }
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      ...safeHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="Market-Regime-Ledger-v' +
        (archive ? "4.5" : VERSION) +
        '.csv"',
    },
  });
}
async function saveReading(db, now, snap, last, prior, review = null) {
  const i = indexByDay.get(snap.day),
    countdown =
      indexByDay.get(isME(snap.day) ? snap.day : nextME(snap.day)) - i;
  checkObservation(snap, last);
  snap = { ...snap, daily: dailyState(snap.inputs) };
  // No timestamp is written for a missing side observation. In particular, a
  // missing bar must never advance a feed watermark to synthetic midnight.
  const queries = symbols.filter(k => coreSymbols.includes(k) ||
    (snap.diagnostics.price_dates?.[k] === snap.day &&
      (k === "^TNX" ? snap.diagnostics.tnx_at : snap.inputs[k.slice(1).toLowerCase()]))).map((k) => {
    const at =
      snap.diagnostics.observedAt?.[k] ??
      (k === "^TNX" ? snap.diagnostics.tnx_at : snap.day + "T00:00:00Z");
    return db
      .prepare(
        "INSERT INTO feed_clock482(ticker,observed,fetched) VALUES(?,?,?) ON CONFLICT(ticker) DO UPDATE SET observed=excluded.observed,fetched=excluded.fetched",
      )
      .bind(k, Date.parse(at), Date.parse(snap.as_of));
  });
  if (snap.locked) {
    const confirmed = await decisionsAt(db, sessions[i][2]);
    if (review)
      queries.push(
        db
          .prepare(
            "UPDATE discrepancies46 SET reviewed=?,reason=? WHERE day=? AND reviewed IS NULL",
          )
          .bind(now, review, snap.day),
      );
    queries.push(
      ...(await appendPair(
        db,
        modes.map((m) => bookRow(db, snap, m, confirmed[m], now)),
      )),
    );
    if (isME(snap.day))
      ensure(
        !(await db
          .prepare(
            "SELECT 1 FROM discrepancies46 WHERE reviewed IS NULL AND day>=? AND day<>? LIMIT 1",
          )
          .bind(snap.day,review ? snap.day : "")
          .first()),
        "VENDOR DISCREPANCY · Review required",
      );
  }
  const diffs = changes(last.inputs, snap.inputs, snap.daily).filter(
    (v) => !calendarSignals.includes(v.signal),
  );
  const confirm = [...(await officialBook(db,now)).accepted.values()]
    .find(([row])=>row.day<snap.day && fillTime(row.day)<=now)?.[0];
  const prev = confirm ? JSON.parse(confirm.snapshot) : prior;
  const checks = preClose(snap, prior, now, {
    Base: prev,
    "Extra-Patient": prev,
  });
  if (diffs.length)
    queries.push(
      noticeQuery(
        db,
        "state46-" + now,
        now,
        snap.day,
        snap.locked ? "Close" : "Intraday",
        countdown,
        diffs,
      ),
    );
  if (checks.length)
    queries.push(
      noticeQuery(
        db,
        "pre-" + snap.day,
        now,
        snap.day,
        "Pre-close",
        countdown,
        checks,
      ),
    );
  queries.push(
    db
      .prepare(
        "UPDATE sync45 SET finished=1,problem=NULL,stale_series=NULL,intraday=? WHERE id=1 AND started=?",
      )
      .bind(snap.locked ? null : JSON.stringify(snap), now),
  );
  await db.batch(queries);
}
async function sync(env, now, prior, info, reader = observe) {
  const db = env.DB,
    current = target(now);
  if (prior.day >= current.day) return;
  if (
    await db
      .prepare("SELECT 1 FROM discrepancies46 WHERE day=? AND reviewed IS NULL")
      .bind(current.day)
      .first()
  )
    return;
  const i = current.i,
    pre = sessions[i][2] - 1800,
    eod = sessions[i][2] + 900;
  // Reserve the confirmation and lock slots even if a client has just polled.
  if (info) {
    if (!info.finished && now - info.started < 60) return;
    const due =
      (now >= pre && info.started < pre) || (now >= eod && info.started < eod);
    if (
      !due &&
      !(
        isME(current.day) &&
        checkSlot(current.day, now) > checkSlot(current.day, info.started)
      ) &&
      now - info.started < (info.problem ? 120 : 900)
    )
      return;
  }
  const lease = await db
    .prepare(
      "INSERT INTO sync45(id,started,finished) VALUES (1,?,0) ON CONFLICT(id) DO UPDATE SET started=excluded.started,finished=0 WHERE started=? AND started<?",
    )
    .bind(now, info?.started ?? -1, now)
    .run();
  if (!lease.meta.changes) return;
  let staleSeries = [];
  try {
    const staged =
      current.locked &&
      isME(current.day) &&
      (await db
        .prepare("SELECT snapshot FROM staged465 WHERE day=?")
        .bind(current.day)
        .first());
    const stored = staged ? JSON.parse(staged.snapshot) : null;
    const snap = ["verified", "not required"].includes(
      stored?.diagnostics.cross_check.status,
    )
      ? stored
      : await reader(env, current.day, now, prior.inputs, current.locked);
    check(
      snap.day === current.day && snap.locked === current.locked,
      "observation session",
    );
    staleSeries = lagging(snap.diagnostics?.price_dates, current.day);
    const last = info?.intraday ? JSON.parse(info.intraday) : prior;
    checkObservation(snap, last);
    await verifyObservation(env, snap, now);
    await saveReading(db, now, snap, last, prior);
  } catch (err) {
    if (err.code === "POLARITY" && current.locked) {
      await db
        .prepare(
          "INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET detected=excluded.detected,details=excluded.details,reviewed=NULL,reason=NULL",
        )
        .bind(current.day, now, JSON.stringify(err.details))
        .run();
    }
    const reason = err.invalidPayload
      ? "DATA QUARANTINED — INVALID PAYLOAD · " + err.message
      : /^(?:VENDOR DISCREPANCY|SPY|HYG|LQD|NEAR-TIE|\^(?:TNX|MOVE|VIX)|Secondary|Dividend)/.test(
            err.message,
          )
        ? err.message.slice(0, 250)
        : "Market data verification pending";
    await db
      .prepare(
        "UPDATE sync45 SET finished=1,problem=?,stale_series=? WHERE id=1 AND started=?",
      )
      .bind(reason, JSON.stringify(err.staleSeries ?? staleSeries), now)
      .run();
  }
}
async function readBundle(env, now, active = true, clock = () => now) {
  const db = env.DB;
  await seedClose(db, now, env, clock);
  await checkCalendar(db, now);
  let locked = await latest(db);
  let info = await db.prepare("SELECT * FROM sync45 WHERE id=1").first();
  if (active) {
    await sync(env, now, locked, info);
    locked = await latest(db);
    info = await db.prepare("SELECT * FROM sync45 WHERE id=1").first();
    await deliver(env, now);
  }
  const candidate = info?.intraday && JSON.parse(info.intraday);
  const snap =
    candidate &&
    candidate.day > locked.day &&
    candidate.day === target(now).day &&
    !info.problem &&
    !target(now).locked
      ? candidate
      : locked;
  const issues = (snap.issues || []).filter((x) => !/^\^?MOVE MISSING/.test(x));
  if (info?.problem) issues.push(info.problem);
  const evidence = {};
  const decisions = await decisionsAt(db, now, evidence);
  const lastAccepted=decisions.base_me.pending?.day ?? decisions.base_me.decision_date_et;
  const hold = await db.prepare("SELECT day,detected,details FROM discrepancies46 WHERE reviewed IS NULL AND day>? AND day<=? ORDER BY day DESC LIMIT 1")
    .bind(lastAccepted,et(now).day).first();
  const details = hold && JSON.parse(hold.details);
  const disputed = details
    ? [
        details.primary.trend_diff >= 0 !== details.secondary.trend_diff >= 0 &&
          "SPY trend",
        details.primary.epPct >= 20 !== details.secondary.epPct >= 20 &&
          "SPY low-turnover count",
        details.primary.credit_spread > 0 !==
          details.secondary.credit_spread > 0 && "HYG/LQD credit",
      ].filter(Boolean)
    : [];
  const lastLock = await db
    .prepare(
      "SELECT write_timestamp_utc AS at FROM book45 WHERE reading_date_et=? AND mode='base_me' ORDER BY row_id DESC LIMIT 1",
    )
    .bind(locked.day)
    .first();
  const payload = currentPayload(snap);
  const stale = lagging(payload.diagnostics.price_dates, payload.day);
  if (stale.some(x => coreSymbols.includes(x.ticker)))
    throw Object.assign(Error(stale.map(lagLabel).join(" · ")), {
      invalidPayload: true,
      staleSeries: stale,
    });
  validateInputs(payload.inputs, payload.diagnostics, payload.day);
  // Calendar points can change at midnight ET. The risk window belongs to the observation.
  const daily =
    payload.daily?.calendarDate === et(now).day
      ? payload.daily
      : dailyState(payload.inputs, et(now).day, payload.daily?.radar);
  const projections = Object.fromEntries(
    modes.map((m) => [m, daily.results[m].projected_share_pct]),
  );
  const allocations = Object.fromEntries(
    modes.map((m) => {
      const d = decisions[m],
        activeEquityPct = d.share_in_force_pct;
      return [
        m,
        {
          evidence: evidence[m],
          activeEquityPct,
          targetEquityPct: d.pending?.share ?? projections[m],
          equityPct: activeEquityPct,
          tbillsPct: 100 - activeEquityPct,
        },
      ];
    }),
  );
  return {
    ...payload,
    engineVersion: spec.engineVersion,
    releaseVersion: spec.releaseVersion,
    inputConventions: conventions,
    staleSeries: info?.problem && info.stale_series ? JSON.parse(info.stale_series) : stale,
    governingPolicy: "base_me",
    vintage: await closeVintage(db, snap, now),
    can_set_policy: false,
    daily,
    allocations,
    hold: hold
      ? {
          day: hold.day,
          message: [mismatchMessage, ...disputed].join(" · "),
          details,
        }
      : null,
    issues,
    decisions,
    lastLocked: locked.day,
    lockedAt: lastLock.at,
    authority: "base_me",
    projections,
    refreshing: !!info && !info.finished && now - info.started < 60,
    serverTime: stamp(now),
    version: VERSION,
  };
}
function expose(b, mode, now) {
  const v = viewOf(b, mode, now);
  const d = v.decision,
    h = v.health;
  return {
    ...b,
    activeEquityPct: b.allocations[mode].activeEquityPct,
    targetEquityPct: b.allocations[mode].targetEquityPct,
    equityPct: b.allocations[mode].equityPct,
    tbillsPct: b.allocations[mode].tbillsPct,
    inputs: b.inputs,
    t11Start: v.result.t11Start,
    t11LastTrigger: v.result.t11LastTrigger,
    t11SessionsElapsed: v.result.t11SessionsElapsed,
    t11SessionsRemaining: v.result.t11SessionsRemaining,
    feed_edition:
      b.diagnostics.sources.HYG === "Yahoo Finance"
        ? "Yahoo Finance · Free"
        : b.diagnostics.sources.HYG,
    mode,
    reading_date_et: b.day,
    share_in_force_pct: d.share_in_force_pct,
    decision_date_et: d.decision_date_et,
    next_decision_date_et: d.next_decision_date_et,
    projected_share_pct: v.result.projected_share_pct,
    score_secondary: v.result.score,
    result: v.result,
    summary: summary(v),
    stale: h.stale,
    missed_closes: h.missed,
    expires_at: h.expires_at,
    warnings: v.warnings,
    alerts_paused: h.stale,
  };
}
async function marketStatus(env, now, clock = () => now) {
  const b = await readBundle(env, now, true, clock),
    db = env.DB;
  const s = expose(b, "base_me", now);
  // A past dispute still protects the prior holding. It cannot prevent a
  // later, independent final verification from completing.
  const checking = s.locked && s.day===et(now).day && isME(s.day);
  const hold = checking && s.hold?.day<s.day ? null : s.hold;
  const ledger = await db
    .prepare("SELECT COUNT(*) AS rows,MAX(reading_date_et) AS last FROM book45")
    .first();
  const recent = await db
    .prepare("SELECT token FROM notices43 ORDER BY id DESC LIMIT 1")
    .first();
  const pending = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM dispatch43 JOIN notices43 ON notice=id WHERE stamp>? AND state!='sent'",
    )
    .bind(now - 3600)
    .first();
  return {
    version: VERSION,
    day: s.day,
    locked: s.locked,
    serverTime: stamp(now),
    session: target(now).day,
    score: s.result.score,
    ledger,
    refreshing: s.refreshing,
    fault: hold?.message || s.issues.join(" · ") || null,
    // The scheduled job is checking today's lock. Requiring its own future
    // receipt here would deadlock settlement. Only test input freshness.
    stale: checking && !hold && !b.suspended
      ? clockHealth(b,now,{decision_date_et:s.day}).stale : s.stale,
    lastAlert: recent?.token || null,
    pending: pending.n,
    channels: channels(env),
  };
}
async function checkSource(env, now) {
  const db = env.DB,
    day = target(now);
  const lease = await db
    .prepare(
      "INSERT INTO check45(id,started,status) VALUES(3,?,NULL) ON CONFLICT(id) DO UPDATE SET started=excluded.started,status=NULL WHERE started<=?",
    )
    .bind(now, now - 900)
    .run();
  if (!lease.meta.changes) {
    const row = await db
      .prepare("SELECT status FROM check45 WHERE id=3")
      .first();
    const cached = row?.status ? JSON.parse(row.status) : { checking: true };
    if (cached.series) cached.series = activeSources(cached.series);
    return cached;
  }
  let status = { verified: false, day: day.day, checked: stamp(now) };
  try {
    const s = await observe(env, day.day, now, null, day.locked);
    status = {
      ...status,
      verified: !s.issues.length,
      issues: s.issues,
      source: s.diagnostics.sources.HYG,
      tnx_at: s.diagnostics.tnx_at,
      adjusted_spread: dailyState(s.inputs).results.base_me.credit_spread,
      issuer_verified: true,
      radar: s.diagnostics.radar,
      t11_state: dailyState(s.inputs).watch.T11,
      move_available: s.inputs.move != null && s.inputs.moveMA != null,
      cross_check: s.diagnostics.cross_check.status,
      series: s.diagnostics.price_dates,
    };
  } catch (e) {
    status.reason = /^(VENDOR DISCREPANCY|SPY|HYG|LQD|NEAR-TIE|\^)/.test(
      e.message,
    )
      ? e.message
      : "Incomplete data";
  }
  await db
    .prepare("UPDATE check45 SET status=? WHERE id=3 AND started=?")
    .bind(JSON.stringify(status), now)
    .run();
  return status;
}
