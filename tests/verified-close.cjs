// Synthetic feed agreement for the archived UI test date only.
module.exports = () => ({
  state: "verified",
  day: "2026-12-24",
  checked_at: "2026-12-24T22:31:00.000Z",
  pending: [],
  missing: [],
  divergent: [],
  max_core_bps: 3.145,
  checks: "SPY HYG LQD XLB XLE XLF XLI XLK XLP XLU XLV XLY"
    .split(" ")
    .map((symbol, i) => ({
      symbol,
      day: "2026-12-24",
      yahooDate: "2026-12-24",
      tiingoDate: "2026-12-24",
      yahooSource: "Yahoo Finance",
      tiingoSource: "Tiingo EOD",
      status: 200,
      bps: i === 2 ? 3.145 : 0,
      pending: [],
      divergent: false,
    })),
});
