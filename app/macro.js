// Two independent research readings. The server and the archive share the
// same state machine. This renderer never increments a persistence counter.
const macroTitles = ["Real Yield Pressure", "Physical Inflation Shock"];
const macroKeys = ["DFII10", "THREEFYTP10", "GLD", "DBC"];
const macroNames = ["Real yield", "Term premium", "Gold", "Commodities"];
const macroBps = (v, plain = false) =>
  Number.isFinite(v)
    ? signed(v * 100, 2).replace(/\.00$/, "") +
      (plain ? " basis points" : " bps")
    : "—";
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
    '<section class="macro-matrix"><h3>Macro forecast matrix</h3>' +
    row(macroTitles[0], vote(m.matrix.rateRepricingVote)) +
    macroChip(m) +
    row(macroTitles[1], vote(m.matrix.inflationVote)) +
    matrix67()+
    (typeof thresholdRadar!=="undefined" && lastBoard?.s.day===m.day?thresholdRadar.matrix(lastBoard):"")+
    "<p>Research Preview through 2027. Each forecast casts at most one diagnostic vote. Term premium only qualifies the real yield reading. These observations leave the attention level and model signal unchanged.</p></section>"
  );
}
function macroSummary(m, i, plain) {
  const t = i ? m.tile11 : m.tile10;
  const dates = macroKeys.slice(i * 2, i * 2 + 2).map((k, j) => {
    const x = m.sources[k];
    return (
      macroNames[i * 2 + j] +
      " " +
      (x.date
        ? briefDate(x.date, false) +
          " · lag " +
          x.lag +
          (x.lag === 1 ? " session" : " sessions")
        : "unavailable") +
      (x.usable ? "" : " · excluded")
    );
  });
  const status = t.halted
    ? "INCOMPLETE EVIDENCE · Forecast excluded."
    : t.state === "Alert"
      ? t.down
        ? "Reset " + t.down + " of " + (i ? 5 : 3) + "."
        : i
          ? "Both returns positive for five closes."
          : t.raw === "Alert"
            ? "Above +25 bps for three closes."
            : "Alert held until reset."
      : t.up
        ? "Alert pending · " + t.up + " of " + (i ? 5 : 3) + " closes."
        : i
          ? t.state === "Watch"
            ? "One positive return."
            : t.raw === "Watch"
              ? "Five-close reset."
              : "Neither return is positive."
          : t.state === "Watch"
            ? t.down
              ? "Reset " + t.down + " of 3."
              : "Above +10 bps, at most +25 bps."
            : "At or below +10 bps.";
  return (
    (plain ? status.replaceAll(" bps", " basis points") : status) +
    " " +
    dates.join(" / ")
  );
}
function premiumPrint(m) {
  const p = m.sources.THREEFYTP10;
  return (
    '<span class="premium-print">Term Prem: ' +
    esc(
      Number.isFinite(p.value)
        ? pct(p.value) + " (" + briefDate(p.date, false) + ")"
        : "unavailable",
    ) +
    "</span>"
  );
}
function macroStatus(m, i) {
  if (!i && m.tile10.halted && m.sources.DFII10.usable && !m.sources.THREEFYTP10.usable)
    return "Real yield current · Premium unavailable";
  return (i ? m.tile11 : m.tile10).state;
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
    (m.sources[macroKeys[k]].usable ? "" : '<span class="last-print">') +
    macroReturn(k === 2 ? t.gld_126 : t.dbc_126) +
    (m.sources[macroKeys[k]].usable ? "" : "</span>") +
    "</strong></span>";
  const metrics = i
    ? leg(2) + leg(3)
    : "<span>" +
      (plain ? "Real yield" : "DFII10") +
      " <strong>" +
      (m.sources.DFII10.usable
        ? macroBps(t.d_dfii126, plain)
        : '<span class="last-print">' +
          macroBps(t.d_dfii126, plain) +
          "</span>") +
      "</strong></span>" +
      '<span class="macro-leg' +
      (t.termPremBadge === "Tantrum" ? " macro-stress" : "") +
      '">Premium · ' +
      esc(t.termPremBadge ?? "Excluded") +
      "</span>";
  return (
    '<button class="macro-card" id="macro' +
    (10 + i) +
    '" type="button" aria-haspopup="dialog">' +
    '<span class="macro-top"><strong>' +
    macroTitles[i] +
    "</strong>" +
    badge(macroStatus(m,i), color) +
    "</span>" +
    '<span class="macro-values"><span>126d</span>' +
    metrics +
    "</span>" +
    (i ? "" : premiumPrint(m)) +
    (i ? "" : macroChip(m)) +
    '<span class="macro-summary">' +
    esc(macroSummary(m, i, plain)) +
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
    "<section><h3>Static backtest context · 1991–2026</h3>" +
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
        macroBps(m.tile10.d_dfii126, plain),
        macroBps(m.tile10.d_tp126, plain),
        macroReturn(m.tile11.gld_126),
        macroReturn(m.tile11.dbc_126),
      ][k];
      return row(
        macroNames[k] + (plain ? "" : " · " + key),
        value +
          " · " +
          (s.date ?? "Missing") +
          (s.lag != null
            ? " · " + s.lag + (s.lag === 1 ? " session lag" : " sessions lag")
            : "") +
          (s.usable ? "" : " · Excluded"),
      );
    })
    .join("");
  return (
    '<div class="intel-evidence macro-detail"><section><h3>' +
    esc(macroStatus(m,i)) +
    " · 0% allocation weight</h3>" +
    (i ? "" : macroChip(m)) +
    "<p>" +
    esc(macroSummary(m, i, plain)) +
    "</p>" +
    prints +
    (i
      ? ""
      : premiumPrint(m) + row("Term premium", t.termPremBadge ?? "Excluded")) +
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
    " Lag counts trading sessions after expected availability. Daily feeds allow two sessions. Weekly term premium allows seven sessions, up to ten calendar days. Beyond the limit the affected forecast is excluded. Historical data may include revisions.</p></section>" +
    macroResearch(i) +
    "</div>"
  );
}
function paintMacro(m, plain, historical) {
  const root = $("macroForecasts");
  const day = m?.day ?? (historical ? selectedPanels?.as_of_date : bundle?.day || closingSession());
  if (plain != null) renderSmall67(plain, historical, day);
  if (!root) return;
  root.hidden = true;
  root.replaceChildren();
  if (
    !m?.matrix ||
    !m.tile10 ||
    !m.tile11 ||
    !macroKeys.every((k) => m.sources?.[k])
  ) {
    // A delay in a separate macro feed cannot erase these independent readings.
    if (plain == null || !day) return;
    root.innerHTML =
      '<div class="macro-heading"><h2>Macro Regime Forecasters</h2><span>0% weight</span></div>' +
      '<p class="macro-gap">Real Yield Pressure and Physical Inflation Shock lack a verified report for this close. ' +
      (plain ? "" : "Macro forecast matrix unavailable. ") + '</p><div class="macro-grid">' + contextCard67("metal", plain) + contextCard67("coin", plain) + "</div>";
    attachPanel67($("macro12"), "metal", plain, historical, day);
    attachPanel67($("macro13"), "coin", plain, historical, day);
    root.hidden = false;
    return;
  }
  root.innerHTML =
    '<div class="macro-heading"><h2>Macro Regime Forecasters</h2><span>' +
    esc(briefDate(m.day, false)) +
    " close · Research Preview through 2027 · 0% weight</span>" +
    (plain
      ? ""
      : '<button id="macroMatrix" type="button" aria-haspopup="dialog">Macro forecast matrix <span aria-hidden="true">↗</span></button>') +
    "</div>" +
    '<div class="macro-grid">' +
    macroCard(m, 0, plain) +
    macroCard(m, 1, plain) +
    contextCard67("metal",plain)+contextCard67("coin",plain)+
    "</div>";
  root
    .querySelectorAll(".macro-card:not(.context67)")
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
  attachPanel67($("macro12"),"metal",plain,historical,m.day);
  attachPanel67($("macro13"),"coin",plain,historical,m.day);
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
