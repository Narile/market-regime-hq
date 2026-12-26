// Presentation only. The engine supplies the decision, projection and NYSE clock.
const settlingText = "Awaiting Market Close Lock — Hold Current Allocation";
const signalNames = {
  move: "Cross-Asset Volatility Stress",
  gate: "10-Year Treasury Yield Trend",
  breadth: "Sector Breadth",
  calendar: "Election Cycle Seasonality",
  trend: "Equity Trend (S&P 500)",
  credit: "Credit Health (HY vs. IG)",
};
function readerText(value) {
  return String(value)
    .replaceAll("Core Base (ME)", "Month-End Regime Model")
    .replace(/Extra-Patient( \(ME\))?/gi, "Low-Turnover Sleeve")
    .replaceAll("extra_patient_me", "Low-Turnover Sleeve")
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
function transitionText(v, time, scenario) {
  const d = v.decision;
  if (v.mode !== "base_me" || scenario || v.health.stale || v.health.withdraw)
    return "";
  const target = d.pending?.share ?? v.result.projected_share_pct;
  const date = d.pending?.day ?? d.next_decision_date_et;
  const at = fillTime(date);
  if (
    target === d.share_in_force_pct ||
    !at ||
    time >= at ||
    (d.pending && d.pending.at !== at)
  )
    return "";
  return (
    "In force: " +
    d.share_in_force_pct +
    "% Equity until " +
    closeLabel(at) +
    " → " +
    (d.pending ? "Confirmed " : "Projected ") +
    target +
    "%"
  );
}
function renderAllocation(v) {
  const { decision: d, result: r, health: h } = v;
  const shadow = v.mode === "extra_patient_me";
  const pending = !sim && d.pending;
  $("sifModeLabel").textContent = shadow
    ? "Low-Turnover Sleeve"
    : h.withdraw
      ? "Allocation unavailable"
      : "Active Equity Allocation";
  $("modelLabel").textContent = shadow
    ? "Shadow Benchmark · Informational Only"
    : "Month-End Regime Model";
  $("modelWeight").textContent = shadow
    ? "Shadow Benchmark · Informational Only"
    : "Drives 100% of Portfolio Allocation within the 20% volatility-sensitive cohort";
  $("sifValue").innerHTML = h.withdraw
    ? '<span class="red">Withdrawn · Decision missing</span>'
    : d.share_in_force_pct + "%";
  $("sifValue").dataset.digits = String(d.share_in_force_pct).length;
  $("equityLabel").hidden = $("cashLabel").hidden = h.withdraw;
  $("equityLabel").textContent = shadow
    ? "Benchmark Equity Exposure"
    : "Current Equity Exposure";
  $("cashLabel").textContent = h.withdraw
    ? ""
    : 100 - d.share_in_force_pct + "% Cash Reserves (FDRXX)";
  $("sifDecided").textContent = d.decision_date_et;
  $("sifNext").textContent = d.next_decision_date_et;
  $("projectionTitle").textContent = sim
    ? "Scenario Projection"
    : pending
      ? "Confirmed Month-End Target"
      : "Next Month-End Projection";
  $("projSummary").innerHTML = pending
    ? "<strong>" + pending.share + "%</strong> Equity"
    : "<strong>" +
      r.projected_share_pct +
      "%</strong> Equity · " +
      r.lights +
      " of 2 signals";
  $("projectionNote").textContent = sim
    ? "Illustration Only · Not Active"
    : shadow
      ? "Shadow Benchmark · Informational Only"
      : h.stale
        ? "New Locks Suspended"
        : pending
          ? "Next Session Close · Not Yet Active"
          : "Pending Close · Not Yet Active";
  const line = transitionText(v, now(), sim);
  $("transitionLine").textContent = line;
  $("transitionLine").hidden = !line;
  $("transitionLine").classList.toggle(
    "order-day",
    !!pending || d.next_decision_date_et === v.date,
  );
}

// The live receipt is optional detail, never a second source of allocation state.
async function showVerification() {
  if (!current) return;
  const selected = eod;
  const id = dialog(
    "Market data verification",
    '<section id="verificationFeeds">' +
      verificationFeeds() +
      "</section>" +
      '<section class="receipt" id="receipt" aria-live="polite">Checking the ledger…</section>' +
      '<a class="action" href="/files/">Verification &amp; files</a>',
  );
  try {
    const response = await fetch("/api/ledger/verify", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error();
    const info = await response.json();
    if (dialogId !== id || !$("sheet").open) return;
    if (
      info?.verified !== true ||
      info.chain_valid !== true ||
      !Number.isSafeInteger(info.rows_verified) ||
      info.rows_verified < 1 ||
      typeof info.head_sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(info.head_sha256) ||
      info.latest?.row_sha256 !== info.head_sha256 ||
      !indexByDay.has(info.latest.reading_date_et) ||
      info.latest.reading_date_et > et(now()).day
    )
      throw Error();
    const last = info.latest;
    $("receipt").innerHTML =
      "<h3>Latest sealed ledger entry</h3>" +
      row("Reading", last.reading_date_et) +
      row("Rows verified", info.rows_verified) +
      badge("SHA-256 verified", "green") +
      "<code>" +
      esc(info.head_sha256) +
      "</code>" +
      (selected?.day !== last.reading_date_et || selected !== eod
        ? para(
            "The ledger and current feed are separate checks. This hash covers the sealed entry dated above.",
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
      ? row(
          "Maximum difference · SPY, HYG, LQD",
          String(eod.max_core_bps) + " bps",
        )
      : "") +
    row("Calculation engine", "v" + VERSION)
  );
}
