// History is explicitly read only. The recorded series and reconstructed
// market history have different coverage and never stand in for one another.
let comparisonBook = null,
  requestNumber = 0,
  highlightInterval = null,
  selectedVintage = {},
  pinnedDate = {};
const hashShape = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
function checkReference(b) {
  ensure(b && indexByDay.has(b.through) && b.through <= et(now()).day);
  for (const key of Object.keys(widths))
    validateHistory({ recent: b.recent[key] }, key);
  const l = b.ledger;
  if (l) {
    ensure(
      Number.isInteger(l.count) &&
        l.count > 0 &&
        hashShape(l.head) &&
        Array.isArray(l.records) &&
        l.records.length <= l.count &&
        Array.isArray(l.notes),
    );
    let previous = -1;
    for (const x of l.records) {
      ensure(
        Number.isInteger(x.row_id) &&
          x.row_id > previous &&
          x.row_id < l.count &&
          hashShape(x.row_sha256),
      );
      previous = x.row_id;
      ensure(
        modes.includes(x.mode) &&
          indexByDay.has(x.reading_date_et) &&
          indexByDay.has(x.decision_date_et) &&
          x.decision_date_et <= x.reading_date_et &&
          x.reading_date_et <= b.through &&
          shareValid(x.share_in_force_pct),
      );
      ensure(
        x.correction_of_row_id == null ||
          (Number.isInteger(x.correction_of_row_id) &&
            x.correction_of_row_id < x.row_id),
      );
      if (x.entryType !== "GENESIS_HANDOFF") {
        ensure(
          shareValid(x.projected_share_pct) &&
            positive(x.spy_close) &&
            positive(x.sma200) &&
            Number.isFinite(x.credit_spread) &&
            Number.isFinite(x.ep_pct_126d) &&
            x.ep_pct_126d >= 0 &&
            x.ep_pct_126d <= 100,
        );
        ensure(
          Number.isInteger(x.score_secondary) &&
            x.score_secondary >= 0 &&
            x.score_secondary <= 100,
        );
      }
    }
    if (l.records.length) ensure(l.records.at(-1).row_sha256 === l.head);
  }
  return b;
}
async function loadReference(candidate) {
  const seq = ++requestNumber;
  let next = null;
  try {
    const res = await fetch("/api/decision-history", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) next = checkReference(await res.json());
  } catch {}
  if (seq !== requestNumber || bundle !== candidate) return;
  comparisonBook = next;
  if (current) paintCompare(current);
}
function savedRows() {
  return (comparisonBook?.ledger?.records || []).filter(
    (r) => r.mode === mode && r.reading_date_et <= bundle.day,
  );
}
function priorReading() {
  const day = bundle.day,
    prior = savedRows()
      .filter(
        (x) =>
          x.reading_date_et < day &&
          x.crossCheckStatus === "verified" &&
          x.entryType !== "GENESIS_HANDOFF",
      )
      .sort(
        (a, b) =>
          a.reading_date_et.localeCompare(b.reading_date_et) ||
          a.row_id - b.row_id,
      )
      .at(-1);
  if (prior)
    return {
      day: prior.reading_date_et,
      verified: true,
      trend: isEP()
        ? prior.ep_pct_126d
        : (prior.spy_close / prior.sma200 - 1) * 100,
      credit: prior.credit_spread * 100,
      score: prior.score_secondary,
    };
  const recent = comparisonBook?.recent;
  const previous = dates[indexByDay.get(day) - 1];
  const point = (k) => recent?.[k]?.find((x) => x[0] === previous)?.[1];
  const t = point(isEP() ? "EP" : "CORE_TREND"),
    c = point("CORE_CREDIT");
  return Number.isFinite(t) && Number.isFinite(c)
    ? {
        day: previous,
        verified: false,
        trend: t,
        credit: c * 100,
        score: point(isEP() ? "SCORE_EP" : "SCORE"),
      }
    : null;
}
function spark(key) {
  const data = comparisonBook?.recent[key]?.filter((p) => p[0] <= bundle.day);
  if (!data || data.length < 2 || sim || data.at(-1)[0] !== bundle.day)
    return "";
  const n = data.map((p) => p[1]).filter(Number.isFinite);
  if (n.length < 2) return "";
  const low = Math.min(...n),
    high = Math.max(...n),
    span = high - low || 1;
  const y = (x) => (32 - (28 * (x - low)) / span).toFixed(2);
  let path = "",
    pen = false;
  for (const [i, p] of data.entries()) {
    if (!Number.isFinite(p[1])) {
      pen = false;
      continue;
    }
    path +=
      (pen ? "L" : "M") +
      ((104 * i) / (data.length - 1)).toFixed(2) +
      " " +
      y(p[1]);
    pen = true;
  }
  return (
    '<svg viewBox="0 0 108 36" role="img" aria-label="' +
    data.length +
    " sessions · " +
    data[0][0] +
    " to " +
    data.at(-1)[0] +
    '"><path d="' +
    path +
    '" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.7"/>' +
    (pen
      ? '<circle cx="104" cy="' +
        y(data.at(-1)[1]) +
        '" r="2.7" fill="currentColor"/>'
      : "") +
    "</svg>"
  );
}
function paintCompare(v) {
  const prev = priorReading(),
    r = v.result,
    s = v.inputs,
    root = $("diff");
  $("trendTrace").innerHTML = spark(isEP() ? "EP" : "CORE_TREND");
  $("creditTrace").innerHTML = spark("CORE_CREDIT");
  const rows = savedRows().filter((x) => x.reading_date_et === bundle.day);
  const correction = rows.some((x) => x.correction_of_row_id != null);
  const last = rows.at(-1);
  const client = clientView();
  const evidence =
    !client && last
      ? '<button id="traceSeal">Record #' +
        last.row_id +
        (correction ? " · revisions" : " · sealed") +
        arrowIcon +
        "</button>"
      : "";
  const bottom =
    '<div class="why-row"><button id="why">' +
    (v.withheld
      ? "Why on hold?"
      : v.decision.pending
        ? "Why pending?"
        : "Why unchanged?") +
    "</button>" +
    evidence +
    "</div>";
  if (sim || v.withheld || v.health.stale || !prev) {
    root.innerHTML =
      '<p class="note">' +
      (sim
        ? "Simulation · Scenario inputs do not change the ledger."
        : v.withheld || v.health.stale
          ? "Prior target retained. Driver changes are unavailable until verification."
          : "No comparable verified close is available.") +
      "</p>" +
      bottom;
    return;
  }
  const priorCalendar = comparisonBook.recent.CALENDAR.find(
    (x) => x[0] === prev.day,
  )?.[1];
  const score = prev.score;
  const calendarChanged =
    Number.isFinite(priorCalendar) && priorCalendar !== r.calPts;
  const calendarSummary = calendarChanged
    ? "Calendar " + priorCalendar + " → " + r.calPts + " pts"
    : "";
  const scoreSummary =
    Number.isFinite(score) && score !== r.score
      ? "Score " + score + " → " + r.score
      : "";
  const direction = (change) =>
    change > 0 ? "Improved" : change < 0 ? "Weakened" : "Unchanged";
  const contextSummary = client
    ? [
        calendarChanged ? "Seasonal outlook changed" : "",
        scoreSummary
          ? r.score > score
            ? "Context score rose"
            : "Context score fell"
          : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : [calendarSummary, scoreSummary].filter(Boolean).join(" · ");

  const delta = (title, key, change, unit) =>
    '<button class="difference" data-driver="' +
    key +
    '"><span>' +
    title +
    "</span><b>" +
    (client ? direction(change) : precise(change, 2, true) + " " + unit) +
    "</b>" +
    arrowIcon +
    "</button>";
  const change = isEP() ? s.epPct - prev.trend : r.trend_diff - prev.trend;
  root.innerHTML =
    '<div class="compare-note">' +
    shortDate(prev.day) +
    " → " +
    shortDate(bundle.day) +
    " · " +
    (prev.verified
      ? last?.crossCheckStatus === "verified" &&
        eod?.state === "verified" &&
        bundle.locked
        ? "Verified closes"
        : "Prior sealed"
      : "Chart history¹") +
    "</div>" +
    delta("Equity Trend", "trend", change, "pp") +
    delta("Credit Spread", "credit", r.credit_bps - prev.credit, "bp") +
    '<p class="note">' +
    (prev.verified
      ? "Market moves · Same policy."
      : "¹ Reconstructed prior close.") +
    (contextSummary ? "<br>Context only · " + contextSummary : "") +
    "</p>" +
    bottom;
}
function showHistory() {
  const rows = savedRows(),
    chosen = selectedVintage[mode],
    prev = priorReading();
  const id = dialog(
    "Decision history",
    '<div class="history-notice">Historical view · ' +
      esc(policyName(mode)) +
      " · " +
      modeText() +
      "</div>" +
      '<button id="toLatest" class="action">Return to latest view</button><section id="vintage"></section><h3>Market moves</h3><div id="synchronized">Retrieving aligned sessions…</div>',
  );
  const area = $("vintage");
  $("toLatest").onclick = () => {
    delete selectedVintage[mode];
    closeSheet();
  };
  if (!rows.length)
    area.innerHTML = para(
      "No verified ledger history available. Chart data is separate.",
    );
  else {
    area.innerHTML =
      '<label for="recordList">Sealed records · ' +
      comparisonBook.ledger.count +
      ' verified</label><select id="recordList">' +
      rows
        .slice()
        .reverse()
        .map(
          (x) =>
            '<option value="' +
            x.row_id +
            '">' +
            x.reading_date_et +
            " · #" +
            x.row_id +
            " · " +
            (x.entryType === "GENESIS_HANDOFF"
              ? "Handoff"
              : x.correction_of_row_id != null
                ? "Revision of #" + x.correction_of_row_id
                : "Original") +
            "</option>",
        )
        .join("") +
      '</select><div id="vintageDetail"></div>';
    const select = $("recordList");
    if (rows.some((x) => x.row_id === chosen)) select.value = String(chosen);
    select.onchange = () => {
      const x = rows.find((r) => r.row_id === Number(select.value));
      selectedVintage[mode] = x.row_id;
      const before = rows.find((r) => r.row_id === x.correction_of_row_id);
      const notes = comparisonBook.ledger.notes.filter(
        (n) => n.original_sha256 === x.row_sha256,
      );
      $("vintageDetail").innerHTML =
        "<strong>Historical · " +
        x.reading_date_et +
        "</strong>" +
        row(
          "Target on record",
          x.share_in_force_pct +
            "% equities · " +
            (100 - x.share_in_force_pct) +
            "% T-Bills",
        ) +
        row("Decision", x.decision_date_et) +
        (x.entryType === "GENESIS_HANDOFF"
          ? para(
              "Manual starting allocation. No market prints were sealed for this handoff.",
            )
          : row("Projection", x.projected_share_pct + "% equities") +
            row(
              "SPY / 200-day average",
              "$" + fmt(x.spy_close) + " / $" + fmt(x.sma200),
            ) +
            row("Spread", precise(x.credit_spread * 100, 4, true) + " bp") +
            row(
              "Calendar",
              x.t18_active
                ? "September"
                : x.t62_h1_active
                  ? "Year 3 window"
                  : "Neutral",
            ) +
            row(
              "Volatility divergence",
              readerText(x.t11_state ?? "Unavailable"),
            ) +
            row("Context Score (0–100)", x.score_secondary + " points") +
            row("ETF comparison", x.crossCheckStatus || "Unavailable")) +
        (before
          ? para(
              "Revision of #" +
                before.row_id +
                " · " +
                (before.t11_state !== x.t11_state
                  ? "Volatility divergence changed from " +
                    readerText(before.t11_state) +
                    " to " +
                    readerText(x.t11_state) +
                    ". "
                  : "") +
                (before.share_in_force_pct === x.share_in_force_pct
                  ? "Recorded target unchanged."
                  : "Recorded target changed."),
            )
          : "") +
        notes
          .map((n) => para("Display correction · " + readerText(n.reason)))
          .join("") +
        row("Sealed", x.write_timestamp_utc || "Time unavailable") +
        "<details><summary>SHA-256 · Entry #" +
        x.row_id +
        "</summary><code>" +
        x.row_sha256 +
        "</code></details>";
    };
    select.onchange();
  }
  const trendKey = isEP() ? "EP" : "CORE_TREND";
  const keys = [
    ...new Set([
      "CORE_TREND",
      trendKey,
      "CORE_CREDIT",
      isEP() ? "SCORE_EP" : "SCORE",
      "CALENDAR",
    ]),
  ];
  Promise.all(
    keys.map(async (k) => [
      k,
      (await api("chart/" + k + "?sessions=1260")).recent,
    ]),
  )
    .then((series) => {
      if (id !== dialogId || !$("synchronized")) return;
      const maps = Object.fromEntries(
        series.map(([k, data]) => [
          k,
          new Map(data.map((row) => [row[0], row])),
        ]),
      );
      const targetByDay = new Map(
        rows.map((x) => [
          x.entryType === "GENESIS_HANDOFF"
            ? x.effective_date || dates[indexByDay.get(x.decision_date_et) + 1]
            : x.reading_date_et,
          x,
        ]),
      );
      const sets = series[0][1].map(([day, , price]) => {
        const trade = targetByDay.get(day);
        const c = maps.CORE_CREDIT.get(day)?.[1];
        return [
          day,
          price,
          maps[trendKey].get(day)?.[1] ?? null,
          c == null ? null : c * 100,
          trade?.share_in_force_pct ?? null,
          maps[keys.at(-2)].get(day)?.[1] ?? null,
          maps.CALENDAR.get(day)?.[1] ?? null,
        ];
      });
      historyPanels.SYNC = [
        ["SPY close", 1, "$", []],
        [
          isEP() ? "Qualifying sessions" : "Trend distance",
          2,
          "%",
          [
            [
              isEP() ? "26 of 126" : "Zero",
              () => (isEP() ? (100 * 26) / 126 : 0),
            ],
          ],
        ],
        ["Credit spread (bp)", 3, "bp", [["Zero", () => 0]]],
        ["Recorded equity target", 4, "%", []],
        ["Context Score (0–100)", 5, "count", []],
        ["Calendar points", 6, "count", []],
      ];
      mountHistory($("synchronized"), "SYNC", sets, prev?.day);
    })
    .catch(() => {
      if (id === dialogId && $("synchronized"))
        $("synchronized").textContent =
          "Chart history unavailable. Retry from History.";
    });
}
const bases = {
  CORE_TREND: "SPY price ex-dividends · 200-session average",
  EP: "SPY price ex-dividends · 126-session pass rate",
  CORE_CREDIT: "HYG − 0.42 × LQD · 63-session total returns",
  T11: "VIX and MOVE · 756 published observations",
  T65: "10-year yield · 63-session range",
  C06: "Sector ETF prices · 50-day averages",
  CALENDAR: "Calendar points · ET",
  SYNC: "SPY ex-dividends · HYG/LQD total returns · Only sealed target dates are plotted. Gaps are unrecorded.",
};
function attachCursor(root, key, points, compareDay) {
  const panels = historyPanels[key],
    first = points[0][0],
    last = points.at(-1)[0],
    lastIndex = points.length - 1;
  const pinned = pinnedDate[key];
  let at = points.findIndex((p) => p[0] === pinned?.[0]),
    from = points.findIndex((p) => p[0] === (compareDay || pinned?.[1]));
  if (at < 0 || compareDay) at = lastIndex;
  if (from < 0) from = Math.max(0, at - 1);
  const ui = document.createElement("div");
  ui.className = "chart-tool";
  ui.innerHTML =
    '<div class="basis">' +
    esc(bases[key] || "Context points · 0% allocation weight") +
    '</div><div class="coord"><button type="button" class="prev" aria-label="Prior trading session">‹</button><input type="range" min="0" max="' +
    lastIndex +
    '" aria-label="Selected historical close"><button type="button" class="next" aria-label="Next trading session">›</button></div><label class="date-pair">Compare with <select aria-label="Comparison date">' +
    points.map((p) => "<option>" + p[0] + "</option>").join("") +
    '</select></label><div class="cursor-output" aria-live="polite"></div>';
  root.querySelector("#historyGraph").before(ui);
  const formatValue = (v, u) =>
    !Number.isFinite(v)
      ? "—"
      : (u === "$" ? "$" : "") +
        precise(v, u === "count" ? 0 : 4) +
        (u === "%" ? "%" : u === "bp" ? " bp" : "");
  const measurements = panels.flatMap(([label, col, unit, refs]) => [
    [label, col, unit],
    ...refs.map(([name, i]) => [name, i, unit]),
  ]);
  const reading = (p, col, u) =>
    formatValue(typeof col === "number" ? p[col] : col(p), u);
  const slider = ui.querySelector("input"),
    select = ui.querySelector("select");
  const box = ui.querySelector(".cursor-output"),
    tracks = root.querySelectorAll(".series-grid svg");
  function update() {
    slider.value = at;
    select.selectedIndex = from;
    slider.setAttribute("aria-valuetext", points[at][0]);
    ui.querySelector(".prev").disabled = at <= 0;
    ui.querySelector(".next").disabled = at >= lastIndex;
    pinnedDate[key] = [points[at][0], points[from][0]];
    box.innerHTML =
      "<table><thead><tr><th>Historical</th><th>" +
      points[from][0] +
      "</th><th>" +
      points[at][0] +
      "</th></tr></thead><tbody>" +
      measurements
        .map(
          ([name, col, u]) =>
            '<tr><th scope="row">' +
            esc(name) +
            "</th><td>" +
            reading(points[from], col, u) +
            "</td><td>" +
            reading(points[at], col, u) +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table>";
    for (const svg of tracks) {
      const px = (i) => (1000 * i) / Math.max(lastIndex, 1),
        x = px(at),
        y = px(from);
      svg.querySelector(".cursor")?.remove();
      svg.insertAdjacentHTML(
        "beforeend",
        '<g class="cursor"><rect x="' +
          Math.min(x, y) +
          '" y="0" height="200" width="' +
          Math.abs(x - y) +
          '" fill="currentColor" opacity=".10"/><path stroke="currentColor" stroke-dasharray="5 4" stroke-width="1.5" d="M' +
          y +
          ' 0V200"/><path stroke="currentColor" stroke-width="2" d="M' +
          x +
          ' 0V200"/></g>',
      );
    }
  }
  slider.oninput = () => {
    at = +slider.value;
    update();
  };
  select.onchange = () => {
    from = select.selectedIndex;
    update();
  };
  ui.querySelector(".prev").onclick = () => {
    at = Math.max(0, at - 1);
    update();
  };
  ui.querySelector(".next").onclick = () => {
    at = Math.min(lastIndex, at + 1);
    update();
  };
  const pointAt = (svg, e) =>
    Math.max(
      0,
      Math.min(
        lastIndex,
        Math.round(
          ((e.clientX - svg.getBoundingClientRect().left) /
            svg.getBoundingClientRect().width) *
            lastIndex,
        ),
      ),
    );
  const events = [];
  if (key === "SYNC") {
    const eventDates = new Set();
    for (const x of savedRows()) {
      const d = x.decision_date_et,
        eff = dates[indexByDay.get(d) + 1];
      if (!eventDates.has(d)) {
        events.push([d, "Decision"], [eff, "Effective (assumed)"]);
        eventDates.add(d);
      }
      if (x.reading_date_et !== d && !eventDates.has(x.reading_date_et)) {
        events.push([x.reading_date_et, "Signal close"]);
        eventDates.add(x.reading_date_et);
      }
    }
    const marks = events.filter(([day]) => day >= first && day <= last);
    ui.insertAdjacentHTML(
      "beforeend",
      '<div class="event-labels">' +
        marks
          .slice(-6)
          .map(([day, name]) => esc(name) + " · " + shortDate(day))
          .join("   /   ") +
        "</div>",
    );
    for (const svg of tracks)
      for (const [day, name] of marks) {
        const ix = points.findIndex((p) => p[0] === day);
        if (ix >= 0)
          svg.insertAdjacentHTML(
            "beforeend",
            '<path fill="none" stroke="currentColor" opacity=".6" stroke-width="1.5" stroke-dasharray="' +
              (name === "Decision"
                ? "8 5"
                : name === "Signal close"
                  ? "2 7"
                  : "none") +
              '" d="M' +
              (ix * 1000) / Math.max(lastIndex, 1) +
              ' 0V200"/>',
          );
      }
  }
  for (const svg of tracks) {
    svg.onpointermove = (e) => {
      if (e.pointerType === "mouse") {
        const i = pointAt(svg, e);
        if (i !== at) {
          at = i;
          update();
        }
      }
    };
    svg.onclick = (e) => {
      at = pointAt(svg, e);
      update();
    };
  }
  const table = document.createElement("details");
  table.className = "series-data";
  table.innerHTML =
    "<summary>View all " + points.length + " sessions as a table</summary>";
  table.ontoggle = () => {
    if (!table.open || table.children.length > 1) return;
    table.insertAdjacentHTML(
      "beforeend",
      '<div tabindex="0" role="region" aria-label="Historical values"><table><thead><tr><th>Date</th>' +
        measurements.map(([label]) => "<th>" + esc(label) + "</th>").join("") +
        "</tr></thead><tbody>" +
        points
          .slice()
          .reverse()
          .map(
            (p) =>
              '<tr><th scope="row">' +
              p[0] +
              "</th>" +
              measurements
                .map(([, col, u]) => "<td>" + reading(p, col, u) + "</td>")
                .join("") +
              "</tr>",
          )
          .join("") +
        "</tbody></table></div>",
    );
  };
  root.append(table);
  update();
}
