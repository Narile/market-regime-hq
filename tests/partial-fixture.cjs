// The morning after a close whose full price check did not finish. The three
// core prices match, so the app shows that close without letting it decide.
// Shaped by worker/service.js and worker/observations91.js. Synthetic values.
const DAY = "2026-12-24", LAST = "2026-12-23", NOW = "2026-12-28T13:15:00.000Z", CHECKED = "2026-12-25T01:15:00.000Z";
const zero = { allocation_authority_pct: 0, changes_the_share: false };
const watch = { display: true, scoring: false, decision: false, study: false, alert: false };
const field = (source, period, value, more = {}) => ({ source, period, available_at: null, received_at: null, validated_at: NOW, verified_through: period, eligible: true,
  next_expected: "Next scheduled close", revision: null, quality: "indicative", reason: "Independent panel, not a verified close", ...more, value, eligibility: watch });
const release = (source, period, available_at, value, quality) => field(source, period, value, { available_at, quality, credit_eligible: false });
const fields = {
  privateMoney: release("FRED · NCBEILQ027S", "2026-07-01", "2026-12-14", 19.35, "latest_release"),
  TOTCI: release("FRED · TOTCI", "2026-12-16", "2026-12-23T21:25:00.000Z", 0.07, "archive"),
  DRTSCILM: release("FRED · DRTSCILM", "2026-10-01", "2026-11-02T19:02:00.000Z", 1.7, "archive"),
  volatilityCurve: field("VIX / VIX3M", DAY, 0.877), spy_gld: field("SPY / IEF / GLD", DAY, 0.498), spy_ief: field("SPY / IEF / GLD", DAY, -0.434), ief_gld: field("SPY / IEF / GLD", DAY, -0.011),
  cyclicals: field("XLI / XLU / UUP", DAY, -8.23), slope: field("FRED · T10Y3M", LAST, 60, { reason: "Independent release" }),
  dollar: field("Tiingo · UUP adjusted", DAY, 6.13, { adjustment_review: true, gap_bps: 234.7, quality: "adjustment_review", reason: "Feed adjustment review" }),
};
const funds = ["SPY", "HYG", "LQD", "XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"];
function edition(snapshot, now = NOW) {
  const b = structuredClone(snapshot);
  b.serverTime = now;
  b.daily.calendarDate = now.slice(0, 10);
  Object.assign(b.vintage ||= {}, { verified: LAST, price_day: DAY,
    core: { day: DAY, slot: "saved", status: "matched", checked_at: CHECKED, checks: funds.slice(0, 3).map((symbol) => ({ symbol, bps: 1.8 })), ...zero },
    official: { id: LAST + ".15", day: LAST, pending_session: DAY, checked_at: "2026-12-24T01:15:39.000Z" },
    continuity: { ...zero, alert_authority_pct: 0, confidence_change: 0, session: DAY, verified_through: LAST, display_edition: LAST + ".15", eligibility: watch, fields,
      latest: { day: DAY, job: "correction_verification", run_at: DAY + " 20:15:11.000 ET", status: "review", matched: 0, confirmed: false, checked_at: CHECKED, yahoo_missing: funds, tiingo_missing: [], conflict: [], pending: [], next: "Escalated" },
      policy: { active: snapshot.share_in_force_pct, decision: snapshot.decision_date_et, pending: null, held: true } } });
  return b;
}
// The evening itself: the next session's check failed and even the core prices
// are not in, so the app stays on the last official edition.
const HELD = "2026-12-29T02:30:00.000Z", NEXT = "2026-12-28";
function held(snapshot, check) {
  const b = edition(snapshot, HELD), c = b.vintage.continuity;
  delete b.vintage.core; delete b.vintage.price_day;
  b.daily.calendarDate = NEXT;
  b.vintage.official = { id: DAY + ".15", day: DAY, pending_session: NEXT, checked_at: check.checked_at };
  Object.assign(c, { session: NEXT, verified_through: DAY });
  Object.assign(c.latest, { day: NEXT, run_at: NEXT + " 20:15:11.000 ET" });
  return b;
}
// The same evening under the closing rule that began December 31: Tiingo sets
// the close, so a missing Yahoo price is not what holds it.
// The shared snapshot was captured on the 26th, before the next session.
const WAITING = "2026-12-26T20:00:00.000Z";
function primary(snapshot, latest = {}, now = WAITING) {
  const b = edition(snapshot, now), c = b.vintage.continuity;
  delete b.vintage.core;
  Object.assign(c.latest, { policy: "tiingo_primary_15_v1", tolerance_bps: 15, secondary_status: "delayed", confirmation_status: "pending", job: null, run_at: null, status: "awaiting receipt", matched: 0, checked_at: null, next: "17:45 ET", ...latest });
  return b;
}
module.exports = { primary, WAITING, HELD, held, DAY, LAST, NOW, edition, evidence: { day: DAY, state: "single" } };
