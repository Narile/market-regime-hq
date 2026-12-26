// Shared boundary checks. A return is signed. Its two adjusted price anchors
// are positive, and must reproduce that return before either light is used.
const coreSymbols = ["SPY", "HYG", "LQD"];
const sectorsExpected = (
  spec.c06 || spec.tier_3_tactical_radar_info_only.signals.c06
).symbols;
const twelve = [...coreSymbols, ...sectorsExpected];
const positive = (n) => Number.isFinite(n) && n > 0;
const shareValid = (n) => [0, 50, 100].includes(n);
const instant = (s) =>
  typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(s)
    ? Date.parse(s) / 1000
    : NaN;
function check(ok, name) {
  if (!ok) throw Object.assign(new Error(name), { invalidPayload: true });
}
function fields(obj, allowed, name) {
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => allowed.includes(k)),
    name,
  );
}
const inputKeys =
  "day spy sma epPct epPassCount hyg lqd t65 y10 vix move vixMA moveMA t11Start t11LastTrigger t11SessionsElapsed t11SessionsRemaining".split(
    " ",
  );
function validateInputs(s, d, day) {
  fields(s, inputKeys, "Core input fields");
  fields(
    d,
    [
      "credit",
      "tnx_at",
      "radar",
      "rates_min",
      "tnx_prior",
      "rates_max",
      "sources",
      "price_dates",
      "cross_check",
      "yahoo_prints",
      "near_tie_quotes",
    ],
    "diagnostic fields",
  );
  check(s.day === day && indexByDay.has(day), "market session");
  for (const k of ["spy", "sma", "y10", "vix", "move", "vixMA", "moveMA"])
    check(
      positive(s[k]),
      (k === "y10" ? "^TNX" : k.toUpperCase()) + " price or average",
    );
  check(
    Number.isInteger(s.epPassCount) &&
      s.epPassCount >= 0 &&
      s.epPassCount <= 126 &&
      Number.isFinite(s.epPct) &&
      Math.abs(s.epPct - (100 * s.epPassCount) / 126) < 1e-9,
    "Extra-Patient pass count",
  );
  check(Number.isFinite(s.t65) && s.t65 >= 0 && s.t65 <= 100, "10Y range");
  for (const k of [...coreSymbols, "^VIX", "^MOVE", "^TNX"])
    check(
      d?.sources?.[k] === "Yahoo Finance" && d.price_dates?.[k] === day,
      k + " source or session",
    );
  for (const k of ["HYG", "LQD"]) {
    const c = d.credit?.[k],
      ret = s[k.toLowerCase()];
    fields(
      c,
      [
        "source",
        "start_adj",
        "end_adj",
        "adjusted_pct",
        "price_only_pct",
        "distributions",
      ],
      k + " credit fields",
    );
    check(
      c?.source === "Yahoo Finance" &&
        positive(c.start_adj) &&
        positive(c.end_adj),
      k + " adjusted price",
    );
    check(
      Number.isFinite(ret) &&
        ret === c.adjusted_pct &&
        Math.abs(ret - (c.end_adj / c.start_adj - 1) * 100) < 1e-8,
      k + " adjusted return",
    );
  }
  for (const k of ["vix", "move"]) {
    const q = d.radar?.[k];
    check(
      q?.level === s[k] &&
        q.ma === s[k + "MA"] &&
        q.observations === 756 &&
        Array.isArray(q.gaps) &&
        q.gaps.every((g) => indexByDay.has(g) && g < day),
      k.toUpperCase() + " 756-session baseline",
    );
  }
  const window = t11Window(day, s.t11Start, s.t11LastTrigger);
  check(
    Object.keys(window).every((k) => window[k] === s[k]) &&
      (!s.t11LastTrigger || indexByDay.has(s.t11LastTrigger)),
    "T11 chronology",
  );
  const tnx = instant(d.tnx_at),
    session = sessions[indexByDay.get(day)];
  check(tnx >= session[1] && tnx < session[2], "^TNX timestamp");
  check(
    positive(d.rates_min) &&
      positive(d.rates_max) &&
      d.rates_min <= s.y10 &&
      s.y10 <= d.rates_max &&
      d.rates_max > d.rates_min,
    "^TNX bounds",
  );
  check(
    ["verified", "not required", "discrepancy", "pending"].includes(
      d.cross_check?.status,
    ),
    "independent check",
  );
}
function validateDecision(d, mode, clock, locked, lockedAt, previous) {
  fields(
    d,
    [
      "decision_date_et",
      "next_decision_date_et",
      "share_in_force_pct",
      "pending",
      "lockedAt",
    ],
    mode + " decision fields",
  );
  check(shareValid(d.share_in_force_pct), mode + " confirmed share");
  const day = d.decision_date_et;
  check(
    isME(day) &&
      day <= locked &&
      day >= "2026-11-30" &&
      fillTime(day) <= clock &&
      nextME(day) === d.next_decision_date_et,
    mode + " decision date",
  );
  const close = (x) => sessions[indexByDay.get(x)]?.[2];
  if (day === "2026-11-30")
    check(
      !d.lockedAt && d.share_in_force_pct === (mode === "base_me" ? 0 : 50),
      mode + " handoff",
    );
  else
    check(
      instant(d.lockedAt) >= close(day) + 900 &&
        instant(d.lockedAt) < fillTime(day) &&
        instant(d.lockedAt) <= lockedAt,
      mode + " decision lock",
    );
  if (previous) {
    if (previous.lockedAt)
      check(
        instant(d.lockedAt) >= instant(previous.lockedAt),
        mode + " decision clock rollback",
      );
    check(day >= previous.decision_date_et, mode + " decision rollback");
    if (day === previous.decision_date_et)
      check(
        d.share_in_force_pct === previous.share_in_force_pct,
        mode + " changed confirmed share",
      );
    if (previous.pending?.day === day)
      check(
        previous.pending.share === d.share_in_force_pct,
        mode + " pending share mismatch",
      );
  }
  if (Object.hasOwn(d, "pending")) {
    const p = d.pending;
    fields(p, ["day", "share", "at", "lockedAt"], mode + " pending fields");
    check(shareValid(p.share), mode + " pending share");
    check(
      isME(p.day) &&
        p.day === nextME(day) &&
        p.day <= locked &&
        p.at === fillTime(p.day) &&
        instant(p.lockedAt) >= close(p.day) + 900 &&
        instant(p.lockedAt) <= lockedAt &&
        instant(p.lockedAt) <= clock &&
        clock < p.at,
      mode + " pending T+1 close",
    );
  }
}
function validateSnapshot(b, now, previous = null) {
  fields(
    b,
    "day inputs issues as_of diagnostics locked hold decisions lastLocked lockedAt authority projections refreshing serverTime version t11Start t11LastTrigger t11SessionsElapsed t11SessionsRemaining feed_edition mode reading_date_et share_in_force_pct decision_date_et next_decision_date_et projected_share_pct score_secondary result summary stale missed_closes expires_at warnings alerts_paused can_review".split(
      " ",
    ),
    "snapshot fields",
  );
  check(
    b.version === VERSION &&
      b.authority === "base_me" &&
      modes.includes(b.mode),
    "version or mode",
  );
  check(
    indexByDay.has(b.day) &&
      indexByDay.has(b.lastLocked) &&
      b.day === b.reading_date_et &&
      typeof b.locked === "boolean" &&
      (b.locked ? b.day === b.lastLocked : b.day > b.lastLocked),
    "session order",
  );
  const clock = instant(b.serverTime),
    asOf = instant(b.as_of),
    lock = instant(b.lockedAt);
  const market = sessions[indexByDay.get(b.day)];
  check(
    clock <= now + 60 &&
      lock <= now &&
      asOf <= now &&
      asOf <= clock &&
      lock <= clock &&
      lock >= sessions[indexByDay.get(b.lastLocked)][2] + 900 &&
      (b.locked
        ? asOf <= lock && asOf >= market[2] + 900
        : asOf >= market[1] && asOf >= lock && asOf < market[2] + 900) &&
      instant(b.diagnostics?.tnx_at) <= asOf,
    "lock timestamp order",
  );
  if (previous)
    check(
      clock >= instant(previous.serverTime) &&
        lock >= instant(previous.lockedAt) &&
        b.lastLocked >= previous.lastLocked,
      "lock timestamp rollback",
    );
  validateInputs(b.inputs, b.diagnostics, b.day);
  fields(b.decisions, modes, "decision modes");
  fields(b.projections, modes, "projection modes");
  for (const m of modes) {
    validateDecision(
      b.decisions[m],
      m,
      Math.min(now, clock),
      b.lastLocked,
      lock,
      previous?.decisions[m],
    );
    check(
      shareValid(b.projections[m]) &&
        b.projections[m] === model(b.inputs, m).projected_share_pct,
      m + " projection",
    );
  }
  const base = b.decisions.base_me,
    parallel = b.decisions.extra_patient_me;
  check(
    base.decision_date_et === parallel.decision_date_et &&
      base.lockedAt === parallel.lockedAt &&
      base.pending?.day === parallel.pending?.day &&
      base.pending?.lockedAt === parallel.pending?.lockedAt,
    "parallel decision chronology",
  );
  for (const m of modes) {
    const p = b.decisions[m].pending;
    if (p && b.locked)
      check(
        p.day === b.day && p.share === b.projections[m],
        "pending closing target",
      );
    if (previous?.decisions[m].pending?.day === p?.day && p)
      check(
        instant(p.lockedAt) >= instant(previous.decisions[m].pending.lockedAt),
        "pending lock rollback",
      );
  }
  const d = b.decisions[b.mode];
  check(
    d.decision_date_et === b.decision_date_et &&
      d.next_decision_date_et === b.next_decision_date_et &&
      shareValid(b.share_in_force_pct) &&
      b.share_in_force_pct === d.share_in_force_pct,
    "confirmed share or decision date",
  );
  const r = model(b.inputs, b.mode, et(clock).day);
  fields(b.result, Object.keys(r), "result fields");
  check(
    b.projected_share_pct === r.projected_share_pct &&
      b.score_secondary === r.score &&
      Object.keys(r).every(
        (k) => JSON.stringify(r[k]) === JSON.stringify(b.result[k]),
      ),
    "projection or result mismatch",
  );
  check(
    [
      "t11Start",
      "t11LastTrigger",
      "t11SessionsElapsed",
      "t11SessionsRemaining",
    ].every((k) => b[k] === r[k]),
    "T11 window mismatch",
  );
  check(
    typeof b.feed_edition === "string" &&
      Number.isFinite(b.expires_at) &&
      (!Object.hasOwn(b, "can_review") || typeof b.can_review === "boolean"),
    "feed metadata",
  );
  check(
    [b.issues, b.warnings].every(
      (v) => Array.isArray(v) && v.every((x) => typeof x === "string"),
    ) &&
      [b.stale, b.refreshing, b.alerts_paused].every(
        (v) => typeof v === "boolean",
      ) &&
      typeof b.summary === "string" &&
      Number.isInteger(b.missed_closes) &&
      b.missed_closes >= 0,
    "feed health",
  );
  if (b.hold !== null)
    check(
      indexByDay.has(b.hold?.day) &&
        b.hold.day <= et(clock).day &&
        typeof b.hold.message === "string" &&
        [b.hold.details?.primary, b.hold.details?.secondary].every(
          (x) =>
            x &&
            [x.trend_diff, x.credit_spread, x.epPct].every(Number.isFinite),
        ),
      "vendor hold",
    );
  const v = viewOf(b, b.mode, clock);
  check(
    b.stale === v.health.stale &&
      b.alerts_paused === v.health.stale &&
      b.missed_closes === v.health.missed &&
      b.expires_at === v.health.expires_at &&
      JSON.stringify(b.warnings) === JSON.stringify(v.warnings) &&
      b.summary === summary(v),
    "clock health or allocation summary",
  );
  return b;
}
function recount(data, day) {
  check(
    data?.id === "C06" &&
      data.day === day &&
      data.period === 50 &&
      data.total === 9 &&
      data.points === 0 &&
      data.source === "Yahoo Finance" &&
      Array.isArray(data.sectors) &&
      data.sectors.length === 9,
    "C06 session or source",
  );
  const sectors = sectorsExpected.map((symbol) => {
    const x = data.sectors.find((q) => q?.symbol === symbol);
    check(
      x?.day === day &&
        x.source === "Yahoo Finance" &&
        positive(x.close) &&
        positive(x.sma50),
      "C06 " + symbol + " date, source or price",
    );
    return {
      symbol,
      day,
      source: x.source,
      close: x.close,
      sma50: x.sma50,
      above: x.close > x.sma50,
    };
  });
  const count = sectors.filter((s) => s.above).length;
  return {
    id: "C06",
    source: data.source,
    day,
    sectors,
    count,
    total: 9,
    period: 50,
    points: 0,
    missing: [],
    state: count <= 1 ? "WASHOUT" : "NORMAL",
  };
}
function sameSession(q, day) {
  return (
    q?.day === day &&
    q.yahooDate === day &&
    q.tiingoDate === day &&
    q.yahooSource === "Yahoo Finance" &&
    q.tiingoSource === "Tiingo EOD" &&
    q.status === 200 &&
    Number.isFinite(q.bps) &&
    q.bps >= 0 &&
    typeof q.divergent === "boolean" &&
    Array.isArray(q.pending) &&
    q.pending.every((d) => indexByDay.has(d) && d <= day)
  );
}
function validateComparison(data, day, now) {
  check(
    data?.day === day &&
      indexByDay.has(day) &&
      [
        "unconfigured",
        "waiting",
        "checking",
        "single",
        "warning",
        "verified",
      ].includes(data.state),
    "ETF comparison session",
  );
  for (const k of ["missing", "pending", "divergent"])
    check(
      data[k] === undefined ||
        (Array.isArray(data[k]) && data[k].every((x) => twelve.includes(x))),
      "ETF exception list",
    );
  if (
    !Object.hasOwn(data, "checks") &&
    !["warning", "verified"].includes(data.state)
  ) {
    fields(
      data,
      ["day", "state", "missing", "pending", "divergent", "slot"],
      "ETF status fields",
    );
    check(!data.missing?.length, "Missing ETF close");
    return data;
  }
  check(
    Array.isArray(data.checks) &&
      data.checks.length === 12 &&
      instant(data.checked_at) <= now + 60 &&
      instant(data.checked_at) >= sessions[indexByDay.get(day)][2] + 900,
    "ETF count or timestamp",
  );
  for (const symbol of twelve) {
    const q = data.checks.find((x) => x?.symbol === symbol);
    check(sameSession(q, day), symbol + " ETF source or session");
    check(
      q.divergent === q.bps > (coreSymbols.includes(symbol) ? 10 : 25),
      "ETF delta " + symbol,
    );
  }
  const max = Math.max(
    ...data.checks
      .filter((x) => coreSymbols.includes(x.symbol))
      .map((x) => x.bps),
  );
  const warning = data.checks.some((q) => q.divergent || q.pending.length);
  check(
    data.max_core_bps === max &&
      data.missing?.length === 0 &&
      (warning ? "warning" : "verified") === data.state &&
      ["divergent", "pending"].every(
        (k) =>
          Array.isArray(data[k]) &&
          data.checks.every(
            (q) =>
              data[k].includes(q.symbol) ===
              (k === "pending" ? !!q.pending.length : q.divergent),
          ),
      ),
    "ETF verification or maximum delta",
  );
  return data;
}
