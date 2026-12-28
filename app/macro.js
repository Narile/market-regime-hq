// Two independent research readings. The server and the archive share the
// same state machine. This renderer never increments a persistence counter.
const macroTitles = ["Real Yield Pressure", "Physical Inflation Shock"];
const macroKeys = ["DFII10", "THREEFYTP10", "GLD", "DBC"];
const macroNames = ["Real yield", "Term premium", "Gold", "Commodities"];
const macroBps = (v) =>
  Number.isFinite(v) ? signed(v * 100, 2).replace(/\.00$/, "") + " bps" : "—";
const macroReturn = (v) => (Number.isFinite(v) ? pct(100 * v) : "—");
function macroChip(m) {
  return m.matrix.tantrumQualifier
    ? '<span class="macro-chip">Bond Tantrum Confirmed</span>'
    : "";
}
function macroMatrix(m) {
  if (!m?.matrix) return "";
  const vote = (x) => (x === 1 ? "1 vote" : x === 0 ? "0 votes" : "Excluded");
  return (
    '<section class="macro-matrix"><h3>Decision Matrix</h3>' +
    row(macroTitles[0], vote(m.matrix.rateRepricingVote)) +
    macroChip(m) +
    row(macroTitles[1], vote(m.matrix.inflationVote)) +
    "<p>Each forecast casts at most one vote. Term premium only qualifies the real yield reading. These observations leave the attention level and model signal unchanged.</p></section>"
  );
}
function macroSummary(m, i) {
  const t = i ? m.tile11 : m.tile10;
  if (t.halted) {
    const k = macroKeys.findIndex(
      (key, n) => Math.floor(n / 2) === i && !m.sources[key].usable,
    );
    const s = m.sources[macroKeys[k]];
    return (
      (macroNames[k] || "Input") +
      (s?.lag > 2
        ? " last reported " + briefDate(s.date) + "."
        : s?.lag == null
          ? " unavailable."
          : " lacks a valid comparison close.") +
      " Forecast excluded."
    );
  }
  if (i) {
    if (t.state === "Alert")
      return "Hard assets historically beat 60/40 by 1.9% over 63 sessions.";
    if (t.state === "Watch")
      return t.raw === "Alert"
        ? "Both markets are up. Waiting for five closes."
        : "Only one market is up. No broad inflation signal.";
    return "No broad commodity inflation shock.";
  }
  if (m.matrix.tantrumQualifier)
    return "Elevated bond risk. The worst 5% of stock outcomes averaged −15.0% since 2009.";
  if (t.state === "Alert")
    return "Stocks historically returned 2.2 points less over 63 sessions.";
  if (t.state === "Watch")
    return "Real yields are on watch. No confirmed surge.";
  return "Real rates are stable. No equity headwind from this measure.";
}
function macroCard(m, i, plain) {
  const t = i ? m.tile11 : m.tile10;
  const color = t.halted
    ? "red"
    : t.state === "Watch"
      ? "amber"
      : t.state === "Calm"
        ? "green"
        : "red";
  const leg = (k) =>
    '<span class="macro-leg">' +
    (plain ? macroNames[k] : macroKeys[k]) +
    " <strong>" +
    (m.sources[macroKeys[k]].usable
      ? macroReturn(k === 2 ? t.gld_126 : t.dbc_126)
      : "—") +
    "</strong></span>";
  const metrics = i
    ? leg(2) + leg(3)
    : "<span>" +
      (plain ? "Real yield" : "DFII10") +
      " <strong>" +
      (m.sources.DFII10.usable ? macroBps(t.d_dfii126) : "—") +
      "</strong></span>" +
      '<span class="macro-leg' +
      (t.termPremBadge === "Tantrum" ? " macro-stress" : "") +
      '">Term Prem: ' +
      esc(t.termPremBadge ?? "—") +
      "</span>";
  return (
    '<button class="macro-card" id="macro' +
    (10 + i) +
    '" type="button" aria-haspopup="dialog">' +
    '<span class="macro-top"><strong>' +
    macroTitles[i] +
    "</strong>" +
    badge(t.state, color) +
    "</span>" +
    '<span class="macro-values"><span>126d</span>' +
    metrics +
    "</span>" +
    macroChip(m) +
    '<span class="macro-summary">' +
    esc(macroSummary(m, i)) +
    "</span></button>"
  );
}
function macroResearch(i) {
  const stats = i
    ? row("Hard assets vs. 60/40 · 63 sessions", "+1.86%") +
      row("S&P 500 spread", "+1.29%") +
      row("Bootstrap p", "0.0160") +
      row("Flips per year · raw → latched", "11.9 → ≈5.2") +
      row("Max |r| / VIF", "0.38 / 1.28")
    : row("S&P 500 · 63-session return spread", "+2.20%") +
      row("Worst 5% mean return spread", "+6.1%") +
      row("Bootstrap p", "0.0050") +
      row("Flips per year · raw → latched", "10.0 → ≈4.8") +
      row("Max |r| / VIF", "0.57 / 2.37") +
      "<p>The spread compares calm with pressure. In the table each return is followed by the average of the worst 5% of outcomes (CVaR).</p>" +
      "<table><caption>63-session stock returns</caption><thead><tr><th>Yield / premium</th><th>Share</th><th>1991–2026</th><th>2009–2026</th></tr></thead><tbody>" +
      [
        ["Both calm", "68.1%", "+3.55% (−13.2%)", "+4.06% (−12.5%)"],
        ["Alert / Calm", "18.4%", "+1.47% (−19.3%)", "+2.30% (−9.3%)"],
        ["Alert / Tantrum", "10.4%", "+0.98% (−19.6%)", "+2.65% (−15.0%)"],
      ]
        .map(
          ([a, ...b]) =>
            '<tr><th scope="row">' +
            a +
            "</th>" +
            b.map((v) => "<td>" + v + "</td>").join("") +
            "</tr>",
        )
        .join("") +
      "</tbody></table><p>Term premium alone occurred 3.0% of the time. In 2009–2026 the 63-session stock return in that state was +4.81%. It has no separate vote.</p>";
  return (
    "<section><h3>35-year evidence · 1991–2026</h3>" +
    stats +
    "<p>Supplied research on forward outcomes. The study used 2,000 circular bootstrap samples with 63-session blocks. Correlation between the two forecasts was −0.22. The research period extends beyond the available replay history.</p></section>"
  );
}
function macroDetail(m, i, plain) {
  const t = i ? m.tile11 : m.tile10;
  const rules = i
    ? "Gold and broad commodities each need a positive return over 126 sessions for five straight closes. One positive return puts the signal on watch. After an alert, five consecutive closes with at least one return at or below zero reset it to Calm."
    : "Subtract the level 126 sessions ago from the latest level. A rise above 10 basis points puts real yields on watch. Above 25 for three closes triggers an alert. Three closes at or below 10 reset it to Calm. A term premium rise of at least 35 basis points for three closes flags a tantrum.";
  const prints = macroKeys
    .slice(i * 2, i * 2 + 2)
    .map((key, j) => {
      const k = i * 2 + j,
        s = m.sources[key];
      const value = [
        macroBps(m.tile10.d_dfii126),
        macroBps(m.tile10.d_tp126),
        macroReturn(m.tile11.gld_126),
        macroReturn(m.tile11.dbc_126),
      ][k];
      return row(
        macroNames[k] + (plain ? "" : " · " + key),
        value +
          " · " +
          (s.date ?? "Missing") +
          (s.lag != null ? " · " + s.lag + " late" : "") +
          (s.usable ? "" : " · Excluded"),
      );
    })
    .join("");
  return (
    '<div class="intel-evidence macro-detail"><section><h3>' +
    esc(t.state) +
    " · 0% allocation weight</h3>" +
    macroChip(m) +
    "<p>" +
    esc(macroSummary(m, i)) +
    "</p>" +
    prints +
    (i ? "" : row("Term premium", t.termPremBadge ?? "Unavailable")) +
    (!t.halted
      ? row("Single close", t.raw) +
        row("Alert streak", t.up + " / " + (i ? 5 : 3)) +
        row("Reset streak", t.down + " / " + (i ? 5 : 3))
      : "") +
    "</section><section><h3>How it changes</h3><p>" +
    rules +
    "</p><p>" +
    (i
      ? "Yahoo Finance adjusted closes include distributions. Each return divides today’s close by the close 126 sessions earlier and subtracts one."
      : "FRED real yield and term premium enter one trading session after the observation date.") +
    " Lag counts trading sessions after expected availability. More than two sessions of lag at either end, or a missing input, halts this forecast. Historical data may include revisions.</p></section>" +
    macroResearch(i) +
    "</div>"
  );
}
function paintMacro(m, plain, historical) {
  const root = $("macroForecasts");
  if (!root) return;
  root.hidden = true;
  root.replaceChildren();
  if (
    !m?.matrix ||
    !m.tile10 ||
    !m.tile11 ||
    !macroKeys.every((k) => m.sources?.[k])
  )
    return;
  root.innerHTML =
    '<div class="macro-heading"><h2>Macro Regime Forecasters</h2><span>' +
    esc(briefDate(m.day, false)) +
    " close · 0% weight</span>" +
    (plain
      ? ""
      : '<button id="macroMatrix" type="button" aria-haspopup="dialog">Decision Matrix <span aria-hidden="true">↗</span></button>') +
    "</div>" +
    '<div class="macro-grid">' +
    macroCard(m, 0, plain) +
    macroCard(m, 1, plain) +
    "</div>";
  root
    .querySelectorAll(".macro-card")
    .forEach(
      (b, i) =>
        (b.onclick = () =>
          openResearchSheet(
            macroTitles[i],
            macroDetail(m, i, plain),
            m.day,
            historical,
          )),
    );
  if (!plain)
    $("macroMatrix").onclick = () =>
      openResearchSheet(
        "Macro forecasts",
        '<div class="intel-evidence">' + macroMatrix(m) + "</div>",
        m.day,
        historical,
      );
  root.hidden = false;
}
