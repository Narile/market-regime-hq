# Matched levels, changes and early-warning availability

These are read-only diagnostics for the existing Independence and Early warning pages. They have no path to change the monthly target, confidence, market attention, forecasts or alerts.

## Paired overlap

The original seven-warning statistic and original eight-level rank retain their separate samples. The new diagnostic computes daily differences before dropping incomplete dates. A missing exchange session invalidates its own change and the following change. Both matrices use exactly the same 63 valid end dates. Either matrix having a constant column or failing numerical validation suppresses both. An incomplete latest close cannot become a current result.

The data route adds pairEvidence to /api/independence. The archive reports the dates, exclusions, effective dimensions, mean absolute pair correlations and strongest pairs. The latest comparison labels archived, historical, mixed and verified inputs separately. A pair with either endpoint reconstructed counts as historical. An unavailable latest result never discards the historical study. Historical windows are split according to the final close against the running high from July 2007. Within each group, the pair ranking uses median absolute correlation while the displayed value uses the signed median.

Run `node scripts/paired-overlap.mjs` from the repository root with Node 24. This checks the full exchange grid against a separate price tape and the overlapping modern exchange schedule. The 4,630 valid rolling windows consist of 3,020 normal and 1,610 stressed windows. The last 63 matched dates span 67 sessions, from Sep 22 to Dec 24, 2026. Missing levels on Oct 12 and Nov 11 exclude those dates and the next session in each case. Effective dimensions are 1.781837 for levels and 3.911036 for changes. The separate level-only rank stays 1.721867. In stress, the trend gap and stock volatility gap have signed median correlations of −0.850 in levels and −0.843 in daily changes. Spot VIX in the forecast study is a different input. These overlapping, reconstructed windows cannot establish independent predictive gains.

## Missing context

The early-warning report's macroCoverage object counts distinct eligible first crossings in the primary 18% within 126 sessions escalation study since Dec 31, 2026. The diagnostic checks the frozen primary sample support, the dated close and holding proof, matched spot benchmark, exposure, price anchor, timing, receipt and input integrity. It counts a blocked date only if removing the macro requirement alone would leave the origin eligible. It never removes that requirement in the writer. It records which of the Treasury series and term premium were absent or stale. The denominator includes eligible blocked and issued dates. Repeated reads cannot count an origin again. Unreadable checks, mixed receipts and simultaneous failures cannot establish a macro-only block. A failed coverage read or timeout is unavailable, separate from zero.

Run `node build.mjs` and `node tests/paired-overlap.test.mjs`. A synthetic sequence tests seven origins, including retry conflict and simultaneous failures. Two macro-only blocks among three otherwise eligible dates test the counting logic. They say nothing about the actual market or the prevalence of missing inputs. The narrower Fast shock wording describes the existing rounded mean of three historical ranks. Component values and the formula are unchanged.

The analytics lead owns these additions. Restore the preceding reviewed application revision to remove them. There is no migration, backfill or change to registered studies.

## Independent recovery
Set HQ_PAIRED_RESEARCH_DISABLED=1 to suspend the new paired panel. HQ_MACRO_COVERAGE_DISABLED=1 suspends the read-only macro exclusion count. Neither switch changes input eligibility, close processing, forecasts or existing historical evidence. Re-enabling resumes reads without backfilling the journal.
