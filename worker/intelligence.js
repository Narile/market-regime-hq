import { macroUnpack } from "./macro.js";
// Pure, read-only attention rules. No clock, market requests, orders or model imports.
export function computeRawLevel(s) {
  const cA = s.core_trend === 0 || s.rv20_pct >= 80 || s.vix_ratio >= 1;
  const cB =
    s.core_credit === 0 ||
    (Number.isFinite(s.c06_cnt) && s.c06_cnt <= 2) ||
    s.vb2_alert === 1;
  if (
    (s.core_lights === 0 && (s.rv20_pct >= 90 || s.vix_ratio >= 1.04)) ||
    (s.vix_ratio >= 1.08 && s.core_credit === 0)
  )
    return 3;
  if (
    s.core_lights === 0 ||
    (cA && cB && (s.vix_ratio >= 1 || s.rv20_pct >= 80))
  )
    return 2;
  if (
    s.core_lights === 1 ||
    (cA && cB) ||
    s.vb2_alert === 1 ||
    s.rv20_pct >= 80
  )
    return 1;
  return 0;
}
export function stepHysteresis(prev, raw, vixRatio) {
  const reset = (level) => ({ level, up_streak: 0, dn_streak: 0 });
  if (raw > prev.level) {
    const up = prev.up_streak + 1;
    return up >= (raw === 3 && vixRatio >= 1.05 ? 1 : 2)
      ? reset(raw)
      : { ...prev, up_streak: up, dn_streak: 0 };
  }
  if (raw < prev.level) {
    const dn = prev.dn_streak + 1;
    return dn >= 3
      ? reset(Math.max(raw, prev.level - 1))
      : { ...prev, up_streak: 0, dn_streak: dn };
  }
  return reset(prev.level);
}
export const attentionNames = ["Routine", "Monitor", "Elevated", "Critical"];
export function advanceAttention(s, previous) {
  if (
    ![0, 1].includes(s.core_credit) ||
    ![0, 1].includes(s.core_trend) ||
    s.core_lights !== s.core_credit + s.core_trend
  )
    throw Error("Missing governing signals");
  const prev = previous ?? {
    level: 0,
    days_in_state: 0,
    up_streak: 0,
    dn_streak: 0,
  };
  const raw = computeRawLevel(s);
  const next = stepHysteresis(
    { level: prev.level, up_streak: prev.up_streak, dn_streak: prev.dn_streak },
    raw,
    s.vix_ratio,
  );
  return {
    ...next,
    raw,
    days_in_state: prev.level === next.level ? prev.days_in_state + 1 : 1,
  };
}
// Rank against the observed prefix only. Prices are the frozen, unadjusted closes.
export function realized20(closes) {
  if (closes.length !== 21 || !closes.every((x) => Number.isFinite(x) && x > 0))
    return null;
  const r = closes.slice(1).map((p, i) => Math.log(p / closes[i]));
  const avg = r.reduce((a, b) => a + b, 0) / 20;
  return (
    Math.round(
      Math.sqrt((252 * r.reduce((sum, x) => sum + (x - avg) ** 2, 0)) / 19) *
        1e8,
    ) / 1e6
  );
}
export function rank20(value, prior) {
  if (!Number.isFinite(value)) return null;
  let n = 1,
    at = 1;
  for (const v of prior)
    if (Number.isFinite(v)) {
      n++;
      if (v <= value) at++;
    }
  return (100 * at) / n;
}
export function matchedEvidence(s, table, day) {
  const id =
    s.t11_active && s.t65 > 80
      ? "VOL_RATE_STRESS"
      : "CORE_" + s.core_lights + "_2";
  const row = table.configs[id];
  if (
    !row ||
    (row.reference_only && row.reference_as_of !== day) ||
    !Number.isInteger(row.n_ep) ||
    row.n_ep < 15 ||
    row.suppressed !== false ||
    row.oos_sign_flip === true ||
    (row.oos_sign_flip !== false && !row.reference_only)
  )
    return { id, suppressed: true };
  const out = {
    id,
    suppressed: false,
    reference_only: row.reference_only === true,
  };
  for (const key of [
    "n_ep",
    "oos_n_ep",
    "ret5",
    "ret21",
    "ret63",
    "ret126",
    "mae63",
    "mfe63",
    "dd10_pct",
    "vol21",
    "ci95_low",
    "ci95_high",
  ])
    if (Number.isFinite(row[key])) out[key] = row[key];
  return out;
}
export function jointLeadership(cyclical, small) {
  if (![cyclical, small].every(Number.isFinite)) return "Unavailable";
  return cyclical > 0
    ? small > 0
      ? "Both positive"
      : "Industrials only"
    : small > 0
      ? "Small caps only"
      : "Both negative";
}
const intelNumber = (v, n = 2, suffix = "", sign = false) =>
  Number.isFinite(v)
    ? (sign && v > 0 ? "+" : "") + v.toFixed(n) + suffix
    : "unavailable";
// One contract for the dated briefing, history, episodes and first prints.
export function intelligenceEvidence(s, macro, delays = []) {
  const missing_inputs = [],
    stale_sources = [...delays];
  const requireInput = (id, ok) => {
    if (!ok) missing_inputs.push(id);
  };
  // The retired breadth study has no live feed or approved rule. It is outside coverage.
  requireInput(
    "breadth",
    Number.isInteger(s.c06_cnt) && s.c06_cnt >= 0 && s.c06_cnt <= 9,
  );
  requireInput("options.vix", Number.isFinite(s.vix_gap));
  requireInput(
    "options.vix3m",
    Number.isFinite(s.vix_ratio) && s.vix_ratio > 0,
  );
  requireInput(
    "options.move",
    Number.isFinite(s.move) && s.move > 0 && Number.isFinite(s.move_gap),
  );
  requireInput("rv20", Number.isFinite(s.rv20) && Number.isFinite(s.rv20_pct));
  requireInput("SPY", Number.isFinite(s.trend_diff));
  requireInput("credit", Number.isFinite(s.credit_spread));
  requireInput("T10Y3M", Number.isFinite(s.t10y3m));
  requireInput("yield_range", Number.isFinite(s.t65));
  requireInput("IWM/SPY", Number.isFinite(s.iwm_spy));
  requireInput("XLI/XLU", Number.isFinite(s.xli_xlu));
  requireInput(
    "hedge_triangle",
    [s.spy_ief, s.spy_gld, s.ief_gld].every(Number.isFinite),
  );
  for (const id of ["DFII10", "THREEFYTP10", "GLD", "DBC"]) {
    const x = macro?.sources[id];
    if (!x?.date || x.lag == null) missing_inputs.push(id);
    else if (!x.usable) {
      if (x.baseline_lag == null) missing_inputs.push(id + ".baseline");
      if (
        x.lag > x.limit_sessions ||
        x.lag_calendar_days > 10 ||
        x.baseline_lag > x.limit_sessions
      )
        stale_sources.push({
          id,
          as_of: x.date,
          lag_sessions: x.lag,
          lag_calendar_days: x.lag_calendar_days,
          baseline_lag: x.baseline_lag,
          halted: true,
        });
      else if (x.baseline_lag != null) missing_inputs.push(id + ".change");
    }
  }
  // Only missing inputs used by the attention rule can mask an escalation.
  // Report uncertainty separately. Never edit the raw or smoothed levels.
  const affected = new Set(missing_inputs.filter(id =>
    ["options.vix3m", "breadth", "rv20", "SPY", "credit"].includes(id)));
  for (const x of stale_sources) {
    if (["VIX", "VIX3M", "SPY", "HYG", "LQD", "breadth", "rv20", "options.vix3m"].includes(x.id))
      affected.add(x.id);
  }
  return {
    excluded_inputs: ["vb2"],
    attention_uncertain: affected.size > 0,
    attention_uncertainty: {
      could_understate: affected.size > 0,
      affected_inputs: [...affected],
    },
    evidence_status:
      missing_inputs.length || stale_sources.length
        ? "INCOMPLETE_EVIDENCE"
        : "COMPLETE",
    missing_inputs,
    stale_sources,
    attention_note:
      "Evaluated on available verified inputs only. Missing and stale inputs excluded.",
  };
}
export function intelligenceTriggers(s) {
  const f = [];
  if (s.core_trend === 0) f.push("trend_below_average");
  if (s.core_credit === 0) f.push("credit_nonpositive");
  if (Number.isInteger(s.c06_cnt) && s.c06_cnt <= 2)
    f.push(s.c06_cnt <= 1 ? "breadth_washout" : "breadth_narrow");
  if (s.rv20_pct >= 80) f.push(s.rv20_pct >= 90 ? "rv20_90" : "rv20_80");
  if (s.vix_ratio >= 1) f.push("options_inversion");
  if (s.t65 > 80) f.push("high_yield_range");
  if (Number.isFinite(s.t10y3m) && s.t10y3m < 0) f.push("curve_inversion");
  if (s.move_gap >= 15) f.push("bond_volatility");
  if (s.spy_ief >= 0.15 && s.spy_gld >= 0.15) f.push("weak_diversification");
  return f;
}
function sessionExplanation(s, h) {
  const n = intelNumber;
  const lines = [
    "Stocks " +
      n(s.trend_diff, 2, "% ", true) +
      (s.core_trend ? "at or above" : "below") +
      " the 200-day average",
    "credit " +
      n(s.credit_spread, 2, "%", true) +
      (s.core_credit ? " above" : " at or below") +
      " zero",
    Number.isInteger(s.c06_cnt)
      ? s.c06_cnt +
        "/9 sectors above the 50-day average" +
        (s.c06_cnt <= 1
          ? " (washout at 1 or fewer)"
          : s.c06_cnt === 2
            ? " (narrow at 2)"
            : "")
      : "sector count unavailable",
  ];
  if (s.rv20_pct >= 80)
    lines.push(
      "20-day volatility at percentile " +
        n(s.rv20_pct, 1) +
        " (≥" +
        (s.rv20_pct >= 90 ? 90 : 80) +
        ")",
    );
  if (s.vix_ratio >= 1)
    lines.push("short-to-long volatility " + n(s.vix_ratio, 3) + " (≥1)");
  if (s.t65 > 80) lines.push("yield range " + n(s.t65, 1, "%") + " (>80%)");
  if (Number.isFinite(s.t10y3m) && s.t10y3m < 0)
    lines.push("yield curve " + n(s.t10y3m, 2, "%") + " (<0%)");
  if (s.move_gap >= 15)
    lines.push("bond volatility " + n(s.move_gap, 1) + " above average (≥15)");
  if (s.spy_ief >= 0.15 && s.spy_gld >= 0.15)
    lines.push("both stock correlations at least +0.15");
  return lines.join(" · ") + ".";
}

export function intelligenceSnapshot(record, table) {
  const { day, inputs: s, state: h, prior_level, prior_lights } = record;
  const n = intelNumber,
    p = (v) => n(v, 2, "%", true),
    flag = (v) => (v === 1 ? "on" : v === 0 ? "off" : "unavailable");
  const narrow = Number.isInteger(s.c06_cnt) && s.c06_cnt <= 1;
  const conflict = narrow && s.vix_ratio >= 1;
  const A = s.core_trend === 0 || s.rv20_pct >= 80 || s.vix_ratio >= 1;
  const B =
    s.core_credit === 0 ||
    (Number.isInteger(s.c06_cnt) && s.c06_cnt <= 2) ||
    s.vb2_alert === 1;
  // Context flags describe these panels alone and never enter computeRawLevel.
  const C =
    s.t65 > 80 ||
    (Number.isFinite(s.t10y3m) && s.t10y3m < 0) ||
    s.move_gap >= 15;
  const D = s.spy_ief >= 0.15 && s.spy_gld >= 0.15;
  const joint = jointLeadership(s.xli_xlu, s.iwm_spy);
  const macro = record.macro ? macroUnpack(day, record.macro) : null;
  const real =
    !!macro?.sources.DFII10.usable && Number.isFinite(record.macro[6]);
  const rateBadge = real
    ? "DFII10 " + p(record.macro[6]) + " · " + macro.sources.DFII10.date
    : "DFII10 unavailable";
  const count = Number.isInteger(s.c06_cnt) ? s.c06_cnt + "/9" : "unavailable";
  const level = attentionNames[h.level];
  const matched_config = matchedEvidence(s, table, day);
  const names = [
    "Trend & volatility",
    "Credit & breadth",
    "Rates & bond volatility",
    "Diversification",
  ];
  const stressNames = names.filter((_, i) => [A, B, C, D][i]);
  const conflict_banner = conflict
    ? "Breadth is unusually narrow while short-term volatility exceeds or matches longer-term volatility. The signals conflict."
    : null;
  const breadthLine = "Breadth " + count;
  const attention = {
    level,
    level_id: h.level,
    days_in_state: h.days_in_state,
    raw_level: attentionNames[h.raw],
    up_streak: h.up_streak,
    dn_streak: h.dn_streak,
    reset_rule: h.level ? "3 closes below " + level : "2 closes above Routine",
  };
  const availableD = [s.spy_ief, s.spy_gld, s.ief_gld].every(Number.isFinite);
  const availableC = C || [s.t65, s.move_gap, s.t10y3m].every(Number.isFinite);
  const clusters = {
    A_trend_vol: {
      stressed:
        A || [s.rv20_pct, s.vix_ratio].every(Number.isFinite) ? A : null,
      primary: [
        "SPY " + p(s.trend_diff) + " vs 200d",
        "RV20 percentile " + n(s.rv20_pct, 1),
        "VIX/VIX3M " + n(s.vix_ratio, 3),
      ],
      nested: [
        "VIX gap vs 756d mean " + n(s.vix_gap, 2, "", true),
        "20-session volatility " + n(s.rv20, 2, "%"),
        "Expanding percentile of 20-session log-return volatility from July 2007.",
      ],
    },
    B_credit_breadth: {
      stressed: B || Number.isInteger(s.c06_cnt) ? B : null,
      primary: [
        "Credit " + p(s.credit_spread),
        breadthLine,
      ],
      nested: [
        "XLI/XLU 63d " + p(s.xli_xlu),
        "IWM/SPY 63d " + p(s.iwm_spy),
        s.iwm_status === "verified"
          ? "IWM · Yahoo + Tiingo checked"
          : s.iwm_status === "historical"
            ? "IWM · historical adjusted prices"
            : "IWM comparison unavailable",
      ],
      joint_state: joint,
      iwm_status: s.iwm_status==="verified"&&Number.isFinite(s.iwm_spy)?"ok":s.iwm_status,
    },
    C_rates_bondvol: {
      stressed: availableC ? C : null,
      primary: [
        "10Y−3M " + p(s.t10y3m),
        "Yield range " + n(s.t65, 1, "%"),
        "MOVE " + n(s.move, 1),
      ],
      context_badge: rateBadge,
      real_yield_available: real,
      nested: [
        "Flag if the yield range exceeds 80%, the curve inverts or MOVE reaches 15 points over its 756-day mean.",
        "Real yield is contextual. A one-session publication shift applies. More than two sessions of delay halts the related forecast.",
      ],
    },
    D_hedge_efficacy: {
      stressed: availableD ? D : null,
      primary: [
        "IEF−GLD " + n(s.ief_gld, 3, "", true),
        "SPY−IEF " + n(s.spy_ief, 3, "", true),
        "SPY−GLD " + n(s.spy_gld, 3, "", true),
      ],
      nested: [
        "IEF worst-day return · on SPY’s worst day " + p(s.ief_worst_day) + (s.ief_worst_date ? " · "+s.ief_worst_date : ""),
        "IEF mean on the seven worst SPY days " + p(s.ief_worst),
        "Flag if both 64-return stock correlations reach +0.15. Correlation alone cannot establish downside protection.",
      ],
    },
  };
  const seven_questions = {
    where:
      s.core_lights +
      " of 2 month-end signals pass at this close. " +
      level +
      " attention.",
    changing:
      (prior_level == null
        ? "First reading"
        : prior_level === h.level
          ? "Day " + h.days_in_state + " at " + level
          : "Moved from " + attentionNames[prior_level] + " to " + level) +
      (prior_lights != null && prior_lights !== s.core_lights
        ? ". Previously " + prior_lights + " of 2 passed."
        : h.up_streak
          ? ". One higher close."
          : h.dn_streak
            ? ". " + h.dn_streak + " of 3 lower closes."
            : "."),
    focus: conflict
      ? "Check short-term volatility against sector participation."
      : narrow
        ? breadthLine + " sectors above the 50-day average. Watch for broader participation."
        : s.core_credit === 0
          ? "Credit is at or below zero at " + p(s.credit_spread) + "."
          : A
            ? s.core_trend === 0
              ? "Stocks are below trend by " +
                n(Math.abs(s.trend_diff), 2, "%") +
                "."
              : "Check whether equity volatility subsides."
            : C
              ? "Review rates and the yield curve."
              : "Monitor the two signals through the next month-end.",
    confirm_vs_contradict: conflict
      ? "Weak breadth coincides with an inverted volatility curve."
      : A && B
        ? sessionExplanation(s, h)
        : A !== B
          ? "The two primary risk groups disagree."
          : stressNames.length
            ? "Pressure is confined to " + stressNames.join(" and ") + "."
            : "No risk group flags stress in the available data.",
    historical_next: matched_config.suppressed
      ? "No publishable episode estimate for this combination."
      : matched_config.n_ep +
        " episodes in the supplied reference. Historical outcomes are uncertain.",
    strengthen_vs_invalidate:
      h.level === 3
        ? "Three consecutive lower readings reduce attention one level."
        : h.dn_streak
          ? 3 -
            h.dn_streak +
            " more lower close" +
            (h.dn_streak === 2 ? "" : "s") +
            " would reduce attention one level."
          : h.up_streak
            ? "Another higher close would raise attention."
            : "Two higher closes raise attention. A qualifying critical shock can escalate immediately.",
    misread_risk: conflict
      ? "Conflicting readings carry no allocation instruction."
      : narrow
        ? "Bear-trap risk at " +
          breadthLine +
          ". Narrow participation alone cannot establish a recovery."
        : "The attention badge never authorizes a change to the locked allocation.",
  };
  return {
    as_of_et: day,
    macro,
    ...intelligenceEvidence(s, macro, record.delays),
    active_flags: intelligenceTriggers(s),
    observed: sessionExplanation(s, h),
    prior_attention: prior_level == null ? null : attentionNames[prior_level],
    prior_lights,
    trend_ok: s.core_trend === 1,
    credit_ok: s.core_credit === 1,
    breadth_washout: narrow,
    allocation_authority_pct: 0,
    attention,
    conflict_banner,
    clusters,
    seven_questions,
    matched_config,
    coverage: {
      vb2: false,
      rv20: Number.isFinite(s.rv20) && Number.isFinite(s.rv20_pct),
      breadth: Number.isInteger(s.c06_cnt),
      options: [s.vix_ratio, s.vix_gap, s.move, s.move_gap].every(
        Number.isFinite,
      ),
    },
  };
}

export function packIntel(day, inputs, previous) {
  const clean = {};
  for (const [key, v] of Object.entries(inputs))
    clean[key] =
      typeof v === "number" ? (Number.isFinite(v) ? +v.toFixed(8) : null) : v;
  return {
    day,
    inputs: clean,
    state: advanceAttention(clean, previous?.state),
    prior_level: previous?.state.level ?? null,
    prior_lights: previous?.inputs.core_lights ?? null,
  };
}
