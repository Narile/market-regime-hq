// Each drawer loads once. A range selection only slices the validated array.
const timeframes = { "6M": 126, "1Y": 252, "2Y": 504, "3Y": 756, "5Y": 1260 };
const widths = {
  CORE_TREND: 4,
  CORE_CREDIT: 2,
  EP: 2,
  T11: 5,
  T65: 5,
  SCORE: 2,
  SCORE_EP: 2,
  C06: 2,
  CALENDAR: 2,
};
function validateHistory(data, key) {
  fields(data, ["recent"], "Chart fields");
  const rows = data.recent,
    through = closingSession();
  check(
    Array.isArray(rows) && rows.length <= 1260 && Object.hasOwn(widths, key),
    "Chart size",
  );
  for (const [i, row] of rows.entries()) {
    check(Array.isArray(row) && row.length === widths[key], "Chart columns");
    const [day, value, ...rest] = row;
    check(
      indexByDay.has(day) &&
        day <= through &&
        (!i || indexByDay.get(day) === indexByDay.get(rows[i - 1][0]) + 1),
      "Chart sessions",
    );
    const values = row.slice(1);
    if (values.every((v) => v === null)) continue; // explicit missing NYSE observation
    check(
      values.every((v) => Number.isFinite(v) || (key === "T11" && v === null)),
      "Chart values",
    );
    if (key === "CORE_TREND")
      check(rest.every(positive), "Chart SPY and average");
    if (key === "T11")
      check(
        values.every((v) => v === null || positive(v)),
        "Chart volatility",
      );
    if (key === "T65")
      check(
        rest.every(positive) &&
          rest[1] < rest[2] &&
          rest[0] >= rest[1] &&
          rest[0] <= rest[2],
        "Chart yields",
      );
    if (key === "T65" || key === "EP")
      check(value >= 0 && value <= 100, "Chart percentage");
    if (["SCORE", "SCORE_EP", "C06", "CALENDAR"].includes(key))
      check(
        Number.isInteger(value) &&
          value >= 0 &&
          value <= ({ C06: 9, CALENDAR: 15 }[key] ?? 100),
        "Chart points",
      );
  }
}
// Numeric column indices refer to historyPoint in worker/history.js.
// Dashed lines are visual references only, never additional signal inputs.
const historyPanels = {
  CORE_TREND: [["SPY", 2, "$", [["200-day avg", 3]]]],
  CORE_CREDIT: [["Hedged credit", 1, "%", [["Pass above 0%", () => 0]]]],
  EP: [["Pass rate", 1, "%", [["26 of 126", () => (100 * 26) / 126]]]],
  T11: [
    [
      "VIX",
      2,
      "",
      [["756-day avg + 5", (p) => (p[4] == null ? null : p[4] + 5)]],
    ],
    [
      "MOVE",
      1,
      "",
      [
        ["756-day avg", 3],
        ["Avg + 15", (p) => (p[3] == null ? null : p[3] + 15)],
      ],
    ],
  ],
  T65: [
    [
      "10Y yield",
      2,
      "%",
      [
        [
          "80% of 63-day range",
          (p) => (p[3] == null ? null : p[3] + 0.8 * (p[4] - p[3])),
        ],
      ],
    ],
    ["Range position", 1, "%", [["80% level", () => 80]]],
  ],
  C06: [["Sectors above average", 1, "count", [["Washout ≤ 1", () => 1]]]],
  CALENDAR: [["Calendar points", 1, "count", [["Neutral · 10", () => 10]]]],
};
historyPanels.SCORE = historyPanels.SCORE_EP = [
  [
    "Context score",
    1,
    "count",
    [
      ["Amber · 35", () => 35],
      ["Green · 67", () => 67],
    ],
  ],
];
const tickDay = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});
function historyPanel(points, [name, column, unit, references]) {
  const primary = points.map((p) => p[column]);
  if (!primary.some(Number.isFinite))
    return para(name + " · No observations in this window.");
  const lines = [
    primary,
    ...references.map(([, key]) =>
      points.map((p) => (typeof key === "number" ? p[key] : key(p))),
    ),
  ];
  const all = lines.flat().filter(Number.isFinite);
  const low = Math.min(...all),
    high = Math.max(...all);
  const spread = high - low || 1;
  const bottom = low - (high === low ? 0.5 : 0);
  const format = (v) =>
    v == null
      ? "—"
      : (unit === "$" ? "$" : "") +
        precise(v, unit === "count" ? 0 : 2) +
        (unit === "%" ? "%" : unit === "bp" ? " bp" : "");
  const graph = lines
    .map((line, j) => {
      let pen = false,
        path = "";
      for (const [i, n] of line.entries()) {
        if (!Number.isFinite(n)) {
          pen = false;
          continue;
        }
        path +=
          (pen
            ? name === "Recorded equity target" || name === "Equity target"
              ? "H"
              : "L"
            : "M") +
          ((i * 1000) / Math.max(1, line.length - 1)).toFixed(2) +
          ((name === "Recorded equity target" || name === "Equity target") &&
          pen
            ? "V"
            : " ") +
          (190 - (180 * (n - bottom)) / spread).toFixed(2);
        pen = true;
      }
      return (
        '<path class="trace t' +
        j +
        '" vector-effect="non-scaling-stroke" d="' +
        path +
        '"/>'
      );
    })
    .reverse()
    .join("");
  const ticks = [0, 0.5, 1].map(
    (f) => points[Math.round(f * (points.length - 1))][0],
  );
  const axis = (high === low ? [low] : [high, (high + low) / 2, low])
    .map(
      (v, i) =>
        '<span style="top:' +
        (high === low ? 50 : 5 + i * 45) +
        '%">' +
        (unit === "count" && !Number.isInteger(v) ? fmt(v, 1) : format(v)) +
        "</span>",
    )
    .join("");
  const caption =
    name +
    " · " +
    ticks[0] +
    " to " +
    ticks[2] +
    " · latest " +
    format(primary.at(-1));
  return (
    '<figure class="series"><figcaption><strong>' +
    name +
    "</strong><b>" +
    format(primary.at(-1)) +
    "</b></figcaption>" +
    '<div class="legend">' +
    references
      .map(
        ([label], i) =>
          '<span class="ref r' + (i + 1) + '">' + label + "</span>",
      )
      .join("") +
    "</div>" +
    '<div class="series-grid"><svg viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-label="' +
    esc(caption) +
    '">' +
    '<path class="guides" d="M0 10H1000 M0 100H1000 M0 190H1000" vector-effect="non-scaling-stroke"/>' +
    graph +
    (name === "Recorded equity target"
      ? primary
          .map((v, i) =>
            Number.isFinite(v)
              ? '<circle fill="currentColor" r="4.5" cx="' +
                (i * 1000) / Math.max(primary.length - 1, 1) +
                '" cy="' +
                (190 - (180 * (v - bottom)) / spread) +
                '"/>'
              : "",
          )
          .join("")
      : "") +
    "</svg>" +
    '<div class="value-axis">' +
    axis +
    '</div><div class="date-axis">' +
    ticks
      .map(
        (d) =>
          '<time datetime="' +
          d +
          '">' +
          tickDay.format(new Date(d + "T00:00:00Z")) +
          "</time>",
      )
      .join("") +
    "</div></div></figure>"
  );
}
function mountHistory(root, key, rows, interval = highlightInterval) {
  highlightInterval = null;
  root.dataset.chart = key;
  if (!rows.length) {
    root.textContent = "No observations available.";
    return;
  }
  let length = rows.length >= 252 ? 252 : Math.min(126, rows.length);
  const explanation =
    "Needs more trading history. " + rows.length + " sessions available.";
  root.innerHTML =
    '<div class="timeframes" role="group" aria-label="Chart timeframe">' +
    Object.entries(timeframes)
      .map(
        ([label, n]) =>
          '<button type="button" aria-controls="historyGraph" data-window="' +
          n +
          '"' +
          (rows.length < n ? ' disabled title="' + explanation + '"' : "") +
          ">" +
          label +
          "</button>",
      )
      .join("") +
    '</div><div id="historyGraph"></div><div class="history-caption" role="status"></div>';
  const buttons = root.querySelectorAll("[data-window]");
  function draw(n) {
    length = n;
    root.querySelector(".chart-tool")?.remove();
    root.querySelector(".series-data")?.remove();
    const selected = rows.slice(-n);
    const missing = selected.filter((p) => p[1] == null).length;
    for (const btn of buttons)
      btn.setAttribute("aria-pressed", String(+btn.dataset.window === n));
    root.dataset.sessions = String(n);
    root.querySelector("#historyGraph").innerHTML = historyPanels[key]
      .map((panel) => historyPanel(selected, panel))
      .join("");
    attachCursor(root, key, selected, interval);
    interval = null;
    root.querySelector(".history-caption").textContent =
      n +
      " NYSE dates" +
      (missing
        ? " · " + missing + (key === "T11" ? " MOVE gaps" : " gaps")
        : "") +
      " · " +
      (key === "TARGET"
        ? "Replayed month-end model targets, effective at the next close."
        : key === "CALENDAR"
          ? "NYSE calendar."
          : key === "T65" || key.startsWith("SCORE")
            ? "Reconstructed from Yahoo closes where pre-close yields were unavailable."
            : "Yahoo Finance · Historical readings.") +
      (rows.length < 126 ? " " + explanation : "");
  }
  for (const button of buttons)
    button.onclick = () => {
      const n = Number(button.dataset.window);
      if (n !== length && n <= rows.length) draw(n);
    };
  draw(length);
}
