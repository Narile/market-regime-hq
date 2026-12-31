# Close and research adapter changes for v7.0.4

The normal display reads the last closed book row. Pending targets, holds and execution clocks use the current operational decision record. The separate ?view=intraday read remains a preview. Neither read creates a new model signal. The ledger integrity alias uses the same handler.

The Dec 29 display reconstruction is dated Dec 30. The original first prints, forecasts, benchmark input files and dispersion crossing rules remain immutable. The supplemental input file is generated outside the live application. Run `node scripts/repair701.mjs DIRECTORY 2026-12-29 15` against the reviewed input directory to reproduce it. Keep the original file times. The directory contains the FRED CSVs for THREEFYTP10 and NCBEILQ027S, Yahoo two-year daily chart responses named by symbol (SPY, IWM, GLD and nine sector ETFs) and private Tiingo daily files named tiingo-SYMBOL.json for SPY, IEF and IWM. The worker ships derived observations and public economic prints only. The associated hashes identify that vintage. New downloads may differ. The repair requires the same session, journal revision and SPY close. It never admits future observations to earlier research. Subsequent scheduled captures use their own evidence.

NCBEILQ027S measures corporate equity liabilities. The 8.5% annual growth comparison has no credit or portfolio authority. Its 75-day hold begins at quarter end. The first FRED quarterly observation date is a quarter start. The observed 2026 Q3 release on December 10 preceded eligibility on December 14. The short cash, credit and rate rules are unchanged.

The cache migration adds a disposable public economic data table only. Unavailable, older or truncated downloads leave valid rows intact. All timestamps continue to age. Do not replace a stale cutoff with a new fetch time. The short-lived signed study is allowed to abstain when input delivery runs beyond its deadline.

Run `node tests/feeds701.test.mjs` for the new tests and the normal release suite for the frozen engine. Keep independent histories intact. The owner deferred the UUP distribution correction to a later release. Preserve the current vendor warning and recheck the gap independently when corrected.

## Candidate on the v7.0.3 and R86 production line

This integrates the v7.0.1 repair specification on top of release 88 (5654298). Engine v4.6.5, registered studies and the allocation ledger stay in place. The owner authorized the other fixes independently of the deferred UUP correction. Same-session checks and the 150 bps historical warning remain active.

### Before promotion

1. Verify the current site is still on the reviewed base. Check the newest sealed day against the candidate anchor. If it has advanced, capture a fresh approved migration anchor and repeat the panel, clock, hash and parity checks. Never replace a newer lock with the bundled Dec 29 receipt.
2. Validate additive migrations 0032 and 0033 on a copy of the database, in order after 0031. The former caches economic rows and the latter stores provisional checks and immutable display editions. Never edit existing ledger or observation rows.
3. Provision a separate server and scheduler secret named HQ_DISPLAY_PROBE_SECRET. Run scripts/display-probes.mjs on trading days at 16:45, 17:00 and 17:30 America/New_York. Each slot accepts one authenticated provisional check. The probe compares Yahoo quotes with any available Tiingo receipt. It cannot force a settlement or populate the ledger. Existing authorized capture at 17:45 and 20:15 ET can publish a complete verified edition. Prior to confirmation all eight routes keep the same dated reading. Keep the existing market schedules and provider quotas intact.
4. Compare independent UUP adjusted closes across the same 126 dates using both vendors. The Dec 30 check returned 234.70 bps. Tiingo reported a Dec 21 distribution of 0.71324 while four Yahoo queries lacked the adjustment. The below-50-bps acceptance target belongs to the deferred distribution repair only. Do not copy or derive either source from the other.
5. Run the complete release preparation and exact-build checks, including tests/atomic704.test.mjs and tests/feeds701.test.mjs. Verify both modes across trading hours, 16:20 ET and 17:15 ET through replay and monitor the next live transition. The Dec 30 runs were local clock replays. At 12:30 the supplemental data received at 15:51 ET was still unknown. Never backdate it.
6. If authorized checks eventually pass, publish the reviewed build only. Check all eight routes, dates, ledger, both policy states and the warning display again. Rollback restores the prior code without deleting either archive or editing settlement history.

### Interpretation

FRED identifies NCBEILQ027S as corporate equities held as liabilities, not loans. Its comparison is informational only. A future private-debt input needs its own series identification and review. The original nine-sector rule still compares unadjusted closes against 50-session averages. An isolated worst-day IEF return and the mean over seven days are distinct quantities.
