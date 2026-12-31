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
const feedNames = {
  SPY: "SPY",
  HYG: "HYG",
  LQD: "LQD",
  "^VIX": "VIX",
  "^MOVE": "MOVE",
  "^TNX": "10Y",
};
const conventions = {
  SPY: { field: "close", adjusted: false, windows: [200, 126] },
  HYG: { field: "adjclose", distributions: "reinvested", sessions: 63 },
  LQD: { field: "adjclose", distributions: "reinvested", sessions: 63 },
};
function lagging(priceDates, expectedDate) {
  return Object.entries(feedNames).flatMap(([symbol, ticker]) => {
    const lastDate = priceDates?.[symbol] ?? null;
    return lastDate === expectedDate
      ? []
      : [{ ticker, lastDate, expectedDate }];
  });
}
function lagLabel(row) {
  return (
    row.ticker +
    " · last " +
    (row.lastDate || "missing") +
    " · expected " +
    row.expectedDate
  );
}
// These feeds never confer allocation authority. Reject them independently
// so invalid diagnostics cannot displace a verified month-end decision.
function sideFaults(s,d,stale=[]) {
  const faults=[];
  for (const symbol of ["^MOVE","^VIX","^TNX"]) {
    const name=feedNames[symbol], key=symbol.slice(1).toLowerCase();
    const time=d?.observedAt?.[symbol];
    const t=instant(d?.tnx_at), range=sessions[indexByDay.get(s?.day)];
    const q=d?.radar?.[key];
    const ok=symbol==="^TNX"
      ? positive(s?.y10) && Number.isFinite(s?.t65) && s.t65>=0 && s.t65<=100 &&
        range && t>=range[1] && t<range[2] && positive(d.rates_min) &&
        d.rates_min<=s.y10 && s.y10<=d.rates_max && d.rates_max>d.rates_min &&
        (!time||time===d.tnx_at)
      : positive(s?.[key]) && positive(s?.[key+"MA"]) &&
        q?.level===s[key] && q.ma===s[key+"MA"] && q.observations===756 &&
        Array.isArray(q.gaps) && q.gaps.every(g=>indexByDay.has(g)&&g<s.day);
    if(!ok || d?.sources?.[symbol]!=="Yahoo Finance" ||
        d?.price_dates?.[symbol]!==s?.day || stale.some(x=>x?.ticker===name) ||
        (d?.observedAt && !(Number.isFinite(instant(time)) && time.slice(0,10)===s.day)))
      faults.push(name);
  }
  return faults;
}
function checkObservation(snap, previous = null, faults=sideFaults(snap.inputs,snap.diagnostics)) {
  const d = snap.diagnostics;
  check(Number.isFinite(instant(snap.as_of)), "observation timestamp");
  if (previous)
    check(
      instant(snap.as_of) >= instant(previous.as_of) &&
        snap.day >= previous.day,
      "observation timestamp rollback",
    );
  for (const [k, name] of Object.entries(feedNames)) {
    if(faults.includes(name)) continue;
    const time = d.observedAt?.[k] ?? (k === "^TNX" ? d.tnx_at : null);
    const old =
      previous?.diagnostics?.observedAt?.[k] ??
      (k === "^TNX" ? previous?.diagnostics?.tnx_at : null);
    if (time || d.observedAt || old) {
      check(
        instant(time) <= instant(snap.as_of) &&
          time.slice(0, 10) === snap.day &&
          (k !== "^TNX" || time === d.tnx_at),
        name + " observation timestamp",
      );
      if (old)
        check(instant(time) >= instant(old), name + " observation rollback");
    }
  }
}
function validateAllocation(a, decision, projected) {
  check(
    shareValid(a?.activeEquityPct) &&
      a.activeEquityPct === decision.share_in_force_pct,
    "activeEquityPct",
  );
  check(
    shareValid(a.targetEquityPct) &&
      a.targetEquityPct === (decision.pending?.share ?? projected),
    "targetEquityPct",
  );
  check(
    shareValid(a.equityPct) && a.equityPct === a.activeEquityPct,
    "equityPct",
  );
  check(
    shareValid(a.tbillsPct) && a.equityPct + a.tbillsPct === 100,
    "tbillsPct · total must equal 100%",
  );
}
function validateEvidence(e, day, share) {
  check(e?.day === day, "missing decision inputs · " + day);
  if (day === "2026-11-30") {
    check(e.provenance === "manual_handoff", "handoff provenance");
    return;
  }
  check(
    e.provenance === "locked_core" && e.targetEquityPct === share,
    "decision targetEquityPct · " + day,
  );
  check(
    positive(e.spy) && positive(e.sma),
    "SPY decision close or SMA · " + day,
  );
  check(
    Number.isInteger(e.epPassCount) &&
      e.epPassCount >= 0 &&
      e.epPassCount <= 126,
    "decision count · " + day,
  );
  for (const k of coreSymbols) {
    check(Number.isFinite(e[k.toLowerCase()]), k + " decision input · " + day);
    check(
      e.dates?.[k] === day,
      lagLabel({ ticker: k, lastDate: e.dates?.[k], expectedDate: day }),
    );
  }
}
function validateDaily(b, clock, scope) {
  const d = b.daily;
  check(d?.day === b.day && d.calendarDate === et(clock).day, "daily session");
  check(
    JSON.stringify(b.inputConventions) === JSON.stringify(conventions),
    "input conventions",
  );
  check(
    b.engineVersion === spec.engineVersion &&
      b.releaseVersion === spec.releaseVersion,
    "engine or release",
  );
  check(
    b.governingPolicy === "base_me" && b.can_set_policy === false,
    "governing policy",
  );
  check(Array.isArray(b.staleSeries), "staleSeries");
  for (const l of b.staleSeries) {
    check(
      Object.values(feedNames).includes(l?.ticker) &&
        indexByDay.has(l.expectedDate) &&
        (l.lastDate === null ||
          (indexByDay.has(l.lastDate) && l.lastDate !== l.expectedDate)),
      "staleSeries dates",
    );
  }
  check(
    !b.staleSeries.some(x=>coreSymbols.includes(x.ticker)) || (b.stale && b.issues.length),
    "staleSeries health",
  );
  fields(d.results, modes, "daily results");
  fields(b.allocations, modes, "allocations");
  check(!!b.decisions[b.mode], b.mode + " decision missing");
  validateAllocation(b, b.decisions[b.mode], b.projections[b.mode]);
  for (const m of modes) {
    const r = d.results[m],
      decision = b.decisions[m],
      evidence = b.allocations[m]?.evidence;
    check(!!decision, m + " decision missing");
    if(scope?.shadow && m==="extra_patient_me") continue;
    validateEvidence(
      evidence?.active,
      decision.decision_date_et,
      decision.share_in_force_pct,
    );
    if (decision.pending)
      validateEvidence(
        evidence?.pending,
        decision.pending.day,
        decision.pending.share,
      );
    validateAllocation(b.allocations[m], b.decisions[m], b.projections[m]);
    check(
      typeof r?.trend === "boolean" &&
        typeof r.credit === "boolean" &&
        r.lights === Number(r.trend) + Number(r.credit) &&
        r.projected_share_pct === 50 * r.lights &&
        (scope?.scores.has(m) || (Number.isInteger(r.score) &&
        r.score >= 0 && r.score <= 100)) &&
        [
          r.credit_spread,
          r.trend_diff,
          r.credit_bps,
          ...(scope?.vol ? [] : [r.vix_gap,r.move_gap]),
        ].every(Number.isFinite) &&
        typeof d.nearTies?.[m] === "boolean" &&
        typeof d.nearTies.credit === "boolean",
      m + " daily result",
    );
    check(
      (scope?.vol || (r.move_status === d.radar?.move_status &&
        r.move_status === d.watch?.T11 &&
        [T11_ACTIVE, T11_NEUTRALIZED, "DANGER", "QUIET"].includes(
          r.move_status,
        ))) &&
        d.watch[m === "base_me" ? "Base" : "Extra-Patient"] ===
          (r.trend ? "PASS" : "FAIL") &&
        d.watch.Credit === (r.credit ? "PASS" : "FAIL"),
      m + " alert state",
    );
  }
}
function validateInputs(s, d, day, faults=sideFaults(s,d), shadow=false) {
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
      "observedAt",
      "cross_check",
      "yahoo_prints",
      "tiingo_prints",
      "near_tie_quotes",
    ],
    "diagnostic fields",
  );
  check(s.day === day && indexByDay.has(day), "market session");
  check(positive(s.spy), "SPY close");
  const stale = lagging(d.price_dates, day);
  if (stale.some(x=>coreSymbols.includes(x.ticker))) check(false, stale.map(lagLabel).join(" · "));
  for (const k of ["spy", "sma"])
    check(
      positive(s[k]),
      (k === "y10" ? "^TNX" : k.toUpperCase()) + " price or average",
    );
  if(!shadow) check(
    Number.isInteger(s.epPassCount) &&
      s.epPassCount >= 0 &&
      s.epPassCount <= 126 &&
      Number.isFinite(s.epPct) &&
      Math.abs(s.epPct - (100 * s.epPassCount) / 126) < 1e-9,
    "Extra-Patient pass count",
  );
  if(!faults.includes("10Y")) check(Number.isFinite(s.t65) && s.t65 >= 0 && s.t65 <= 100, "10Y range");
  const primary=d.cross_check?.policy==="tiingo_primary_15_v1";
  const vendor=primary?"Tiingo EOD":"Yahoo Finance";
  if(primary){
    const prints=d.tiingo_prints;
    check(day>="2026-12-31"&&d.cross_check.primary===vendor&&d.cross_check.tolerance_bps===15&&
      !d.yahoo_prints&&coreSymbols.every(k=>{
        const p=prints?.[k];
        return p?.day===day&&p.source===vendor&&p.symbol===k&&positive(p.close)&&positive(p.adjClose)&&
          p.bar_at?.slice(0,10)===day&&instant(p.bar_at)<=instant(p.observed_at)&&
          instant(p.observed_at)>=sessions[indexByDay.get(day)][2]+900&&
          (k==="SPY"?p.close===s.spy&&p.sma===s.sma&&p.epPassCount===s.epPassCount:
            p.adjClose===d.credit[k]?.end_adj&&p.start_adj===d.credit[k]?.start_adj&&p.return_pct===s[k.toLowerCase()]);
      }),"Tiingo primary price lineage");
  }else check(!d.tiingo_prints&&!d.cross_check?.policy,"Unexpected closing policy");
  for (const k of coreSymbols)
    check(
      d?.sources?.[k] === vendor && d.price_dates?.[k] === day,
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
      c?.source === vendor &&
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
    if(faults.includes(k.toUpperCase())) continue;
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
  if(!faults.includes("10Y")) {
  check(tnx >= session[1] && tnx < session[2], "^TNX timestamp");
  check(
    positive(d.rates_min) &&
      positive(d.rates_max) &&
      d.rates_min <= s.y10 &&
      s.y10 <= d.rates_max &&
      d.rates_max > d.rates_min,
    "^TNX bounds",
  );
  }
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
        previous.pending.share === d.share_in_force_pct ||
          instant(d.lockedAt)>instant(previous.pending.lockedAt),
        mode + " pending share mismatch",
      );
  }
  if (Object.hasOwn(d, "pending")) {
    const p = d.pending;
    fields(p, ["day", "share", "at", "lockedAt"], mode + " pending fields");
    check(shareValid(p.share), mode + " pending share");
    check(
      isME(p.day) &&
        p.day > day && p.day === lastME(clock) &&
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
function validateSnapshot(b, now, previous = null, scope = null) {
  fields(
    b,
    "day inputs issues as_of diagnostics locked hold decisions lastLocked lockedAt authority projections refreshing serverTime version t11Start t11LastTrigger t11SessionsElapsed t11SessionsRemaining feed_edition mode reading_date_et share_in_force_pct decision_date_et next_decision_date_et projected_share_pct score_secondary result summary stale missed_closes expires_at warnings alerts_paused can_review engineVersion releaseVersion inputConventions staleSeries vintage governingPolicy can_set_policy daily allocations activeEquityPct targetEquityPct equityPct tbillsPct".split(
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
      (scope?.rate || instant(b.diagnostics?.tnx_at) <= asOf),
    "lock timestamp order",
  );
  if (previous)
    check(
      clock >= instant(previous.serverTime) &&
        lock >= instant(previous.lockedAt) &&
        b.lastLocked >= previous.lastLocked,
      "lock timestamp rollback",
    );
  validateInputs(b.inputs, b.diagnostics, b.day, scope?.faults ?? [], scope?.shadow);
  fields(b.decisions, modes, "decision modes");
  fields(b.projections, modes, "projection modes");
  if(!scope) check(!sideFaults(b.inputs,b.diagnostics).length,"side observation");
  checkObservation(b, previous, scope?.faults ?? []);
  validateDaily(b, clock, scope);
  if (b.vintage !== undefined) {
    const trusted = b.vintage?.verified;
    check(
      trusted === null || (indexByDay.has(trusted) && trusted <= b.day),
      "verified session",
    );
    for (const mode of modes) {
      const v = b.vintage?.versions?.[mode];
      check(
        Number.isSafeInteger(v?.revision) &&
          v.revision >= 1 &&
          (v.revision === 1) === (v.previous === null),
        "revision",
      );
      if (previous?.day === b.day && previous.vintage)
        check(
          previous.vintage.versions[mode].revision <= v.revision,
          "revision rollback",
        );
      for (const row of [v.prior, v.previous]) {
        if (row === null) continue;
        check(
          indexByDay.has(row?.day) &&
            (row === v.previous ? row.day === b.day : row.day <= b.day) &&
            [row.credit, row.trend, row.cal].every(Number.isFinite) &&
            Number.isInteger(row.count) &&
            row.count >= 0 &&
            row.count <= 126 &&
            ((row.score === null && row.rate === null) ||
              (Number.isInteger(row.score) && row.score >= 0 && row.score <= 100)) &&
            (row.archive === true
              ? row === v.prior &&
                row.day < b.day &&
                row.share === null &&
                row.projection === null &&
                row.rate === null &&
                row.at === null
              : (row.share === null || shareValid(row.share)) &&
                shareValid(row.projection) &&
                (Number.isFinite(row.rate) || row.score===null) &&
                instant(row.at) <= clock),
          "prior vintage",
        );
      }
    }
  }
  for (const m of modes) {
    validateDecision(
      b.decisions[m],
      m,
      Math.min(now, clock),
      b.lastLocked,
      lock,
      previous?.decisions[m],
    );
    if(scope?.shadow && m==="extra_patient_me") continue;
    check(
      shareValid(b.projections[m]) &&
        b.projections[m] === b.daily.results[m].projected_share_pct,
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
    if (p && b.locked && !(scope?.shadow && m==="extra_patient_me"))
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
  const r = b.daily.results[b.mode];
  fields(b.result, Object.keys(r), "result fields");
  check(
    b.projected_share_pct === r.projected_share_pct &&
      (scope?.scores.has(b.mode) || b.score_secondary === r.score) &&
      Object.keys(r).every(
        (k) => scope?.omit.has(k) || JSON.stringify(r[k]) === JSON.stringify(b.result[k]),
      ),
    "projection or result mismatch",
  );
  check(
    [
      "t11Start",
      "t11LastTrigger",
      "t11SessionsElapsed",
      "t11SessionsRemaining",
    ].every((k) => b[k] === r[k]) || scope?.vol,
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
        (!b.hold.details?.dispute ||
          (["equity trend", "credit"].includes(b.hold.details.dispute.label) &&
            Number.isFinite(b.hold.details.dispute.delta) &&
            b.hold.details.dispute.delta > 5)) &&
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
      (b.summary === summary(v) || scope?.scores.has(b.mode) || scope?.vol),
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
  if(data.policy==="tiingo_primary_15_v1")return validatePrimary717(data,day,now);
  check(!data.policy,"Unknown closing policy");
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

// Use signed driver gaps, not the unsigned ETF maximum. Retain the older,
// stricter polarity rule for a near tie. Prices never get averaged.
function thresholdDispute(primary, secondary) {
  for (const [key, label, inclusive] of [
    ["credit_spread", "credit", false],
    ["trend_diff", "equity trend", true],
  ]) {
    const a = primary[key],
      b = secondary[key];
    ensure(
      Number.isFinite(a) && Number.isFinite(b),
      "Missing driver comparison",
    );
    const pass = (x) => (inclusive ? x >= 0 : x > 0);
    if (pass(a) === pass(b)) continue;
    const [x, u] = decimal(a),
      [y, v] = decimal(b);
    const n = x * v - y * u,
      delta = fraction(100n * (n < 0n ? -n : n), u * v);
    if (delta > 5) return { label, delta };
  }
  return null;
}

// A missing Yahoo price is neither zero basis points nor proof of agreement.
// Keep sameSession() dual-source only for the registered research studies.
function primaryDelta717(q){
  return Math.max(...q.primary.map((v,j)=>Math.abs(percentChange(q.secondary[j],v))*100));
}
function primaryRow717(x,day){
  return x?.day===day&&x.status===200&&x.tiingoDate===day&&x.tiingoSource==="Tiingo EOD"&&
    Array.isArray(x.primary)&&x.primary.length===2&&x.primary.every(positive);
}
function validatePrimary717(data,day,now){
  const timestamp=instant(data.checked_at);
  const pair=(p,v)=>p?.close===v[0]&&p.adjClose===v[1];
  check(day>="2026-12-31"&&data.tolerance_bps===15&&[1,2].includes(data.slot)&&
    timestamp>=sessions[indexByDay.get(day)][2]+900&&timestamp<=now+60&&
    data.checks?.length===12&&Array.isArray(data.checks),"Tiingo closing evidence");
  const missing=[],divergent=[],pending=[],secondary=[],measured=[];
  for(const k of twelve){
    const x=data.checks.find(v=>v?.symbol===k);
    check(x?.day===day&&typeof x.divergent==="boolean"&&Array.isArray(x.pending)&&
      x.pending.every(d=>indexByDay.has(d)&&d<=day),k+" comparison");
    const complete=primaryRow717(x,day);
    if(!complete)missing.push(k);
    if(x.secondary===null){
      check(x.yahooDate===null&&x.yahooSource===null&&x.bps===null&&!data.yahooPrints?.[k],k+" missing secondary");
      secondary.push(k);
    }else{
      check(x.yahooDate===day&&x.yahooSource==="Yahoo Finance"&&Array.isArray(x.secondary)&&
        x.secondary.length===2&&x.secondary.every(positive),k+" Yahoo price or date");
      check(x.bps===(complete?primaryDelta717(x):null)&&(!(x.bps>15)||x.divergent),k+" delta");
      if(data.yahooPrints?.[k])check(pair(data.yahooPrints[k],x.secondary),k+" Yahoo print");
      if(complete&&coreSymbols.includes(k))measured.push(x.bps);
    }
    if(complete&&coreSymbols.includes(k)){
      const p=data.tiingoPrints?.[k];
      check(pair(p,x.primary)&&p.source==="Tiingo EOD"&&p.day===day&&p.symbol===k&&p.observed_at===data.checked_at,k+" Tiingo print");
    }
    if(x.divergent)divergent.push(k);
    if(x.pending.length)pending.push(k);
  }
  const conflict=divergent.length||pending.length;
  for(const [k,v] of Object.entries({missing,divergent,pending,yahoo_missing:secondary,yahoo_unresolved:secondary}))
    check(JSON.stringify(v)===JSON.stringify(data[k]),k+" evidence");
  check(data.max_core_bps===(measured.length?Math.max(...measured):null)&&
    data.secondary_status===(conflict?"review":secondary.length?"delayed":"matched")&&
    data.state===(missing.length?"single":conflict?"warning":"verified"),"Closing policy result");
  return data;
}
