// Only the live dashboard calls this endpoint. A simulation never gets a live badge.
let latestIntel = null,
  intelRequest = 0,
  intelFailed = false;
function paintLiveIntel() {
  if (
    !bundle ||
    sim ||
    quarantineReason ||
    bundle.suspended ||
    bundle.offline ||
    !bundle.locked ||
    current?.health?.stale
  ) {
    $("intelligence").hidden = true;
    $("intelligence").replaceChildren();
    paintedIntel = null;
    return;
  }
  const item = latestIntel?.as_of_et === bundle.day ? latestIntel : null;
  paintIntelligence(item, clientView(), { waiting: !item && !intelFailed });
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
    if (snapshot.as_of_et !== bundle.day || !validIntelligence(snapshot))
      throw Error();
    latestIntel = snapshot;
    intelFailed = false;
  } catch {
    if (id !== intelRequest) return;
    latestIntel = null;
    intelFailed = true;
  }
  paintLiveIntel();
}
