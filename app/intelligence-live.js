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
// Close reports are keyed by their actual NYSE session. During a preview
// the most recent report is the PRIOR column, not the preview column.
function datedReports(session, currentReport, precedingReport) {
  const day = dates[indexByDay.get(session) - 1];
  const pick = date => [currentReport, precedingReport].find(r =>
    date && r?.as_of_et === date && validIntelligence(r)) || null;
  return { current: pick(session), prior: pick(day) };
}
// The earlier intelligence capture and the validated current sector grid
// have different lifetimes. Never let a captured count imply a fresh check.
function scopedEvidence(report, grid) {
  if (!report) return null;
  const n = report.display_inputs?.c06_cnt;
  if (grid?.day === report.as_of_et && grid.count === n) return report;
  const group = report.clusters.B_credit_breadth;
  const gap = "Sector count unavailable for this comparison";
  const stored = Number.isInteger(n) ? " · " + report.as_of_et + " stored " + n + "/9" : "";
  const line =
    Number.isInteger(n) && report.sector_capture_utc
      ? gap +
        ". Earlier research only · " +
        n +
        "/9 at " +
        eastern(report.sector_capture_utc) +
        " · " +
        report.as_of_et
      : gap + stored + ". Requires nine verified closes for that date.";
  const replace = (x) =>
    /breadth|sector|participation/i.test(x) ? gap + "." : x;
  return {
    ...report,
    display_inputs: { ...report.display_inputs, c06_cnt: null },
    evidence_status: "INCOMPLETE_EVIDENCE",
    attention_uncertain: true,
    coverage: { ...report.coverage, breadth: false },
    missing_inputs: [...new Set([...(report.missing_inputs || []), "breadth"])],
    active_flags: (report.active_flags || []).filter(
      (x) => !x.startsWith("breadth_"),
    ),
    breadth_washout: null,
    conflict_banner: null,
    observed: replace(report.observed),
    seven_questions: Object.fromEntries(
      Object.entries(report.seven_questions).map(([k, v]) => [k, replace(v)]),
    ),
    clusters: {
      ...report.clusters,
      B_credit_breadth: {
        ...group,
        stressed: report.credit_ok ? null : true,
        primary: group.primary.map((x) => (/breadth/i.test(x) ? line : x)),
      },
    },
  };
}
// A late sidebar response must not reinstate an unverified sector count
// or clear the partial-coverage message established by the close check.
function currentIntelEvidence(date) {
  return date && latestIntel?.as_of_et === date
    ? scopedEvidence(latestIntel, breadth)
    : null;
}
function paintLiveIntel() {
  // A delayed close report can resolve after navigation has torn down the page.
  if (typeof document === "undefined" || !document.documentElement) return;
  const close = intelligenceClose(bundle);
  const suspended = !!(
    quarantineReason ||
    bundle?.suspended ||
    bundle?.offline ||
    current?.health?.stale
  );
  const eligible = !!(bundle && !sim && !suspended && close);
  paintBackdrop(
    current?.result,
    Number.isFinite(current?.inputs?.t65),
    eligible,
  );
  if (sim) {
    continuityPanel(false, false);
    $("continuity").hidden = true;
    showLiveLevels(null);
    $("intelligence").hidden = true;
    $("intelligence").replaceChildren();
    paintedIntel = null;
    paintMacro(null);
    $("smallcap").hidden = true;
    return;
  }
  if (!bundle && !quarantineReason) return;
  if (!bundle) coldOverview();
  else continuityPanel(false, suspended);
  const date = close || closingSession();
  const item = currentIntelEvidence(date);
  paintIntelligence(item, clientView());
  if (!eligible) {
    $("marketBackdrop").hidden = false;
    $("marketBackdrop").dataset.state = "Unavailable";
    $("backdropState").textContent = "Unavailable";
    $("backdropPillars").innerHTML =
      "<div><dt>Combined reading</dt><dd>Needs verified volatility and rates</dd></div>";
  }
  if (!bundle) return;
  showLiveLevels(item);
}
function showLiveLevels(item) {
  if (!activeBrief || !bundle || sim) {
    $("levels").hidden = $("overviewAlert").hidden = true;
    if (sim) $("positionRecord").open = true;
    return;
  }
  showOverview(activeBrief, current, item, previousIntel, clientView(), {
    prior: priorReading(),
    // A saved report is dated research. It never replaces grid verification.
    closed: intelligenceClose(bundle),
    reports: [latestIntel, previousIntel],
    status: current.status,
    source: bundle, comparisonCheck: eod, problem: quarantineReason,
    notice: liveCorrectionNotice, time: now(), hypothetical: !!sim,
    checking: !intelFailed && !item,
    feed: eod?.state,
    savedClose: !!(eod?.earlier_check && bundle.locked),
    faults: bundle.quality,
    halted: !!(quarantineReason || bundle.suspended || bundle.offline),
  });
}
async function refreshIntelligence() {
  const id = ++intelRequest;
  const close = intelligenceClose(bundle) || closingSession();
  if (typeof dailyContext !== "undefined") dailyContext.refresh(close,id);
  const before = dates[indexByDay.get(close) - 1];
  // Derive each requested session from the exchange calendar, never from
  // another HTTP result. A slow or missing sibling cannot suppress a column.
  const load = async (day, previous) => {
    if (!day) return;
    let result = null;
    try {
      const base="/api/intelligence-snapshot";
      const url=previous?base+"?date="+day:bundle?.vintage?.official?closeURL704(base):base;
      const response = await fetch(url, { cache: "no-store", signal: hqDeadline(9000) });
      if (response.ok && id === intelRequest) {
        const item = await response.json();
        if (item?.as_of_et === day && validIntelligence(item)) result = item;
      }
    } catch { /* Do not borrow a report from a different session. */ }
    if (id !== intelRequest || close !== (intelligenceClose(bundle) || closingSession())) return;
    if (previous) previousIntel = result;
    else {
      latestIntel = result;
      intelFailed = !result;
    }
    paintLiveIntel();
  };
  if (previousIntel?.as_of_et !== before) previousIntel = null;
  if (latestIntel?.as_of_et !== close) latestIntel = null;
  await Promise.all([load(close, false), load(before, true)]);
}
