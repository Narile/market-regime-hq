// Replay has no live adapters, timers or quote requests.
let machine, selectedPanels;
const clientView = () => client();
const shownGrowth = () => growthData?.growth_dollar_quad;
const shownTriangle = () => triangleData?.corr_triangle;
const shownCurve = () => curvePayload?.vix_curve_radar;
const shownSlope = () => slopeData;
const curveAligned = (g) =>
  g.core_lights != null && g.as_of_live === selectedPanels.as_of_date;
const panelIndex = (d) => machine.index.get(d);
const historicalCards = {
  growth: [renderGrowth, growthInspection, shownGrowth],
  triangle: [renderTriangle, triangleInspection, shownTriangle],
  curve: [renderCurve, curveInspection, shownCurve],
  slope: [renderSlope, slopeInspection, shownSlope],
};
function unavailableReason(key) {
  const d = selectedPanels.as_of_date;
  if (key === "growth" && d < "2007-08-28")
    return client()
      ? "Dollar history begins in August 2007."
      : "Unavailable before Aug 2007 (UUP inception + 126d warmup)";
  if (key === "triangle" && d < "2005-02-22")
    return client()
      ? "Gold comparisons begin in February 2005."
      : "Unavailable before Feb 2005 (GLD inception + 63d return window)";
  if (key === "curve" && d < "2007-12-04")
    return client()
      ? "The longer volatility series begins in December 2007."
      : "Unavailable before Dec 2007 (^VIX3M inception)";
  return "Incomplete historical observations for " + briefDate(d) + ".";
}
function renderHistoricalPanels(day) {
  selectedPanels = machine.getObservationalPanelsAtDate(day);
  const { tile6: a, tile7: b, tile8: c, tile9: d } = selectedPanels;
  growthData = a.available
    ? { growth_dollar_quad: a, verification: { dollar: a.dollar } }
    : null;
  triangleData = b.available
    ? { corr_triangle: b, verification: { source: b.source } }
    : null;
  curvePayload = c.available
    ? { vix_curve_radar: c, sources: c.sources }
    : null;
  slopeData = d.available ? d : null;
  growthPending = trianglePending = curvePending = slopePending = false;
  for (const [key, [render, , reading]] of Object.entries(historicalCards)) {
    render();
    if (!reading()) {
      const node = $(key);
      node.querySelector(".signal-data").textContent = unavailableReason(key);
      node.querySelector(".pill").className = "pill inactive";
    }
  }
  showObservationConflict(view?.breadth, c.vix_ratio, c.cross_read_key);
}
function historicalDrawer(key) {
  const [, inspection, reading] = historicalCards[key],
    body = $("dialogBody");
  const detail = !reading()
    ? { title: plainNames[key], html: para(unavailableReason(key)) }
    : client()
      ? { title: plainNames[key], html: plainDetail(activeBrief, key) }
      : inspection();
  tag("dialogTitle", detail.title);
  tag(
    "dialogContext",
    "Historical close · " +
      briefDate(selectedPanels.as_of_date) +
      " · Read-only",
  );
  body.innerHTML = detail.html;
  if (!client() && reading()) openCardTabs();
  $("sheet").showModal();
  body.scrollTop = 0;
}
