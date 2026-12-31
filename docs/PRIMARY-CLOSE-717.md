# Tiingo closing authority · v7.1.7

This operational change applies to new closes starting December 31, 2026. It supersedes the dual-required closing policy in the v7.1.6 preview notes. No historical receipt is converted. The preview retains zero authority.

## Policy

- Require the Tiingo EOD session and complete native price histories. SPY trend uses the raw closing price. HYG and LQD use dividend-adjusted total returns with independent issuer checks. Preserve the exchange calendar, independent near-tie checks, execution timing and both frozen v4.6.5 models.
- The scheduled verification batches cover the three Core funds plus nine sector funds. The final check requires all twelve Tiingo closes. For each Yahoo pair that arrives, compare both raw and adjusted prices to Tiingo and retain the larger absolute difference in basis points. Exactly 15 passes the price test. A larger gap, disputed distribution or conflicting signal requires review. No missing Yahoo price or prior-day substitute may be counted as a match.
- Missing Yahoo alone is allowed. Retain missing names, null differences and a delayed secondary status. Keep rates and volatility faults visible separately. Research that requires two sources continues to require them.
- A complete comparison does not authorize a new share. The final correction receipt, latest seal and paired month-end evidence must all agree. Only a reconciled close can say `confirmed_tiingo_primary`. The Jan 4, 2027 close is the activation for an eligible Dec 31 decision. Actual execution is unknown.
- The 16:15 ET ingest and 17:45 and 20:15 ET verification windows keep their existing claims and recovery schedules. A late initial price can use the same verification batch. Public reads cannot start a verification. The print timestamp, receipt timestamp and closing session are distinct.

## Reproduction and recovery

Run `node build.mjs` followed by `node tests/primary717.test.mjs` on the pinned Node environment. It uses a simulated exchange clock, in-memory database and mocked vendors. Run the ordinary full release gates separately. The versioned adapter in `scripts/closing-policy.mjs` binds the provider rules at build time and in the test fixture. The adapter, bound launcher and policy hashes are recorded in `evidence/tiingo-primary717.json`. The earlier research registration and frozen source remain intact.

Before the first new decision, restore Sites 99 code if needed, retaining the additive policy table, ledger, receipts, settings and schedules. After a Tiingo-only lock, do not ask an older dual-required reader to interpret that decision. Preserve all sealed evidence and use a compatible reader or forward repair. Never replay a market job for a software rollback.
