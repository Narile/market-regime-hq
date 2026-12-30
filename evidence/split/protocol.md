# Frozen protocol for hq-split-1

## One primary question

Does a forecast using sector dispersion and real-yield tightening **only when daily trend and credit disagree** reduce the error of HQ's seven-warning benchmark for a 10% peak-to-trough SPY decline over the next 63 exchange sessions? Evaluate the entire stream, including days when forecasts coincide. Neither a disagreement nor an elevated forecast changes the equity target, confidence, alerts or the execution window.

## Inputs and clock

1. Obtain the same verified record and intelligence snapshot used by worker/six/evidence.js. Reuse warnings(record, snap), including the context67 validity masks. In order, the warning bits are trend, credit, breadth, vol, rates, liquidity and hedge. One means warning. The raw core_trend and core_credit bits mean pass. Invert exactly once as the existing warnings function does. Never derive these bits from portfolio holdings, a pending trade or a UI badge.
2. Append two separate binary inputs in this order. tight is the matched real-yield and breakeven test. disp is the same-day nine-sector test. Use the contract in 01-INTEGRATION.md. Keep the existing rates and breadth bits. Do not require both extra warnings to be on.
3. Freeze the protocol, source commit, calendar, field order, seed and coefficient digests before the first eligible close. Issue on or after the later of the verified rollout and Jan 4, 2027, the first session of the reference fit. No retrospective issues. If rollout misses a session, show the actual gap. Continue verified price capture even when a forecast is missing. Keep the forecast and first-crossing radar separate.
4. Use reference/forecast.mjs as the executable model definition. fitQuarter(rows,firstSession) fits all four models on the **same** complete dates, across all core states. Refit at the start of each exchange quarter using expanding history, a minimum of 756 eligible rows, both outcome classes and only outcomes due and known strictly before the first session. Use the exchange-local date of first valid knowledge. Store and seal one fit before scoring that quarter. No stale carryover. Enforce unique origin, feature order, finite coefficients and matching fit hash.
5. The model is logistic regression with standardized columns, population standard deviations, unpenalized intercept and L2 penalty C = 0.1. The exported coefficients already apply to unscaled bits. Record historical prevalence from the same training rows. Do not tune parameters or recalibrate after seeing the results.

## Forecasts on each eligible day

| Daily trend | Daily credit | Primary forecast |
|---|---|---|
| Pass | Pass | base |
| Fail | Pass | pair |
| Pass | Fail | pair |
| Fail | Fail | base |
| Unknown | Any, or vice versa | unavailable |

Store the full-precision values from scoreShadow(fit,row). Supply date, verified, receiptDay, asOfDay, availableAt, cutoff and all nine bits. The adapter proves the as-of time of every source, calendar and receipt. Use the last required input's actual availability time. Include first-fit ID, snapshot ID, due date and source digests.

- base uses the original seven. rate adds only tight. sector adds only disp. pair adds both. frequency is the training event rate.
- conditional uses the table above. sectorSwitch and rateSwitch use their named model on disagreements and base otherwise. Also track the always-on pair as a control.
- Log one ISSUE for each eligible row or one GAP for each partial or missing row, mutually exclusive. Store the missing fields, reason and any computable controls in that single record. An incomplete pair on disagreement means no conditional forecast. Do not silently substitute a clear bit or the baseline. Score primary comparisons only on identical eligible dates. Report expected sessions, partial, invalid, eligible, matured and unscored counts by state.

## Scoring and decision standard

Use worker/six/calculation.js target(path,63) on the origin's raw verified SPY close and the next 63 exchange closes. Start the running peak at the origin. Score one if the largest subsequent peak-to-trough loss reaches 10% under the existing six-decimal, half-even percentage rule. Wait for the entire path even if a decline happens early. Missing prices leave the label unscored. Preserve late repairs as revisions with actual timestamps. Never overwrite an original record. This target cannot establish that an initial 10% loss will deepen to 30%, or quantify portfolio protection.

- Primary error is the mean of (probability minus outcome) squared. Report relative gain as 100 × (1 − conditional error / base error). Report error against prevalence, the two single-input controls and the always-on pair on the same dates. Show both disagreement directions. A zero denominator yields unavailable.
- Report coverage daily and descriptive results quarterly. For a proposed upgrade, seek at least 5% lower error than base overall, a win over prevalence and a gain over sectorSwitch. Require a positive lower 95% paired block-bootstrap bound vs base and a credible incremental gain over sectorSwitch before favoring the pair. Use 5,000 draws with seed 7912, contiguous 63-session circular blocks and 21/126-session sensitivity. Resample the full dated stream with its masks and identical indices for every forecast. Report degeneracy and unstable estimates.
- Check log loss, mean forecast vs observed frequency, calibration slope and intercept. Compare detection lead, misses and false warnings at the same warning budget. For this diagnostic only, rank each stream's matured common dates and retain the top 10%, rounding down, breaking ties by earlier date. Cluster positive origins separated by at most 63 sessions. Count each cluster once, measure first warning to first qualifying loss and report warning dates with no loss in their own horizon. This retrospective budget is never an alert threshold. Also score 63-session nonoverlapping offsets and remove one entire cluster span at a time. Publish deterioration or thin evidence explicitly.
- Keep current authority at zero. The above are future review criteria, independent of release readiness. Sparse episodes, repeated quarterly looks, poor calibration or conflicting diagnostics leave the finding exploratory. Any future change to allocations requires its own portfolio test, including delay, re-entry, turnover, participation and severe loss outcomes. Preserve six-1 and its study schedule exactly.

## Reproduction and independence

The audit used 2,761 session rows from Jan 4, 2016 to Dec 24, 2026. research/seed.csv contains derived flags and labels. The seven flags, eligibility and outcomes track HQ's six research archive. The extra flags use historical rates and sector data. The initial 2027Q1 fit uses 2,597 complete, mature rows with 517 positives. Use only this frozen mature subset plus subsequent valid prospective records. Never fill the unlabelled seed tail. The replay assumes historical knowledge on the due date, uses revised history where present and permits a one-session rate fill. The production rules require verified timestamps and documented common nonpublication. Record this distinction in every comparison.

Run node research/diagnostics.mjs for the entire replay. The audit-flags.csv supplement contains only derived comparisons for equal-weight narrowing, the VIX/realized-volatility study, joint volatility and T11 danger. These are excluded from the forecast. Report effective dimensions as p² divided by the sum of all squared Pearson correlations, diagonal included. Use 756-session windows with at least 719 common complete rows and no constant columns. Keep the same seven active columns as the headline. Show latest, median, coverage, fraction reaching six and a separate stress subset at least 10% below the trailing 252-close high. Report substitutions and expanded sets separately. Track six on both latest and median windows. Never transform or add columns solely to reach six.

The timing rule was selected after reviewing the archive. Matched forecasts span Jan 2, 2020 to Sep 25, 2026. Only five positive clusters appeared in the historical check, grouped by gaps over 63 matched forecasts. The 2021–22 cluster supplied 56 of the 78 positive split dates. The pair averaged 23.55% on split days against 33.33% observed. Treat all historical results as discovery evidence.
