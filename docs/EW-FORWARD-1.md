# Forward forecast comparison

This is a research record. It has no authority over holdings, confidence, attention, alerts, the two allocation signals or either shadow study. It reads the existing sealed escalation inputs. The model and the allocation journal never read its output.

## Deployment and recovery

Use additive migration `drizzle/0041_ew_trials.sql`. With the table present, the next **existing** signed SD-1 collection registers the study before collecting observations. Never replay a live job to force an observation. The app can display a pending registration until the next run. The separate SD-2 schedule stays paused.

The read-only endpoint is `GET /api/research/early-warning`, under `comparison`. Registration, daily abstention or issue, and subsequent outcome are distinct immutable records. An original receipt conflict withholds its estimates and any scores that depend on it. A missing close leaves an incomplete path pending. A failed comparison does not authorize an alternative writer or suppress unrelated results. Review its status independently of the signed task's original receipt.

- Set `HQ_EW_ORDER_DISABLED=1` to pause the order comparison independently of raw recording. An estimate issued while paused has no constrained score.
- Set `HQ_EW_FORECAST_DISABLED=1` to stop the prospective companion and its scoring. This leaves the signed writer intact.
- To recover, use a known compatible build that preserves all settlement protections. Leave the table, original records and schedule in place. Never add observations for missed dates. A changed training set, source revision or protocol needs a new registration. Never replace a registration to get a comparison to run.

## Registered terms

The immutable registration stores the model identifiers, source digest, fitted coefficients, target IDs and exact training cutoff. The observations link to the original source and record their own eligibility, availability timestamps, decision cutoff, peak, exposure, probabilities, abstentions and order diagnostics. The registration uses the database clock. No issue before registration or at or after the next session open can enter the test. Only the original forecast with matched proof, timely prices, spot volatility, complete context and an eligible holding can seed a five-model comparison.

Use the first raw SPY close down at least 5% and less than 10% from the active peak. A direct jump to 10% or worse is a coverage exception. A tied or higher 252-session closing high resets the episode. A partial recovery cannot rearm it. Test 18% in 126 sessions at full scheduled equity first. Preserve the separate half-equity sample. The other targets are 17% and 20% in 126, 15% in 63, and 20% in 252. Only score a complete contiguous path, stopping the search for a breach at the first competing reset.

Use the same frozen R98 cohort for the two existing models and all three controls, split by target and exposure. Require at least five mature same-exposure outcomes, both classes and two overlap groups. Fit once with training-only scaling and the R98 ridge convention. The controls are the smoothed base rate (positives plus 0.5 divided by the sample size plus one), trend distance alone, and trend distance with depth and adjusted credit. The latter omits the two binary transformations. Those flags repeat the underlying trend and credit information.

Compare unrounded values only within the same origin, model revision, series, peak, reset convention, exposure and cutoff. Test every available severity pair at 126 sessions plus the 20% horizon pair. Leave 15% in 63 sessions unconstrained. Separately fit the closest order-respecting vector by equal-weight squared distance. Preserve nulls, failing inequalities and the untouched original. Score the two sets separately and check the denominators before interpreting differences.

The simulated warning threshold is 25% across all models and targets, fixed before forward collection. Simulate exiting the scheduled fraction at the next close unless it has reset or already reached a 10% loss. Count the latter separately. Measure sessions from that executable close to the first 10% loss before reset. Re-enter at the earlier of the close after reset and the horizon close. Chain same-vintage adjusted daily returns. Assume zero cash yield and 5 basis points per leg on the fraction sold. Missed rebound is the change in adjusted wealth from the trough while out to re-entry. Rebound, net performance and cost totals sum the separate episode effects, including overlapping paths. They cannot be interpreted as a portfolio return.

Compare Brier and log loss on common mature dates. Relative Brier reduction is control loss less challenger loss divided by control loss. The 5% objective confers no permission to promote. Resample connected groups of overlapping horizons together for a descriptive percentile interval. Also omit each group once without refitting. The offline report uses 2,000 grouped draws, the forward reader uses 500. Insufficient positive groups preclude a reliable conclusion. For the exploratory offline spot VIX comparison remove only input 3 from the same benchmark and keep the exact same training and scoring dates. This test never changes a registered forecast. The VIX gap in the eight-signal comparison is a distinct quantity.

## Reproduction and baseline

Run from the checked-out repo with Node 24 and use a fresh output directory.

```sh
node build.mjs
node tests/forecast-comparison.test.mjs
node tests/forecast-comparison.cjs
node scripts/ew-compare.mjs /tmp/ew-comparison-run
node "$KIT/reference/compare-builds.mjs" "$KIT/reference/reference-results.json" /tmp/ew-comparison-run/reference-results.json
```

Set `HQ_TEST_CHROMIUM` to the local Chromium executable when Playwright has no bundled browser. The synthetic browser check opens a conflict and both score series in four themes at widths 320, 390 and 1,280 pixels.

The export contains the original-shaped walk-forward cells, a separate in-sample order check and offline matched comparisons. This is revised historical evidence. Walk-forward fitting uses only same-exposure labels whose entire horizon had expired before the origin. These refits are kept separate from the frozen prospective fits.

Seven candidate vectors and six VIX benchmark vectors out of 22 full-exposure origins violated the longer-horizon inequality. Constraining the copies removed all violations with the original probabilities intact. The 28 original triggers and 134 mature labels are unchanged. Raw scores, exclusions and per-date forecasts match the supplied reference in all ten cells.

At 18% in 126 sessions the full-exposure sample has 16 common test dates, 12 overlap groups and 3 events. No half-exposure origin qualified for historical scoring. The 17% and 18% test dates, labels and forecasts are identical.

| Model | Brier | Log loss | Mean forecast | Event mean | Non-event mean | Ranking | Simulated warnings | False alarms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Original candidate | 0.245807 | 0.709594 | 31.70% | 24.76% | 33.30% | 0.513 | 9 | 7 |
| Trend alone | 0.169535 | 0.501108 | 29.85% | 34.48% | 28.78% | 0.667 | 10 | 7 |
| Three continuous | 0.183931 | 0.528547 | 30.98% | 35.30% | 29.99% | 0.641 | 9 | 6 |
| Smoothed prior | 0.173953 | 0.539213 | 26.11% | 22.22% | 27.00% | 0.038 | 11 | 11 |
| VIX benchmark | 0.271713 | 0.761277 | 34.47% | 25.07% | 36.64% | 0.462 | 9 | 7 |

Observed frequency was 18.75%. The candidate overestimated it by 12.95 percentage points. Candidate improvement versus trend was −0.076272 divided by 0.169535, or −44.99%. The descriptive grouped interval was −109.12% to −0.21%, and the omit-one-group estimates ranged from −63.17% to −28.10%. Only three escalations occurred in a sample with overlapping windows. This cannot establish statistical significance. Trend alone improved on the smoothed rate by 2.54%, below the 5% objective.

The candidate supplied 3.48 effective input dimensions on scored dates versus 2.64 for the continuous controls. The larger count did not yield better historical forecasts. Trend distance and VIX gap also overlap in stress. Separately, adding spot VIX raised primary Brier loss from 0.245455 to 0.271713. On the ten 20%/126 dates it reduced loss from 0.087333 to 0.086420, with just one event. Neither comparison justifies adding or dropping an input.

The automated evidence establishes software behavior and historical reproduction only. No prospective accuracy, economic improvement or live model promotion is established.
