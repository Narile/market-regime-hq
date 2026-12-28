(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  let generation = 0,
    request;
  function leave() {
    generation++;
    request?.abort();
    $("lab").hidden = true;
    document.querySelectorAll("[data-quant-only]").forEach(node=>node.remove());
    root.dataset.viewMode = "client";
    rememberHqView("client");
    location.replace("/?mode=client&theme="+root.dataset.theme);
  }
  function restricted() {
    if (root.dataset.viewMode === "client") return true;
    try {
      if (document.cookie.split(/;\s*/).includes("hq_view_mode=client"))
        return true;
      return (
        localStorage.getItem("hq_view_mode") === "client" &&
        !document.cookie.split(/;\s*/).includes("hq_view_mode=quant")
      );
    } catch {
      return false;
    }
  }
  if (restricted()) return leave();
  window.addEventListener("storage", (e) => {
    if (e.key === "hq_view_mode" && e.newValue === "client") leave();
  });
  window.addEventListener("pagehide", () => {
    $("lab").hidden = true;
  });
  window.addEventListener("pageshow", () => {
    if (restricted()) leave();
    else $("lab").hidden = false;
  });
  $("viewClient").onclick = () => {
    try {
      localStorage.setItem("hq_view_mode", "client");
    } catch {}
    leave();
  };
  $("viewQuant").setAttribute("aria-pressed", "true");
  $("lab").hidden = false;
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const shortDate = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const date = (day) => shortDate.format(new Date(day));
  const percent = (fraction, places = 2, signed = false) => {
    const raw = fraction * 100;
    const value = Math.abs(raw) < 0.5 * 10 ** -places ? 0 : raw;
    return (signed && value > 0 ? "+" : "") + value.toFixed(places) + "%";
  };
  const names = {
    base: "Month-End",
    spy: "S&P 500 B&H",
    shadow: "Low-Turnover",
  };
  const expectedEngine = document
    .querySelector('meta[name="engine-version"]')
    ?.content.trim()
    .replace(/^v/, "");
  const presets = [
    ["2007–09 GFC", "2007-10-09", "2009-03-09"],
    ["2020 COVID", "2020-02-19", "2020-03-23"],
    ["2020 Full Year", "2020-01-02", "2020-12-31"],
    ["2022 Rate Shock", "2022-01-03", "2022-10-12"],
    ["Last 10 Years", 10],
    ["Last 15 Years", 15],
    ["Full Live ETF Era", "2007-08-01"],
  ];
  const fullStudy = presets.length - 1;
  let latest,
    replay,
    scale = "linear",
    guides = [],
    inspectPointer,
    point = null;
  const seriesKeys = Object.keys(names);
  const keys = () => seriesKeys.filter((key) => $(key + "On").checked);
  // Presentation attributes keep standalone SVGs readable in PDF renderers
  // that ignore document styles. The active theme's CSS takes precedence.
  const printShading = { 1: "#11734d", 0.5: "#975410", 0: "#942c33" };
  const printInk = { base: "#08667a", spy: "#554c96", shadow: "#975410" };
  const modelLabels = { base: "Month-End", shadow: "Low-Turnover" };
  const activeShadeKey = (selected) =>
    selected.includes("base")
      ? "base"
      : selected.includes("shadow")
        ? "shadow"
        : null;
  const range = (i) => {
    let [, start, end] = presets[i];
    if (typeof start === "number") {
      const d = new Date(latest);
      d.setUTCFullYear(d.getUTCFullYear() - start);
      start = d.toISOString().slice(0, 10);
    }
    return [start, end || latest];
  };
  const markPeriod = (i) =>
    [...$("periods").children].forEach((b, j) => {
      b.setAttribute("aria-pressed", String(i === j));
      b.disabled = !latest && j >= 4;
    });
  presets.forEach(([title], i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.onclick = () => {
      const [from, to] = range(i);
      $("fromDay").value = from;
      $("toDay").value = to;
      load(from, to, i);
    };
    $("periods").append(b);
  });
  /*PROTECTION_JS*/
  $("studyAll").onclick = () => load(...range(fullStudy), fullStudy, true);
  async function load(from, to, preset, focusReport = false) {
    const token = ++generation;
    request?.abort();
    request = new AbortController();
    markPeriod(preset);
    $("windowError").hidden = true;
    $("results").hidden = true;
    $("windowLabel").textContent = "Replaying market sessions…";
    const query = new URLSearchParams({
      start: from,
      include_shadow: "true",
      analysis: "disagreements",
    });
    // On first load the API resolves the latest close in the same response.
    if (to != null) query.set("end", to);
    let reason = "Network error. Check your connection and retry.";
    try {
      const response = await fetch("/api/stress-test?" + query, {
        cache: "no-store",
        signal: request.signal,
      });
      if (token !== generation) return;
      if (response.status === 403 || restricted()) return leave();
      reason = "The replay data is incomplete or invalid.";
      if (!response.ok) {
        if (response.status === 422) {
          const issue = await response.json();
          if (token !== generation) return;
          $("windowError").textContent = issue.error;
          $("windowError").hidden = false;
          $("windowLabel").textContent = "No results for this window.";
          return;
        }
        reason = "The replay service returned HTTP " + response.status + ". Try again.";
        throw Error();
      }
      const data = await response.json();
      if (token !== generation) return;
      const m = data.meta;
      if (!expectedEngine || m?.engine_version !== expectedEngine) {
        reason = "Engine version mismatch. Reload the dashboard to get matching data.";
        throw Error();
      }
      const requestedEnd = to ?? m.latest_date;
      if (
        !m.hypothetical ||
        seriesKeys.some(
          (key) =>
            !data.metrics[key] ||
            data.series[key + "_equity"]?.length !== m.trading_days ||
            data.series[key + "_drawdown"]?.length !== m.trading_days ||
            (key !== "spy" &&
              data.series[key + "_weight"]?.length !== m.trading_days),
        ) ||
        m.trading_days !== data.series.dates.length ||
        m.requested_start !== from ||
        !m.latest_date ||
        m.requested_end !== requestedEnd ||
        (to == null && m.effective_end !== requestedEnd) ||
        data.series.dates.at(-1) !== m.effective_end ||
        m.trading_days < 21
      )
        throw Error();
      replay = data;
      showDisagreements(data.disagreement);
      latest = m.latest_date;
      markPeriod(preset);
      $("fromDay").max = $("toDay").max = latest;
      $("fromDay").value = m.effective_start;
      $("toDay").value = m.effective_end;
      const windowText =
        date(m.effective_start) + " – " + date(m.effective_end);
      $("datesUsed").textContent = windowText;
      $("windowLabel").textContent =
        (m.effective_start !== from || m.effective_end !== requestedEnd
          ? "Snapped · "
          : "") +
        windowText +
        " · " +
        m.trading_days.toLocaleString("en-US") +
        " sessions";
      $("rateGaps").textContent = m.carried_rates.length
        ? "Previous bill yield used on " +
          m.carried_rates.map((row) => date(row.day)).join(" and ") +
          "."
        : "";
      scale = m.trading_days >= 1260 ? "log" : "linear";
      showProtection(data, windowText);
      $("results").hidden = false;
      render();
      if(token===1&&location.hash==="#disagreements"){
        $("disagreements").focus({preventScroll:true});
        $("disagreements").scrollIntoView?.({block:"start"});
      }else if (focusReport) {
        $("protection").focus({ preventScroll: true });
        $("protection").scrollIntoView?.({ block: "start" });
      }
    } catch (e) {
      if (token !== generation) return;
      $("results").hidden = true;
      $("windowLabel").textContent = "";
      $("windowError").hidden = false;
      $("windowError").textContent = "Replay unavailable. " + reason;
    }
  }
  $("windowForm").onsubmit = (e) => {
    e.preventDefault();
    load($("fromDay").value, $("toDay").value, -1);
  };
  for (const id of ["fromDay", "toDay"])
    $(id).oninput = () => {
      generation++;
      request?.abort();
      markPeriod(-1);
      $("windowError").hidden = true;
      $("windowLabel").textContent = $("results").hidden
        ? "Choose a date range and select Apply."
        : "Showing " + $("datesUsed").textContent + " until you select Apply.";
    };
  // The two fixed-period studies supply summary statistics only. Their
  // toggles never manufacture daily observations or enter the replay.
  for (const button of $("benchmarks").querySelectorAll("button[aria-controls]")) {
    const study = $(button.getAttribute("aria-controls"));
    button.onclick = () => {
      study.hidden = !study.hidden;
      button.setAttribute("aria-pressed", String(!study.hidden));
    };
  }
  // Changing visibility never requests a new replay or resets its scale.
  for (const key of seriesKeys)
    $(key + "On").onchange = (event) => {
      if (!keys().length) {
        event.target.checked = true;
        return;
      }
      render();
    };
  for (const b of $("scales").children)
    b.onclick = () => {
      scale = b.dataset.scale;
      draw();
    };
  function row(group, values, head = false, columns = []) {
    const tr = group.insertRow();
    values.forEach((value, i) => {
      const cell = document.createElement(head || !i ? "th" : "td");
      if (head || !i) cell.scope = head ? "col" : "row";
      if (head && i && columns.length) cell.dataset.key = columns[i - 1];
      cell.textContent = value;
      tr.append(cell);
    });
    return tr;
  }
  function render() {
    const selected = keys();
    const shade = activeShadeKey(selected);
    const { effective_start, data_floor, first_execution } = replay.meta;
    $("regimeKey").hidden = !shade;
    $("regimeLabel").textContent = shade
      ? modelLabels[shade] + " allocation"
      : "";
    $("benchmarkFlag").hidden = !shade || effective_start !== data_floor;
    $("inception").hidden = !shade || effective_start >= first_execution;
    for (const key of seriesKeys)
      $(key + "Balance").textContent = selected.includes(key)
        ? money.format(replay.series[key + "_equity"].at(-1))
        : "";
    const table = $("stats");
    table.replaceChildren();
    row(
      table.createTHead(),
      ["Metric", ...selected.map((k) => names[k])],
      true,
      selected,
    );
    const body = table.createTBody();
    for (const [label, key] of [
      ["Total return", "total_return"],
      ["CAGR", "cagr"],
      ["Max drawdown", "max_dd"],
      ["Annualized vol", "ann_vol"],
      ["Excess Sharpe", "excess_sharpe"],
      ["Avg equity exposure", "avg_equity"],
      ["Regime switches", "switches"],
    ]) {
      row(body, [
        label,
        ...selected.map((k) => {
          const v = replay.metrics[k][key];
          if (v === null) return "N/A";
          if (key === "excess_sharpe") return v.toFixed(3);
          if (key === "switches") return v;
          return percent(v, key === "avg_equity" ? 1 : 2);
        }),
      ]);
    }
    const note = $("notAnnualized");
    note.hidden = selected.every(
      (k) =>
        replay.metrics[k].excess_sharpe !== null &&
        replay.metrics[k].cagr !== null,
    );
    note.textContent =
      "CAGR requires 252 sessions. Excess Sharpe requires 126 sessions and nonzero excess volatility.";
    const log = $("changes");
    log.replaceChildren();
    const events = replay.switches.filter((item) =>
      selected.includes(item.model),
    );
    $("logCount").textContent = String(events.length);
    if (!shade)
      log.textContent =
        "Buy & Hold has no regime switches. Check Month-End or Low-Turnover above to inspect allocation changes.";
    else if (!events.length)
      log.textContent = "No allocation changes executed in this window.";
    else {
      const list = document.createElement("table");
      row(
        list.createTHead(),
        [
          "Month-end signal (T)",
          "Execution (T+1)",
          "Allocation change",
          "Driver",
        ],
        true,
      );
      const rows = list.createTBody();
      for (const e of events) {
        const tr = row(rows, [
          e.signal_date,
          e.exec_date,
          percent(e.from_weight, 0) + " → " + percent(e.to_weight, 0),
          e.reason,
        ]);
        const era = document.createElement("small");
        era.textContent = decisionEra(e.signal_date);
        tr.cells[0].append(era);
        if (selected.includes("shadow")) {
          const badge = document.createElement("small");
          badge.textContent = e.model === "base" ? "Month-End" : "Comparison only";
          tr.cells[2].append(badge);
        }
      }
      log.append(list);
    }
    draw();
  }
  function draw() {
    if (!replay || $("results").hidden) return;
    for (const b of $("scales").children)
      b.setAttribute("aria-pressed", String(scale === b.dataset.scale));
    inspect(null);
    const w =
      $("plots").clientWidth || Math.max(230, Math.min(1040, innerWidth - 64));
    const compact = w < 560;
    const left = compact ? 56 : 66,
      right = w - 9;
    const { dates } = replay.series,
      n = dates.length;
    const x = (i) => left + (i * (right - left)) / (n - 1);
    const xs = Array.from({ length: n }, (_, i) => x(i).toFixed(2));
    const selected = keys();
    const shade = activeShadeKey(selected);
    const weights = shade && replay.series[shade + "_weight"];
    const ticks = Math.min(
      n,
      Math.max(2, Math.floor((right - left) / (compact ? 82 : 128)) + 1),
    );
    const tickDate = new Intl.DateTimeFormat("en-US", {
      month: "short",
      ...(n < 360 ? { day: "numeric" } : {}),
      ...(n > 126 || dates[0].slice(0, 4) !== dates.at(-1).slice(0, 4)
        ? { year: "2-digit" }
        : {}),
      timeZone: "UTC",
    });
    function plot(id, field, h, log) {
      const svg = $(id),
        top = compact ? 18 : 12,
        bottom = h - 28;
      const moneyAxis = field === "equity",
        transform = (v) => (log ? Math.log(v) : v);
      let min = Infinity,
        max = -Infinity;
      for (const k of selected)
        for (const v of replay.series[k + "_" + field]) {
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      const span = transform(max) - transform(min);
      const padding = log
        ? span * 0.055 || 0.001
        : Math.max(span * 0.055, moneyAxis ? 100 : 0.001);
      const lo = moneyAxis && !log
        ? Math.max(min * 0.8, min - padding)
        : transform(min) - padding;
      const hi = moneyAxis ? transform(max) + padding : 0;
      const y = (v) => top + ((hi - transform(v)) / (hi - lo)) * (bottom - top);
      let html = "";
      for (let i = 0, j; weights && i < n - 1; i = j) {
        j = i + 1;
        while (j < n - 1 && weights[j] === weights[i]) j++;

        html +=
          '<rect opacity="0.087" fill="' +
          printShading[weights[i]] +
          '" class="shade ' +
          (weights[i] === 1
            ? "fully"
            : weights[i] === 0.5
              ? "half"
              : "defensive") +
          '" x="' +
          xs[i] +
          '" y="' +
          top +
          '" width="' +
          (x(j) - x(i)).toFixed(2) +
          '" height="' +
          (bottom - top) +
          '"/>';
      }
      const levels = moneyAxis ? 4 : 3;
      for (let i = 0; i <= levels; i++) {
        const at = top + ((bottom - top) * i) / levels,
          a = hi - ((hi - lo) * i) / levels;
        const value = log ? Math.exp(a) : a;
        const label = moneyAxis
          ? value >= 1e6
            ? "$" + (value / 1e6).toFixed(max - min < 100000 ? 2 : 1) + "m"
            : "$" + (value / 1000).toFixed(max - min < 9000 ? 1 : 0) + "k"
          : percent(value, min > -0.06 ? 1 : 0);
        html +=
          '<path class="gridline" d="M' +
          left +
          " " +
          at +
          "H" +
          right +
          '"/><text text-anchor="end" x="' +
          (left - 7) +
          '" y="' +
          (at + 4) +
          '">' +
          label +
          "</text>";
      }
      for (let t = 0; t < ticks; t++) {
        const i = Math.round((t * (n - 1)) / (ticks - 1));
        const align = t === 0 ? "start" : t === ticks - 1 ? "end" : "middle";
        html +=
          '<text x="' +
          xs[i] +
          '" y="' +
          (h - 6) +
          '" text-anchor="' +
          align +
          '">' +
          tickDate.format(new Date(dates[i])).replace(/(,? )(\d{2})$/, (tail, space, year) =>
            n >= 360 || space === ", " ? " '" + year : tail,
          ) +
          "</text>";
      }
      const paths = {};
      for (const k of selected.slice().reverse()) {
        paths[k] = replay.series[k + "_" + field].map((v) => y(v).toFixed(2));
        html +=
          '<path class="curve" fill="none" stroke-width="1.7" stroke="' +
          printInk[k] +
          '" data-key="' +
          k +
          '" d="M' +
          paths[k].map((at, i) => xs[i] + " " + at).join("L") +
          '"/>';
      }
      svg.setAttribute("font-size", "11.5");
      svg.setAttribute("viewBox", "0 0 " + w + " " + h);
      svg.setAttribute("height", h);
      svg.innerHTML =
        html +
        '<g visibility="hidden"><path class="cross" d="M0 ' +
        top +
        "V" +
        bottom +
        '"/>' +
        selected.map((k) => '<circle data-key="' + k + '" r="4"/>').join("") +
        "</g>";
      const group = svg.lastElementChild;
      return (i) => {
        group.setAttribute("visibility", i === null ? "hidden" : "visible");
        if (i === null) return;
        group.setAttribute("transform", "translate(" + xs[i] + " 0)");
        selected.forEach((key, j) =>
          group.children[j + 1].setAttribute("cy", paths[key][i]),
        );
      };
    }
    guides = [
      plot("growth", "equity", compact ? 225 : 278, scale === "log"),
      plot("underwater", "drawdown", compact ? 154 : 175, false),
    ];
    inspectPointer = (e) => {
      const bounds = $("growth").getBoundingClientRect();
      const i = Math.round(
        ((((e.clientX - bounds.left) * w) / (bounds.width || w) - left) /
          (right - left)) *
          (n - 1),
      );
      inspect(Math.min(n - 1, Math.max(i, 0)));
    };
  }
  function inspect(i) {
    point = i;
    for (const guide of guides) guide(i);
    const box = $("cursorNote");
    box.hidden = i === null;
    if (i === null) return box.replaceChildren();
    const s = replay.series;
    const selected = keys();
    const shade = activeShadeKey(selected);
    box.replaceChildren(date(s.dates[i]));
    if (shade) {
      const desc = document.createElement("small");
      desc.textContent =
        modelLabels[shade] +
        " equity at close · " +
        percent(s[shade + "_weight"][i], 0);
      box.append(desc);
    }
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const title of ["Series", "Value", "Return", "From peak"]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = title;
      header.append(th);
    }
    const body = table.createTBody();
    for (const key of selected) {
      const equity = s[key + "_equity"];
      const line = body.insertRow();
      line.dataset.key = key;
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = { base: "Month-End", spy: "S&P 500", shadow: "Low-Turnover" }[key];
      line.append(name);
      line.insertCell().textContent = money.format(equity[i]);
      line.insertCell().textContent = percent(equity[i] / equity[0] - 1, 2, true);
      line.insertCell().textContent = percent(s[key + "_drawdown"][i]);
    }
    const caption = table.createCaption();
    caption.textContent = "Return since " + date(s.dates[0]) + " · Drawdown from peak";
    box.append(table);
    const compact = $("plots").clientWidth < 600;
    box.style.left = i < s.dates.length / 2 ? "auto" : "0";
    box.style.right = i < s.dates.length / 2 ? "0" : "auto";
    box.style.top = compact ? "124px" : "16px";
  }
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (point !== null && !$("plots").contains(event.target)) inspect(null);
    },
    true,
  );
  for (const event of ["pointermove", "pointerdown"])
    $("plots").addEventListener(event, (e) => inspectPointer?.(e));
  $("plots").addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") inspect(null);
  });
  $("plots").onblur = () => inspect(null);
  $("plots").onkeydown = (e) => {
    const end = replay.series.dates.length - 1;
    const options = {
      Home: 0,
      End: end,
      ArrowLeft: Math.max(0, (point ?? end + 1) - 1),
      ArrowRight: Math.min(end, (point ?? -1) + 1),
      Escape: null,
    };
    if (Object.hasOwn(options, e.key)) {
      e.preventDefault();
      inspect(options[e.key]);
    }
  };
  if (window.ResizeObserver) new ResizeObserver(draw).observe($("plots"));
  else window.addEventListener("resize", draw);
  /*STUDY_JS*/
  load(...range(fullStudy), fullStudy);
})();
