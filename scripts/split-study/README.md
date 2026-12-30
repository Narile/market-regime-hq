# Private conditional forecast review

Run with Node 24 from the repository root. Keep the handoff, exports and reports outside the application and static assets. The command reads local files and prints private JSON to standard output. It neither fetches observations nor changes the journal. The retrospective selection rule has no live authority.

```sh
node --test --test-isolation=none scripts/split-study/verify.test.mjs
node scripts/split-study/report.mjs replay . evidence/six/prices.csv seed/sessions.json > "$PRIVATE/replay.json"
node scripts/split-study/report.mjs journal "$PRIVATE/log.json" seed/sessions.json 2027-04-06 2027-04-07T01:15:00.000Z > "$PRIVATE/review.json"
```

The third command shows a future example. Supply the last closed exchange day to include and a UTC review cutoff with milliseconds. Omit the cutoff to use the actual current time. Preserve the original calendar vintage. Rerun for coverage after each eligible close and save a dated descriptive review at each quarter end. Avoid optional stopping.

## Data boundaries

- Use `.` for pinned repository inputs or replace it with the path to the unzipped release mandate folder with `reference/` and `research/`. The historical loader pins the supplied model, derived flags, outcomes and initial fit by SHA-256. It checks the archived binary labels against raw SPY closes. No historical outcome is projected into the unlabeled tail. The first 2027 fit has 2,597 observations, including 517 positives.
- Supply a complete private JSON array exported from the validated journal, retaining column names including `record_id`, `revision`, `parent`, `stored_at`, `cutoff`, `body`, `study`, `event` and `day`. The body can be JSON text or a parsed object. The analyst must verify the source export and seals first. The reader rechecks chronology, parent links, authority, unique issuance, predictor branches and price-path consistency, but it cannot authenticate the export or independently verify feed entitlements.
- Every exchange session from January 4, 2027 remains in the prospective denominator. Missing records are invalid days. Coverage shows partial, invalid, eligible, matured and unscored observations. Unscored includes gaps, pending outcomes and eligible dates with a missing matured label. No forecast is fabricated. No 2020–26 historical training or testing data are added to the prospective score.
- The first CLOSE sets the scoring price. A parent-linked RECONSTRUCTION can fill an absent CLOSE only. A later REVISION never replaces an original. No missing origin is reissued. The original OUTCOME63 must be booked, mature, and supported by all 64 exchange closes known by its recorded knowledge date. Missing price-path evidence is explicitly unscored. A contradictory export stops the review. Repaired labels are included only as of their actual availability.
- The historical rate fill, due-date knowledge assumption and revised inputs differ from the verified timestamp and common nonpublication requirements in production. Historical timing was chosen after reviewing the sample. Never treat the discovery results as live performance.

## Reading the output

`daily` retains every mask. `quarters`, `coverage` and `results` summarize the portfolio-independent comparison. Each stream uses identical eligible dates. Brier gain in percent is 100 × (1 − candidate error / comparator error). An undefined denominator returns null. Calibration uses an unpenalized logistic fit to forecast log odds. Constant, separated or singular predictors leave the slope and intercept unavailable. An infinite log loss is identified explicitly.

`bootstrap` reports 5,000 paired circular draws per block length with deterministic Mulberry32 seed 7912. The 63-session interval is primary and 21 and 126 are sensitivity checks. Draws retain all dated slots including gaps and pending outcomes. Each draw uses shared indices across all forecasts. Linear percentile bounds, single-class draws, no-disagreement draws, undefined comparisons and degeneracy are explicit. The requirements are diagnostics only. No automatic decision follows.

`warningAudit` compares the highest-ranked tenth of common matured dates, rounded down with ties by earlier date. Each positive cluster, with consecutive positive origins separated by at most 63 exchange sessions, counts once. The first ranked positive origin is compared with the earliest qualifying loss in its cluster. Negative lead means the warning came late. The report also gives lead to that warning's own first qualifying loss. A warning whose own horizon contains no event is a false date. This budget is retrospective only. `offsets` uses 63 sequences anchored to the first calendar slot. `clusterDeletion` drops the entire contiguous origin span of each cluster in turn without refitting.

`dimensions` separates the seven-column headline from substitutions and expanded panels. Each uses a 756-session window with at least 719 common complete observations and no constant column. The stress slice is descriptive and can contain far fewer than 719 observations. Joint equity and bond volatility share inputs with volatility divergence. Neither row count nor a larger expanded panel establishes independent incremental evidence. Auxiliary historical comparisons stay unavailable in a prospective export without those inputs.

## Operational boundaries

The existing signed verification job owns the detached observer. The worker takes no writes from browsers. Set HQ_SPLIT_DISABLED=true to suspend the private study, HQ_CONTEXT_DISPLAY_DISABLED=true to withhold display, or HQ_CONTEXT_DISABLED=true to isolate the full dependent path. Do not modify prior rows. A failed private write is reported by the worker and reconciled at the next authenticated closing run. Absent historical prices require a matched sealed source before reconstruction. Unsupported publication dates remain missing.

The protocol identity includes the calendar digest and source commit. Build from the signed-off Git checkout. Exports without Git metadata cannot issue a prospective forecast. First eligible session is January 4, 2027. Do not count a seed as a first print. Both first-slot and corrected versions remain private. The daily screen reads only the verified matching revision and retains the first event evidence.

Run the release tests with Node 24. For a separate local-runtime check provide Miniflare 4 via NODE_PATH and run node tests/split/d1.cjs. No test writes to the deployed database.
