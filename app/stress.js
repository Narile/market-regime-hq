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
    root.dataset.viewMode = "client";
    rememberHqView("client");
    location.replace("/?mode=client");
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
  const percent = (fraction, places = 2) =>
    (fraction * 100).toFixed(places) + "%";
  const names = {
    base: "Base Core",
    spy: "S&P 500 B&H",
    shadow: "Extra-Patient (Shadow)",
  };
  const presets = [
    ["2007–09 GFC", "2007-10-09", "2009-03-09"],
    ["2020 COVID", "2020-02-19", "2020-03-23"],
    ["2020 Full Year", "2020-01-02", "2020-12-31"],
    ["2022 Rate Shock", "2022-01-03", "2022-10-12"],
    ["Last 10 Years", 10],
    ["Last 15 Years", 15],
    ["Full Live ETF Era", "2007-07-11"],
  ];
  let latest,
    replay,
    scale = "linear",
    guides = [],
    inspectPointer,
    point = null;
  const keys = () =>
    Object.keys(names).filter(
      (key) =>
        key === "base" ||
        (key === "spy"
          ? $("spyOn").checked
          : $("shadowOn").checked && replay.metrics.shadow),
    );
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
  async function load(from, to, preset, keepScale = false) {
    const token = ++generation;
    request?.abort();
    request = new AbortController();
    const overlay =
      keepScale &&
      replay?.meta.requested_start === from &&
      replay.meta.requested_end === to;
    markPeriod(preset);
    $("windowError").hidden = true;
    if (overlay) {
      $("shadowBalance").textContent = "Loading…";
    } else {
      $("results").hidden = true;
      $("windowLabel").textContent = "Replaying market sessions…";
    }
    const query = new URLSearchParams({
      start: from,
      end: to,
      include_shadow: String($("shadowOn").checked),
    });
    try {
      const response = await fetch("/api/stress-test?" + query, {
        cache: "no-store",
        signal: request.signal,
      });
      if (token !== generation) return;
      if (response.status === 403 || restricted()) return leave();
      if (!response.ok) {
        if (!overlay && response.status === 422) {
          const issue = await response.json();
          if (token !== generation) return;
          $("windowError").textContent = issue.error;
          $("windowError").hidden = false;
          $("windowLabel").textContent = "No results for this window.";
          return;
        }
        throw Error();
      }
      const data = await response.json();
      if (token !== generation) return;
      const m = data.meta;
      if (
        !m.hypothetical ||
        (overlay &&
          (!data.metrics.shadow ||
            data.series.shadow_equity?.length !== m.trading_days ||
            data.series.shadow_drawdown?.length !== m.trading_days)) ||
        m.engine_version !== "4.6.5" ||
        m.trading_days !== data.series.dates.length ||
        m.requested_start !== from ||
        m.requested_end !== to ||
        m.trading_days < 21
      )
        throw Error();
      replay = data;
      latest = m.latest_date;
      markPeriod(preset);
      $("fromDay").max = $("toDay").max = latest;
      $("fromDay").value = m.effective_start;
      $("toDay").value = m.effective_end;
      const windowText =
        date(m.effective_start) + " – " + date(m.effective_end);
      $("datesUsed").textContent = windowText;
      $("windowLabel").textContent =
        (m.effective_start !== from || m.effective_end !== to
          ? "Snapped · "
          : "") +
        windowText +
        " · " +
        m.trading_days.toLocaleString("en-US") +
        " sessions";
      $("inception").hidden = m.effective_start >= m.first_execution;
      $("benchmarkFlag").hidden = m.effective_start !== m.data_floor;
      $("rateGaps").textContent = m.carried_rates.length
        ? "Previous bill yield used on " +
          m.carried_rates.map((row) => date(row.day)).join(" and ") +
          "."
        : "";
      if (!keepScale) scale = m.trading_days >= 1260 ? "log" : "linear";
      $("results").hidden = false;
      render();
    } catch (e) {
      if (token !== generation) return;
      if (overlay) {
        $("shadowOn").checked = false;
        $("shadowBalance").textContent = "Unavailable";
        return;
      }
      $("results").hidden = true;
      $("windowLabel").textContent = "";
      $("windowError").hidden = false;
      $("windowError").textContent =
        "Replay unavailable. Choose a window and try again.";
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
      $("results").hidden = true;
      $("windowError").hidden = true;
      $("windowLabel").textContent = "Choose at least 21 trading sessions.";
    };
  $("shadowOn").onchange = () => {
    if (!$("shadowOn").checked && !replay.metrics.shadow) {
      // Ignore even a late response if the user cancels the in-place overlay.
      generation++;
      request?.abort();
      $("shadowBalance").textContent = "";
      return;
    }
    if (replay.metrics.shadow) return render();
    const i = [...$("periods").children].findIndex(
      (b) => b.getAttribute("aria-pressed") === "true",
    );
    load(replay.meta.requested_start, replay.meta.requested_end, i, true);
  };
  $("spyOn").onchange = () => render();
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
    for (const key in names)
      $(key + "Balance").textContent = selected.includes(key)
        ? money.format(replay.series[key + "_equity"].at(-1))
        : key === "shadow" && $("shadowOn").checked
          ? "Loading…"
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
          if (key === "excess_sharpe") return v.toFixed(2);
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
    if (!events.length)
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
        if (selected.includes("shadow")) {
          const badge = document.createElement("small");
          badge.textContent = e.model === "base" ? "Base Core" : "Shadow Only";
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
    const { dates, base_weight: weights } = replay.series,
      n = dates.length;
    const x = (i) => left + (i * (right - left)) / (n - 1);
    const xs = Array.from({ length: n }, (_, i) => x(i).toFixed(2));
    const selected = keys();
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
      const padding = Math.max((max - min) * 0.055, moneyAxis ? 100 : 0.001);
      const lo = transform(
        moneyAxis ? Math.max(min * 0.8, min - padding) : min - padding,
      );
      const hi = transform(moneyAxis ? max + padding : 0);
      const y = (v) => top + ((hi - transform(v)) / (hi - lo)) * (bottom - top);
      let html = "";
      for (let i = 0, j; i < n - 1; i = j) {
        j = i + 1;
        while (j < n - 1 && weights[j] === weights[i]) j++;

        html +=
          '<rect class="shade ' +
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
          tickDate.format(new Date(dates[i])) +
          "</text>";
      }
      const paths = {};
      for (const k of selected.slice().reverse()) {
        paths[k] = replay.series[k + "_" + field].map((v) => y(v).toFixed(2));
        html +=
          '<path class="curve" data-key="' +
          k +
          '" d="M' +
          paths[k].map((at, i) => xs[i] + " " + at).join("L") +
          '"/>';
      }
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
    if (i === null) return;
    const s = replay.series,
      weight = s.base_weight[i];
    box.replaceChildren(date(s.dates[i]));
    const desc = document.createElement("small");
    desc.textContent = "Base equity at close · " + percent(weight, 0);
    box.append(desc);
    for (const key of keys()) {
      const line = document.createElement("div");
      line.dataset.key = key;
      for (const value of [
        { base: "Base", spy: "S&P 500", shadow: "Shadow" }[key],
        money.format(s[key + "_equity"][i]),
        percent(s[key + "_drawdown"][i]),
      ]) {
        const part = document.createElement("span");
        part.textContent = value;
        line.append(part);
      }
      box.append(line);
    }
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
  load(...range(0), 0);
})();
