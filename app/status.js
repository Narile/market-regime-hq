// One line is shared with the desk summary, the printout and the audit drawer.
function presentStatus(v) {
  const s = v.status,
    d = v.decision;
  const line = $("decisionLine"),
    notice = $("clockNote");
  const plain = clientView();
  const notes = [];
  if (bundle.clockWarning)
    notes.push(
      "Device clock differs from server time by more than 60 seconds. Check your clock.",
    );
  if (bundle.quality?.shadow && !plain)
    notes.push("Low-Turnover unavailable · " + ({
      discrepancy: "comparison vendors disagree.",
      unavailable: "vendor count missing or invalid.",
    }[bundle.quality.comparison] || "comparison failed validation."));
  notice.hidden = !notes.length;
  notice.textContent = notes.join(" ");
  line.hidden = plain && s.kind === "normal";
  line.dataset.state = s.kind;
  const waiting=typeof pendingEdition704==="function"&&pendingEdition704();
  line.textContent = waiting&&s.waiting&&s.settling&&!s.finalPending&&governing()?
    "Hold the "+d.share_in_force_pct+"% equity target until the required close checks pass.":s.message;
  if ($("settingsStatus")) $("settingsStatus").textContent = s.message;
  if (sim) return;
  if (s.held || activeBrief?.blocked) {
    $("sifModeLabel").textContent = plain
      ? "Last verified stock target"
      : governing()
        ? "Last verified target"
        : "Comparison only";
    $("projectionTitle").textContent = "Preview unavailable";
    $("targetReason").textContent =
      "No new decision can take effect until the data is verified.";
    $("projectionNote").textContent = "Waiting for verification.";
    $("projSummary").hidden = $("signalCount").hidden = true;
    $("targetCaveat").textContent = "Holding the last verified target";
  } else if (s.unchanged || s.waiting || s.rebalance) {
    if (s.rebalance && governing()) {
      $("sifModeLabel").textContent = "New target in force since today’s close";
      $("targetCaveat").textContent = "Model target · Assumes execution";
    }
    if (s.unchanged && governing()) {
      $("projectionTitle").textContent = "No change";
      $("signalCount").hidden = $("projSummary").hidden = true;
      $("projectionNote").textContent = "No order";
      $("targetCaveat").textContent = "Target unchanged";
    }
  }
  // An effective date for a locked shift is distinct from the next review.
  $("sifNext").hidden = false;
  $("lockedDate").hidden = true;
  $("sifNext").previousElementSibling.textContent = plain
    ? "Next review"
    : "Review";
  $("sifNext").parentElement.dataset.clock = dayTime(s.review);
  if (s.held || activeBrief?.blocked || s.waiting || s.unchanged || s.rebalance || !governing()) {
    $("nextLabel").textContent = "Status";
    $("nextWindow").textContent = !governing()
      ? "Comparison only"
      : s.waiting
        ? "Waiting for lock"
        : s.rebalance
          ? "In force"
          : "No order";
    $("nextWindow").title = "";
  } else if (d.pending && !plain) {
    $("nextLabel").textContent = "Effective";
    $("nextWindow").textContent = shortDate(et(d.pending.at).day) + " close";
  }
  if (
    plain &&
    s.held &&
    s.message !== versionMessage &&
    /\b(?:HYG|SPY|LQD|MOVE|VIX|T11|T65|C06|DMA|bp)\b/.test(line.textContent)
  )
    line.textContent =
      "Decision held due to an unverified price — holding " +
      d.share_in_force_pct +
      "% stock target. Next regular decision: close of " +
      datedClose(s.review) +
      ".";
}
