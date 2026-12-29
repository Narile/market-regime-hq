// Live governing Today defaults to the brief. The classic view is a
// presentation-only fallback. Malformed choices also use the classic view.
function todayFlag() {
  const choice = new URLSearchParams(location.search).get("today");
  return choice === null || choice === "brief" || choice === "a";
}

// Release gate. The URL can opt in only after operational integrity sign-off.
// With the gate off, even previously bookmarked opt-ins use the existing Brief.
const TODAY_A_SIGNED_OFF = false;
function todayCrossings() {
  return TODAY_A_SIGNED_OFF && new URLSearchParams(location.search).get("today") === "a";
}

function todayFacts(s, f, item, ctx) {
  const { source: b, status, comparisonCheck: check, plain } = ctx;
  if (
    !b ||
    s.replay ||
    s.shadow ||
    s.mode !== "base_me" ||
    b.governingPolicy !== "base_me" ||
    ctx.hypothetical
  )
    return null;
  const { i, r, day } = s,
    d = b.decisions?.base_me,
    a = b.allocations?.base_me;
  const share = (n) => [0, 50, 100].includes(n),
    number = Number.isFinite;
  const validDay = (x) => indexByDay.has(x);
  const priorDay = dates[indexByDay.get(day) - 1];
  const asOf = instant(s.asOf),
    at = instant(b.serverTime);
  const close = ctx.closed;
  const when = (stamp) =>
    new Date(stamp).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/New_York",
    }) + " ET";
  const date = (x, full = false) =>
    validDay(x)
      ? new Date(x + "T12:00:00Z").toLocaleDateString("en-US", {
          timeZone: "UTC",
          month: "short",
          day: "numeric",
          year:
            full || x.slice(0, 4) !== day?.slice(0, 4) ? "numeric" : undefined,
        })
      : "Unavailable";
  const activeOK =
    share(s.share) &&
    d?.share_in_force_pct === s.share &&
    b.activeEquityPct === s.share &&
    a?.activeEquityPct === s.share &&
    a.evidence?.active?.day === s.decided &&
    d.decision_date_et === s.decided &&
    validDay(s.decided) &&
    s.decided <= day &&
    (!Object.hasOwn(a.evidence.active, "targetEquityPct") ||
      a.evidence.active.targetEquityPct === s.share);
  const k = status?.kind,
    shift = k === "shift",
    wait = k === "waiting";
  const pending = s.pending,
    p = d?.pending,
    next = p && dates[indexByDay.get(p.day) + 1];
  const isEvent = shift || k === "effective";
  const eventOK =
    ["normal", "shift", "unchanged", "waiting", "effective"].includes(k) &&
    status.waiting === wait &&
    !(wait && s.agree && day === et(at).day) &&
    typeof status.held === "boolean" &&
    status.changed === shift &&
    status.rebalance === (k === "effective") &&
    status.unchanged === (k === "unchanged") &&
    (shift
      ? !!(
          p &&
          pending &&
          share(p.share) &&
          p.share !== s.share &&
          pending.share === p.share &&
          pending.day === p.day &&
          isME(p.day) &&
          p.day <= day &&
          a.evidence?.pending?.day === p.day &&
          a.evidence.pending.targetEquityPct === p.share &&
          next &&
          f.activation === next &&
          p.at === fillTime(p.day) &&
          at < p.at &&
          s.review === nextME(p.day)
        )
      : pending == null &&
        (!p || (p.share === s.share && k === "unchanged"))) &&
    (k !== "effective" ||
      (at >= fillTime(s.decided) &&
        s.effective === dates[indexByDay.get(s.decided) + 1]));
  // The model and schema have already checked the target. Reject a mixed
  // presentation join. Never reconstruct a target through the two flags.
  const near = b.daily?.nearTies;
  const age = ctx.time - asOf;
  const clockOK =
    number(at) &&
    number(asOf) &&
    asOf <= at &&
    b.as_of === s.asOf &&
    validDay(day) &&
    day === b.day &&
    (s.settled
      ? asOf >= sessions[indexByDay.get(day)][2]
      : et(asOf).day === day) &&
    b.locked === s.settled &&
    (!s.agree ||
      (s.settled && check?.state === "verified" && check.day === day)) &&
    validDay(s.review) &&
    (s.review === status?.review ||
      (wait && s.review === et(at).day && status.review === nextME(s.review)));
  const driversOK =
    i === b.inputs &&
    i.day === day &&
    r === b.daily?.results?.base_me &&
    b.engineVersion === spec.engineVersion &&
    b.mode === s.mode &&
    share(s.projection) &&
    s.projection === r.projected_share_pct &&
    // The ledger target may belong to the previous month-end.
    (p?.share ?? s.projection) === b.targetEquityPct &&
    [i.spy, i.sma, r.trend_diff, r.credit_bps, r.credit_spread].every(number) &&
    i.spy > 0 &&
    i.sma > 0 &&
    Math.abs(r.credit_spread * 100 - r.credit_bps) < 1e-8 &&
    Math.abs((i.spy / i.sma - 1) * 100 - r.trend_diff) < 1e-8 &&
    typeof near?.base_me === "boolean" &&
    typeof near?.credit === "boolean" &&
    r.trend === i.spy >= i.sma &&
    r.credit === r.credit_bps > 0 &&
    (r.trend_diff !== 0 || (r.trend && near.base_me)) &&
    (r.credit_bps !== 0 || near.credit);
  const held = !!(
    s.blocked ||
    status?.held ||
    f.held ||
    b.offline ||
    b.suspended
  );
  const invalid = !held && !(driversOK && eventOK && clockOK && activeOK);
  const blocked = held || invalid;
  const preview =
    !s.settled &&
    !wait &&
    number(at) &&
    et(at).day === day &&
    sessions[indexByDay.get(day)]?.[1] <= at &&
    at < sessions[indexByDay.get(day)]?.[2];
  const phase = preview
    ? "preview"
    : s.agree && !wait
      ? "verified"
      : "provisional";
  const late = preview && age > 120;
  const verified = phase === "verified";
  const unit = plain ? " basis points" : " bps";
  const abs = (n, units) =>
    (n !== 0 && Math.abs(n) < 0.01
      ? "less than 0.01"
      : Math.abs(n).toFixed(2)) + units;
  const margin = (name, pass, gap, suffix) =>
    name +
    (gap === 0
      ? pass
        ? " passes at equality"
        : " fails at zero"
      : (pass ? " passes by " : " fails by ") + abs(gap, suffix));
  const trend = blocked ? "" : margin("Trend", r.trend, r.trend_diff, "%");
  const credit = blocked ? "" : margin("Credit", r.credit, r.credit_bps, unit);
  const closeCall = blocked
    ? ""
    : [near.base_me ? trend : "", near.credit ? credit : ""]
        .filter(Boolean)
        .join(". ");
  const drivers = blocked
    ? "Driver checks on hold"
    : (r.trend ? "Trend passes" : "Trend fails") +
      " · " +
      (r.credit ? "Credit passes" : "Credit fails");
  const boundary = blocked
    ? "Resolve verification before reassessing"
    : [
        r.trend
          ? "Trend fails below the average"
          : "Trend passes at or above the average",
        r.credit
          ? "Credit fails at zero or below"
          : "Credit must rise above zero",
      ];
  // A same-session revision is not a new trading day. Never treat an
  // undated archive point or an unverified chart point as a signed close.
  const vintage = b.vintage?.versions?.[s.mode]?.prior;
  const official = s.prev?.day === day ? vintage : s.prev;
  const old = [official, ctx.prior].find(
    (x) =>
      x &&
      x.day === priorDay &&
      x.verified !== false &&
      (!x.mode || x.mode === s.mode) &&
      (!x.engineVersion || x.engineVersion === spec.engineVersion) &&
      !x.stale &&
      !x.missing &&
      !x.archive &&
      (x === official || x.verified === true),
  );
  const trendKnown = number(old?.trend),
    creditKnown = number(old?.credit);
  const eligible = !blocked && trendKnown && creditKnown;
  const flips = eligible
    ? [
        r.trend !== old.trend >= 0 ? "Trend" : "",
        r.credit !== old.credit > 0 ? "Credit" : "",
      ].filter(Boolean)
    : null;
  const changes = blocked
    ? "Comparison withheld"
    : !flips
      ? "Prior comparison unavailable"
      : !flips.length
        ? "Neither driver changed status"
        : (verified ? "" : preview ? "Preview · " : "Unverified close · ") +
          flips.join(" and ") +
          " changed status";
  // Client narrative can substitute a verified ledger reading without
  // projection. Only use its matching record, never infer the old allocation.
  const recorded = todayCrossings() && eligible && !share(old.projection) &&
    typeof savedRows === "function" && old.verified === true
      ? savedRows().findLast(x => x.reading_date_et === old.day && x.mode === s.mode &&
          x.entryType !== "GENESIS_HANDOFF" && x.crossCheckStatus === "verified")
      : null;
  const priorShare = eligible && share(old.projection) ? old.projection
    : share(recorded?.projected_share_pct) &&
        (recorded.spy_close / recorded.sma200 - 1) * 100 === old.trend &&
        recorded.credit_spread * 100 === old.credit
      ? recorded.projected_share_pct : null;
  const changeDetail = blocked
    ? ""
    : !old
      ? "An eligible preceding close is unavailable."
      : date(old.day) +
        " close · " +
        (trendKnown
          ? margin("Trend", old.trend >= 0, old.trend, "%")
          : "Trend unavailable") +
        ". " +
        (creditKnown
          ? margin("Credit", old.credit > 0, old.credit, unit)
          : "Credit unavailable") +
        "." +
        (priorShare === null
          ? ""
          : " Projection " + priorShare + "% then, " + s.projection + "% now.");
  const ctxDate = item?.as_of_et;
  const meta = item?.display_evidence;
  const evidenceOK =
    !meta ||
    (meta.version === "hq-close-1" &&
      meta.engine === spec.engineVersion &&
      meta.session === ctxDate);
  const level =
    (evidenceOK &&
      item?.allocation_authority_pct === 0 &&
      ctxDate === close &&
      validDay(close) &&
      close <= day &&
      f.a === item?.attention &&
      ["Routine", "Monitor", "Elevated", "Critical"][f.a?.level_id] ===
        f.a?.level &&
      f.a?.level) ||
    null;
  const partial = !!(
    item?.attention_uncertain ||
    item?.missing_inputs?.length ||
    item?.stale_sources?.length
  );
  const context = level
    ? level +
      " · " +
      date(close) +
      " close" +
      (partial ? " · Partial coverage" : "")
    : (ctx.checking ? "Checking attention" : "Attention unavailable") +
      (close ? " · " + date(close) : "");
  const critical = level === "Critical";
  const checked = check && check.day === close;
  const incomplete = checked && check.earlier_check;
  const side = (b.quality?.faults || []).map((n) =>
    plain
      ? { "10Y": "Yield", VIX: "Stock volatility", MOVE: "Bond volatility" }[
          n
        ] || n
      : n,
  );
  const stamp = blocked
    ? "Verification on hold"
    : wait
      ? date(et(at).day) + " close awaiting verification"
      : late
        ? "Late preview"
        : preview
          ? "Intraday preview"
          : verified
            ? "Verified close"
            : "Provisional close";
  const priceNote = incomplete
    ? date(close) + " recheck incomplete"
    : checked && check.state === "verified"
      ? date(close) + " price check passed"
      : (close ? date(close) + " " : "") + "price verification incomplete";
  const issue =
    ctx.problem ||
    (b.offline
      ? "Offline · Cached reading"
      : b.suspended
        ? "Prior reading suspended"
        : b.hold?.details?.reason === "final_confirmation_missing"
          ? "Final closing confirmation missing"
          : b.hold
            ? (s.disputed === "credit" ? "Credit" : "Equity trend") +
              " sources disagree · " +
              date(b.hold.day)
            : b.issues?.find((t) => !gapIssue(t)) ||
              (check?.state === "warning"
                ? "Closing prices need reconciliation"
                : ""));
  const reason = invalid
    ? "The decision and its evidence do not match."
    : issue ||
      (held ? status?.message || "Current verification is incomplete." : "");
  const family = blocked
    ? "blocked"
    : isEvent || (verified && flips?.length)
      ? "changed"
      : closeCall
        ? "fragile"
        : "routine";
  const amount = (n) => (share(n) ? n + "% equity" : "Unavailable");
  const lead = blocked
    ? "Decision on hold"
    : status?.finalPending
      ? date(day) + " decision · Awaiting verification"
    : shift
      ? date(p.day) + " decision · Confirmed"
      : k === "effective"
        ? "Change effective"
        : verified && flips?.length
          ? "Driver change · " + date(day)
          : date(s.review) + " review · Conditional";
  let title, detail;
  if (blocked) {
    title = "Projection withheld.";
    detail = reason;
  } else if (status?.finalPending) {
    title="Final verification pending.";
    detail="The current allocation stays in force until the final check is reconciled.";
  } else if (shift) {
    title = amount(p.share) + " pending.";
    detail =
      s.share +
      "% remains in force until the " +
      date(next) +
      " close.";
  } else if (k === "effective") {
    title = amount(s.share) + " now in force.";
    detail = "The server confirmed the model change. Execution is unverified.";
  } else if (family === "changed") {
    title =
      flips.length === 2
        ? "Both drivers reversed."
        : flips[0] +
          (r[flips[0].toLowerCase()] ? " now passes." : " now fails.");
    detail =
      priorShare === s.projection
        ? "The projection stays at " + s.projection + "%."
        : "The in-force target has not changed.";
  } else if (family === "fragile") {
    title = amount(s.projection) + " projected.";
    detail =
      near.base_me && near.credit
        ? "Both signals are near their limits."
        : near.base_me
          ? (r.credit ? "Credit passes. " : "Credit fails. ") +
            "The trend line moves with prices."
          : (r.trend ? "Trend passes. " : "Trend fails. ") +
            "Credit needs a positive spread.";
  } else {
    title = wait
      ? "Awaiting verification."
      : k === "unchanged"
        ? "No allocation change."
        : flips?.length
          ? "A signal change awaits verification."
          : s.share === s.projection
            ? "Projection matches the current target."
            : amount(s.projection) + " projected.";
    detail = wait
      ? "The displayed reading is provisional until verification."
      : !flips
        ? (s.share !== s.projection
            ? "The projection differs from the current target. "
            : "") + "Prior comparison unavailable."
        : flips.length
          ? changes + "."
          : s.share === s.projection
            ? "The next review is " + date(s.review) + "."
            : "The target stays at " +
              s.share +
              "% until a change is confirmed.";
  }
  const condition = blocked
    ? boundary
    : (near.base_me || near.credit
        ? boundary.filter((_, i) => (i ? near.credit : near.base_me))
        : boundary
      ).join(". ");
  const exception =
    !!incomplete || !!ctx.notice || !!side.length || (!preview && !verified);
  const trust = [
    priceNote,
    ctx.savedClose ? "Saved Yahoo close · Tiingo matched core prices" :
      ctx.feed==="single" && !blocked ? "Single source" : "",
    ctx.notice ? "Correction recorded" : "",
    side.length ? side.join(" and ") + " unavailable · " + date(day) : "",
    blocked
      ? "New decisions suspended"
      : late
        ? "Delayed estimate only"
        : preview
          ? "Preview only"
          : verified
            ? "Close verified"
            : "Awaiting checks",
  ]
    .filter(Boolean)
    .join(" · ");
  // Only replace a matching legacy flag while the equivalent decision is
  // mounted. A disagreement, independent clock warning or invalid join
  // must always retain the original evidence.
  const ageNote = blocked && !invalid && !s.warning && !s.old &&
    s.warnings?.find(x => /^(Cached|Delayed) ·/.test(x));
  return Object.freeze({
    // Carry the same eligibility, dates and server verdicts as Brief. No
    // inference from a rounded distance, an absent target or a chart point.
    crossing: todayCrossings() ? Object.freeze({
      equity: activeOK ? s.share : null,
      asOf: date(day),
      attention: level,
      observed: close ? date(close) : "",
      recheck: !!incomplete,
      verifiedPrices: !!checked && check.state === "verified",
      pending: !blocked && shift ? p.share + "% confirmed for " + date(next) + " close" : "",
      effective: !blocked && k === "effective",
      previous: eligible ? date(old.day) + " close" : "",
      priorShare,
      trend: blocked ? null : { prior: eligible ? old.trend : null, now: r.trend_diff, pass: r.trend },
      credit: blocked ? null : { prior: eligible ? old.credit : null, now: r.credit_bps, pass: r.credit },
    }) : null,
    mirror: invalid ? "" : held ? "held" : shift ? "shift" : "reading",
    ageNote: ageNote || "",
    activationWindow: !blocked && shift ? s.execution : "",
    family,
    lead,
    title,
    detail,
    phase,
    stamp,
    blocked,
    invalid,
    active: activeOK ? amount(s.share) : "Unavailable",
    decided: activeOK ? date(s.decided, true) : "Unavailable",
    finalPending: !!status?.finalPending,
    pending: blocked
      ? "Withheld"
      : wait
        ? status.finalPending ? "Final check pending" : "Awaiting verification"
        : k === "unchanged"
          ? "No change"
          : shift
            ? p.share + "% · " + date(next) + " close"
            : "None",
    projection: blocked ? "Withheld" : amount(s.projection),
    review: date(s.review),
    day: date(day, true),
    time: number(asOf)
      ? s.settled && validDay(day)
        ? when(sessions[indexByDay.get(day)][2] * 1000) + " close"
        : when(s.asOf)
      : "Time unavailable",
    received: number(asOf)
      ? new Date(s.asOf).toLocaleDateString("en-US", {
          timeZone: "America/New_York",
          month: "short",
          day: "numeric",
          year: "numeric",
        }) +
        " · " +
        when(s.asOf)
      : "Unavailable",
    driverSummary: drivers,
    trend,
    credit,
    closeCall,
    condition,
    changes,
    changeDetail,
    trust,
    exception,
    critical,
    context,
    partial,
    side: side.join(", "),
    clock: close ? date(close, true) : "Unavailable",
    timeOfCheck:
      checked && number(instant(check.checked_at))
        ? when(check.checked_at)
        : "",
    first:
      incomplete && number(instant(incomplete.checked_at))
        ? when(incomplete.checked_at)
        : "",
    notice: ctx.notice || "",
    risk: !blocked && r.trend !== r.credit,
    dollar: blocked
      ? ""
      : i.spy === i.sma
        ? "At the average"
        : (Math.abs(i.spy - i.sma) < 0.01
            ? "Less than $0.01"
            : "$" + Math.abs(i.spy - i.sma).toFixed(2)) +
          (r.trend ? " above" : " below"),
    marginDetail: blocked
      ? ""
      : "SPY $" +
        i.spy.toFixed(2) +
        " · 200-session average $" +
        i.sma.toFixed(2),
    reviewDay: s.review,
    session: day,
    mode: s.mode,
    plain,
  });
}
