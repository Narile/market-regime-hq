const $ = (id) => document.getElementById(id);
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : "—");
const pct = (v, d = 2) => (Number.isFinite(v) ? signed(v, d) + "%" : "—");
const badge = (text, c = "sky") =>
  '<span class="pill ' + c + '">' + esc(text) + "</span>";
const row = (k, v) =>
  '<div class="metric"><span>' +
  esc(k) +
  "</span><strong>" +
  esc(v) +
  "</strong></div>";
const head = (title, v, c) =>
  '<div class="line">' + esc(title) + badge(v, c) + "</div>";
const para = (x) => '<div class="detail">' + esc(x) + "</div>";
const value = (x) => '<div class="value">' + esc(x) + "</div>";
const flag = (k, v) => head(k, v ? "PASS" : "FAIL", v ? "green" : "red");
const now = () => Math.floor(Date.now() / 1000);
const prettyTime = (str) =>
  new Date(str).toLocaleTimeString("en-US", {
    timeZone: "America/New_York",
    hour12: false,
  }) + " ET";
const presets = [
  "Dec 24 · Split",
  "Jan 1 · Year 3",
  "Two lights",
  "Rate stress",
  "September",
  "Red Core + Rate Stress (T65 >80%)",
];
const fixture = spec.qa_parity_test_vectors;
const storeKey = "regime:46:verified";
let bundle,
  mode = "base_me",
  sim = null,
  current,
  editing = false,
  syncing = false,
  toasting,
  dialogId = 0;
const getCache = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
function cache(k, v) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}
function note(text) {
  clearTimeout(toasting);
  $("toast").textContent = text;
  $("toast").hidden = false;
  toasting = setTimeout(() => ($("toast").hidden = true), 3400);
}
function warningBar(v) {
  const w = $("warnings");
  w.hidden = !v.warnings.length;
  w.innerHTML = v.warnings
    .map(
      (t) =>
        '<div class="warning' +
        (t.startsWith("SIMULATOR") || t.startsWith("NEAR-TIE")
          ? " caution"
          : "") +
        '">' +
        esc(t) +
        (t.startsWith("SIMULATOR")
          ? '<button id="exitSim">Exit simulator</button>'
          : "") +
        "</div>",
    )
    .join("");
  if ($("exitSim")) $("exitSim").onclick = reset;
}
function context() {
  const v = current;
  $("dialogContext").innerHTML =
    (v.warnings.length
      ? '<div class="amber">' + esc(v.warnings.join(" · ")) + "</div>"
      : "") +
    "<b>Share in Force · " +
    (v.health.withdraw
      ? "WITHDRAWN"
      : v.decision.share_in_force_pct + "% Equity") +
    "</b> · " +
    modeName(mode) +
    "<br>Decided " +
    esc(v.decision.decision_date_et) +
    " · Next decision " +
    esc(v.decision.next_decision_date_et);
}
function render() {
  if (!bundle) return;
  current = viewOf(bundle, mode, now(), sim);
  const v = current,
    s = v.inputs,
    r = v.result,
    d = v.decision,
    h = v.health,
    ep = mode === "extra_patient_me",
    diagnostics = bundle.diagnostics;
  for (const id of ["copy", "settings", "alerts", "feedback"])
    $(id).disabled = false;
  $("loading").hidden = true;
  $("dashboard").hidden = false;
  $("hero").hidden = false;
  $("btnBase").setAttribute("aria-pressed", String(!ep));
  $("btnEP").setAttribute("aria-pressed", String(ep));
  $("ageBadge").textContent =
    (sim ? "Scenario " : "Reading ") +
    s.day +
    " ET · " +
    h.missed +
    " missed " +
    (h.missed === 1 ? "close" : "closes") +
    (sim ? "" : bundle.locked ? " · Locked close" : " · Intraday");
  $("ageBadge").className = "sub " + (h.stale ? "red" : "");
  warningBar(v);
  $("sifModeLabel").textContent = "Confirmed · " + modeName(mode);
  $("sifValue").innerHTML = h.withdraw
    ? '<span class="red">Withdrawn · Decision missing</span>'
    : d.share_in_force_pct +
      "% Equity <span>/ " +
      (100 - d.share_in_force_pct) +
      "% T-Bills</span>";
  $("sifDecided").textContent = d.decision_date_et;
  $("sifNext").textContent = d.next_decision_date_et;
  $("fill").textContent = h.withdraw
    ? "Waiting for a verified month-end reading."
    : d.pending
      ? "Month-end decision confirmed. Effective " +
        iso(d.pending.at) +
        " at " +
        prettyTime(d.pending.at * 1000) +
        "."
      : "Month-end decisions take effect at the next NYSE session’s opening bell.";
  $("projSummary").textContent =
    r.lights + " of 2 lights on · Projected " + r.projected_share_pct + "%";
  $("projDetail").textContent = sim
    ? "Invented inputs. The confirmed share above stays unchanged."
    : h.stale
      ? "Last available reading. Check the data warning before using it."
      : d.pending
        ? "The newly confirmed share applies next session."
        : "Projection only until the " +
          d.next_decision_date_et +
          " close. This reading is not an order.";
  $("nearTieTag").innerHTML =
    r.near_tie && isME(s.day)
      ? badge("NEAR-TIE · VERIFY QUOTE", "amber")
      : badge("Month-end only", "sky");
  $("trend").dataset.chart = ep ? "EP" : "CORE_TREND";
  $("trend").innerHTML =
    flag(ep ? "Extra-Patient trend" : "SPY trend", r.trend) +
    value(
      ep ? fmt(s.epPct, 1) + "% of 126 days" : pct(r.trend_diff) + " vs. SMA",
    ) +
    row("SPY / 200d SMA", "$" + fmt(s.spy) + " / $" + fmt(s.sma)) +
    row(
      ep ? "SPY gap" : "Days above SMA",
      ep ? pct(r.trend_diff) : Math.round(s.epPct * 1.26) + " / 126",
    ) +
    para(
      ep
        ? "Passes at 20% or more of sessions."
        : "Passes at or above the 200-day average.",
    );
  $("credit").innerHTML =
    flag("HYG/LQD credit", r.credit) +
    value(signed(r.credit_bps, 2) + " bps") +
    row("Credit gap", pct(r.credit_spread, 4)) +
    (s.ratioInput
      ? row(
          "Test ratio / average",
          fmt(s.credit, 4) + " / " + fmt(s.credit_sma200, 6),
        )
      : row("63d HYG / LQD TR", pct(s.hyg) + " / " + pct(s.lqd))) +
    para(
      s.ratioInput
        ? "Simulator ratio comparison only."
        : "HYG total return − 0.42 × LQD total return. Passes above zero.",
    );
  $("feedLine").textContent = sim
    ? "SIMULATOR — INVENTED INPUTS"
    : h.stale
      ? "Last verified input set · " + s.day
      : diagnostics.sources.HYG +
        " · Free feed · Adjusted closes · iShares ex-dates verified";
  const tier = r.tier.toLowerCase();
  $("scoreVal").className = tier;
  $("scoreVal").textContent = r.score;
  $("tierBadge").innerHTML = badge(r.tier + " · " + r.range.join("–"), tier);
  $("scoreBar").style.width = r.score + "%";
  $("scoreBar").style.background = "var(--" + tier + ")";
  $("calStatus").innerHTML = row(
    "ET calendar · " + v.date,
    r.t18 ? "September floor" : r.t62 ? "Year 3 H1 · 15/15" : "Neutral · 10/15",
  );
  $("t65Status").innerHTML = row(
    "10Y range · " + fmt(s.t65, 1) + "%",
    r.t18 ? "Floor applies" : r.ratePts + "/15",
  );
  $("gate").innerHTML =
    head(
      "T65 · Gated rates",
      r.t65_gate ? "ACTIVE" : "CLEAR",
      r.t65_gate ? "amber" : "sky",
    ) +
    value(fmt(s.t65, 1) + "% of range") +
    para(
      sim
        ? "Hypothetical 10Y range position."
        : "^TNX " + fmt(s.y10, 3) + "% · " + prettyTime(diagnostics.tnx_at),
    ) +
    para(
      "Shadow signal only when one light is on and the range position exceeds 80%.",
    );
  const missing =
    r.move_status === "MOVE MISSING" ||
    (!sim && bundle.issues.some((k) => k.includes("MOVE")));
  $("move").innerHTML =
    head(
      "T11 · VIX / MOVE",
      missing ? "MOVE MISSING" : r.move_status,
      missing || r.move_status === "DANGER"
        ? "red"
        : r.backwardation
          ? "amber"
          : "sky",
    ) +
    value(fmt(r.vix_ratio, 3) + " ratio") +
    row("VIX / VIX3M", fmt(s.vix) + " / " + fmt(s.vix3m)) +
    row(
      "MOVE · 10d",
      missing ? "Missing" : fmt(s.move) + " · " + pct(s.moveRoc, 1),
    ) +
    para(
      "Backwardation starts at 1.00. " +
        (r.backwardation
          ? "Currently in backwardation."
          : "Currently below the threshold."),
    ) +
    para(
      "The supplied study attributes most of T11’s edge to calm ^MOVE alone (p = 0.048 across 77 tests). Informational only.",
    );
  if ($("sheet").open) context();
}
async function api(path, post) {
  const resp = await fetch("/api/" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    ...(post
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(post),
        }
      : {}),
  });
  if (!resp.ok) throw Error("Unavailable");
  return resp.json();
}
function validBundle(b) {
  ensure(
    b?.version === VERSION &&
      b.inputs?.day === b.day &&
      indexByDay.has(b.day) &&
      indexByDay.has(b.lastLocked),
  );
  ensure(
    ["spy", "sma", "epPct", "hyg", "lqd", "vix", "vix3m", "t65", "y10"].every(
      (k) => Number.isFinite(b.inputs[k]),
    ) &&
      b.diagnostics?.sources &&
      b.diagnostics?.tnx_at &&
      Array.isArray(b.issues),
  );
  for (const m of modes)
    ensure(
      b.decisions?.[m]?.decision_date_et &&
        b.decisions[m].next_decision_date_et,
    );
  return b;
}
async function refresh(manual = false) {
  if (syncing) return;
  syncing = true;
  $("sync").disabled = true;
  try {
    const b = validBundle(await api("regime-snapshot"));
    bundle = b;
    cache(storeKey, JSON.stringify(b));
    if (manual) note("Reading checked · " + b.day);
    if (b.refreshing) setTimeout(() => refresh(), 8000);
  } catch {
    let saved = bundle;
    if (!saved)
      try {
        saved = validBundle(JSON.parse(getCache(storeKey)));
      } catch {}
    bundle = { ...(saved || fallback), offline: true };
    if (!saved)
      bundle.issues = ["Reference data only · connection unavailable"];
    if (manual) note("Unable to refresh. Showing the last available reading.");
  } finally {
    syncing = false;
    $("sync").disabled = false;
    render();
  }
}
function setMode(m) {
  mode = m;
  if (!sim) cache("hq45:mode", m);
  render();
}
$("btnBase").onclick = () => setMode("base_me");
$("btnEP").onclick = () => setMode("extra_patient_me");
$("sync").onclick = () => refresh(true);
function dialog(title, html) {
  const box = $("sheet");
  dialogId++;
  $("dialogTitle").textContent = title;
  $("dialogBody").innerHTML = html;
  $("dialogBody").scrollTop = 0;
  context();
  if (!box.open) box.showModal();
  $("dismiss").focus();
  return dialogId;
}
$("dismiss").onclick = () => $("sheet").close();
$("sheet").addEventListener("click", (e) => {
  if (e.target === $("sheet")) {
    const b = e.target.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      e.target.close();
  }
});
$("copy").onclick = async () => {
  if (!current) return;
  const text = summary(current);
  try {
    await navigator.clipboard.writeText(text);
    note("Summary copied");
  } catch {
    dialog(
      "Copy summary",
      '<textarea aria-label="Summary" readonly rows="10" id="copyArea">' +
        esc(text) +
        "</textarea>",
    );
    $("copyArea").select();
  }
};
$("audit").onclick = () => {
  const r = current.result;
  dialog(
    "Score breakdown",
    row("Projected Core lights", r.lights + " of 2") +
      row("Tier", r.tier + " · " + r.range.join("–")) +
      row("Tier floor", r.floor) +
      row("ET calendar", r.calPts + " / 15") +
      row("10Y rates", r.ratePts + " / 15") +
      row("Applied context", r.rawCtx + " / 30") +
      '<div class="notice">' +
      r.floor +
      " + round(" +
      r.rawCtx +
      " ÷ 30 × " +
      r.span +
      ") = <b>" +
      r.score +
      "/100</b></div>" +
      para(
        (r.t18 ? "September sets context to zero. " : "") +
          "Not a % of stock. Only a verified month-end decision changes the confirmed share.",
      ) +
      para("The radar is informational. It contributes no points."),
  );
};

const definitions = [
  ["date", "ET date", "date"],
  ["spy", "SPY ($)"],
  ["spy_sma200", "200d SMA ($)"],
  ["epPct", "EP days above (%)"],
  ["hyg", "63d HYG TR (%)"],
  ["lqd", "63d LQD TR (%)"],
  ["credit", "Test credit ratio"],
  ["credit_sma200", "Test average"],
  ["t65_pct", "10Y range (%)"],
  ["vix", "VIX"],
  ["vix3m", "VIX3M"],
  ["move", "MOVE"],
  ["moveRoc", "MOVE 10d (%)"],
];
const ids = definitions.map((d) => d[0]);
$("fields").innerHTML =
  '<label>Credit input<select id="basis"><option value="tr">Adjusted returns</option><option value="ratio">Test ratio</option></select></label>' +
  definitions
    .map(
      ([id, l, t]) =>
        "<label>" +
        l +
        '<input type="' +
        (t || "number") +
        '" id="in_' +
        id +
        '" step="any"></label>',
    )
    .join("");
$("presets").innerHTML = presets
  .map(
    (p, i) =>
      '<button data-preset="' + i + '">V' + (i + 1) + " · " + p + "</button>",
  )
  .join("");
function populate(s) {
  const vals = {
    ...s,
    date: s.day ?? s.date,
    spy_sma200: s.sma ?? s.spy_sma200,
    t65_pct: s.t65 ?? s.t65_pct,
  };
  $("basis").value = s.ratioInput ? "ratio" : "tr";
  for (const key of ids) $("in_" + key).value = vals[key] ?? "";
}
function edit() {
  const ratio = $("basis").value === "ratio",
    v = { mode };
  for (const k of ids) {
    const inp = $("in_" + k);
    inp.parentElement.hidden =
      (["hyg", "lqd"].includes(k) && ratio) ||
      (["credit", "credit_sma200"].includes(k) && !ratio);
    if (!inp.parentElement.hidden)
      v[k] =
        k === "date" ? inp.value : inp.value === "" ? null : Number(inp.value);
  }
  try {
    ensure(["date", "spy_sma200", "t65_pct"].every((k) => v[k] != null));
    sim = simulation(v, bundle.inputs);
    $("simError").textContent = "";
  } catch {
    $("simError").textContent =
      "Check the date, positive prices and input ranges. The previous scenario remains displayed.";
  }
  render();
}
function begin() {
  if (!bundle) return;
  if (!sim) {
    populate({
      ...bundle.inputs,
      credit: fixture[0].credit,
      credit_sma200: fixture[0].credit_sma200,
    });
    sim = { inputs: { ...bundle.inputs } };
  }
  $("editor").hidden = false;
  $("edit").textContent = "Hide inputs";
  edit();
}
function reset() {
  sim = null;
  mode =
    getCache("hq45:mode") === "extra_patient_me"
      ? "extra_patient_me"
      : "base_me";
  $("editor").hidden = true;
  $("edit").textContent = "Edit inputs";
  $("simError").textContent = "";
  document
    .querySelectorAll("[data-preset]")
    .forEach((b) => b.classList.remove("active"));
  render();
}
$("edit").onclick = () => {
  if ($("editor").hidden) begin();
  else {
    $("editor").hidden = true;
    $("edit").textContent = "Edit inputs";
  }
};
$("fields").oninput = () => {
  document
    .querySelectorAll("[data-preset]")
    .forEach((b) => b.classList.remove("active"));
  edit();
};
function preset(i) {
  // Test vectors specify the Base test. The EP button then uses its own trend rule.
  mode = "base_me";
  const x = fixture[i];
  populate({
    ...bundle.inputs,
    ...x,
    ratioInput: true,
    day: x.date,
    sma: x.spy_sma200,
    t65: x.t65_pct,
    moveRoc: [-3.1, -3.1, -2, 4, 1, 32][i],
  });
  document
    .querySelectorAll("[data-preset]")
    .forEach((b, k) => b.classList.toggle("active", k === i));
  edit();
  window.scrollTo({ top: 0, behavior: "instant" });
}
document
  .querySelectorAll("[data-preset]")
  .forEach((b, i) => (b.onclick = () => preset(i)));
$("staleTest").onclick = () => {
  begin();
  sim.stale = true;
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
};
$("moveTest").onclick = () => {
  begin();
  $("in_move").value = "";
  $("in_moveRoc").value = "";
  edit();
  $("move").focus();
};
$("qa").onclick = () => {
  const checks = fixture.map((x) => {
    const r = simulation(x, fallback.inputs).result;
    return [
      x.id + " · " + r.score,
      r.score === x.expected_score &&
        r.tier === x.expected_tier &&
        r.projected_share_pct === x.expected_projected_pct,
    ];
  });
  const t = Date.parse("2026-12-24T21:15:00Z") / 1000;
  const test = viewOf(fallback, modes[0], t);
  const stale = viewOf(
    fallback,
    modes[0],
    sessions[indexByDay.get(fallback.day) + 1][2],
  );
  const move = viewOf(
    { ...fallback, inputs: { ...fallback.inputs, move: null } },
    modes[0],
    t,
  );
  const display =
    [$("hero"), $("dashboard"), $("warnings")]
      .map((e) => e.innerText || e.textContent)
      .join(" ") + summary(current);
  checks.push(
    [
      "A1 · Share and dates",
      !!$("sifValue").textContent &&
        $("sifDecided").textContent === current.decision.decision_date_et &&
        $("sifNext").textContent === current.decision.next_decision_date_et &&
        test.decision.share_in_force_pct === 0 &&
        viewOf(fallback, modes[1], t).decision.share_in_force_pct === 50,
    ],
    [
      "A2 · Display terms",
      !/\b(OPEN|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Constructive|Full Risk-On|Macro Overlay|T63|T74|T02|Vol-Target Washout|Volatility washout|Momentum thrust|Previous T74 state|Max RV|SPY 28d)\b/i.test(
        display,
      ),
    ],
    [
      "A3 · First missed close",
      stale.health.missed === 1 && summary(stale).startsWith("STALE FEED"),
    ],
    ["A4 · Missing MOVE", move.result.move_status === "MOVE MISSING"],
  );
  const count = checks.filter((c) => c[1]).length;
  $("qaResult").hidden = false;
  $("qaResult").textContent =
    count +
    "/10 dashboard checks passed. See Verification & files for the two backend checks.\n" +
    checks.map((c) => (c[1] ? "✓ " : "× ") + c[0]).join("   ");
};
const labels = {
  CORE_TREND: "SPY vs. 200-day SMA",
  EP: "Extra-Patient · 126 sessions",
  CORE_CREDIT: "Hedged credit return",
  T65: "10Y range position",
  T11: "MOVE index",
  curve: "VIX / VIX3M",
};
function linePlot(series, key) {
  const values = series.map((s) => s[1]).filter(Number.isFinite);
  if (!values.length) return para("No observations available.");
  const lo = Math.min(...values),
    hi = Math.max(...values);
  let line = "",
    start = true;
  series.forEach(([d, n], i) => {
    if (n == null) {
      start = true;
      return;
    }
    line +=
      (start ? "M" : "L") +
      (12 + (i * 576) / Math.max(1, series.length - 1)).toFixed(1) +
      " " +
      (163 - ((n - lo) * 145) / (hi - lo || 1)).toFixed(2);
    start = false;
  });
  const suffix = key === "T11" || key === "curve" ? "" : "%";
  return (
    '<svg class="chart" viewBox="0 0 600 180" role="img" aria-label="' +
    esc(labels[key]) +
    ' daily observations">' +
    '<path d="M12 19H588M12 91H588M12 163H588" stroke="#273750"/><path d="' +
    line +
    '" fill="none" stroke="#63ceff" stroke-width="2"/></svg>' +
    row(series[0][0], series.at(-1)[0]) +
    row("Low / High", fmt(lo) + suffix + " / " + fmt(hi) + suffix) +
    para(
      series.length +
        " NYSE dates · " +
        (series.length - values.length) +
        " unavailable · Observed history only.",
    )
  );
}
document.querySelectorAll("[data-chart]").forEach(
  (btn) =>
    (btn.onclick = async () => {
      const key = btn.dataset.chart;
      const extras = {
        T11: "The ratio is VIX divided by VIX3M. A ratio of 1.00 or more signals backwardation. MOVE is compared with ten NYSE sessions earlier.",
        T65: "The latest yield must be from the same NYSE session and before that session’s closing bell. Above 80% is stress. Only a split Core triggers the shadow signal.",
        CORE_CREDIT:
          "The calculation uses dividend-adjusted 63-session returns. Credit passes only when HYG minus 0.42 × LQD is positive.",
        CORE_TREND:
          "SPY must close at or above its 200-session moving average.",
        EP: "At least 26 of 126 sessions must close at or above the 200-day average.",
      };
      const id = dialog(
        labels[key],
        para(extras[key]) +
          '<div class="section" id="plot">Retrieving observations…</div>',
      );
      try {
        const data = await api("chart/" + key);
        if (dialogId === id) $("plot").innerHTML = linePlot(data.recent, key);
      } catch {
        if (dialogId === id)
          $("plot").textContent = "Chart unavailable. Check your connection.";
      }
    }),
);
$("alerts").onclick = async () => {
  if (!bundle) return;
  const id = dialog("Regime alerts", para("Retrieving server activity…"));
  try {
    const f = await api("alerts");
    if (dialogId !== id) return;
    const items = f.events
      .map(
        (e) =>
          '<div class="notice"><b>' +
          esc(e.phase) +
          " · " +
          esc(e.day) +
          "</b>" +
          e.changes
            .map(
              (x) =>
                row(x.signal, x.before + " → " + x.after) + para(x.reading),
            )
            .join("") +
          "</div>",
      )
      .join("");
    $("dialogBody").innerHTML =
      para(
        "Actual readings only. The pre-close watch runs 30 minutes before the final session close of the month for both modes.",
      ) +
      row("Delivery", ["In-app", ...f.channels].join(" · ")) +
      (f.paused ? badge("Check feed warnings", "red") : "") +
      "<h3>Monitored readings</h3>" +
      Object.entries(f.watch)
        .map(([k, x]) => row(k, x))
        .join("") +
      "<h3>Recent changes</h3>" +
      (items || para("No changes recorded yet.")) +
      '<button id="alertPreview">Preview a rate change</button><div id="previewOut" role="status"></div>';
    $("alertPreview").onclick = async () => {
      const x = sim?.inputs ?? {
        ...bundle.inputs,
        t65: bundle.inputs.t65 > 80 ? 40 : 92,
      };
      const v = { ...x, mode };
      if (!x.ratioInput) {
        delete v.credit;
        delete v.credit_sma200;
      }
      try {
        const test = await api("alert-preview", v);
        if (dialogId === id)
          $("previewOut").innerHTML =
            badge("SIMULATOR — INVENTED INPUTS", "amber") +
            para("No alert sent.") +
            (test.changes.map((c) => row(c.signal, c.after)).join("") ||
              "No crossings.");
      } catch {
        if (dialogId === id) $("previewOut").textContent = "Check connection.";
      }
    };
  } catch {
    if (dialogId === id)
      $("dialogBody").textContent = "Alert history unavailable.";
  }
};
$("settings").onclick = () => {
  if (!bundle) return;
  const d = bundle.diagnostics;
  dialog(
    "Settings",
    "<h3>Feed status</h3>" +
      row("Reading", bundle.day + " ET") +
      row("Primary", d.sources.HYG + " · Free feed") +
      row("Independent check", "Nasdaq prices + iShares distributions") +
      row("^TNX · " + fmt(bundle.inputs.y10, 3) + "%", prettyTime(d.tnx_at)) +
      row("HYG / LQD", "Adjusted closes · iShares checks") +
      row(
        "Near-tie check",
        bundle.hold ? bundle.hold.message : d.cross_check.status,
      ) +
      (bundle.hold
        ? '<div class="notice">' +
          row("Review required", bundle.hold.day) +
          [
            ["Yahoo", bundle.hold.details.primary],
            ["Nasdaq", bundle.hold.details.secondary],
          ]
            .map(([name, x]) =>
              row(
                name + " · SPY gap / credit / EP",
                pct(x.trend_diff, 4) +
                  " / " +
                  pct(x.credit_spread, 4) +
                  " / " +
                  fmt(x.epPct, 2) +
                  "%",
              ),
            )
            .join("") +
          (bundle.can_review
            ? '<label>Manual review note<textarea id="resolution" maxlength="220"></textarea></label><button id="reviewPrices">Recheck both sources and confirm if they agree</button><div id="reviewOutcome" role="status"></div>'
            : '<a href="/signin-with-chatgpt?return_to=%2F">Site owner sign-in for review</a>') +
          "</div>"
        : "") +
      '<a class="action" href="/api/ledger/verify">Verify ledger integrity</a>' +
      para(
        "Monthly decisions use both Core lights. A missing decision suspends the displayed share. Alerts and execution dates follow the NYSE calendar, including 13:00 ET half-days.",
      ) +
      '<a class="action primary" download href="/api/ledger.csv">Download Regime Ledger (CSV)</a><a class="action" href="/files/">Verification &amp; files</a><button id="share">Share app link</button>' +
      "<h3>iPhone or iPad</h3>" +
      para(
        "In Safari, tap Share, then Add to Home Screen. The same address works for existing installations.",
      ) +
      '<h3>Home Screen widget preview</h3><div class="notice">' +
      esc(summary(current)) +
      "</div>" +
      para(
        "Market data can be delayed. Verify important readings with your broker.",
      ),
  );
  if ($("reviewPrices"))
    $("reviewPrices").onclick = async () => {
      const reason = $("resolution").value.trim(),
        out = $("reviewOutcome");
      if (reason.length < 3) {
        out.textContent = "Enter a review note first.";
        return;
      }
      $("reviewPrices").disabled = true;
      try {
        await api("vendor-review", { day: bundle.hold.day, reason });
        $("sheet").close();
        await refresh();
        note("Decision confirmed after both sources agreed.");
      } catch {
        out.textContent = "Unable to verify. The decision remains on hold.";
        if ($("reviewPrices")) $("reviewPrices").disabled = false;
      }
    };
  $("share").onclick = async () => {
    try {
      const url = location.origin + "/";
      if (navigator.share)
        await navigator.share({ title: document.title, url });
      else {
        await navigator.clipboard.writeText(url);
        $("share").textContent = "Link copied";
      }
    } catch {
      $("share").textContent = location.origin + "/";
    }
  };
};
$("feedback").onclick = () => {
  if (!bundle) return;
  dialog(
    "Feedback",
    para(
      "Only the site owner can read your feedback. Please omit personal or financial details.",
    ) +
      '<label>Category<select id="category"><option>Idea</option><option>Bug</option><option>Numbers</option><option>Other</option></select></label><label>Your feedback<textarea maxlength="1200" rows="5" id="message"></textarea></label><button class="primary" id="submit">Send feedback</button><div role="status" id="sent"></div>',
  );
  const key = crypto.randomUUID();
  $("submit").onclick = async () => {
    const content = $("message").value.trim();
    if (content.length < 3) {
      $("sent").textContent = "Please add a few words.";
      return;
    }
    $("submit").disabled = true;
    try {
      await api("feedback", {
        id: key,
        message: content,
        day: bundle.day,
        score: current.result.score,
        mode: mode === "base_me" ? "base" : "extra_patient",
        simulation: !!sim,
        category: $("category").value,
      });
      $("sheet").close();
      note("Feedback saved");
    } catch {
      if ($("sent")) {
        $("sent").textContent = "Unable to save. Please try again.";
        $("submit").disabled = false;
      }
    }
  };
};
function boot() {
  for (const id of ["copy", "settings", "alerts", "feedback"])
    $(id).disabled = true;

  mode =
    getCache("hq45:mode") === "extra_patient_me"
      ? "extra_patient_me"
      : "base_me";
  void refresh();
  setInterval(() => refresh(), 15 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      render();
      void refresh();
    }
  });
  window.addEventListener("online", () => refresh());
  let status = "";
  setInterval(() => {
    if (!bundle) return;
    const t = now(),
      key =
        et(t).day +
        "|" +
        sessions.findLastIndex((s) => s[2] <= t) +
        "|" +
        sessions.findLastIndex((s) => s[2] + 900 <= t) +
        "|" +
        sessions.findLastIndex((s) => s[1] <= t);
    if (status !== key) {
      render();
      if (status) void refresh();
      status = key;
    }
  }, 1000);
  if ("serviceWorker" in navigator && location.protocol === "https:")
    navigator.serviceWorker.register("/beta-sw.js").catch(() => {});
}
boot();
