# Market Regime HQ · UI v7.0.4

## Data feeds · December 30, 2026 · 21:14 ET

Tiingo supplies the 18-fund end-of-day cache and completed Bitcoin bars. FRED supplies dated observations with a validated cache. Cboe leads the volatility curve, and MOVE retries up to three times. The public status page shows coverage dates and sources. Engine v4.6.5, decision evidence, allocation weights, existing job times and ledger rules stay unchanged. No credentials or personal data appear in the new responses.

The new read-only page is [Data feeds](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/feed-health). Its JSON endpoint `GET /api/provider-health` reports day, checked, etfs, btc, indices, economy and allocation_authority_pct. Entries give symbols, source and through dates, plus an exact-day indicator for daily prices or receipt and check information for economic data. An expiring authenticated installation check on POST also returns ran. BTC adds source, curve history recognizes FRED VIXCLS, and IWM_PRIMARY preserves separate adjusted price evidence when present. No settlement fields were removed. See [operation and recovery](docs/DATA-FEEDS.md).


[Dated readings and release history](docs/R86-followup.md)

[Live dashboard](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/) · [Executive mandate and rollback procedure](EXECUTIVE-MANDATE.md) · [v6 engineering notes](SHADOW-PILOT.md)

## v6.8.4 · Independent month-end checks · December 29, 2026

Engine v4.6.5 · changes_the_share: false. The computation is unchanged. A changed decision now requires review before activation even if the latest vendor prices agree.

- At each month-end verification, compare each vendor's fresh Base trend, credit and target separately to the locked decision. Preserve the original price record. The appended evidence contains `fresh_yahoo`, `tiingo`, observation times, adjustments and `decision_review`. Missing, stale or reused Core evidence cannot clear a hold. Settings shows the comparisons. The owner review process remains required for disputed decisions.
- `GET /api/receipts` matches expected exchange dates since December 28 against corrections. A missed date stays open. `monitor.action` distinguishes a closed market, an eligible new check, an existing claim needing reconciliation, failed evidence requiring escalation and a completed verification. “Complete” requires the matched receipt, the completed claim, 12 funds and corresponding ledger evidence. Check the full chain separately at `/api/ledger/verify`. An open claim can only reconcile stored results. Do not repeat settlement.
- The evening checks remain scheduled for 20:15 and 20:20 ET. Keep the December 28 outside-window exception on the record. Do not replay a missed market date. Neither isolated fault tests nor historical results prove successful live delivery.
- Bitcoin comparisons identify coincident observations. The rates summary distinguishes the three Core tests from real yields and term premium.
- Restore Sites release 61, UI v6.8.3, commit `5d9e81ca5e927aab87c63270df0cfe95bdcc35a3`, if rollback is necessary. Preserve the database, receipt history, job identities, credentials and the append-only journal. Review any in-flight claim before rollback. Release 61 lacks monitor.action and requires supervised checks for threshold revisions.

## v6.8.3 · Release review · 2026-12-29 07:09 ET

Engine v4.6.5 · changes_the_share: false · 233/233 month-ends for both models.

Partial vendor revisions stay visible, correction results must match their jobs and material changes remain visible in replay. The owner removed scheduled deployment delays. Allocation rules, private data boundaries and market schedules are unchanged.

- The price comparison adds `yahoo_observations` (provider, endpoint, request, symbol, day, bar_at, observed_at, close, adj and status) and `yahoo_unresolved`. The cross-check and alerts responses can include `correction_notice`.
- Verification receipts add `reconciled` to correction entries where applicable. Correction history retains market_date, attempts and resolution. It adds phase, receipt_at_et, requires_reconciliation, open, claimed_at, last_attempt_at, last_run_et, age_seconds, checked_at, observed_at, ledger_head, coverage, reused, missing, divergent, pending, yahoo_unresolved and notice. An unresolved correction cannot stand in for a verified run.
- Signed job reconciliation also records comparison evidence, reason, inserted and recovered status where available. No public fields were renamed or removed. Migration 0024 adds the correction_trace table. Preserve that table on rollback.
- Restore Sites release 60, UI v6.8.2, commit `36445c112d8ed23b94a824faf4638987a20344e8`, if needed. Keep all data, schedules, credentials and seals. Review any active correction before switching code.

## v6.7.1 · Research revision

This revision keeps the same public UI number. Sites version 55 and tag v6.7.1 are the rollback point. Preserve the database on rollback. The additional research table has no links to either allocation book.

The 63-session risk frequencies use the ending S&P 500 close. They do not count an earlier temporary breach. The Bitcoin card shows the UTC bar day and first usable instant. The two UTC age fields are distinct from the feed heartbeat. The evidence API distinguishes excluded inputs from outages and returns `attention_uncertain` when missing data could mask an escalation.

### Private monthly study

The signed 20:15 Eastern correction job takes the first print at month-end, starting December 31, 2026. There is no public route or dashboard control. The first NYSE close in the following month is the entry cutoff. A late task records a missed cutoff and cannot backfill predictions. Both verification jobs check for matured outcomes. A missing outcome bar leaves a pending event for retry. The study continues for at least 36 months. Abstentions are not forecasts.

- Configure the original monthly_features.csv as an operator-controlled private HTTPS source using the server-only HQ_MONTHLY_FEATURES_URL binding, or as literal CSV in HQ_MONTHLY_FEATURES_CSV. No redirect is followed. Keep the location and raw file outside Git, the dashboard and public assets.
- Use a date column with exact NYSE month-end dates (YYYY-MM-DD), followed by the original 13 numeric predictors in their original order. Other predictor columns are ignored. An optional available_at_utc column after those 13 supplies the row vintage. Otherwise the logger records when it observed the dated row. Supply historical rows for calibration and update the source before each month-end job. New dates, revised prices and updated CSVs cannot replace a frozen forecast.
- Missing, stale or incomplete inputs produce an abstention. The source file is not bundled. Do not substitute sample predictors or move the study into the operational ledger.
- Yahoo adjusted SPY and IEF returns determine the 64-session reference inputs and realized outcome. The stress flag compares the month-end adjusted SPY close with its running daily peak since inception. The model standardizes predictors with population SD, fits an unpenalized intercept and ridge penalty 10 separately for each model, then averages predictions. The gold and Bitcoin readings are observations only.
- The first return starts after the execution close. The last ends at the next execution close. Sort daily SPY total returns ascending with earlier sessions first on ties. Average the corresponding IEF returns on the worst ceiling of 10% of sessions. Predictions, outcomes and absolute errors use decimal returns. Squared errors use their squares.
- Inspect hedge_forecast_log through authorized database access only. Events are freeze, outcome_pending and outcome. The first record seals the input vintage and any predictions. Later outcomes append separately. Test locally with `node tests/hedge.test.mjs` using an isolated in-memory database.

## v6.7.1 · Market Backdrop

The four-pillar strip below the Core has zero allocation authority. Dollar and gold tightening is distinct from joint global stress. Only the global stress quadrant counts toward the stress total. December 24 is Mixed. Halted observations cannot supply support.

Both dollar panels disclose differences above 150 bps between vendors’ distances from the 126-session adjusted average. The Bitcoin bar age uses UTC dates. The separate feed age governs holiday availability. Evidence coverage excludes the retired input and keeps the checks for available sources.

Latest CSV and JSON select the governing month-end row. The verifier also exposes the comparison row and the actual chain head. Historical CSV bytes and seals are unchanged. The prior yield comes from the previous NYSE session when sealed. Both models remain on engine v4.6.5. To roll back the presentation and API changes, redeploy Sites version 54 (v6.7.0) with the existing database.

## v6.7.0 · Observational research

Small-Cap Breadth, Dollar & Gold Weather and Global Liquidity Pulse carry zero allocation weight. The Decision Matrix shows the last two as diagnostics only. The frozen v4.6.5 engine, monthly decisions and shadow ledger are independent of all three endpoints.

| GET | Inputs | Halt threshold |
| --- | --- | --- |
| `/api/smallcap-breadth` | Adjusted IWM/SPY relative return over 63 NYSE sessions. Zero counts as broad. | More than 2 NYSE sessions |
| `/api/dollar-gold-quad` | The dollar observation from Growth vs. Dollar and GLD's distance from its 126-session average, paired by date. Only two strictly positive distances indicate stress. | More than 2 NYSE sessions |
| `/api/btc-liquidity` | Completed Yahoo BTC-USD bars sampled once per NYSE session against a 200-session simple average. The separate source clock runs through weekends and holidays. | More than 3 UTC calendar days |

The Bitcoin card distinguishes the equity session, UTC bar date, first eligible time and latest feed date. Yahoo stamps a daily candle at the start of its UTC day. Its Eastern calendar label is the previous date. The close is available only after the candle ends. For example, the December 24 label uses the December 25 UTC candle, first eligible December 26 at 00:00 UTC. Time Machine only includes candles complete at the selected close. The 11.7-year badge identifies the study window. Historical charts require a full 200-session warm-up.

Run `node tests/context67.test.mjs` for the December 24 references, parity with the existing dollar reading, timing boundaries, zero weights and isolation from ledger writes. Data is bundled in `seed/context67.json`. Verified ETF closes extend the observations via the existing research records. Only BTC-USD uses a new feed, with its own cache in migration 0020. The previous build is preserved at tag `v6.6.1` and Sites version 53.

See the [innovation charter](docs/INNOVATION-CHARTER.md) and [release review](docs/RELEASE-REVIEW.md) for the engineering boundaries and pre-publication checks. Retain a recovery point for each deployment.

## v6.6.1 · Evidence and forecast audit

The two allocation signals and sealed ledger remain on engine v4.6.5 and server release v5.0.0. Both models use the same market observations. Changing the model changes the policy label. The five groups identify shared inputs so that repeated observations do not count as independent signals.

- In Client and Quant, look for **INCOMPLETE EVIDENCE** on live or historical readings. The snapshot names missing inputs and late sources, dates and lags. VB2 is **UNAVAILABLE / EXCLUDED** pending an approved rule. RV20 percentile uses the 20-session standard deviation of SPY log returns (sample denominator 19) and an expanding distribution from July 2007 through that session.
- Daily inputs allow two sessions after availability. Weekly term premium allows at most seven sessions and ten calendar days. Both ends of the comparison must qualify. The FRED shift stays at one session. Macro forecasts remain Research Preview through 2027 and carry zero allocation weight.
- [Attention episodes](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/files/attention-episodes.csv) group consecutive equal levels. The CSV reports the union of active flags and exclusions, with SPY peak-to-trough price drawdowns from the opening close through +21 and +63 sessions. A blank horizon means insufficient observations. Historical observations are reconstructed and can reflect revisions.
- Starting January 2027, the first verified close saves raw_features, data_vintage, app_version and frozen_forecasts in the shadow log. Migration 0019 adds a separate append-only table for matured_outcomes. The maturity clock counts exchange sessions. No return is inferred across a missing print. The live ledger CSV joins these five fields by session. Older records have empty metadata. The existing SHA-256 chain covers the original columns only. The new fields have database edit guards and do not extend the scope of those seals.
- Weekday jobs run at 16:15, 17:45 and 20:15 Eastern with a separate 13:15 early-close job. Files distinguishes skipped dates from failed attempts. Open [Sandbox](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/#sim) to view the checks. A missing verified close keeps simulation locked.
- To roll back the UI and worker, redeploy saved Sites version 52 (tag v6.6.0, commit 7776e1cf5c18236ec11cc4e7a3354c91c676646d). Retain migration 0019 and the original ledger.

## v6.6.0 · Macro Regime Forecasters

[Live close](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/?mode=quant) · [Joint alert on March 31, 2025](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/history?date=2025-03-31&mode=quant)

This is a standalone market-regime research tool. Users decide how or whether to apply the signal. Only the two original model inputs determine the 0%, 50% or 100% equity signal vs. short-term T-Bills. The two forecasts, their matrix and the term premium have no allocation authority.

- Open either tile below the yield curve to inspect its dates, changes, persistence, reset rules and the supplied 1991–2026 research. The statistical results come from the v6.6 handoff. They are separate from the shorter observed history in Time Machine.
- Both FRED series enter the NYSE calendar one trading session after observation. Subtract the level 126 sessions earlier using the same shift. Real yields above +25 bp for three closes raise an alert. A move above +10 through +25 bp puts the reading on watch. Three closes at or below +10 bp clear an alert. A term premium rise of at least 35 bp for three closes qualifies a concurrent alert as a confirmed bond tantrum without another vote.
- Gold and broad commodities each use Yahoo adjusted close divided by the adjusted close 126 sessions earlier, minus one. Both returns must exceed zero for five consecutive closes to trigger an alert. Five closes with at least one nonpositive leg reset it. One positive leg indicates Watch outside a hold or reset.
- An observation at either end of the window outside its applicable freshness limit halts only that forecast. Missing data and skipped sessions interrupt streaks. The matrix stores null for an excluded vote, zero for an eligible inactive vote and one for an alert. It does not change the provisional v6.5 attention calculation.
- The macro field in GET /api/intelligence-snapshot contains source dates, lags, changes, raw and persisted states, streaks and the matrix. Migration 0018 adds macro_json to the same first-print shadow insert beginning January 2027. The existing guards prohibit edits, deletes and replacements. It does not touch the allocation ledger.
- For a research rebuild put DFII10 and THREEFYTP10 FRED CSVs (no extension) and GLD.json and DBC.json Yahoo daily chart responses in .tmp/66. Run node scripts/seed-macro.mjs then npm run build. Keep source responses out of Git. The 5,679-session derived tape starts June 1, 2004 and includes warm-up. Observations may reflect later vendor revisions. This is a publication-delay model, not a vintage archive.
- Rollback uses saved Sites version 51 (tag v6.5.1, commit 7eb0c377c8ae752c009a1afa55ae9044682a663e). Redeploy that saved version to the same project and leave the additive column and all sealed rows intact.

## v6.5.1 · Market attention (provisional)

[Quant](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/?mode=quant) · [Client](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/?mode=client) · [Critical replay](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/history?date=2026-12-18&mode=quant) · [Conflict replay](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/history?date=2026-03-23&mode=quant)

The open brief, four expandable risk groups and evidence sheet describe the Month-End model. They carry **0% allocation weight**. Client view shows three short sentences. The live module hides during simulation, quarantine or stale data. During a live session the dated brief uses the immediately preceding locked session. Intraday changes never advance the attention counter. For an intraday preview, the dashboard CSV check compares the last sealed record to that session’s validated 12-symbol EOD evidence. The preview remains unverified. Engine v4.6.5, model weights, lock cadence and the 12-symbol audit remain unchanged.

### Research coverage

- The state machine follows the v6.5 handoff. Two consecutive higher closes raise the level. A raw Critical reading with VIX/VIX3M at or above 1.05 escalates immediately. Three consecutive lower closes drop one level. The conflict rule requires one or fewer sectors above trend and a volatility ratio of at least 1.00.
- VB2 remains UNAVAILABLE / EXCLUDED. RV20 percentile uses the expanding observed history from July 2007, including the current session, of annualized 20-session sample volatility of log changes in raw SPY. Missing observations are excluded. The start state is Routine. The archive reconstructs observation dates, without guaranteeing point-in-time publication vintages.
- Across 4,776 sessions in 2008–2026 the reconstruction yields 60.1% Routine, 17.6% Monitor, 14.2% Elevated and 8.1% Critical, with 230 transitions (12.1/year). The supplied benchmark is 49.4%, 28.3%, 14.4%, 7.9% and 12.7/year. December 18 is Critical on day 10 with a 92.7 percentile rank. The handoff example shows day 4 and 89.1. Obtain the original input series and definitions before certifying research parity.
- Only the dated December 18 example in `seed/cond_probs_v215.json` can display the supplied statistics for zero passing signals. A complete Protocol v2.15 table is outstanding. All other results are suppressed. The evidence filter excludes samples below 15 independent episodes and out-of-sample sign reversals. Never populate unverified outcomes by interpolation.
- The supplemental groups are descriptive. Rates flag above 80% of the yield range, a negative 10Y minus 3M spread, or MOVE at least 15 points over its 756-session mean. Diversification flags if both equity correlations reach +0.15. Joint leadership uses the signs of 63-session relative returns. These are explicit display conventions pending the full research definitions. They do not drive attention or allocation.

### Operation and rollback

- `GET /api/intelligence-snapshot` reads the most recent stored snapshot. Optional `?date=YYYY-MM-DD` returns the nearest available close on or before the date. The Time Machine uses its embedded series and the existing archive request. The optional adapters in `worker/intelligence-feeds.js` isolate IWM (Yahoo and Tiingo, 25 bp tolerance) and DFII10 (FRED, see v6.6 timing above). Vendor credentials stay on the server.
- Migration 0017 adds a revision-aware daily cache and an insert-only prospective log. The verified close job writes the first reading per trading day from January 2027. Later revisions can update the cache only. The sheet displays up to 20 recent entries. Public reads never write entries.
- Normal builds use the checked-in derived tape. For an offline rebuild, run `node scripts/seed-intelligence.mjs` with historical Yahoo chart JSON at `.tmp/machine/{SPY,IEF}.json` and `.tmp/65/IWM`, FRED DFII10 CSV at `.tmp/65/DFII10`, and the matching IWM Tiingo daily array at `.tmp/65/check`. Keep all source extracts outside Git.
- Run `node scripts/verify-audit641.mjs` against commit `99a166cb8949`, `node tests/intelligence.test.mjs`, and the normal release and rendered layout suites. To roll back, redeploy Sites version **49** (v6.4.2, commit `20035f085bda`) on the existing project with its database, scheduler and secrets preserved. The prior reader ignores additive intelligence fields. Retain all ledger history.

## v6.4.2 · Time Machine market context

[Open March 23, 2020 in Quant](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/history?date=2020-03-23&mode=quant) or [June 30, 2006 in Client](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/history?date=2006-06-30&mode=client). The date picker begins January 3, 2005. Before July 11, 2007 the screen shows only market context. The first complete stock, bond and gold reading is February 22, 2005. Growth vs. Dollar starts August 28, 2007. Fast-Crash Radar starts December 4, 2007 with a five-session change available December 11.

- The historical route embeds the compressed format 1 columns from `seed/time-machine.json`. One additional, existing archive request supplies the frozen model history and subsequent scheduled captures. All panels use the same UI components as the dashboard. No market data requests run when the selected date changes.
- `createObservationalArchive(...).getObservationalPanelsAtDate(day)` selects the latest completed session on or before a valid in-range date. Completed months include the selected day if it closes the month. History chips, the 30-session options chart and the 63-session yield path use bounded slices. A missing row retains its slot. The radar reads the historical Base signal count even in the comparison view. The three-way research classification remains separate from the five descriptive correlation labels introduced in v6.4.1.
- Existing verified EOD jobs append the same dated readings to `replay510`, using the same observation caches and the same packing functions as the bootstrap. Stale, missing and failed observations are unavailable. They carry no allocation weight. Current dashboard decisions, verification policy and sealed ledger rows remain independent.
- The preloaded period reconstructs observation dates using historical price and spread files. It does not recreate every vendor publication vintage. Rate holidays can carry the prior print for up to three exchange sessions. Source dates appear in the yield drawer. Adjusted closes and FRED data may reflect vendor revisions.
- Normal builds need no extracts. For an offline rebuild use `node scripts/seed-time-machine.mjs --perturb`. Under `.tmp/machine/` supply daily Yahoo chart JSON for GSPC, SPY, IEF, GLD, XLI, XLU, UUP, VIX and TNX from December 1, 2003 through December 24, 2026. Use the dated extracts from the growth, triangle, options and yield imports under `.tmp/growth/`, `.tmp/triangle/`, `.tmp/curve/term-history.json` and `.tmp/yield/`. The original NYSE calendar and frozen volatility closes take precedence from July 11, 2007. Whole Tiingo windows provide recent dollar and three-asset readings. Earlier windows use adjusted Yahoo prices. The perturbation check replaces all later market observations and compares all columns through March 23, 2020.
- `tests/time-machine.mjs` runs with `node tests/replay.test.mjs` after a build. For December 18, 2026, FRED and the existing live path give 0.17% less 0.20% on September 21, or −0.03 pp. The original −0.10 pp fixture uses 0.27% and remains in `tests/slope.test.mjs`. On December 24 one passing signal and 0.7921 produce Slow Grind. On March 23, 2020, the 64 daily return correlations were −0.570, −0.007 and +0.270 in display order. A short period of selling need not determine the full window.
- For rollback redeploy Sites version 48, Git tag `v6.4.1` at `29933113e532`, on the same project. Preserve the database, scheduler and secrets. The prior reader ignores optional panel fields. Verify `/api/ledger/verify` and both dashboard modes after rollback.

## v6.4.1 · December 28 audit fixes

The Base verification gate checks the 200 SPY closes and the two adjusted credit legs independently of the comparison count. A missing or disagreeing vendor count flags Low-Turnover separately. Core inputs, dates, evidence, sign and tolerance checks still gate Base. The primary snapshot validator remains strict. The scoped provider change has its own before and after digests in `evidence/verification-v641.json`.

- Stocks, Bonds & Gold describes each pair independently, including simultaneous inverse relationships. It makes no claim of guaranteed protection. Downside beta uses an intercept on negative SPY sessions. The worst decile uses the seven lowest of 64 aligned simple returns. The cash comparison uses up to 12 completed, matched monthly intervals and the existing net bill series. Counts travel with the results. Empty samples show a dash.
- History uses the archived VIX and date-matched Yahoo VIX3M closes from `scripts/seed-inversions.mjs`. The existing Base fast-crash definition and a washout coincide 95 times across 216 fast-crash sessions. Replay 2026-03-23 to inspect the combined notice. No live series is substituted for a missing historical date.
- The score shows its tier floor and rounded contextual contribution. The 63-session clock counts the trigger as day one. The decision date determines the record label. December 2026 is a handoff between reconstructed decisions and the prospective model-only series that begins January 2027.
- Run `node scripts/verify-audit641.mjs` with the v6.4.0 history available in Git. All 233 paired outputs, including next-close targets, matched Sites 47 byte for byte. SHA-256 of the paired JSON is `175c6990132fc7dc7a68dcc40c476f0fd74f745f88db63a73de6607a570115d3`. Engine v4.6.5 is unchanged. This release adds no migrations, user records, trade activity, secrets or new scheduled jobs.
- For rollback, redeploy Sites version 47 (Git tag `v6.4.0`, commit `99a166cb8949`) to the same project. Retain the database, ledger, secrets and scheduler. Verify the ledger head against the pre-rollback value. Do not restore a database backup over newer seals.

## v6.4.0 · Treasury yield curve

UI v6.4.0 adds Yield-Curve Regime in Quant and Interest-Rate Weather in Client. It compares changes in the slope of the Treasury curve and the 10-year yield. The observation carries zero allocation weight, uses public data and collects no personal information. Engine v4.6.5, the existing feed checks and ledger remain unchanged.

- Target the first release window after January 4, 2027. Recheck the calendar, live version and active ledger before publication. The preceding release is v6.3.3 (Sites 46). It ignores migration 0016, which adds one replaceable cache row. Keep all seals, jobs and settings in place on rollback.
- `GET /api/yield-curve` adds `yield_curve` with `id`, `tier`, `allocation_authority_pct`, `checked_through`, `as_of`, `status`, `stale`, optional `reason`, dated `T10Y2Y`, `T10Y3M`, `TNX`, `baseline`, `dc`, `dr`, `quadrant`, `shape` and `tail`. No fields changed or were removed from other endpoints. The tile reads the archived Yahoo ^TNX chart and subsequent sealed daily readings. It never requests a replacement 10-year print. The December 24 sealed 5.032% differs from a later 5.028% Yahoo chart response. The app retains the sealed value.
- The worker uses the existing close jobs and on-demand cache. Each FRED series skips blanks, dots and non-session dates. The last observation at or before each session carries forward up to three sessions. Exact print dates remain visible. If either series is older, the last valid quadrant stays on the tile with a stale warning. A missing current ^TNX reading also holds the tile. Only this observation is affected. Delayed releases can update the cache on a later request. History replay stays separate.
- Each change compares levels 63 NYSE sessions apart in percentage points. A flat spread change counts as steepening and an unchanged 10-year yield counts as falling. Either negative spread indicates inversion. For each of the last 63 sessions, the plot uses only observations dated through that session. The plot uses the latest published series, not a vintage backtest. Research results in Quant come from the handoff and have no effect on the governing policy.
- To reproduce the seed, save FRED CSV responses for [T10Y2Y](https://fred.stlouisfed.org/graph/fredgraph.csv?id=T10Y2Y) and [T10Y3M](https://fred.stlouisfed.org/graph/fredgraph.csv?id=T10Y3M) as `.tmp/yield/<series>.csv`, then run `node scripts/seed-slope.mjs`. The December 18 handoff fixture uses +0.27% at the start and produces −0.10 pp. September 21, exactly 63 sessions earlier, prints +0.20% in the retrieved FRED series and gives −0.03 pp. Both give +0.016 pp on ^TNX, Bear Flattener and a positive curve. The test covers both inputs. The feed remains unmodified.

## v6.3.3 · Fast-Crash Radar

UI v6.3.3 adds Fast-Crash Radar so readers can compare short-term options stress with the two allocation signals. The radar uses public index closes, collects no personal data and has zero allocation weight. Engine v4.6.5 and the ledger are unchanged.

- The eighth observation compares 30-day and 90-day S&P 500 implied volatility. Quant includes the daily ratio, its change over five exchange sessions, a 30-session plot and a comparison with the sealed Month-End signals for the same day. Client shows a plain-language status. Replay stays separate from live data.
- `GET /api/vix-curve-radar` adds `vix_curve_radar` and `sources`. No fields were removed or renamed. The worker uses the existing close jobs and on-demand refresh after 4:15 PM Eastern (1:15 PM on early closes). It reads unadjusted Yahoo index closes at published precision. Cboe daily CSVs fill absent dates. Migration 0015 adds only the independent daily cache. Missing dates never compress the five-session lookback. Two missed sessions or an invalid index print freeze the last valid reading with a tile-local warning.
- Classification uses the unrounded decimal quotient. Boundaries at 0.90, 1.00 and 1.08 belong to the higher band. The cross-read uses the sealed Base projection for the observation date, with no simulator or comparison input. It stays unhighlighted when that record is unavailable, when the curve is held, or for the two combinations outside the four defined research cases (0.90 to below 1 with both passing, 1 to below 1.08 with both failing). Research figures come from the handoff. No wrapper strategy runs in HQ.
- To reproduce the seed, place the two Yahoo six-month daily chart JSON responses and Cboe daily history CSVs in `.tmp/curve/{VIX,VIX3M}.{json,csv}`. Run `node scripts/seed-curve.mjs`. Both sources agreed on the December 24, 2026 metrics and November month-end state. Yahoo VIX values differed from Cboe on November 27 and 30 and December 1 and 2. Only December 2 crossed a threshold (Yahoo 0.9077, Normal vs. Cboe 0.8993, Calm). The historical line follows the specified primary source.
- For rollback restore Sites version 45 (UI v6.3.2). It ignores the separate curve cache.

## v6.3.2 · Stock–Bond–Gold Cushion

UI v6.3.2 adds the Stock–Bond–Gold Cushion to show whether Treasuries and gold have moved with stocks. It uses public adjusted closes only, collects no personal data and has zero allocation weight. Engine v4.6.5 and the ledger are unchanged.

- The live Quant drawer shows two correlations, their changes over 63 sessions, the threshold table and the last 12 completed month-ends. Hover, focus or tap a month to see both coefficients. Client uses plain language. The replay archive does not import live observations.
- A window contains 65 consecutive adjusted daily closes on the NYSE calendar and 64 aligned simple returns. Pearson correlations use the unrounded values. A stock–Treasury reading below −0.15 selects the bond state. Otherwise a stock–gold reading below +0.15 selects the gold state. The other readings fall in the co-moving state. A flat series gives an error. A lag of two sessions holds the last reading on this tile only.
- `GET /api/corr-triangle` adds `corr_triangle` and `verification`. The endpoint and existing close jobs share an independent D1 cache (migration 0014). No fields were removed or renamed. The first observation can use Yahoo adjusted history 15 minutes after the close. From 5:30 PM Eastern the worker claims at most one Tiingo history per symbol, including a separate SPY total-return series. If the closing prices match within 10 basis points for SPY and 25 for IEF and GLD, the calculation uses the complete Tiingo windows. The new tile adds at most three Tiingo requests per market date. There is no separate schedule or change to the existing checks.
- To regenerate the derived snapshot, put adjusted-close maps in `.tmp/triangle/{yahoo,tiingo}-{SPY,IEF,GLD}.json` through the seed close, then run `node scripts/seed-triangle.mjs`. Raw series stay outside the repository. The December 24 seed has matching states at all 12 completed month-ends. The research note quotes the supplied handoff. No wrapper model is implemented.
- Restore Sites version 44 (UI v6.3.1) for rollback. That worker ignores the new cache.

## v6.3.1 · Growth vs. Dollar

UI v6.3.1 adds Growth vs. Dollar so readers can compare industrial leadership with dollar strength. This observation uses public prices only, has zero allocation weight and collects no personal data. Engine v4.6.5 and the decision ledger are unchanged.

- The live dashboard displays the latest settled observation and retains the last 12 completed month-ends. Quant adds a paper-only matrix and the handoff’s historical studies. The longer study starts before UUP existed. These reference results are independent of the live calculation. Replay keeps its five archived readings.
- `GET /api/growth-dollar` adds `growth_dollar_quad` and `verification` (source of the dollar series, paired closing-price check and Yahoo comparison). No existing fields were removed or renamed. Migration 0013 adds only the independent `growth631` cache. Restore Sites version 42 to return to UI v6.3.0. Its worker ignores this cache.
- Use 127 consecutive valid sessions to compare the XLI/XLU ratio with 63 sessions earlier and UUP with its inclusive 126-session mean. Both use adjusted closes. A two-session delay freezes this tile and marks it stale. The same deadline applies to shortened sessions, 15 minutes after the exchange close.
- For the launch close, the display can use the newer dated vendor proof only after all 12 ETF checks pass and the source details match the verified ledger. The earlier undated cache remains untouched.
- The side cache reuses the existing XLI and XLU settlement checks and requests Tiingo UUP once after 5:30 PM Eastern, with no retry in the correction slot. This adds at most one request per session to the 24 existing Tiingo checks. Each UUP history comes from one vendor. After reconciliation the gauge prefers Tiingo’s full adjusted history. The December 24 close matched but Yahoo’s history differed around the December 21 distribution. Both series agreed on all 12 historical quadrants and the current quadrant.
- The deployable seed contains only the derived observation. To rebuild it, place date-to-adjusted-close JSON maps under `.tmp/growth/{yahoo,tiingo}-{XLI,XLU,UUP}.json` through the seed date and run `node scripts/seed-growth.mjs`. The script checks matching closes and quadrant histories. Raw histories are excluded from source control and deployment.

## v6.3.0 · Decision status and model comparisons

UI v6.3.0 keeps the verified stock target visible through background data gaps, checks live decisions against the source inputs, and explains differences between models. Engine v4.6.5 remains frozen. The app uses public market data and collects no personal or account data for these features.

- Quant opens by default. Share [Client view](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/?mode=client) for everyday explanations. The name in the header resets the current view. The optional review marker stores one public reading locally on the device.
- A single status line uses the New York session calendar, a fresh server timestamp, the sealed decision and its effective date. A missed decision leaves the prior allocation in force. The next eligible month-end can settle independently. Persistence changes across server interruptions remain deferred for review after January 4, 2027 at 4:15 PM ET.
- The [live audit](https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/files/) checks both models, the six fixtures and ledger integrity. The four-input verification sheet works offline once saved. Check both signals against a second vendor before relying on a month-end reading.
- Stress Test starts August 1, 2007. The benchmark toggles show fixed study summaries with their own horizons. The model comparison covers 38 of 233 decisions across 17 episodes. Each forward window starts at the effective close. Overlapping observations are descriptive. The 2027 count includes only verified, paired decisions.
- The alert feed removes Year 3 and Low-Turnover rules. Volatility information uses time remaining. The historical watch records retain their original fields. New sealed decisions can supply `allocations.<mode>.evidence.active.priorEquityPct` so the view can distinguish an effective change from an unchanged review. Absent observational data can be null. No migration is required.
- Restore Sites version 41 (`appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_d73cea72b3d481919563d078f757c7ad`, source `7a101f33ff0e4d4996890f89a4847d281a8bf415`) for the immediate previous build. Version 40 remains the v6.2.2 recovery point. Preserve the existing database, secrets, ledger and scheduled jobs. Follow the current executive mandate.

## v6.2.2 · Replay and chart corrections

The Stress Test shows cumulative return and drawdown from peak separately. History uses qualifying closes for the Low-Turnover trend and shows changes between selected dates in each series’ own units. Credit is shown in basis points. The research cards distinguish the historical cash proxy from the replay's cash rate. The final yield and adjusted-credit observations match the locked close, preserving the original earlier replay. Engine v4.6.5, allocations and sealed ledger rows are unchanged. This update collects no personal information.

Chart requests accept positive integer session counts up to 1,260, capping longer requests at that limit. The CSV endpoint accepts latest=1 or latest=true. An empty Stress Test end date selects the latest replay close. The rollback point is v6.2.1 (Sites version 39).

## v6.2.1 · Footer and briefing update

Committee briefing now opens from the Advisor footer beside Copy Summary. On a historical date, the briefing identifies the selected replay. Client mode keeps its own printable summary and removes the Advisor action. Inline icons make the footer tools easier to distinguish across the three views. The change collects no personal information and leaves Engine v4.6.5 unchanged.

The Advisor Stress Test now opens on the full ETF era, July 11, 2007 through the latest available replay close. The 2007–09 crisis is one preset away. The full sample helps readers interpret the cost of protection outside a single crisis. Printed studies include the charts, performance summary, rolling comparisons, drawdown depths, one-year extremes and disclosure. Excess Sharpe uses three decimals. History, the methodology archive and Audit & Files now share current version or theme information.

This is a presentation update. Engine v4.6.5, both models, all historical decisions, feed checks and ledger storage are unchanged. No client or account data is collected. The local preview forwards only the view preference cookie for the same Advisor restrictions as production.

The recovery point for the footer update is Sites version 38, local Git tag `v6.2.1-sites-38` at `210bb51`. [Sites version 37](EXECUTIVE-MANDATE.md#recovery-point-at-charter-adoption) retains v6.2.0. Keep the live database, schedules and secrets in place. Finish the browser review and run `npm run release:check` before tagging or publishing.

## Engineering update · December 27, 2026

Release checks now link historical parity, fixture tests and browser review to the exact build being considered. This makes missed or stale checks visible before publication. The new tools operate locally on fixtures, collect no personal or account data and leave the v6.2.0 application, Engine v4.6.5 and live ledger unchanged.

## v6.2.0

In Advisor → Stress Test, open the Cost of Protection Report under Performance summary. It compares Month-End Base with SPY for the selected dates, independently of the chart overlays. “Use full study period” selects the lab’s full live ETF history. The report uses the exact existing wealth paths and drawdowns. No additional data source, settlement or write is involved.

- Each 252-session return uses 253 closes. Differences within 0.0000000001 in fractional return count as a tie to absorb floating-point noise. Overlapping windows describe this sample only.
- Missed gains measure how much of a positive SPY return Base missed. Losses avoided measure how much of a negative SPY return Base avoided. A return on the other side of zero cannot inflate either amount.
- For each SPY drawdown, rebase both series at its low as identified in hindsight. Count the first lag by SPY recovery or study end, then count sessions until the first parity or lead. Unresolved lags end at the last observation. The last incomplete decline is eligible. Periods can overlap and the measurement excludes any advantage before that low.
- Through Dec 24, 2026 the 4,645 windows split 3,258 behind, 1,092 ahead and 295 tied. Worst declines were −18.23% and −55.19%. Of 56 post-low lags, 51 reached parity and five remained open.

Release in order. Confirm UI v6.1.0 at the public URL before promoting v6.2.0. To roll back the report, redeploy the saved Sites version matching Git tag v6.1.0 (d3e227056cfcd00f71dbcca279648800fcedcabb). To roll back both changes, restore version 35 as described below. Keep the live database, schedules and secrets in place.

## v6.1.0

Open Advisor → Sandbox. The active Month-End target and next review stay separate from the session projection. The observed row uses the frozen reading. Each following NYSE close rolls the average and dividend-adjusted anchors by one session. The optional SPY shock is a single level change from the first future close, held flat thereafter. The credit slider is a constant spread adjustment to each future row. Review uses unrounded values within ±15 bp. Comparison mode, missing closes, disputed feeds and new readings awaiting rebase suppress the forward table.

The seed includes 200 SPY observations and 64 adjusted credit levels from the verified archive with the captured start/end anchors. For newer closes, the read-only Advisor route /api/projection-history supplies only the subsequent archive captures. Each total-return level is the level 63 sessions earlier times one plus that capture’s return. No new vendor, live allocation path, persistence or execution mechanism is involved.

Rollback to UI v6.0.2 with Sites version 35 (appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_c0d26db0d6788191829ffa0372f3c5b8), Git tag v6.0.2, commit b6dbe7f964023e415e06f32481744236bb89d43f. Redeploy the saved version to the same project, retaining the database, bindings, schedules and immutable ledger.

## v6.0.2

Client and Advisor show “Feeds Healthy” for verified data. Select the status to inspect the price comparison and ledger. Financial Paper replaces Kyoto Jade and Obsidian Gold replaces Ultraviolet Noir. Saved preferences and bookmarked themes migrate automatically.

To revert v6.0.2, redeploy saved Sites version 34 (`appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_9b1cc97091c08191a927d0d7c384c976`), Git tag `v6.0.1` at `d54c62c5c100b57e4f771da2b437af0889715e9b`. Retain the live database and schedules.

## v6.0.1

This visual update aligns the header, cards, briefing, workbench, replay controls and Stress Test Lab across all four themes. Engine v4.6.5 and the market data contracts remain unchanged.

To revert v6.0.1, redeploy saved Sites version 32 (`appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_d07c2ea76d948191a5548b4cff6424bb`), Git tag `v6.0.0` at `c9b72ee05448c252aea94b659dcaaaf252d71881`. Retain the live database and schedules.

## v6.0.0

For v6.0.0, restore saved Sites version 31 to return to v5.2.2 without restoring the database.

The living brief links to dated evidence. Advisor view adds a decision workbench and an isolated scenario sandbox. Committee exports stay pinned to the displayed reading. Month-End governs and Low-Turnover remains a comparison. Engine v4.6.5 is unchanged.

## v5.2.2

The Stress Test Lab opens with S&P 500 Buy & Hold alone. Each date request includes both models so all seven nonempty combinations are available locally. If Base Core is visible, both charts and the crosshair use its allocation. Otherwise they follow Extra-Patient when selected. The benchmark alone has no model shading or switches. The v4.6.5 engine and replay API are unchanged.

## v5.2.1

Original and Daylight Brief remain available. Old Cockpit links and preferences now select Kyoto Jade. Private Wealth maps to Ultraviolet Noir. Theme changes update navigation destinations immediately, including new-tab links.

The Stress Test Lab keeps the current window and chart scale visible while adding Extra-Patient. Its color-coded checkboxes, touch inspection and compact chart gutters are covered by the UI tests. Engine v4.6.5 and the replay data are unchanged.

## v5.2.0

The Quant (Advisor) dock links to the hypothetical Stress Test Lab at `/stress-test`. Client View hides the link, redirects direct visits, and blocks `GET /api/stress-test` through the view cookie. This is a view preference. Anyone who can select Quant can use the lab.

The one-time July 11, 2007 signal starts both models at 50% equity at that close. July 12 earns the first return. All subsequent decisions use the frozen v4.6.5 month-end targets, effective at the next trading close. Returns use yesterday’s closing weight, adjusted SPY and the nonnegative daily yield after 37 bps of annual expenses on ^IRX. The two missing bill closes use only the preceding trading day. Drawdowns reset at the window start. Research never submits a settlement, receipt or alert.

The prebuilt arrays and evidence ship with the worker. Rebuild offline with `node scripts/build-stress.mjs /path/to/vendor` using original Yahoo v8 daily SPY.json and ^IRX.json. The script checks all 233 target pairs and the SPY input digest. Migration 0012 adds an independent singleton cache updated after verified EOD replay publication. A failed refresh retains the last complete research window. Missing vendor data can be recovered on the next successful run if the intervening verified snapshots exist.

The endpoint accepts ISO start and end dates and optional include_shadow=true. Windows use inclusive trading sessions, and rebasing carries the previous allocation in force. CAGR annualizes elapsed intervals. The 2020 and 2022 crisis checks meet the supplied tolerances. Full-era average exposure and maximum drawdown differ from the reference despite exact decision parity. See the lab assumptions for figures. Use `npm test`, `npm run test:ui` and `node tests/themes.cjs` for regression coverage.

## v5.1.2

Client Equity Trend and Credit Spread use one shared card on the live dashboard and in Time Machine. The existing model signal selects the pill, single-word status and threshold caption. Each card retains its 50% weight. Advisor metrics, historical data and the v4.6.5 engine are unchanged.

## v5.1.1

The Client Equity Trend card uses the selected model’s signal for its headline on the live dashboard and in Time Machine. The two-percent distinction affects wording only. Low-Turnover can stay on after a drop or stay off after a rebound, so the card describes those crossings separately. Advisor readings and the v4.6.5 engine are unchanged.

## v5.1.0

## Time Machine

Open the footer link or `/history?date=2026-11-20&mode=quant`. Share the link with `mode=client` for the briefing view. Append `&model=low-turnover` to inspect the parallel model. Selection on this page never changes the live policy. Before the first ETF-era month-end takes effect on August 1, 2007 the prior allocation is unavailable. Non-session dates within the archive step back to the prior close.

The separate historical document loads one gzip bundle and uses the same v4.6.5 model locally. All price windows, volatility holds and chart points end by the selected close. Only the exchange calendar supplies future review dates. Each allocation changes at the next session's close. The current live site, ledger and deployment schedule remain the authority for actual operations.

The seed covers July 11, 2007 through December 24, 2026. Earlier readings reconstruct Yahoo Finance daily history, which can include vendor revisions. Historical daily yields can differ from an original pre-close quote. The December 24 captured reading takes precedence. There is no pre-ETF proxy history. Missing context observations and incomplete yield ranges are flagged on the affected cards.

The committed seed suffices for a normal build. To regenerate it offline use `node scripts/build-replay.mjs RAW_DIRECTORY CHART_DIRECTORY` with Yahoo v8 daily chart files named by ticker, including the caret on index symbols. Use the original 15 series with warm-up data from 2003 and the original HYG and LQD chart exports in the second directory. Match the input and bundle fingerprints in `evidence/replay510.json`. Each 63-day credit return uses two adjusted prices from one download, including during the transition to the five-year chart archive.

After the existing twelve-ETF EOD check succeeds, a separate task extends the compressed replay cache in `replay510` using the verified close. No replay request starts settlement or fetches market prices. A replay cache failure leaves the last successful archive intact. For rollback, restore the v5.0.1 application and keep the existing data and ledger in place.

## v5.0.1

UI v5.0.1 updates the verification display, drawer motion, view-specific card text and research horizon. The server contract remains v5.0.0 and the calculation engine remains v4.6.5. The v5.0.0 Git tag captures the previous interface.

## v5.0.0

The source branch is `redesign/v5.0.0`. The starting release was Sites version 22, with the v4.8.1 tear-sheet interface on v4.8.2-hardened. The annotated tag `v4.8.1-pre-redesign` captures that combination. v5.0.0 keeps the v4.6.5 engine. Earlier dated entries below describe prior releases.

## Local review

Use Node 24. Run `npm run dev` and open `http://localhost:8787/?mode=quant` or `/?mode=client`. The preview creates an isolated SQLite database with its own seals. Production history stays on the hosted site. Use an empty environment for offline checks. Optional live provider credentials belong exclusively in the server environment. No key is required to build or run fixture tests.

Run `npm install --ignore-scripts` to install the test-only DOM dependency, then `npm test`, `npm run test:ui` and `node tests/themes.cjs`. The historical input signatures, baseline commit and allocation pairs are in `evidence/parity482.json`. For UI releases, use `npm run release:prepare`, complete the browser review, then run `npm run release:check`. The original package inspector alone only checks the bundle and destination. To restore the tagged source in a separate directory use `git worktree add --detach ../hq-rollback v4.8.1-pre-redesign`. Restore the site version separately, preserving the live ledger and receipts.

## Data boundaries

The dashboard uses the validated server snapshot for all live signals, allocations, watch states and calendar points. A passive GET /api/decision-history reads the last 63 chart observations plus journal rows within the five-year chart horizon, keyed by the verified chain head. The interface keeps missing readings blank and identifies reconstructed chart comparisons. Historical drivers never set an allocation. The existing chart routes load up to 1,260 sessions on demand. The sources and units appear beside the two-date readout.

The Month-End model and Low-Turnover model have separate decision timelines. The Month-End model governs in v6.0.0. Simulation changes stay in browser memory. A model effective time assumes execution. Independent holdings and broker fills are unavailable.

The self-hosted Inter Latin variable font comes from @fontsource-variable/inter 6.0.0. Its SIL Open Font License is in client/Inter-OFL.txt.


This release serves a single responsive PWA on the existing public site. It uses the v4.6 rules updated by the v4.6.1 handoff in seed/spec.json, a shared JavaScript calculator for the site and simulator, and the existing D1 database. The service worker keeps the existing registration URL for installed copies. The browser package does not need credentials.

## v4.8.2-hardened

The calculation engine remains v4.6.5. The interface retains v4.8.1-tearsheet. The server stores both modes, their alert states, near-tie flags and the volatility window on one dated observation. The public snapshot separates release, interface and engine versions. Server and browser check the decision evidence and allocation totals. The November 2026 manual handoff remains explicit. The client uses the simulator calculator only for scenarios and self-tests.

The owner can designate a governing policy in Settings in Quant view. This persists in policy482 for all viewers. It changes the policy labels only. Both allocations continue to be recorded. No trade is executed. The default policy is Month-End. The owner endpoint uses the same trusted Sites identity and origin checks as the existing review endpoint. To record a display note, the owner can POST a JSON object with original_sha256 and reason to /api/display-correction. The append-only annotations appear in displayCorrections on /api/ledger/verify and are outside the sealed settlement CSV.

Reproduce the allocation comparison with `node scripts/parity482.mjs <directory>` using the three Yahoo Finance v8 daily responses named SPY.json, HYG.json and LQD.json. The capture uses period1=1104537600, period2=1796083200 and adjusted closes. The report in evidence/parity482.json lists input digests, the pre-hardening commit and both allocation vectors for every eligible month-end. This is a same-input regression across versions. No historical trades are inferred.

For current release and rollback guidance, see [the mandate](EXECUTIVE-MANDATE.md). Data collection, settlement and receipts continue on schedule.

The rollback point is Sites version 20 and the annotated tag v4.8.1-pre-hardening. Restore the exact source with `git worktree add --detach ../hq-481-rollback v4.8.1-pre-hardening`. A matching Git bundle, source archive, production package and checksum manifest are in /workspace/backups. Restore the prior application without rolling back the live database or removing receipts.

## v4.8.1-tearsheet

The dashboard labels the defensive share T-Bills. Custodial execution still uses FDRXX, a government money market fund. Only rendered captions and the copied summary use the new label. Recorded allocations, CSV ledger rows, engine summaries and integrity checks keep their original text.

The posture and proportion bar use the confirmed allocation. A pending target belongs only in the projection. The parallel Low-Turnover model stays separate from the live Month-End model.

All eight Quant drawers put the four KPIs, comparison and verdict before the expandable formula and disclosure notes. The study figures are supplied results. The score, sector count and calendar contribution come from the active view. The research summary export contains no reconstructed trades. The settlement seals do not certify performance figures.

## v4.8.0-dual-persona

Share `/?mode=client` for the clean briefing or `/?mode=quant` for the desk. Links override the local preference on load. Explicit choices save `hq_view_mode` and update the URL. The default is Quant. This is a presentation preference. Anyone with the public link can change views.

Client opens Overview first and keeps desk tools out of the document. Entering Client ends an open scenario and restores the selected live model. Quant remembers the chosen drawer tab for the browser session. The hero graph shows the underlying equity trend, including the Low-Turnover pass rate when selected.

The supplied Protocol v2.14 findings in `app/research.json` populate the eight drawers and `/files/research-v2.14.csv`. Historical study results are separate from ledger seals. The study describes total-return SPY. The frozen live model uses SPY closing prices, accepts equality with the 200-session average, and counts qualifying closes across 126 sessions. RV20 is a research control.

## v4.7.2

The version fields in `seed/spec.json` have separate roles. `uiVersion` identifies the presentation. `engineVersion` identifies the frozen calculation engine. Its numeric form `version` is the existing snapshot and settlement field. The build rejects inconsistent engine identifiers. A presentation release only changes `uiVersion` and the package version. The audit compares the validated snapshot, the latest CSV version and the verified chain head, including date, vendor status and maximum spread. It never assigns today's version to a historical receipt.

### Chart history

The timeframe buttons select the last 126, 252, 504, 756 or 1,260 NYSE session slots. The drawer fetches `/api/chart/<key>?sessions=1260` once. The default API response preserves the old two-column, 252-session format. A missing observation breaks the line. No interpolation or extra trading days enter the window.

The initial chart series ends on December 24, 2026. To reproduce the historical backfill, use the archived Yahoo daily chart responses ending on that date in a private input directory. Each file is named after the ticker, including the caret for indices, with a `.json` suffix. Use 10 years of daily responses with adjusted closes, dividends and splits for SPY, HYG, LQD, ^MOVE, ^VIX, ^TNX and the nine sector SPDRs. Run `node scripts/chart-history.mjs /path/to/responses`. The older data warms up the lookbacks. The generated display data goes to `seed/charts.json`.

Before captured rate quotes, the Treasury and Context Score graphs use historical Yahoo closing yields. Reconstructed points are descriptive. Later recorded observations take precedence and the chart API reads the most recent correction per session. The independent `chart_breadth` table captures counts from the existing sector fetch and can recover up to 60 earlier sessions from those same bars. The chart path cannot create an allocation, change a signal or rewrite the ledger.

### Dashboard

Use the model switch in the header to compare the active allocation and the shadow benchmark. The verification pill opens the feed and ledger audit. Select any card for its full breakdown. The footer contains the theme menu, alerts, settings, summary, files and refresh controls. Expand Simulator & Checks for the scenario editor, V1–V6, dashboard checks and feedback. Collapsing the simulator preserves an active scenario and its warning. Reset to live exits the scenario.

The standalone month-end model sets the signal. Low-Turnover provides a comparison. The nested projection uses the exchange calendar and the confirmed pending share when available. The regular 4:00–4:30 PM Eastern settlement message applies only to a routine one-session delay. Data holds, quarantines and outages retain their warnings.

Open the market data pill to inspect exact feed differences and the latest SHA-256 ledger head. Each card's details show its audit references. The Treasury signal tracks the 10-year yield in its 63-session range. The trend signal uses the 200-session average, with a 126-session pass count for the shadow benchmark.

Run `npm test`, `node tests/themes.cjs` and `npm run test:ui` with the test dependencies installed. A clean checkout of the prior release is available with `git worktree add --detach ../hq-rollback v4.6.6-frozen-baseline`. Deploying the saved Sites version restores the published code while retaining the production ledger.

## v4.6.6-themes

The footer swatch opens Original, Daylight Brief, Cockpit Focus and Private Wealth. A choice is stored locally under `hq_ui_theme`. Open `?theme=original`, `?theme=daylight`, `?theme=cockpit` or `?theme=private-wealth` to preview that theme without replacing the saved preference. Choosing a theme from the menu updates the preference and any existing theme parameter. The selection also applies to Verification & files and the review exercise. The fixed methodology archive stays script-free.

The build stamps the presentation in the application-version meta tag. The dashboard, engine and settlement versions retain their independent meanings. Run `node tests/themes.cjs` after building with the UI test dependencies installed to check the switcher, saved choices, query overrides and storage fallback.

## Verification and development

Use Node 24. Run npm test to build and verify the service with disposable SQLite databases. Run npm install and npm run test:ui for the DOM interaction checks. npm start serves the built app on port 8787 with a separate local ledger and no external alert recipients. Use the same-origin HTTPS service on iPhone and iPad. In Safari choose Share and Add to Home Screen.

The automated suite checks the six JSON scenarios, dashboard tests A1–A4, A5 with controlled vendor disagreements, and the ledger portion of A6. See audit/rebuild.py for the separate calculation check. Commercial data certification and SQL role grants remain pending.

## Audit and research

The Files page requests a current ledger verification and a fresh replay of the six scenario fixtures. Export raw JSON includes both responses and their separate outcomes. The two historical CSVs remain under Legacy Archives. The ledger verification covers sealed entries only.

The Quant tab loads app/quick-view.js with the dashboard. Opening the research panel makes no external requests. Performance figures belong to the study identified in each panel. The allocation panel uses the two-signal execution audit, and the context panel shows the current score components. The supplied links open Google Drive only on request.

## Calculation and data

The November 30, 2026 decisions and next decision date come from the supplied specification. Subsequent decisions use the final NYSE session of the month in both modes and take effect at the next NYSE session’s official close. The T+1 close execution window is 3:45–3:55 PM ET via marketable limit orders, shifting to 12:45–12:55 PM ET on 1 PM closes. The dashboard does not place orders. The displayed projection is independent of that lock. A September reading sits at its tier floor. Year 3 Jan–Jun follows the New York calendar. The radar includes gated T65, T11 and C06 sector breadth. MOVE outages have no effect on the score, decision or other alerts. A stale or missing decision withdraws action text. The pre-tax disclosure comes from the handoff.

The production credit rule is the HYG adjusted 63-session return minus 0.42 times the LQD adjusted return. The ratio and moving average inputs in the six supplied cases are available in the simulator only. The adjusted gap is displayed in percentage points and basis points. Only strictly positive gaps pass. The default provider is Yahoo Finance. Both funds require current-month ex-dividend confirmation, complete issuer dates and consistent adjustment factors. If a fund has no verified current-month payout, the strict gate holds the prior close pending verification. Inspect unavailable issuer records before acting. The optional Tiingo check is independent of this provider. Yahoo supplies the index data. Same-session ^TNX timestamps must precede the scheduled close. On a near-tie decision day independent Nasdaq prices plus iShares distributions must confirm both Core lights before the server locks a decision.

The December 24 v4.5 seed is a separate replay with a 12:59 ET Yahoo yield observation. The original v4.3 file is available through /api/ledger-v4.3.csv on the hosted service. The v4.5 archive is available through /api/ledger-v4.5.csv. The original records retain their scores. The site’s historical price charts show observed values, never simulated decisions. The NYSE calendar extends through 2041. Check for exchange changes and new closures each year.

## Operations

Run node build.mjs with the correct .openai/hosting.json project ID and existing DB binding. Apply ordered schema migrations before serving dist/server/index.js. Never edit applied migrations. Keep runtime credentials in the server environment. No site secrets, feedback records or credentials are in this project.

GET /api/regime-snapshot?mode=base_me or mode=extra_patient_me returns a complete reading. /api/snapshot supports previous query aliases. GET /api/widget returns the confirmed share, dates, warnings and projection. Companion Swift and Kotlin source lives in widgets/. Signing, native host integration and device release are separate from the PWA.

GET /api/operations and GET /api/half-day report saved status only. A different expected session or an intraday snapshot older than 120 seconds is delayed. The server snapshot time measures acquisition. Daily bars do not establish tick freshness. The authenticated captures below run half an hour before the scheduled exchange close.

Ledger records are per mode. Data sources, UTC write date, projected share, recorded score and immutable values are exported in /api/ledger.csv. The new allocation is recorded as active at the following NYSE close. The decision-day row retains the prior share. Corrections require the owner’s signed-in identity, same-origin POST /api/correction, the latest Base coreRowId (pass it as row_id) and a reason. They replay validated data and append new records for both modes. The operation fails closed when historical source verification is unavailable. Back up ledger exports regularly.

For the server alert outbox, set HQ_ALERT_WEBHOOK and optionally HQ_WEBHOOK_TOKEN for an approved HTTPS recipient, or RESEND_API_KEY, HQ_ALERT_FROM and HQ_ALERT_TO for email. HQ_PUSH_BRIDGE and HQ_PUSH_SECRET enable an APNs/FCM relay. Use the idempotency header to deduplicate retries. No new destination is enrolled by default. HQ_FEEDBACK_OWNER governs the protected /feedback inbox and corrections.

## Source checks and ledger integrity

The app reads Yahoo Finance and checks the 12 ETF closes against Tiingo. SPY uses exchange closes, and HYG and LQD use dividend-adjusted returns. The monthly distribution rule can delay the next release of a reading if either fund skips a distribution. On a decision day the inclusive ±0.15 percentage point test requests Nasdaq prices plus issuer distributions. A temporary failure prevents confirmation. If the lights disagree at the close, the server records a persistent hold. The site owner can sign in through Settings, add a review note, and request a new comparison. POST /api/vendor-review requires day and reason. Only a successful two-source check can release the hold. If the historical pre-close quote expires, a verified historical data source is required. The app has no order-routing capability.

GET /api/ledger/verify checks row order, raw payloads, hashes and protective triggers without changing the database. The append-only seals46 table extends book45 by key, preserving all original records. Both books reject changes and replacements. Each new pair of records and their digests is committed in one transaction. Each digest uses SHA-256 of a UTF-8 JSON array containing the format tag, previous hash, public ledger columns in spec order excluding the digest, unmodified snapshot string, decision flag and reason. The first previous hash contains 64 zeros. D1 uses triggers and has no per-table REVOKE command. The check explicitly reports role_grants as false. Retain separate dated exports with the latest digest outside the service to detect full database replacement.

For an independent closed-session calculation run Python 3.11 or newer with audit/rebuild.py --day YYYY-MM-DD --api SITE_ORIGIN. Use the most recent verified NYSE date. The independent calculation derives the prior confirmed month, both trends, credit, rates and tiered scores directly from Yahoo data before reading the public responses. It requires a session whose intraday yield is available. Use --capture PATH for the original vendor data and --asof YYYY-MM-DD for the New York calendar date of a saved comparison. The comparison flags drift above 0.00000001 basis points. A new download may differ from a stored close because of changes to historical adjustment factors. The independent implementation and original observation replay are separate from a third-party review.

## T11 in v4.6.3

Four years of Yahoo daily history supply the last 756 valid observations for each index, including the current observation. Dates are aligned by ticker without inserting synthetic closes. A missing reading suppresses the radar and leaves the Core intact. VIX above its mean by more than 5 with MOVE below its mean starts a hold at a confirmed close. The first session counts as day one. Repeated triggers during the hold do not extend it. DANGER takes display precedence when the VIX gap exceeds 5 and the MOVE gap exceeds 15. A live T11 tailwind requires an active window and a 10Y range position at or below 80%. The separate T65 card retains its split-Core rule. These conditions never change the score or Share in Force.

The server reconstructs the trailing 63 NYSE sessions on every new reading. Older observations establish each index’s rolling average and whether a hold already occupied the start of that window. Missing observation dates count toward the NYSE clock without producing synthetic triggers. A danger reading takes precedence until a valid close clears it. A missing latest close still shows its missing-data warning. Simulations carry the live T11 clock through unrelated edits. Both paths neutralize its tailwind above 80%.

The December 24 reference uses four years of Yahoo closes in seed/t11-history.json. The build replays the live calculation. The API enriches pre-scan rows on read, leaving all ledger entries and hashes unchanged. The December 10 trigger was repeated on December 11 and 16. At December 24, ten sessions had elapsed and 53 remained including that close. See evidence/t11-trace.json for an independent day-by-day calculation.

## C06 sector breadth

GET /api/sector-breadth serves an independent observation for the last NYSE session whose close plus 15 minutes has elapsed. The application reads raw closes for the nine classic sector ETFs from the existing provider. The current close is included in its own 50-session simple moving average. Exact ties do not count. WASHOUT requires at most one sector above its average. NORMAL requires at least two.

All 450 prices must be present. A gap shows UNAVAILABLE, names the affected series and leaves Core status, notifications and the ledger alone. A separate single-row cache stores the completed daily observation and retries partial responses after three minutes. The simulator keeps this observed, dated reading separate from hypothetical inputs.

## v4.6.2 ETF verification

Set TIINGO_API_KEY as an encrypted Sites environment variable, then deploy. Never put its value in the repository, dashboard, URL, environment manifest or scheduled tasks. An unconfigured installation remains on Yahoo. Nasdaq and iShares still perform the separate locked month-end near-tie check.

Signed verification and correction jobs run at 17:45 and 20:15 Eastern with a correction fallback at 20:20. The public EOD endpoint reads only saved evidence. Neither a successful initial check nor a signed price record establishes a final allocation.

Each Tiingo request covers one of 12 fixed ETF symbols. Dates must match. Absolute basis points equal 10,000 times the absolute difference of adjusted closes divided by the Tiingo adjusted close. The Core alert threshold is strictly above 10 bps. The sector threshold is strictly above 25 bps. Ex-dividend checks use the previous session's Yahoo adjustment factor and the current factor to infer the cash distribution under the same two conventions and tolerance as the credit checks. Pending ex-dates are rechecked until confirmed. The response exposes status codes, deltas and exceptions, with no keys or raw vendor responses. A verified badge needs all 12 comparisons, no divergence and no pending dividends. Warnings are recorded in the journal without changing Core decisions.

The archive views omit retired data source names and signal fields. Verification hashes still cover the untouched historical payloads. Applied schema migrations and the original rows remain intact.


## Settlement chain in v4.6.4

The Core book still locks 15 minutes after the official NYSE close. The audit464 journal links those original seals to a GENESIS_HANDOFF root for Base. The old pair retains its release, date and digest in coreVersion, coreWriteUtc and coreSha256. EOD_VERIFICATION records pair the original close with the actual later ETF comparison and T11 replay. The handoff date is the historical decision date. All write timestamps record when the app wrote the entry.

Scheduled requests use the authenticated job routes described below. The server selects the session, validates or reuses its slot, and atomically appends a Base and Extra-Patient pair at or after 17:45 ET. At or after 20:15 ET the second comparison produces a linked pair only when evidence changes. The existing two-batch quota applies. Read audit.day, audit.write_timestamp_utc and audit.crossCheckStatus. Confirm the same date in /api/ledger.csv?latest=1 and verified in /api/ledger/verify. A concurrent in-progress request can be checked again after 90 seconds. Never send prices or secrets in a scheduled request. A missing Core lock cannot be certified. The public dashboard compares the header against the real CSV tail. The check can flag a delay between a newly received feed result and its scheduled write.

maxCrossCheckBps is the three-ETF Core maximum shown on the dashboard. maxAllEtfBps covers all twelve. etfChecks maps each symbol to its response status and absolute delta in bps. nearTieCheck is separate from the daily ETF comparison. The optional server secret FRED_API_KEY enables a prior-session DGS10 comparison. fredDeltaBps is 100 times Yahoo ^TNX minus DGS10 in percentage points, aligned to the same prior NYSE session. A missing observation stays unavailable. It cannot supply the decision-day rate.

The v2 CSV includes its handoff at position 0. Each SHA-256 covers the UTF-8 CSV record in header order, excluding row_sha256 and the final CRLF. Verify a downloaded file with python3 audit/verify_csv.py ledger.csv --head EXPECTED_DIGEST. Compare the head with an independently retained copy. The online verifier also checks the original snapshots and both sets of database guards. The read-only methodology sheet at /files/methodology/ reports the supplied Protocol v2.13 results. No investment returns are inferred from the audit log.

## Pre-launch safeguards in v4.6.5

The live authority is Base. Extra-Patient has a separate handoff and stays in parallel. The dashboard validates both tracks, timestamps, raw price anchors, exposure values and recalculated projections before caching. A failed check freezes the last accepted state. The first missed close keeps the prior confirmed share. The 12 ETF comparisons require both source dates. The dashboard counts C06 from the nine dated close and 50-DMA pairs.

At a month-end within 15 bp of either threshold, the closing observation waits in staged465 for the independent source and dated Yahoo and Tiingo quotes. The existing Tiingo batch includes enough history to calculate both vendors' trend and credit signs. The vendor bar timestamp and the HQ observation time have distinct fields. Conflicts have a separate immutable record and cannot activate at T+1. Owner review requires fresh independent agreement before that deadline. Successful settlement exports near_tie_quotes on both rows.

The v3 journal appends to the v2 head. Verify the complete download with python3 audit/verify_csv.py FILE.csv. V2 seals end at write_timestamp_et and the extra columns must be blank for historical records. V3 seals cover the additional fields, including the parallel manual handoff. The two original Core seals and the old CSV records retain their historical values and wording. All new allocations use FDRXX (Fidelity Government Cash Reserves).

## Scheduled receipts

The encrypted Sites runtime binding HQ_SCHEDULE_IDS maps eod_close, early_close, eod_verification and correction_verification to their respective owner-linked task identifiers. Keep this binding private. If a task is replaced, update its binding and redeploy. Tasks retrieve their own linked metadata and sign the UTF-8 string job_name|YYYY-MM-DD for today's New York date using HMAC-SHA256 keyed with the corresponding identifier. POST the lowercase hex signature in X-HQ-Run to /api/scheduled/JOB_NAME with an empty body. Never log signatures or identifiers. The Worker owns times, sessions, results and verified symbol counts. This endpoint cannot submit a reading. Each authenticated invocation leaves an append-only receipt including failures and skipped holidays. GET /api/receipts and /files/ show recent runs. Ordinary visits to /api/operations do not create cron receipts.

HQ_PRE_CLOSE_IDS is a separate encrypted map for pre_close and early_pre_close. Use the same linked-task signature with an empty POST. Never include IDs in source, URLs, prompts or output. Run at 15:30 Eastern on regular sessions and 12:30 on shortened sessions. Skip holidays and mismatched session types. Retry transient failures within the remaining window. A capture uses the server observation lease, deduplicates the existing pre-close notice, and records captured with the core coverage count. This receipt does not verify end-of-day data. Outside-window and calendar skips are read-only.

Until the dated final receipt matches its completed claim and sealed comparison covering all twelve instruments, the month-end reading remains conditional. A missing proof at 21:30 ET keeps the prior position. The CSV field month_end_verification is a read-time label outside the immutable prefix. Use audit/verify_csv.py for both older and current CSVs. To roll back, restore the previous Sites version and the earlier status-only task instructions, preserving all database rows, schedules and secrets.
