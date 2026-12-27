// Display only. Both pages use the selected model's existing boolean for
// every status label. Distances only place the visual marker on the track.
function driverGauge(s, r, credit, ep, count) {
  const diff = credit
    ? r.credit_bps
    : ep
      ? count === null
        ? s.epPct - 20
        : count - 26
      : r.trend_diff;
  const scale = Math.max(credit ? 100 : ep ? 26 : 1, Math.abs(diff) * 1.2);
  return { diff, position: 50 + (diff / scale) * 50 };
}

function clientDriverCard(button, pass, position, spark = "", warning = "") {
  const credit = button.id === "credit";
  const title = credit ? "Corporate Lending Mood" : "Stock Market Trend";
  const word = credit
    ? pass
      ? "Healthy"
      : "Cautious"
    : pass
      ? "Healthy"
      : "Weak";
  const subtitle = credit
    ? "Riskier company bonds compared with safer ones over three months"
    : (position===50?"At":pass?"Above":"Below")+" its 200-day average";
  const tone = pass ? "green" : "red";
  button.dataset.tone = tone;
  button.innerHTML = `
    <span class="driver-header">
      <strong>${title}</strong>
      <span class="pill ${tone}">${pass ? "PASS" : "FAIL"}</span>
    </span>
    <span class="driver-metric">
      <b>${word}</b>
      <span class="spark" id="${button.id}Trace">${spark}</span>
    </span>
    <span class="market-label">${esc(subtitle)}</span>
    <span class="needle" style="--pin:${position}%" aria-hidden="true"><i></i></span>
    <span class="boundary">
      <span>${pass ? "Supports stocks" : "Doesn’t support stocks"}</span>
      <span>Half the decision</span>
    </span>
    ${warning ? '<span class="distance driver-warning">Review · ' + "Check the latest prices" + "</span>" : ""}`;
}
