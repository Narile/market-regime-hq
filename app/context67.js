// Keep the sign of observations within a fraction of the display unit.
const contextPct = (n, d = 2) =>
  Number.isFinite(n) && n !== 0 && Number(n.toFixed(d)) === 0
    ? displayGap(n, d) + "%" : pct(n, d);
let contextReadings = {};
const etfSample = "17.5y history (2009–2026)";
const readingNames67 = {
  small: ["Small-Cap Breadth", "Small-Cap Breadth"],
  metal: ["Dollar & Gold Weather", "Dollar & Gold Weather"],
  coin: ["Bitcoin Liquidity", "Global Liquidity Pulse"],
};
const phases67 = {
  BROAD_ON: ["Broad Participation", "green"],
  NARROW_STRESS: ["Narrow Leadership", "amber"],
  LIQ_EXPANSION: ["Liquidity Supportive", "green"],
  LIQ_CONTRACTION: ["Liquidity Tightening", "red"],
  Q1: ["Weak Dollar · Gold Bid", "teal", "REFLATION_DEBASE"],
  Q2: ["Calm Growth", "green", "GOLDILOCKS"],
  Q3: ["Global Stress", "red", "GLOBAL_STRESS"],
  Q4: ["Tightening Squeeze", "inactive", "TIGHTENING"],
};
function phase67(code, plain) {
  const phase = phases67[code];
  // New Home names a state in words. Its code stays in the record.
  if (!plain && typeof homeChosen === "function" && homeChosen()) plain = true;
  return !phase
    ? "Unavailable"
    : plain
      ? phase[0]
      : phase[2]
        ? code + " · " + phase[2]
        : code;
}
function panelStatus67(r, plain) {
  if (!r) return badge("Unavailable", "inactive");
  if (r.eligible===false && !r.halted) return badge("Earlier close", "amber");
  if (r.halted) return badge("STALE — HALTED", "amber");
  const code = r.live_quad ?? r.live_state;
  return badge(phase67(code, plain), phases67[code][1]);
}
function stamp67(r) {
  if (!r) return "Waiting for a complete close.";
  return (
    (r.halted||r.eligible===false ? "Last reading · " : "") +
    briefDate(r.as_of_live, false) +
    (r.halted
      ? " · " +
        (r.lag_sessions != null
          ? r.lag_sessions + " sessions late"
          : r.lag_calendar_days + " calendar days late")
      : "")
  );
}
const price67 = (n) =>
  "$" +
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
function quadCells67(r, plain) {
  return (
    '<span class="weather-grid">' +
    ["Q1", "Q3", "Q2", "Q4"]
      .map(
        (q) =>
          '<span class="weather-cell"' +
          (q === r.live_quad
            ? ' aria-current="true" data-tone="' + phases67[q][1] + '"'
            : "") +
          "><b>" +
          q +
          "</b> " +
          esc(phases67[q][0]) +
          "</span>",
      )
      .join("") +
    "</span>"
  );
}
function researchDetail67(key, r, plain) {
  const explanation = {
    small:
      "Compares smaller U.S. companies with the S&P 500 over three months. When smaller companies lagged, the historical rate was 4.5% vs. 2.1% otherwise. The same small-cap reading in the market outlook counts only once.",
    metal:
      "Compares the dollar and gold with their six-month averages. When both were above average, the historical rate was 6.6% vs. 2.1% otherwise. This measure and Physical Inflation Shock share the same gold price (GLD), so they are not independent evidence.",
    coin: "Bitcoin can be sensitive to changes in global liquidity. Below its 200-day average, the historical rate was 8.3% vs. 2.1% otherwise.",
  }[key];
  const m = r?.metrics;
  let detail = "",
    rule = "",
    stats = "";
  if (key === "small") {
    if (r)
      detail =
        row(
          "Small caps vs. large companies · 63 sessions",
          contextPct(m.iwm_spy_63d_pct),
        ) +
        row(
          "Month-end" + (r.as_of_month_end ? " · " + r.as_of_month_end : ""),
          phase67(r.month_end_state, plain),
        );
    rule =
      "Change in the IWM/SPY ratio over 63 NYSE sessions using dividend- and split-adjusted closes. Zero or higher indicates broad participation. Month-end is the reference frequency.";
    stats =
      row("63-session ending drop >=10%", "4.5% vs. 2.1% · 2.1×") +
      row("Reference Sharpe", "1.072") +
      row("Bootstrap p vs. 60/40", "0.049");
  } else if (key === "metal") {
    if (r)
      detail =
        dollarWarning(r.verification, plain, true) + quadCells67(r, plain) +
        row("Dollar vs. 126-day average", contextPct(m.uup_dist_ma126_pct, 3)) +
        row("Gold vs. 126-day average", contextPct(m.gld_dist_ma126_pct, 3)) +
        row(
          "Month-end" + (r.as_of_month_end ? " · " + r.as_of_month_end : ""),
          phase67(r.month_end_quad, plain),
        );
    rule =
      "UUP and GLD each use the adjusted close divided by its own 126-session moving average, minus one. Only a strictly positive distance counts as above. Q3 requires both. The dollar observation is shared with Growth vs. Dollar.";
    if (r?.verification)
      rule +=
        " Dollar source · " +
        (r.verification.dollar === "Tiingo" ? "Tiingo" : "Yahoo Finance") +
        (r.verification.checked ? " · cross-checked." : ".");
    stats =
      row(
        "63-session ending drop >=10% · Q3 vs. others",
        "6.6% vs. 2.1% · 3.2×",
      ) +
      row("Reference Sharpe", "0.998") +
      row("Max drawdown", "−13.0%") +
      row("2022", "−5.3%");
  } else {
    if (r)
      detail =
        row("Bitcoin close", price67(m.btc_close)) +
        row("200-session average", price67(m.btc_ma200)) +
        row("Distance", contextPct(m.btc_dist_ma200_pct)) +
        row("Bitcoin bar · UTC", r.bar_date_utc) +
        row("Available from · UTC", r.available_at_utc.slice(0, 10)) +
        row("Session bar age", r.lag_calendar_days + " calendar days") +
        row("Latest complete feed day · UTC", r.as_of_btc_utc) +
        row(
          "Weekly reference" +
            (r.as_of_week_end ? " · " + r.as_of_week_end : ""),
          r.as_of_week_end && r.as_of_week_end === r.as_of_live
            ? "No newer reading" : phase67(r.week_end_state, plain),
        );
    rule =
      "BTC-USD close divided by its 200-session NYSE average, minus one. A negative distance flags tightening. Yahoo dates bars at midnight UTC. The Eastern date of that timestamp labels the session. The daily close is eligible only after the bar ends. Weekend prices do not add extra sessions. The feed halts after three calendar days without a complete print.";
    stats =
      row("63-session ending drop >=10%", "8.3% vs. 2.1% · 4.0×") +
      row("63-session forward spread", "+2.76%") +
      row("2022", "−3.3%");
  }
  return (
    '<div class="intel-evidence macro-detail"><section><h3>' +
    esc(phase67(r?.live_quad ?? r?.live_state, plain)) +
    "</h3>" +
    (r?.halted
      ? '<p class="delayed67">STALE — HALTED · ' +
        esc(stamp67(r)) +
        " · Excluded from diagnostics</p>"
      : "") +
    "<p>" +
    "<strong>63-session ending drop &gt;=10%</strong> · The S&amp;P 500 closed at least 10% below its starting close on session 63. Earlier declines, including intraday lows, do not count on their own.</p><p>" +
    esc(explanation) +
    "</p>" +
    detail +
    "</section>" +
    (plain
      ? ""
      : "<section><h3>Calculation</h3><p>" +
        esc(rule) +
        "</p></section><section><h3>Historical evidence · " +
        (key === "coin" ? liquiditySample : "17.5y · 2009–2026") +
        "</h3>" +
        stats +
        "</section>") +
    "<p>Historical frequencies describe the study sample. This reading has 0% allocation weight.</p></div>"
  );
}
function attachPanel67(button, key, plain, historical, fallback) {
  const r = contextReadings[key];
  button.classList.toggle("held67", !!r?.halted||r?.eligible===false);
  button.onclick = () =>
    openResearchSheet(
      readingNames67[key][+plain],
      researchDetail67(key, r, plain),
      historical ? fallback : (r?.as_of_live ?? fallback),
      historical,
    );
}
function renderSmall67(plain, historical, day) {
  const tile = $("smallcap"),
    r = contextReadings.small;
  if (!tile) return;
  tile.hidden =
    historical && !r && document.body.classList.contains("context-only");
  const label = readingNames67.small[+plain];
  const line = r
    ? stamp67(r) +
      " · " +
      "IWM/SPY" +
      " 63d " +
      contextPct(r.metrics.iwm_spy_63d_pct) +
      " · " +
      (r.halted ? phase67(r.live_state, plain) + " · " : "") +
      "Month-end " +
      (r.as_of_month_end ? briefDate(r.as_of_month_end, false) + " · " : "") +
      phase67(r.month_end_state, plain)
    : stamp67(null);
  tile.innerHTML =
    glyph("M3 21h18M6 17v-4m6 4V8m6 9V3", 21) +
    signalCard(label, panelStatus67(r, plain), line);
  tile.querySelector(".signal-data").insertAdjacentHTML("beforeend", '<span class="sample67">' + etfSample + '</span>');
  attachPanel67(tile, "small", plain, historical, day);
}
function contextCard67(key, plain) {
  const r = contextReadings[key],
    m = r?.metrics,
    metal = key === "metal";
  let html =
    '<button type="button" aria-haspopup="dialog" id="macro' +
    (metal ? 12 : 13) +
    '" class="macro-card context67"><span class="macro-top"><strong>' +
    esc(readingNames67[key][+plain]) +
    "</strong>" +
    panelStatus67(r, plain) +
    "</span>";
  if (r) {
    if (r.halted)
      html +=
        '<span class="held-state">' +
        esc(phase67(r.live_quad ?? r.live_state, plain)) +
        "</span>";
    if (metal) {
      html +=
        '<span class="macro-values"><span>126d</span><span class="macro-leg">' +
        (plain ? "Dollar" : "UUP") +
        " <strong>" +
        contextPct(m.uup_dist_ma126_pct, 3) +
        '</strong></span><span class="macro-leg">' +
        (plain ? "Gold" : "GLD") +
        " <strong>" +
        contextPct(m.gld_dist_ma126_pct, 3) +
        "</strong></span></span>" +
        quadCells67(r, plain) + dollarWarning(r.verification, plain);
    } else {
      html +=
        '<span class="pulse-distance">' +
        contextPct(m.btc_dist_ma200_pct) +
        ' <small>vs. 200-session average</small></span><span class="pulse-pair"><span>Bitcoin<strong>' +
        price67(m.btc_close) +
        "</strong></span><span>200-day average<strong>" +
        price67(m.btc_ma200) +
        "</strong></span></span>";
    }
  }
  html +=
    '<span class="macro-summary">' +
    esc(
      stamp67(r) +
        (r
          ? metal
            ? " · Month-end " + (r.month_end_quad ?? "unavailable")
            : " session · Latest Bitcoin close " +
              briefDate(r.as_of_btc_utc, false) +
              " UTC"
          : ""),
    ) +
    "</span>";
  if (!metal && r) {
    html += '<span class="macro-summary btc-timing">Bar · <time datetime="' +
      esc(r.bar_date_utc) + '">' + esc(r.bar_date_utc) + ' UTC</time><br>Usable · <time datetime="' +
      esc(r.available_at_utc) + '">' +
      esc(r.available_at_utc.replace("T", " ").replace("Z"," UTC")) + '</time></span>';
  }
  html += '<span class="sample67">' + (metal ? etfSample : liquiditySample) + "</span>";
  return html + "</button>";
}
function matrix67() {
  const { small, metal, coin } = contextReadings;
  const vote = (r, flag) =>
    !r || r.halted || r.eligible===false ? "Excluded" : flag ? "Active" : "Clear";
  return (
    "<h3>Read-only diagnostics · 0% weight</h3>" +
    row("Small-Cap Breadth (IWM/SPY < 0)", vote(small, !small?.metrics.broad_on)) +
    row("Dollar x Gold (Q3 Stress)", vote(metal, metal?.stress_active)) +
    row("Global Liquidity (BTC < 200d)", vote(coin, !coin?.metrics.liq_on))
  );
}
