// Read-only view of settlement timing. No local clock may promote a pending
// decision. Only a fresh server snapshot can supply the new active allocation.
function datedClose(day) {
  return new Date(day + "T12:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
function exchangeClock(b, wall) {
  const time = instant(b.serverTime);
  const today = et(time).day;
  const session = sessions[indexByDay.get(today)];
  const order = monthEnds.find((d) => dates[indexByDay.get(d) + 1] === today);
  const close = session?.[2];
  const age = wall - time;
  const tight =
    order &&
    ((time >= close - 1800 && time <= close + 900) ||
      (wall >= close - 1800 && wall <= close + 900));
  const ttl = tight ? 180 : 1200;
  const stale = age > ttl || age < -ttl || et(wall).day !== today;
  const drift = Math.abs(age) > 60;
  return { time, today, session, order, close, ttl, stale, drift };
}
function decisionLine(
  b,
  wall,
  problem = "",
  comparison = false,
  sandbox = false,
) {
  const { time, today, session, order, close, stale } = exchangeClock(b, wall);
  const d = b.decisions.base_me,
    share = d.share_in_force_pct,
    pending = d.pending;
  const review = monthEnds.find(
    (day) => sessions[indexByDay.get(day)][2] > time,
  );
  const date = review ? datedClose(review) : "unavailable";
  const next = "Next decision: close of " + date + ".";
  const changed = pending && pending.share !== share;
  const last = lastME(time);
  const missing = last > d.decision_date_et && last !== pending?.day;
  const due = session && b.lastLocked < today && time >= close;
  const yesterday = dates[indexByDay.get(today) - 1];
  const settling = due && b.lastLocked === yesterday && time <= close + 1800;
  const lock = session && session[2] - session[1] === 12600 ? "1:15" : "4:15";
  const applied = order && order === d.decision_date_et && time >= close;
  const prior = b.allocations?.base_me?.evidence?.active?.priorEquityPct;
  const rebalance = applied && prior !== share;
  const unchanged = (pending && !changed) || (applied && prior === share);
  const prefix =
    comparison || sandbox
      ? "Comparison / Sandbox View — Month-End (Core Base) governs: "
      : "";
  const out = (kind, message) => ({
    kind,
    message: prefix + message,
    review,
    settling,
    rebalance: !!rebalance,
    unchanged: !!unchanged,
    changed: !!changed,
    held: kind === "held",
    waiting: kind === "waiting",
  });
  const late = due && time > close + 1800;
  const hold = (reason) =>
    out(
      "held",
      "Decision held due to " +
        reason +
        " — holding " +
        share +
        "% stock target. Next regular decision: close of " +
        date +
        "." +
        (late ? " The lock is late." : ""),
    );
  if (problem === versionMessage) return out("held", versionMessage);
  if (problem) return hold(problem);
  if (b.hold?.details?.reason === "final_confirmation_missing")
    return hold("an incomplete final confirmation on "+datedClose(b.hold.day));
  if (b.hold) return hold("a price disagreement on " + datedClose(b.hold.day));
  if (stale || b.offline || b.suspended)
    return hold("a missing or out-of-date server check");
  if (pending && wall >= pending.at && time < pending.at)
    return hold("pending confirmation of today's close");
  const reviewProof=b.allocations?.base_me?.evidence?.final_review;
  if(reviewProof?.day===last && reviewProof.state==="Final verification pending" &&
      b.issues.every(x=>x===reviewProof.state || gapIssue(x))) {
    if(et(wall).day!==last || wall>=session?.[2]+(session?.[2]-session?.[1]===12600?30600:19800))
      return hold("a missing final verification for "+datedClose(last));
    return {...out("waiting","Final verification pending · Hold "+share+"% until reconciliation."),finalPending:true};
  }
  if (missing && !(settling && last === today))
    return hold("the missing " + datedClose(last) + " month-end decision");
  if (late) return hold("a delayed close");
  if (
    !settling &&
    (b.lastLocked < sessions.findLast((x) => x[2] <= time)?.[0] ||
      b.issues.some((x) => !gapIssue(x)))
  )
    return hold(
      b.issues.filter((x) => !gapIssue(x))[0] || "a missing verified close",
    );
  if (unchanged)
    return out(
      "unchanged",
      "No change. The " +
        datedClose(pending?.day || order) +
        " decision holds " +
        share +
        "% stock target. No order. " +
        next,
    );
  if (rebalance)
    return out(
      "effective",
      "New target in force since today’s close: " + share + "% stocks. " + next,
    );
  if (changed) {
    const session = sessions[indexByDay.get(pending.day) + 1],
      delta = pending.share - share;
    const window =
      session[2] - session[1] === 12600 ? "12:45–12:55" : "3:45–3:55";
    return out(
      "shift",
      "Shift for " +
        datedClose(session[0]) +
        ", " +
        window +
        " PM ET: " +
        (delta > 0 ? "Increase" : "Reduce") +
        " by " +
        Math.abs(delta) +
        " points, from " +
        share +
        "% to " +
        pending.share +
        "%. Until then hold " +
        share +
        "%.",
    );
  }
  if (settling)
    return out(
      "waiting",
      "Waiting for the " +
        lock +
        " PM ET lock. Hold " +
        share +
        "% stock target.",
    );
  return out(
    "normal",
    "No change pending. Hold " + share + "% stock target. " + next,
  );
}
