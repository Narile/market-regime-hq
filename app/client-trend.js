// A presentation choice only. The selected model supplies the signal, and
// its unrounded price distance chooses the wording, never the signal.
function getClientTrendCopy(trendOn, distPct) {
  const headline = trendOn ? "Uptrend" : "Downtrend";
  // The Low-Turnover signal can outlast a price crossing in either direction.
  if (trendOn && distPct < 0)
    return {
      headline,
      subtitle: "Below its long-term average, but the longer trend still holds",
    };
  if (!trendOn && distPct >= 0)
    return {
      headline,
      subtitle:
        "Back to its average or higher, but the longer trend is still down",
    };
  return {
    headline,
    subtitle: !trendOn
      ? "Below its long-term average"
      : distPct > 2
        ? "Comfortably above its long-term average"
        : "Holding just above its long-term average",
  };
}

function clientTrendCard(
  button,
  result,
  { spark = "", pin, warning = "" } = {},
) {
  const { headline, subtitle } = getClientTrendCopy(
    result.trend,
    result.trend_diff,
  );
  const tone = result.trend ? "green" : "red";
  button.dataset.tone = tone;
  button.innerHTML =
    '<span class="driver-header"><strong>Equity Trend</strong>' +
    '<span class="pill ' +
    tone +
    '">' +
    headline +
    "</span></span>" +
    '<span class="driver-metric"><b class="trend-copy">' +
    subtitle +
    "</b>" +
    '<span class="spark" id="trendTrace">' +
    spark +
    "</span></span>" +
    (pin == null
      ? ""
      : '<span class="needle" style="--pin:' +
        pin +
        '%" aria-hidden="true"><i></i></span>') +
    '<span class="boundary"><span>S&amp;P 500</span><span>Half of the allocation</span></span>' +
    (warning
      ? '<span class="distance trend-warning">Review · ' +
        esc(warning) +
        "</span>"
      : "");
}
