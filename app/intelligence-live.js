// Only the live dashboard calls this endpoint. A simulation never gets a live badge.
let previousIntel = null;
let latestIntel = null,
  intelRequest = 0,
  intelFailed = false;
// A live preview has no close yet. Only the immediately preceding locked
// session may supply its EOD brief. Never advance hysteresis on intraday data.
function intelligenceClose(source) {
  if (source?.locked) return source.day;
  const previous = dates[indexByDay.get(source?.day) - 1];
  return previous && source?.lastLocked === previous ? previous : null;
}
function paintLiveIntel() {
  paintBackdrop(current?.result, Number.isFinite(current?.inputs?.t65),
    !!(bundle && !sim && !bundle.offline && !bundle.suspended && !quarantineReason && !current?.health?.stale && intelligenceClose(bundle)));
  if (
    !bundle ||
    sim ||
    quarantineReason ||
    bundle.suspended ||
    bundle.offline ||
    !intelligenceClose(bundle) ||
    current?.health?.stale
  ) {
    showLiveLevels(null);
    $("intelligence").hidden = true;
    $("intelligence").replaceChildren();
    paintedIntel = null;
    paintMacro(null);
    $("smallcap").hidden = true;
    return;
  }
  const item =
    latestIntel?.as_of_et === intelligenceClose(bundle) ? latestIntel : null;
  paintIntelligence(item, clientView(), { waiting: !item && !intelFailed });
  showLiveLevels(item);
}
function showLiveLevels(item) {
  if (!activeBrief || !bundle || sim) {
    $("levels").hidden = $("overviewAlert").hidden = true;
    if(sim) $("positionRecord").open = true;
    return;
  }
  showOverview(activeBrief, current, item, previousIntel, clientView(), {
    prior: priorReading(), status: current.status, checking: !intelFailed && !item,
    feed: eod?.state, savedClose: !!(eod?.earlier_check && bundle.locked), faults: bundle.quality, halted: !!(quarantineReason || bundle.suspended || bundle.offline)
  });
}
async function refreshIntelligence() {
  const id = ++intelRequest;
  if (!bundle) return;
  try {
    const res = await fetch("/api/intelligence-snapshot", {
      cache: "no-store",
      signal: hqDeadline(9000),
    });
    if (!res.ok) throw Error();
    const snapshot = await res.json();
    if (id !== intelRequest) return;
    if (
      snapshot.as_of_et !== intelligenceClose(bundle) ||
      !validIntelligence(snapshot)
    )
      throw Error();
    latestIntel = snapshot;
    intelFailed = false;
  } catch {
    if (id !== intelRequest) return;
    latestIntel = null;
    intelFailed = true;
  }
  paintLiveIntel();
  // The previous session is optional display evidence. Never infer persistence from absence.
  const before = dates[indexByDay.get(latestIntel?.as_of_et) - 1];
  if (!before || previousIntel?.as_of_et === before) return;
  try {
    const response = await fetch("/api/intelligence-snapshot?date=" + before, {
      cache: "no-store", signal: hqDeadline(9000)
    });
    if (!response.ok || id !== intelRequest) return;
    const prior = await response.json();
    if (id !== intelRequest || !validIntelligence(prior) || prior.as_of_et !== before) return;
    previousIntel = prior;
    paintLiveIntel();
  } catch { /* No dated comparison. The current reading stands. */ }
}
