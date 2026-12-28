function scoreAttribution(r, plain = false) {
  if (plain)
    return (
      r.floor +
      " from the two checks + " +
      r.bonus +
      " for conditions = " +
      r.score +
      ". No extra vote."
    );
  return (
    r.floor +
    "-pt tier floor + " +
    r.bonus +
    " contextual pts = " +
    r.score +
    " · No independent allocation vote"
  );
}
function volatilityPhase(r, plain = false) {
  if (!r.t11Start || ![T11_ACTIVE, T11_NEUTRALIZED].includes(r.move_status))
    return "";
  const day = r.t11SessionsElapsed + 1;
  const phase =
    r.move_status === T11_NEUTRALIZED
      ? (plain ? "Suppressed by rates" : "Suppressed by T65") +
        " · Day " +
        day +
        " of 63"
      : day === 1
        ? "Fresh Trigger"
        : "Active Hold (Day " + day + " of 63)";
  return phase + " · Started " + r.t11Start;
}
function showObservationConflict(count, ratio, signature) {
  const el = $("observationConflict");
  el.hidden = !(
    Number.isInteger(count) &&
    count >= 0 &&
    count <= 1 &&
    Number.isFinite(ratio) &&
    signature === "FAST_CRASH"
  );
  el.textContent = el.hidden ? "" : "Breadth + volatility · see outlook";
}

function combinedBadge(result, plain, available = true) {
  const el = $("volRate");
  const missing =
    !available ||
    !result ||
    !result.move_status ||
    /MISSING|UNAVAILABLE/.test(result.move_status);
  const tone = missing
    ? "Unavailable"
    : result.move_status === "DANGER" || result.t65_gate
      ? "Headwind"
      : result.t11_tailwind
        ? "Tailwind"
        : "Neutral";
  el.hidden = false;
  el.innerHTML =
    '<a href="#move">' +
    (plain ? "Volatility" : "T11") +
    '</a>×<a href="#gate">' +
    (plain ? "Rates" : "T65") +
    "</a>: " +
    tone;
  el.title =
    "Read-only. A danger signal or gated rate stress takes precedence over a volatility tailwind. No extra allocation weight.";
}
