// A normal trading day at 1 PM ET. Today's prices are a preview. The last
// verified close supplies everything else. Offline, synthetic, no credentials.
const DAY = "2026-12-28", LAST = "2026-12-24", NOW = "2026-12-28T18:00:00.000Z";
const zero = { allocation_authority_pct: 0 };
// The daily studies answer with the last completed close all day long.
const studies = { day: LAST, ...zero, changes_the_share: false, gold_pct: -12, rv_rank: 77.3, flat: -5.9,
  joint: { state: "Clear", vix: 15.51, move: 89.15, vix_p80: 19.92, move_p80: 105.86, vix_rank: 33.1, move_rank: 43.3, ...zero },
  dispersion: { state: "Clear", day: LAST, disp21: 0.00889, disp_p90: 0.01295, rank: 19, ...zero },
  tightening: { state: "Clear", real_bps: -3, breakeven_bps: -17, real_base: "2026-09-24", real_date: "2026-12-23", ...zero },
  capital: { ...zero, changes_the_share: false, DRTSCILM: { ...zero, period: "2026-10-01", released: "2026-11-02", value: 1.7, state: "Clear" },
    TOTCI: { ...zero, period: "2026-12-16", released: "2026-12-23", peak: 12.48, yoy: 12.55, value: 0.07, state: "Clear" } } };
function preview(locked) {
  const b = structuredClone(locked);
  const roll = (o) => { for (const k of Object.keys(o || {})) o[k] = k === "^TNX" ? "2026-12-28T17:55:00.000Z" : "2026-12-28T14:30:00.000Z"; };
  Object.assign(b, { day: DAY, locked: false, lastLocked: LAST, as_of: "2026-12-28T17:59:00.000Z", serverTime: NOW, reading_date_et: DAY });
  b.inputs.day = DAY; b.diagnostics.tnx_at = "2026-12-28T17:55:00.000Z"; roll(b.diagnostics.observedAt);
  for (const k of Object.keys(b.diagnostics.price_dates)) b.diagnostics.price_dates[k] = DAY;
  if (b.diagnostics.radar?.scan) b.diagnostics.radar.scan.through = DAY;
  // One more session has passed in each 63-session count.
  const count = (x) => { if (x && Number.isFinite(x.t11SessionsElapsed)) { x.t11SessionsElapsed++; x.t11SessionsRemaining--; if ("t11_days_left" in x) x.t11_days_left--; } };
  [b, b.inputs, b.result, b.daily?.radar, ...Object.values(b.daily?.results || {})].forEach(count);
  Object.assign(b.daily, { day: DAY, calendarDate: DAY });
  return b;
}
// The Worker writes the clock-health fields and the text summary. Fill them with
// the same functions, in the test page only, so the snapshot stays consistent.
// The fixture's last close is also the archive's last day, so let studies use it.
const page = (html) => {
  const at = "const v = viewOf(b, b.mode, clock);";
  if (!html.includes(at)) throw Error("Snapshot check moved");
  return html.replace("s.day > spec.baseline_snapshot_date", "s.day >= spec.baseline_snapshot_date").replace("day<=spec.baseline_snapshot_date", "day<spec.baseline_snapshot_date").replace(at, at + ' Object.assign(b, { stale: v.health.stale, alerts_paused: v.health.stale, missed_closes: v.health.missed, expires_at: v.health.expires_at, warnings: v.warnings }); b.summary = summary(v);');
};
// What the signed-in owner's private price panel receives. Invented prices.
const funds = { SPY: 731.2, HYG: 76.1, LQD: 102.6, XLB: 91.2, XLE: 88.4, XLF: 55.1, XLI: 160.3, XLK: 240.2, XLP: 80.7, XLU: 84.9, XLV: 141.6, XLY: 215.8, IWM: 226.4, GLD: 371.5, IEF: 95.3, UUP: 28.6, DBC: 24.1, RSP: 188.9 };
const tape = (search, at = NOW) => {
  const base = { day: DAY, changes_the_share: false, ...zero }, when = new Date(Date.parse(at) - 40000).toISOString();
  const quote = (source, kind) => ([symbol, price]) => ({ symbol, price, source, kind, intraday_as_of: when });
  const quotes = Object.entries(funds).map(quote("Tiingo IEX", "indicative")), refresh_after_utc = new Date(Date.parse(at) + 120000).toISOString();
  if (search === "?projection") return { ...base, feed_mode: "intraday_preview", official_close: false, alert_authority_pct: 0, through: LAST, quotes: quotes.slice(0, 3),
    estimate: { trend_pct: -0.93, credit_bps: -21.4, trend: false, credit: false, if_held_pct: 0 } };
  if (search === "?indices") return { ...base, feed_mode: "intraday_delayed", refresh_after_utc, quotes: Object.entries({ "^TNX": 5.06, "^VIX": 16.7, "^MOVE": 89.7 }).map(quote("Yahoo Finance", "quote")) };
  if (search === "?close") return { ...base, feed_mode: "eod_comparison", price_status: "secondary_delayed", prices: Object.fromEntries(Object.entries(funds).map(([symbol, close]) => [symbol, { symbol, day: DAY, close, source: "Tiingo EOD" }])) };
  if (search === "?index-close") return { ...base, feed_mode: "eod_context", readings: [] };
  return { ...base, feed_mode: "intraday_live", refresh_after_utc, quotes };
};
const signed = (html) => html.replace('<html lang="en">', '<html lang="en" data-quote-viewer>');
module.exports = { tape, signed, page, DAY, LAST, NOW, studies, preview, check: { state: "single", day: LAST } };
