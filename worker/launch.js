// Keep the vendor's daily bar timestamp distinct from the time HQ saw it.
function observedPrint(symbol, rows, day, at) {
  const i = indexByDay.get(day),
    q = rows.get(day);
  ensure(
    positive(q?.close) && positive(q.adj) && q.bar_at?.slice(0, 10) === day,
  );
  const print = {
    symbol,
    day,
    source: rows.source,
    bar_at: q.bar_at,
    observed_at: at,
    close: q.close,
    adjClose: q.adj,
  };
  if (symbol === "SPY") return { ...print, ...verificationTrend(rows, i) };
  const start = dates[i - 63],
    prior = rows.get(start);
  ensure(positive(prior?.adj));
  return {
    ...print,
    start,
    start_adj: prior.adj,
    end_adj: q.adj,
    return_pct: roc(q.adj, prior.adj),
  };
}
function nearTieEvidence(snap, q) {
  ensure(
    q?.day === snap.day && [1, 2].includes(q.slot),
    "NEAR-TIE · Awaiting dual quotes",
  );
  return {
    day: snap.day,
    slot: q.slot,
    yahoo: snap.diagnostics.yahoo_prints,
    tiingo: q.tiingoPrints,
    comparison_status: comparisonEvidenceStatus(snap.inputs, {
      yahoo: snap.diagnostics.yahoo_prints,
      tiingo: q.tiingoPrints,
    }),
  };
}
function verifyTie(snap, evidence, now) {
  const { day, inputs: s } = snap;
  const missing = "NEAR-TIE · Both dated vendor prints required";
  ensure(evidence?.day === day && (isME(day) || snap.locked), missing);
  const readings = [];
  for (const [source, prints] of [
    ["Yahoo Finance", evidence.yahoo],
    ["Tiingo EOD", evidence.tiingo],
  ]) {
    for (const symbol of coreSymbols) {
      const p = prints?.[symbol];
      ensure(
        p?.symbol === symbol &&
          p.day === day &&
          p.source === source &&
          positive(p.close) &&
          positive(p.adjClose) &&
          instant(p.observed_at) >= sessions[indexByDay.get(day)][2] + 900 &&
          instant(p.observed_at) <= now &&
          instant(p.bar_at) <= instant(p.observed_at) &&
          p.bar_at.slice(0, 10) === day,
        missing,
      );
      if (symbol === "SPY")
        ensure(p.spy === p.close && positive(p.sma), missing);
      else
        ensure(
          p.start === dates[indexByDay.get(day) - 63] &&
            positive(p.start_adj) &&
            p.end_adj === p.adjClose &&
            p.return_pct === roc(p.end_adj, p.start_adj),
          missing,
        );
    }
    const { SPY, HYG, LQD } = prints;
    const raw = {
      spy: SPY.close,
      sma: SPY.sma,
      hyg: HYG.return_pct,
      lqd: LQD.return_pct,
    };
    if (source === "Yahoo Finance")
      ensure(
        Object.keys(raw).every((k) => s[k] === raw[k]) &&
          ["HYG", "LQD"].every((k) =>
            ["start_adj", "end_adj"].every(
              (field) => prints[k][field] === snap.diagnostics.credit[k][field],
            ),
          ),
        missing,
      );
    readings.push({
      source,
      trend_diff: percentChange(raw.spy, raw.sma),
      credit_spread: adjustedSpread(raw.hyg, raw.lqd),
      epPct: SPY.epPct,
    });
  }
  const [primary, secondary] = readings;
  const dispute = thresholdDispute(primary, secondary);
  if (
    dispute ||
    (isME(day) &&
      dailyState(s).results.base_me.near_tie &&
      (primary.trend_diff >= 0 !== secondary.trend_diff >= 0 ||
        primary.credit_spread > 0 !== secondary.credit_spread > 0))
  )
    throw Object.assign(new Error(mismatchMessage), {
      code: "POLARITY",
      details: { primary, secondary, dispute, near_tie_quotes: evidence },
    });
  return true;
}
async function recordTie(db, snap, q, now) {
  const evidence = nearTieEvidence(snap, q);
  let error = null;
  try {
    verifyTie(snap, evidence, now);
  } catch (e) {
    if (e.code !== "POLARITY") throw e;
    error = e;
  }
  const coreOK = coreSymbols.every((k) => {
    const row = q.checks?.find((x) => x.symbol === k);
    return sameSession(row, snap.day) && row.bps <= 10 && !row.pending.length;
  });
  await db
    .prepare(
      "INSERT OR IGNORE INTO tie_evidence465(day,slot,checked_at,status,quotes) VALUES(?,?,?,?,?)",
    )
    .bind(
      snap.day,
      q.slot,
      stamp(now),
      error ? "disagreement" : coreOK ? "agreed" : "pending",
      JSON.stringify(evidence),
    )
    .run();
  if (error) {
    await db
      .prepare(
        "INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET detected=excluded.detected,details=excluded.details,reviewed=NULL,reason=NULL",
      )
      .bind(snap.day, now, JSON.stringify(error.details))
      .run();
    throw error;
  }
  ensure(coreOK, "NEAR-TIE · Core vendor check pending");
  snap.diagnostics.near_tie_quotes = evidence;
}
async function verifyObservation(env, snap, now, review = false) {
  validateInputs(snap.inputs, snap.diagnostics, snap.day);
  checkObservation(snap);
  check(
    instant(snap.as_of) <= now &&
      instant(snap.as_of) >=
        sessions[indexByDay.get(snap.day)][snap.locked ? 2 : 1] +
          (snap.locked ? 900 : 0),
    "observation timestamp",
  );
  if (!snap.locked) return;
  if (!isME(snap.day)) {
    if (review)
      await recordTie(
        env.DB,
        snap,
        await cachedCheck(env.DB, snap.day, 2),
        now,
      );
    return;
  }
  ensure(now < fillTime(snap.day), "NEAR-TIE · Execution window passed");
  await env.DB.prepare(
    "INSERT OR IGNORE INTO staged465(day,snapshot) VALUES(?,?)",
  )
    .bind(snap.day, JSON.stringify(snap))
    .run();
  ensure(
    checkSlot(snap.day, now) > 0 || et(now).day > snap.day,
    "NEAR-TIE · Awaiting Tiingo EOD confirmation",
  );
  const q =
    sectorDay(now) === snap.day
      ? await eodCheck(env, now)
      : await cachedCheck(env.DB, snap.day, 2);
  await recordTie(env.DB, snap, q, now);
}

// An owner-linked job signs its own ET date and fixed job name. The request
// cannot supply prices, outcomes, dates, counters or fabricated historical runs.
const scheduledJobs = {
  early_close: "13:15",
  eod_close: "16:15",
  eod_verification: "17:45",
  correction_verification: "20:15",
};
async function signedJob(request, env, name, now) {
  if (!Object.hasOwn(scheduledJobs, name) || !env.HQ_SCHEDULE_IDS) return false;
  const id = JSON.parse(env.HQ_SCHEDULE_IDS)[name];
  const signature = request.headers.get("X-HQ-Run") || "";
  if (!id || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(id),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(signature.match(/../g), (h) => parseInt(h, 16)),
    enc.encode(name + "|" + et(now).day),
  );
}
// One effective delivery for a correction session, even across isolates.
// Earlier authenticated triggers only record the miss and a retry time.
// The external dispatcher must send the separately authenticated follow-up.
async function runScheduled(env, now, ctx, clock, name) {
  if (name !== "correction_verification")
    return performScheduled(env, now, ctx, clock, name);
  const day = et(now).day,
    at = eodClock.format(new Date(now * 1000));
  const db = env.DB,
    start = scheduledJobs[name];
  if (!indexByDay.has(day) || at < start || at >= "21:30") {
    const outcome = await performScheduled(env, now, ctx, clock, name);
    if (outcome.receipt.status === "outside_window" && at < start)
      outcome.retry_at_et = day + " 20:20";
    return outcome;
  }
  const claim = await db
    .prepare(
      "INSERT OR IGNORE INTO correction_delivery(market_date,claimed_at) VALUES(?,?)",
    )
    .bind(day, stamp(now))
    .run();
  if (!claim.meta.changes) {
    const stored = await db
      .prepare("SELECT completed FROM correction_delivery WHERE market_date=?")
      .bind(day)
      .first();
    const prior = stored?.completed ? JSON.parse(stored.completed) : null;
    return {
      duplicate: true,
      ...(prior ?? {
        receipt: {
          job_name: name,
          market_date: day,
          status: "in_progress",
          symbols_verified: 0,
        },
      }),
    };
  }
  const result = await performScheduled(env, now, ctx, clock, name);
  const data = {
    receipt: result.receipt,
    checked_at: result.checked_at ?? null,
    resolution:
      result.receipt.status === "verified" ? "verified" : "unresolved",
  };
  await db
    .prepare(
      "UPDATE correction_delivery SET completed=? WHERE market_date=? AND completed IS NULL",
    )
    .bind(JSON.stringify(data), day)
    .run();
  return { ...result, ...data };
}
async function performScheduled(env, now, ctx, clock, name) {
  const local = et(now).day,
    session = sessions[indexByDay.get(local)];
  const receipt = {
    job_name: name,
    run_at_et: writtenET(stamp(now)),
    market_date: local,
    status: "failed",
    symbols_verified: 0,
  };
  let result = {};
  const time = eodClock.format(new Date(now * 1000)),
    start = scheduledJobs[name];
  const early = session && session[2] - session[1] === 12600;
  const verification = name.endsWith("_verification");
  try {
    if (!session || (!verification && early !== (name === "early_close")))
      receipt.status = "skipped";
    else if (
      time < start ||
      Number(time.slice(0, 2)) * 60 +
        Number(time.slice(3)) -
        Number(start.slice(0, 2)) * 60 -
        Number(start.slice(3)) >=
        75
    )
      receipt.status = "outside_window";
    else {
      result = await settlementRun(env, now, ctx, clock);
      const report = await verifyLedger(env.DB);
      const locked =
        result.locked && result.day === local && result.ledger.last === local;
      if (locked) {
        const snap = await latest(env.DB);
        validateInputs(snap.inputs, snap.diagnostics, local);
        receipt.symbols_verified = symbols.length;
      }
      let ok = locked && report.verified && !result.fault && !result.stale;
      if (verification) {
        const q = await cachedCheck(env.DB, local, ledgerSlot(local, now));
        result.checked_at = q?.checked_at ?? null;
        receipt.symbols_verified = twelve.filter((k) =>
          q?.checks?.some(
            (x) =>
              x.symbol === k &&
              sameSession(x, local) &&
              !x.divergent &&
              !x.pending.length,
          ),
        ).length;
        ok =
          ok &&
          q?.state === "verified" &&
          q.slot === (name === "eod_verification" ? 1 : 2) &&
          validateComparison(q, local, now) &&
          report.latest.reading_date_et === local &&
          report.latest.crossCheckStatus === "verified" &&
          report.head_sha256 === result.audit?.head_sha256;
      }
      receipt.status = ok
        ? "verified"
        : result.refreshing || !locked || result.etfCheck?.state === "checking"
          ? "pending"
          : "review";
    }
  } catch {
    receipt.status = "failed";
  }
  await env.DB.prepare(
    "INSERT INTO receipts465(job_name,run_at_et,market_date,status,symbols_verified) VALUES(?,?,?,?,?)",
  )
    .bind(
      name,
      receipt.run_at_et,
      local,
      receipt.status,
      receipt.symbols_verified,
    )
    .run();
  // Build only after the full verification receipt. A display cache fault
  // must never change the receipt, decision, ledger or job response.
  let publish;
  if (verification && receipt.status === "verified" && local > initial.day) {
    publish = refreshReplay(env, now, local).catch(() =>
      console.warn("Replay update unavailable", local),
    );
    if (ctx?.waitUntil) ctx.waitUntil(publish);
    else await publish;
  }
  // Share the existing refresh with research so it cannot race the BTC cache lease.
  // This worker only appends research records. It cannot affect the job response.
  if (ctx?.waitUntil) {
    const bitcoin = ["verified", "pending", "review"].includes(receipt.status)
      ? liquidityReading(env.DB, now).catch(() => null)
      : null;
    if (bitcoin) ctx.waitUntil(bitcoin);
    if (
      verification &&
      local >= hedgeStart &&
      !["outside_window", "skipped"].includes(receipt.status)
    ) {
      const inputs = (...args) => hedgeInputs(...args, publish, bitcoin);
      ctx.waitUntil(
        runHedgeResearch(env, now, clock, name, inputs).catch(() => {
          console.error("Research log write failed", local);
        }),
      );
    }
  }
  return { ...result, receipt };
}
async function receipts(db) {
  const latest_verified = await db
    .prepare(
      "SELECT job_name,run_at_et,market_date,status,symbols_verified FROM receipts465 WHERE status='verified' ORDER BY run_at_et DESC,id DESC LIMIT 1",
    )
    .first();
  const recent = (
    await db
      .prepare(
        "SELECT job_name,run_at_et,market_date,status,symbols_verified FROM receipts465 ORDER BY id DESC LIMIT 30",
      )
      .all()
  ).results;
  const corrections = (
    await db
      .prepare(
        "SELECT market_date, count(*) attempts, max(CASE WHEN status='verified' THEN 1 ELSE 0 END) ok FROM receipts465 WHERE job_name='correction_verification' AND status!='skipped' GROUP BY market_date ORDER BY market_date DESC LIMIT 30",
      )
      .all()
  ).results.map(({ market_date, attempts, ok }) => ({
    market_date,
    attempts,
    resolution: ok ? "verified" : "unresolved",
  }));
  return { latest_verified, recent, corrections };
}
function receiptLabel(x) {
  if (x.status === "skipped") {
    const d = new Date(x.market_date + "T12:00:00Z").getUTCDay();
    return d === 0 || d === 6
      ? "Weekend · scheduled skip"
      : !indexByDay.has(x.market_date)
        ? "Exchange holiday · scheduled skip"
        : "Different close schedule · skipped";
  }
  return x.status === "failed"
    ? "Run failed · review feeds and job logs"
    : x.status;
}
function receiptPanel(log) {
  const last = log.latest_verified;
  return (
    (log.corrections
      ?.filter((x) => x.resolution === "unresolved")
      .map(
        (x) =>
          '<p class="sub">Unresolved correction · ' +
          escapeText(x.market_date) +
          " · Attempts " +
          x.attempts +
          "</p>",
      )
      .join("") || "") +
    '<h2>Latest verified cron run</h2><p class="sub">' +
    (last
      ? escapeText(
          last.run_at_et +
            " · " +
            last.job_name +
            " · " +
            last.symbols_verified +
            " symbols verified",
        )
      : "No verified scheduled close yet. Weekends, exchange holidays and inapplicable early-close checks are expected skips. Failed runs require review.") +
    "</p><details><summary>Automation run log</summary>" +
    log.recent
      .map(
        (x) =>
          '<p class="sub">' +
          escapeText(
            [
              x.job_name,
              x.run_at_et,
              "Market date " + x.market_date,
              receiptLabel(x),
              x.symbols_verified + " symbols verified",
            ].join(" · "),
          ) +
          "</p>",
      )
      .join("") +
    '<a href="/api/receipts">View receipts (JSON)</a></details>'
  );
}
