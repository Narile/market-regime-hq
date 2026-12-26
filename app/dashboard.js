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
  "Red Core + T65 >80%",
];
const fixture = spec.qa_parity_test_vectors;
const storeKey = "regime:465:verified";
let bundle,
  mode = "base_me",
  sim = null,
  current,
  eod = null,
  eodRetry,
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
function eodLabel(data) {
  switch (data?.state) {
    case "verified":
      return (
        "Dual-Feed Verified (Yahoo + Tiingo) · max " +
        fmt(data.max_core_bps) +
        " bps"
      );
    case "unconfigured":
      return "Tiingo key not configured — single-feed mode";
    case "waiting":
      return "1-Feed (Yahoo only) · Awaiting EOD check";
    case "checking":
      return "Checking EOD prices…";
    case "warning":
      return "Yahoo + Tiingo · Check required";
    case "single":
      return "1-Feed (Yahoo only)";
    default:
      return "EOD check unavailable";
  }
}
function renderEod() {
  const el = $("eodStatus");
  el.hidden = false;
  const verified = eod?.state === "verified";
  el.textContent = eodLabel(eod) + (verified ? " · " + eod.day + " EOD" : "");
  el.className =
    "pill " +
    (verified ? "green" : eod?.state === "checking" ? "sky" : "amber");
}
function eodDetails() {
  return (
    row("ETF cross-check", eodLabel(eod)) +
    (eod?.checked_at
      ? row("Checked", eod.day + " · " + prettyTime(eod.checked_at))
      : "") +
    (eod?.checks
      ? "<details><summary>Adjusted close differences · 12 ETFs</summary>" +
        para(
          "Absolute difference from Tiingo. Verify Core differences above 10 bps and sector differences above 25 bps.",
        ) +
        eod.checks
          .map((c) =>
            row(
              c.symbol + (c.pending.length ? " · Ex-dividend pending" : ""),
              c.bps == null
                ? "Unavailable"
                : fmt(c.bps, 3) + " bps" + (c.divergent ? " · Verify" : ""),
            ),
          )
          .join("") +
        "</details>"
      : "")
  );
}
function warningBar(v) {
  const w = $("warnings");
  w.hidden = !v.warnings.length;
  w.innerHTML = v.warnings
    .map(
      (t) =>
        '<div class="warning' +
        (t.startsWith("SIMULATOR") ||
        t.startsWith("NEAR-TIE") ||
        t.startsWith("EX-DIV")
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
function t11Card(s, r, diagnostics, sim) {
  const missing = r.move_status.endsWith("MISSING");
  const active =
    r.move_status === T11_ACTIVE || r.move_status === T11_NEUTRALIZED;
  const count = diagnostics.radar?.move?.gaps?.length;
  return (
    head(
      "T11 · VIX / MOVE",
      r.move_status,
      missing || r.move_status === "DANGER" ? "red" : active ? "amber" : "sky",
    ) +
    (active ? para("Shadow-Tracked Radar · 0% Live Weight") : "") +
    row("VIX vs. 756d MA", fmt(s.vix) + " vs. " + fmt(s.vixMA)) +
    row("MOVE vs. 756d MA", fmt(s.move) + " vs. " + fmt(s.moveMA)) +
    (active
      ? para(
          sim
            ? r.t11_days_left +
                " sessions left including today · " +
                (r.t11_tailwind
                  ? "T65 clear · conditional tailwind."
                  : "Rate stress · no tailwind.")
            : r.t11SessionsRemaining +
                (r.t11SessionsRemaining === 1
                  ? " session left"
                  : " sessions left") +
                " (started " +
                r.t11Start +
                (r.t11LastTrigger && r.t11LastTrigger !== r.t11Start
                  ? " · last re-triggered " + r.t11LastTrigger
                  : "") +
                ")" +
                (r.t11_tailwind ? " · T65 clear · conditional tailwind" : ""),
        )
      : "") +
    (!sim && count
      ? para(
          count +
            " MOVE " +
            (count === 1 ? "gap" : "gaps") +
            " in 252 sessions · radar only.",
        )
      : "") +
    para(
      "Informational only. Supplied study attributes most of T11's edge to calm ^MOVE alone.",
    )
  );
}
function render() {
  if (!bundle) return;
  if (breadth && breadth.day !== closingSession()) breadth = null;
  current = viewOf(bundle, mode, now(), sim);
  if (quarantineReason)
    current.warnings.unshift(
      "DATA QUARANTINED — INVALID PAYLOAD · " + quarantineReason,
    );
  if (
    eod?.state === "verified" &&
    (bundle.hold ||
      bundle.issues.length ||
      !breadth ||
      breadthFromCache ||
      bundle.offline ||
      !bundle.locked ||
      bundle.day !== eod.day ||
      eod.day !== closingSession() ||
      (!sim && current.health.stale))
  )
    eod = { state: "single" };
  renderEod();
  if (eod?.divergent?.length)
    current.warnings.push(
      "DATA DIVERGENCE — VERIFY BEFORE T+1 · " + eod.divergent.join(", "),
    );
  if (eod?.pending?.length)
    current.warnings.push("EX-DIV SYNC PENDING · " + eod.pending.join(", "));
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
  $("sifModeLabel").textContent = ep
    ? "Extra-Patient (ME) · Parallel only · Base governs"
    : "Confirmed · Core Base (ME) · Live authority";
  $("sifValue").innerHTML = h.withdraw
    ? '<span class="red">Withdrawn · Decision missing</span>'
    : d.share_in_force_pct +
      "% Equity <span>/ " +
      (100 - d.share_in_force_pct) +
      "% FDRXX<small> (Fidelity Government Cash Reserves)</small></span>";
  $("sifDecided").textContent = d.decision_date_et;
  $("sifNext").textContent = d.next_decision_date_et;
  $("fill").textContent = h.withdraw
    ? "Waiting for a verified month-end reading."
    : h.stale
      ? "New locks suspended. Last confirmed share retained."
      : ep
        ? "Parallel tracking only. Base governs live execution. " +
          executionText(d)
        : executionText(d);
  $("projSummary").textContent =
    r.lights + " of 2 lights on · Projected " + r.projected_share_pct + "%";
  $("projDetail").textContent = sim
    ? "Invented inputs. The confirmed share above stays unchanged."
    : h.stale
      ? "Last available reading. Check the data warning before using it."
      : d.pending
        ? "The confirmed share takes effect at the T+1 close."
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
        ? "Passes on at least 26 of 126 sessions."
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
      : eod?.state === "verified" && eod.day === bundle.day
        ? "Yahoo + Tiingo · Adjusted closes · iShares ex-dates verified"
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
    r.t18
      ? "Score floor only · 0/15"
      : r.t62
        ? "Year 3 Jan–Jun · 15/15"
        : "Neutral · 10/15",
  );
  $("yearFlag").textContent = "T62 · Year 3 · " + cycleLabel(v.date);
  $("yearFlag").className = "pill " + (r.t62 ? "green" : "inactive");
  $("sepFlag").textContent = "T18 · September · " + (r.t18 ? "VETO" : "OFF");
  $("sepFlag").className = "pill " + (r.t18 ? "amber" : "inactive");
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
      "Non-binding context · 0% weight. Not an operational crash alarm. Shadow signal only when one light is on and the range position exceeds 80%.",
    );
  $("move").innerHTML = t11Card(s, r, diagnostics, !!sim);
  renderBreadth();
  if ($("sheet").open) context();
}
// Breadth is a completed-session observation, independent of both execution modes.
const sectorNames = {
  XLB: "Materials",
  XLE: "Energy",
  XLF: "Financials",
  XLI: "Industrials",
  XLK: "Technology",
  XLP: "Consumer staples",
  XLU: "Utilities",
  XLV: "Health care",
  XLY: "Consumer discretionary",
};
let breadth = null,
  breadthBusy = false,
  breadthFromCache = false;
const breadthKey = "regime:465:breadth";
function renderBreadth() {
  const b = breadth;
  const ok = Number.isInteger(b?.count);
  const label = ok ? b.state : breadthBusy ? "CHECKING" : "UNAVAILABLE";
  const incomplete = b?.missing?.length
    ? "Missing · " + b.missing.join(", ")
    : "Waiting for all nine closes";
  const parts =
    b?.sectors
      ?.map(
        (x) =>
          '<span class="' +
          (x.above == null ? "absent" : x.above ? "above" : "") +
          '"></span>',
      )
      .join("") || "";
  const day = b?.day
    ? (breadthFromCache ? "Cached · " : sim ? "Observed · " : "Close · ") +
      b.day +
      " ET"
    : "Sector closes";
  $("breadth").innerHTML =
    head(
      spec.c06.title,
      label,
      label === "WASHOUT" ? "amber" : label === "NORMAL" ? "sky" : "inactive",
    ) +
    value(ok ? b.count + " / 9 > 50-DMA" : "— / 9 > 50-DMA") +
    (parts
      ? '<span aria-hidden="true" class="sector-bars">' + parts + "</span>"
      : "") +
    row(day, "0 pts") +
    (ok
      ? para(
          b.sectors
            .filter((x) => x.above)
            .map((x) => x.symbol)
            .join(" · ") || "None above average",
        )
      : para(incomplete)) +
    para(spec.c06.caption) +
    '<span class="continuity">9 legacy SPDRs (1998+ continuity; excludes post-2015 XLRE and post-2018 XLC)</span>';
  $("breadth").disabled = !b;
}
$("breadth").onclick = () => {
  const b = breadth;
  if (!b) return;
  const rows = b.sectors
    .map((x) => {
      const flag =
        x.above == null
          ? "Missing"
          : x.above
            ? "Above"
            : x.close === x.sma50
              ? "Equal"
              : "Below";
      return (
        '<tr><th scope="row">' +
        esc(x.symbol) +
        "<small>" +
        esc(sectorNames[x.symbol]) +
        "</small></th><td>" +
        fmt(x.close) +
        "</td><td>" +
        fmt(x.sma50, 4) +
        '</td><td class="' +
        (x.above ? "sky" : "") +
        '">' +
        flag +
        "</td></tr>"
      );
    })
    .join("");
  dialog(
    spec.c06.title,
    row((breadthFromCache ? "Cached · " : "") + b.source, b.day + " ET") +
      head(
        b.count === null ? "No complete reading" : b.count + " / 9 > 50-DMA",
        b.state,
        b.state === "NORMAL" ? "sky" : "amber",
      ) +
      para(
        "Each average includes the latest completed session. Only a close strictly above the unrounded 50-day average counts. Zero or one above is a washout.",
      ) +
      '<table class="sector-table"><thead><tr><th scope="col">ETF</th><th scope="col">Close</th><th scope="col">50-DMA</th><th scope="col">Status</th></tr></thead><tbody>' +
      rows +
      "</tbody></table>" +
      para(
        "Observed data · 0 points · No change to Share in Force. Simulator inputs do not affect this reading.",
      ) +
      para(spec.c06.caption),
  );
};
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
  const primary = [
    "sector-breadth",
    "eod-cross-check",
    "regime-snapshot",
  ].includes(path);
  try {
    const data = await resp.json();
    if (primary) return data;
    if (path.startsWith("chart/")) {
      fields(data, ["recent"], "Chart fields");
      check(
        Array.isArray(data.recent) &&
          data.recent.length <= 252 &&
          data.recent.every(
            (point, i) =>
              Array.isArray(point) &&
              point.length === 2 &&
              indexByDay.has(point[0]) &&
              point[0] <= et(now()).day &&
              (!i || data.recent[i - 1][0] < point[0]) &&
              (Number.isFinite(point[1]) ||
                (path === "chart/T11" && point[1] === null)),
          ),
        "Chart series",
      );
    } else if (path === "alerts" || path === "alert-preview") {
      const validChanges = (c) =>
        Array.isArray(c) &&
        c.every((x) =>
          ["signal", "before", "after", "reading"].every(
            (k) => typeof x?.[k] === "string",
          ),
        );
      check(
        indexByDay.has(data.day) && data.day <= et(now()).day,
        "Alert date",
      );
      if (path === "alert-preview")
        check(validChanges(data.changes), "Preview events");
      else
        check(
          Array.isArray(data.events) &&
            data.events.every(
              (x) =>
                typeof x?.phase === "string" &&
                typeof x.day === "string" &&
                x.day <= et(now()).day &&
                validChanges(x.changes),
            ) &&
            Array.isArray(data.channels) &&
            data.channels.every((x) => typeof x === "string") &&
            typeof data.paused === "boolean" &&
            data.watch &&
            Object.values(data.watch).every((x) => typeof x === "string"),
          "Regime alerts",
        );
    } else if (path === "feedback")
      check(data?.ok === true, "Feedback response");
    else
      check(
        path === "vendor-review" &&
          data?.verified === true &&
          data.day === post.day,
        "Vendor review",
      );
    return data;
  } catch (e) {
    const error = e.invalidPayload
      ? e
      : Object.assign(Error(path + " JSON"), { invalidPayload: true });
    if (!primary) {
      quarantine(error.message);
      render();
    }
    throw error;
  }
}
const closingSession = () => sessions.findLast((r) => r[2] + 900 <= now())?.[0];
let lastValid = null,
  quarantineReason = "",
  liveMode = "base_me";
function quarantine(reason) {
  quarantineReason = reason;
  bundle = { ...(lastValid || fallback), suspended: true };
  eod = { state: "single" };
}
async function refresh(manual = false) {
  if (syncing) return;
  syncing = true;
  clearTimeout(eodRetry);
  $("sync").disabled = true;
  breadthBusy = true;
  const [live, comparison, sectors] = await Promise.allSettled(
    ["regime-snapshot", "eod-cross-check", "sector-breadth"].map((p) => api(p)),
  );
  const day = closingSession();
  let candidate,
    verified,
    computed,
    failed = "";
  const test = (res, fn) => {
    if (res.status === "rejected") {
      if (res.reason?.invalidPayload) failed ||= res.reason.message;
      return;
    }
    try {
      return fn(res.value);
    } catch (e) {
      failed ||= e.invalidPayload ? e.message : "response schema";
    }
  };
  try {
    candidate = test(live, (b) => {
      validateSnapshot(b, now(), lastValid);
      check(b.mode === "base_me", "Unexpected authority");
      const issue = b.issues.find((x) => x.startsWith("DATA QUARANTINED"));
      check(!issue, issue?.split(" · ").at(-1));
      return b;
    });
    verified = test(comparison, (q) => {
      check(
        !q?.quarantine,
        typeof q?.quarantine === "string" ? q.quarantine : "ETF evidence",
      );
      return validateComparison(q, day, now());
    });
    computed = test(sectors, (b) => {
      if (b?.checking === true && b.day === day && !b.sectors) return null;
      return recount(b, day);
    });
    breadth = computed || null;
    breadthFromCache = false;
    if (!computed && sectors.status === "rejected" && !failed) {
      try {
        const saved = JSON.parse(getCache(breadthKey));
        if (saved?.day === day) {
          breadth = recount(saved, day);
          breadthFromCache = true;
        }
      } catch {
        failed = "Cached sector data";
      }
    }
    if (comparison.status === "fulfilled" && !verified) {
      const rows = comparison.value?.checks;
      if (
        !Array.isArray(rows) ||
        sectorsExpected.some(
          (symbol) =>
            !rows.some((q) => q?.symbol === symbol && sameSession(q, day)),
        )
      )
        breadth = null;
    }
    if (failed || (!candidate && quarantineReason)) {
      quarantine(failed || quarantineReason);
    } else {
      quarantineReason = "";
      if (candidate) {
        lastValid = candidate;
        bundle = candidate;
        cache(storeKey, JSON.stringify(candidate));
      } else {
        bundle = { ...(lastValid || fallback), offline: true };
        if (!lastValid)
          bundle.issues = ["Reference data only · connection unavailable"];
      }
      if (computed) cache(breadthKey, JSON.stringify(computed));
      eod = verified || { state: "single" };
      if (manual)
        note(
          candidate
            ? "Reading checked · " + candidate.day
            : "Showing the last available reading.",
        );
    }
    if (
      verified?.state === "checking" ||
      computed === null ||
      candidate?.refreshing
    )
      eodRetry = setTimeout(() => refresh(), 8000);
    else if (!verified || !computed)
      eodRetry = setTimeout(() => refresh(), 60000);
  } finally {
    breadthBusy = false;
    syncing = false;
    $("sync").disabled = false;
    if (!sim && !$("editor").hidden && !$("simError").textContent)
      populateLive();
    if (sim && !sim.stale && matchesLive(sim.inputs)) {
      sim = null;
      populateLive();
    }
    render();
  }
}
function setMode(m) {
  mode = m;
  if (!sim) liveMode = m;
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
function closeSheet() {
  if ($("sheet").open) {
    dialogId++;
    $("sheet").close();
  }
}
$("dismiss").onclick = closeSheet;
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("sheet").open) {
    event.preventDefault();
    closeSheet();
  }
});
$("sheet").addEventListener("click", (e) => {
  if (e.target === $("sheet")) {
    const b = e.target.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      closeSheet();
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
      para(
        "The radar is informational. It contributes no points. September applies the score floor within the current tier and leaves Share in Force unchanged.",
      ),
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
  ["vixMA", "VIX 756d MA"],
  ["move", "MOVE"],
  ["moveMA", "MOVE 756d MA"],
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
// Round the presentation only. Reading the editor must never move a boundary.
const originals = new WeakMap();
function formatInput(input, value) {
  const precision = ["in_credit", "in_credit_sma200"].includes(input.id)
    ? 4
    : 2;
  input.value = Number.isFinite(value) ? value.toFixed(precision) : "";
  originals.set(input, { display: input.value, exact: value ?? null });
}
function fieldNumber(input) {
  const saved = originals.get(input);
  if (saved?.display === input.value) return saved.exact;
  return input.value === "" ? null : Number(input.value);
}
$("fields").addEventListener("focusout", (event) => {
  const input = event.target;
  if (input.type === "number" && input.validity.valid)
    formatInput(input, fieldNumber(input));
});
function populate(s) {
  const vals = {
    ...s,
    date: s.day ?? s.date,
    spy_sma200: s.sma ?? s.spy_sma200,
    t65_pct: s.t65 ?? s.t65_pct,
  };
  $("basis").value = s.ratioInput ? "ratio" : "tr";
  for (const key of ids) {
    const input = $("in_" + key);
    if (key === "date") input.value = vals[key] ?? "";
    else formatInput(input, vals[key]);
  }
}
function matchesLive(s) {
  return (
    !s.ratioInput &&
    [
      "day",
      "spy",
      "sma",
      "epPct",
      "hyg",
      "lqd",
      "t65",
      "vix",
      "vixMA",
      "move",
      "moveMA",
    ].every((k) => (s[k] ?? null) === (bundle.inputs[k] ?? null))
  );
}
function populateLive() {
  populate({
    ...bundle.inputs,
    credit: fixture[0].credit,
    credit_sma200: fixture[0].credit_sma200,
  });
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
      v[k] = k === "date" ? inp.value : fieldNumber(inp);
  }
  try {
    ensure(["date", "spy_sma200", "t65_pct"].every((k) => v[k] != null));
    const candidate = simulation(v, bundle.inputs);
    sim = matchesLive(candidate.inputs) ? null : candidate;
    $("simError").textContent = "";
  } catch {
    $("simError").textContent =
      "Check the date, positive prices and input ranges. The previous scenario remains displayed.";
  }
  render();
}
function begin() {
  if (!bundle) return;
  if (!sim) populateLive();
  $("editor").hidden = false;
  $("edit").textContent = "Hide inputs";
  edit();
}
function reset() {
  sim = null;
  mode = liveMode;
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
$("fields").oninput = (event) => {
  const input = event.target;
  originals.delete(input);
  // Re-entering a displayed live value must restore its unrounded source.
  // Keep truly distinct edits at full precision, even after focusout.
  if (input.type === "number" && input.value !== "") {
    const key = input.id.slice(3);
    const real =
      bundle.inputs[{ spy_sma200: "sma", t65_pct: "t65" }[key] || key];
    if (
      Number.isFinite(real) &&
      Number(input.value) === Number(real.toFixed(2))
    )
      originals.set(input, { display: input.value, exact: real });
  }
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
  sim ??= { inputs: { ...bundle.inputs } };
  sim.stale = true;
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
};
$("moveTest").onclick = () => {
  begin();
  $("in_move").value = "";
  edit();
  $("move").focus();
};
// Parse the last actual CSV record, including escaped JSON and quoted notes.
// The tail query uses the same column order and serializer as a full download.
function ledgerTail(text) {
  const records = [];
  let line = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      line.push(field);
      field = "";
      if (c === "\n") {
        records.push(line);
        line = [];
      }
    } else if (quoted || c !== "\r") field += c;
  }
  const [keys, data] = records;
  ensure(!quoted && records.length === 2 && keys.length === data.length);
  return Object.fromEntries(keys.map((k, i) => [k, data[i]]));
}
async function verifyHeader() {
  const response = await fetch("/api/ledger.csv?latest=1", {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  ensure(response.ok);
  const last = ledgerTail(await response.text());
  const pill = $("eodStatus").textContent;
  const dual = pill.startsWith("Dual-Feed Verified (Yahoo + Tiingo)");
  const warning = pill.startsWith("Yahoo + Tiingo · Check required");
  const single =
    pill.startsWith("1-Feed (Yahoo only)") ||
    pill.startsWith("Tiingo key not configured");
  const version = document.querySelector(".brand h1 small").textContent;
  return (
    (dual || warning || single) &&
    !$("eodStatus").hidden &&
    last.reading_date_et === eod?.day &&
    last.version === VERSION &&
    "v" + last.version === version &&
    last.vendors === (single ? "yahoo" : "yahoo+tiingo") &&
    last.indexVendor === "yahoo" &&
    last.crossCheckStatus ===
      (dual ? "verified" : warning ? "divergence" : "1-feed-degraded") &&
    (!dual ||
      (last.maxCrossCheckBps !== "" &&
        pill.includes("max " + fmt(Number(last.maxCrossCheckBps)) + " bps")))
  );
}
$("qa").onclick = async () => {
  $("qa").disabled = true;
  $("qaResult").hidden = false;
  $("qaResult").textContent = "Checking the latest ledger entry…";
  let matches = false;
  try {
    matches = await verifyHeader();
  } catch {
    /* No pass without an actual CSV. */
  } finally {
    $("qa").disabled = false;
  }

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
  // A4 exercises both missing data and the actual card with a calm latest close.
  const calm = { ...fallback.inputs, vix: 14.82 };
  const hold = model(calm);
  const panel = document.createElement("div");
  panel.innerHTML = t11Card(calm, hold, fallback.diagnostics, false);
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
        (current.health.stale ||
          mode === "extra_patient_me" ||
          $("fill").textContent === executionText(current.decision)) &&
        executionText(test.decision).includes("T+1 close, 3:45–3:55 PM ET") &&
        test.decision.share_in_force_pct === 0 &&
        viewOf(fallback, modes[1], t).decision.share_in_force_pct === 50,
    ],
    [
      "A2 · Display terms",
      summary(test).includes("T+1 close, 3:45–3:55 PM ET") &&
        !/\b(OPEN|BLOCKED|STANDBY|CARRY MODE|TIGHTENING|Constructive|Full Risk-On|Macro Overlay|T63|T02|Vol-Target Washout|Volatility washout|Momentum thrust|Max RV|SPY 28d)\b/i.test(
          display,
        ),
    ],
    [
      "A3 · First missed close · A4 · Missing MOVE and T11 hold after calm VIX",
      stale.health.missed === 1 &&
        !stale.health.withdraw &&
        summary(stale).startsWith("STALE — NEW LOCKS SUSPENDED") &&
        move.result.move_status === "MOVE MISSING" &&
        hold.vix_gap < 0 &&
        hold.t11SessionsElapsed === 10 &&
        panel.querySelector(".pill")?.textContent === "ACTIVE (63d)" &&
        panel.textContent.includes(
          "53 sessions left (started 2026-12-10 · last re-triggered 2026-12-16)",
        ),
    ],
    ["Ledger CSV · Version, vendors and status match header", matches],
  );
  const count = checks.filter((c) => c[1]).length;
  $("qaResult").hidden = false;
  $("qaResult").textContent =
    count +
    "/10 dashboard checks passed. " +
    (matches
      ? "See Verification & files for the two backend checks."
      : "The latest settlement is unavailable or differs from the live header. Check Verification & files for write times.") +
    "\n" +
    checks.map((c) => (c[1] ? "✓ " : "× ") + c[0]).join("   ");
};
const labels = {
  CORE_TREND: "SPY vs. 200-day SMA",
  EP: "Extra-Patient · 126 sessions",
  CORE_CREDIT: "Hedged credit return",
  T65: "10Y range position",
  T11: "T11 · VIX / MOVE",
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
  const suffix = key === "T11" ? "" : "%";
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
        T11: "Each average uses the index’s latest 756 published closes. A VIX gap above 5 with MOVE below its average starts a 63-session hold. Repeat triggers do not extend it. A VIX gap above 5 and MOVE gap above 15 signals danger. A 10Y range position above 80% neutralizes the live tailwind. This radar adds zero points and never changes Share in Force.",
        T65: "Non-binding context · 0% weight. Not an operational crash alarm. The latest yield must be from the same NYSE session and before that session’s closing bell. Above 80% is stress. Only a split Core triggers the shadow signal.",
        CORE_CREDIT:
          "The calculation uses dividend-adjusted 63-session returns. Credit passes only when HYG minus 0.42 × LQD is positive.",
        CORE_TREND:
          "SPY must close at or above its 200-session moving average.",
        EP: "At least 26 of 126 sessions must close at or above the 200-day average.",
      };
      const id = dialog(
        labels[key],
        para(extras[key]) +
          (key === "T11"
            ? row(
                "VIX gap",
                Number.isFinite(current.result.vix_gap)
                  ? signed(current.result.vix_gap)
                  : "Unavailable",
              ) +
              row(
                "MOVE gap",
                Number.isFinite(current.result.move_gap)
                  ? signed(current.result.move_gap)
                  : "Unavailable",
              ) +
              (bundle.diagnostics.radar?.move?.gaps?.length
                ? para(
                    "MOVE gaps in the past 252 sessions · " +
                      bundle.diagnostics.radar.move.gaps.join(", ") +
                      ". These gaps affect the radar only.",
                  )
                : "") +
              "<h3>MOVE · 1 year</h3>"
            : "") +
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
      eodDetails() +
      row("Near-tie quotes", "Yahoo Finance + Tiingo EOD") +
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
            [
              bundle.hold.details.secondary.source === "Tiingo EOD"
                ? "Tiingo"
                : "Nasdaq",
              bundle.hold.details.secondary,
            ],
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

  mode = liveMode;
  const saved = getCache(storeKey);
  if (saved) {
    try {
      lastValid = validateSnapshot(JSON.parse(saved), now());
    } catch (e) {
      quarantine(e.invalidPayload ? e.message : "Cached snapshot");
    }
  }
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
