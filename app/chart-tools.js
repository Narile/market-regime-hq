function precise(n, places = 2, sign = false) {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const prefix = n < 0 ? "−" : sign && n > 0 ? "+" : "";
  if (places === 0) return prefix + abs.toFixed(0);
  const digits =
    abs === 0
      ? places
      : Math.min(11, Math.max(places, 1 - Math.floor(Math.log10(abs))));
  return (
    prefix +
    (abs > 0 && abs < 1e-11 ? abs.toExponential(3) : abs.toFixed(digits))
  );
}
function sparkPath(data) {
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
        precise(v, u === "count" ? 0 : u === "bps" ? 2 : 4) +
        (u === "%" ? "%" : u === "bps" ? " bps" : "");
  const measurements = panels.flatMap(([label, col, unit, refs]) => [
    [label, col, unit],
    ...refs.map(([name, i]) => [name, i, unit]),
  ]);
  const reading = (p, col, u) => formatValue(chartValue(p, col), u);
  function difference(col, unit) {
    const start = chartValue(points[from], col);
    const end = chartValue(points[at], col);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return "—";
    const delta = end - start;
    const value = precise(delta, unit === "count" ? 0 : 2, true);
    if (unit === "$") return value.replace(/^[+−]?/, (sign) => sign + "$");
    return value + (unit === "%" ? " pp" : unit === "bps" ? " bps" : " pts");
  }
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
      '</th><th scope="col" title="Selected close minus comparison close">Δ</th></tr></thead><tbody>' +
      measurements
        .map(
          ([name, col, u]) =>
            '<tr><th scope="row">' +
            esc(name) +
            "</th><td>" +
            reading(points[from], col, u) +
            "</td><td>" +
            reading(points[at], col, u) +
            "</td><td>" +
            difference(col, u) +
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
