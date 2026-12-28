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
      ? "Offset by rising rates" +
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
