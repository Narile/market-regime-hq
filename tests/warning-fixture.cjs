// The early-warning study as its read-only endpoint returns it. Invented numbers.
const base = { schema_version: "hq-ew-v1.0.0", allocation_authority_pct: 0, changes_the_share: false, engine_contract: { overlay_live_weight: 0 }, day: "2026-12-24", consecutive: 0,
  original: { reason: "LOCK_OR_VENDOR_DISAGREEMENT" }, records: [], gaps: ["sd-1", "sd-2", "esc"].map((model_id) => ({ model_id, as_of_close_date: "2026-12-23" })) };
const gap = { ...base, status: "GAP_PRESERVED" };
const context = { scheduled_equity_pct: 50, first_crossing: true, trend_light: "RED", credit_light: "GREEN", stocks_bonds_corr_63d: { value: 0.21 } };
const speeds = { fast_shock_cluster: { percentile: 71, vix_spot: 19.4, rv20: 17.2, vix_vix3m: 0.93 }, slow_erosion_context: { curve_12m_inv: { T10Y3M: { inverted: false }, T10Y2Y: { inverted: false } } } };
const study = (meta, estimate) => ({ ...base, status: "RECORDED", consecutive: 1, records: ["sd-1", "sd-2", "esc"].map((model_id) => ({ model_id, status: meta.status, abstention_reason: meta.abstention_reason, verification_passed: true })),
  telemetry: { record_meta: { as_of_close_date: base.day, verification_passed: true, ...meta }, context_state: context, channel_1_escalation_prob: estimate, channel_2_two_speed: speeds } });
const forecast = study({ status: "FORECAST", abstention_reason: null }, { candidate_prob: 0.241, ci_95: [0.09, 0.47], benchmark_prob_lights_sma200_vix: 0.262, n_effective_positive_episodes: 4, confidence_tier: "LOW_POWER_EXPLORATORY" });
const quiet = study({ status: "ABSTAINED", abstention_reason: "INSUFFICIENT_SAMPLE" }, { candidate_prob: null, ci_95: [null, null], confidence_tier: "LOW_POWER_EXPLORATORY" });
quiet.telemetry.context_state = { ...context, first_crossing: false };
module.exports = { gap, forecast, quiet };
