// Presentation only. The engine supplies the decision, projection and NYSE clock.
const settlingText = "Awaiting Market Close Lock — Hold Current Allocation";
const signalNames = {
  move: "Volatility Divergence (VIX/MOVE)",
  gate: "10-Year Rate Stress",
  breadth: "Sector Breadth Washout",
  calendar: "Calendar Seasonality",
};
function readerText(value) {
  return String(value)
    .replace(
      /\bFDRXX\b(?: \(Fidelity Government Cash Reserves\))?/gi,
      "Short-Term Treasury Bills",
    )
    .replaceAll("Core Base (ME)", "Month-End model")
    .replace(/\b(?:Core )?Base\b/g,"Month-End")
    .replace(/Extra-Patient( \(ME\))?/gi, "Low-Turnover Model")
    .replaceAll("extra_patient_me", "Low-Turnover Model")
    .replaceAll("base_me", "Month-End Regime Model")
    .replaceAll("NEUTRALIZED BY T65", "NEUTRALIZED BY RATES")
    .replace(/\bT65\b/gi, signalNames.gate)
    .replace(/\bT11\b/gi, signalNames.move)
    .replace(/\bC06\b/gi, signalNames.breadth)
    .replace(/\bT62\b/gi, signalNames.calendar)
    .replace(/\bT18\b/gi, "September");
}

function closeLabel(at) {
  const date = new Date(at * 1000);
  const format = (options) =>
    date.toLocaleString("en-US", { timeZone: "America/New_York", ...options });
  return (
    format({ weekday: "short", month: "short", day: "numeric" }) +
    " close (" +
    format({ hour: "numeric", minute: "2-digit", hour12: true }) +
    " ET)"
  );
}

// Only soften the routine first missed lock on a regular NYSE session.
// An older omission, a data hold or a validation problem keeps its warning.
function settlingClose(v, source, time, scenario) {
  const h = v.health;
  if (
    scenario ||
    !h.stale ||
    h.withdraw ||
    h.missed !== 1 ||
    h.issues.length ||
    source.hold ||
    source.suspended ||
    source.offline ||
    source.lastLocked == null
  )
    return false;
  const today = sessions[indexByDay.get(et(time).day)];
  return (
    !!today &&
    today[2] - today[1] === 23400 &&
    time >= today[2] &&
    time < today[2] + 1800 &&
    source.lastLocked === sessions[indexByDay.get(today[0]) - 1]?.[0]
  );
}
function displayWarning(message, waiting) {
  return waiting && message.startsWith("STALE — NEW LOCKS SUSPENDED")
    ? settlingText
    : readerText(message);
}
// Formatting applies only to the card. Keep the full dates on semantic time elements.
const monthDay = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});
function shortDate(day) {
  return day ? monthDay.format(new Date(day + "T00:00:00Z")) : "—";
}
function setCardDate(id, day) {
  const el = $(id);
  el.dateTime = day || "";
  el.textContent = shortDate(day);
}
function effectiveCloseText(v, time, scenario) {
  if (scenario) return "Illustration Only · Not Active";
  if (v.withheld) return "Hold prior allocation";
  if (v.mode !== (v.governingPolicy ?? "base_me"))
    return "Shadow Benchmark · Informational Only";
  const effective = fillTime(v.decision.decision_date_et);
  if (effective && time >= effective && et(time).day === et(effective).day)
    return "Model Target Effective (Assumes Execution)";
  if (v.health.stale || v.health.withdraw) return "New Locks Suspended";
  const d = v.decision;
  const at = fillTime(d.pending?.day ?? d.next_decision_date_et);
  if (!at || time >= at || (d.pending && d.pending.at !== at))
    return "Awaiting confirmation";
  return "Effective " + closeLabel(at);
}
function renderAllocation(v) {
  const { decision: d, result: r, health: h } = v;
  const shadow = v.mode !== (v.governingPolicy ?? "base_me");
  const pending = !sim && d.pending;
  const share = d.share_in_force_pct;
  $("sifModeLabel").textContent = h.withdraw
    ? "Allocation unavailable"
    : v.withheld
      ? "Prior allocation"
      : shadow
        ? "Parallel allocation"
        : "Current allocation";
  $("modelWeight").textContent = shadow
    ? "Shadow Benchmark · 0% Live Weight"
    : "100% Allocation Weight";
  // Reflect the confirmed share alone. A missing decision has no posture.
  for (const id of ["posture", "allocationSplit", "allocationBar"])
    $(id).hidden = h.withdraw;
  $("sifValue").textContent = h.withdraw ? "" : share + "%";
  $("cashLabel").textContent = h.withdraw ? "" : 100 - share + "%";
  $("allocationBar").style.setProperty(
    "--confirmed-equity",
    h.withdraw ? "" : share + "%",
  );
  const posture = {
    0: ["OUT OF MARKET", "red"],
    50: ["HALF INVESTED", "amber"],
    100: ["FULLY INVESTED", "green"],
  }[share];
  $("posture").textContent = h.withdraw ? "" : posture[0];
  $("posture").className = h.withdraw ? "pill" : "pill " + posture[1];
  setCardDate("sifDecided", d.decision_date_et);
  setCardDate("sifNext", d.next_decision_date_et);
  $("projectionTitle").textContent = sim
    ? "Scenario Projection"
    : v.withheld
      ? "Decision withheld"
      : pending
        ? "Confirmed Target"
        : "Next Month-End";
  const projected = sim ? r.projected_share_pct : pending ? pending.share : activeBrief.projection;
  $("projectedPct").textContent = projected == null ? "" : projected + "%";
  $("projectedCash").textContent = projected == null ? "" : 100 - projected + "%";
  $("signalCount").textContent = pending
    ? "Pending close"
    : r.lights + " of 2 signals";
  $("projectionNote").textContent = effectiveCloseText(v, now(), sim);
}

// Collapsing the tools never changes the selected scenario or resets the editor.
function setSimulatorExpanded(expanded) {
  const toggle = $("simToggle"),
    panel = $("sim");
  toggle.setAttribute("aria-expanded", String(expanded));
  panel.hidden = !expanded;
  if (expanded) {
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)")
      .matches;
    panel.scrollIntoView({
      block: "nearest",
      behavior: smooth ? "smooth" : "instant",
    });
  } else {
    toggle.focus({ preventScroll: true });
  }
}

// The live receipt is optional detail, never a second source of allocation state.
async function showVerification() {
  if (!current) return dialog("Market data verification", para(feedScope()));
  if (clientView()) return clientVerification();
  const selected = eod;
  const id = dialog(
    "Market data verification",
    '<div id="closeIssues"></div><section id="verificationFeeds">' +
      verificationFeeds() +
      "</section>" +
      '<section class="receipt" id="receipt" aria-live="polite">Checking the ledger…</section>' +
      '<a class="action" href="/files/">Verification &amp; files</a>',
  );
  try {
    const info = await verifiedLedger();
    if (dialogId !== id || !$("sheet").open) return;
    const last = info.latest;
    $("receipt").innerHTML =
      "<h3>Latest governing ledger entry</h3>" +
      row("Reading", last.reading_date_et) +
      row("Governing policy", "Month-End only") +
      (info.latestGoverning
        ? row(
            "Governing entry",
            "#" + info.latestGoverning.row_id + " · Month-End",
          )
        : "") +
      (info.latestShadow
        ? row(
            "Comparison only",
            "#" + info.latestShadow.row_id + " · Low-Turnover",
          )
        : "") +
      row("Settlement engine", "v" + last.version) +
      row("Rows verified", info.rows_verified + " / " + info.rows) +
      badge("SHA-256 verified", "green") +
      "<p>Governing entry seal</p><code>" + esc(last.row_sha256) +
      "</code><p>Chain head · #" + esc(info.chain_head.row_id) + "</p><code>" +
      esc(info.head_sha256) +
      "</code>" +
      (selected?.day !== last.reading_date_et || selected !== eod
        ? para(
            "The ledger and current feed are separate checks. The chain head includes the latest comparison entry.",
          )
        : "");
  } catch {
    if (dialogId === id && $("sheet").open)
      $("receipt").innerHTML =
        badge("Ledger verification unavailable", "amber") +
        para(
          "The feed comparison cannot verify a ledger receipt. Check Verification & files.",
        );
  }
}
function verificationFeeds() {
  return (
    "<h3>Daily close comparison</h3>" +
    row("Reading", eod?.day || bundle.day) +
    eodDetails() +
    (Number.isFinite(eod?.max_core_bps)
      ? row("Maximum difference · SPY, HYG, LQD", feedBps(eod.max_core_bps))
      : "") +
    row("Calculation engine", spec.engineVersion) +
    row("Interface", spec.uiVersion)
  );
}

async function verifiedLedger() {
  const response = await fetch("/api/ledger/verify", {
    cache: "no-store",
    signal: hqDeadline(12000),
  });
  if (!response.ok) throw Error();
  const info = await response.json();

  if (
    info?.verified !== true ||
    info.chain_valid !== true ||
    !Number.isSafeInteger(info.rows_verified) ||
    info.rows_verified < 1 ||
    info.rows_verified !== info.rows ||
    typeof info.head_sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(info.head_sha256) ||
    info.chain_head?.row_sha256 !== info.head_sha256 ||
    info.latest?.mode !== "base_me" ||
    info.latest.row_sha256 !== info.latestGoverning?.row_sha256 ||
    !/^[a-f0-9]{64}$/.test(info.latest.row_sha256) ||
    !indexByDay.has(info.latest.reading_date_et) ||
    info.latest.reading_date_et > et(now()).day
  )
    throw Error();
  return info;
}
