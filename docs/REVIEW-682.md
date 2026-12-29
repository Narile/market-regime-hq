# HQ UI v6.8.2 · engineering review and recovery

**Release candidate only. Hold promotion.** Sites 59 remained unchanged. The automated candidate review ran at 2026-12-28 21:56:22 Eastern. The 40 automated rendered states passed. Release sign-off remains incomplete. The separate release:check refused promotion with 40 pending worksheet entries. Automatic approval review rejected filling them collectively because that could overstate per-view validation. Leave the actual worksheet in the review packet unchanged until a reviewer independently checks each field per RELEASE-REVIEW.md. No user, live vendor, alert, scheduler, settlement or ledger operation was used to simulate a result.

## Changelog and invariants

Correct metric identity, mixed evidence, dated eligibility and provider attribution. Record reuse with the comparison and guard correction delivery. Engine v4.6.5 unchanged. No new personal or account data. The 25 board records carry identity separate from the evidence target, date, raw level, prior, movement, risk state, units, boundary, authority and coverage. The executive display can group changes without borrowing the sign or value of a sibling. Mixed movement does not reduce the underlying level of concern. Thresholds and votes remain those of the frozen product. Do not infer statistically independent confirmation, an improvement in forecast accuracy or a change in allocation. The dated studies do not prove incremental out-of-sample value.

The baseline is release 59, commit eea21051f6f39bfeac21a76d4445140548dcb729. The independent historical reference is 6154c9ded760772ef2b1ee4dad8d9b383b8e4d7f. The packet gives the full candidate commit, seed hashes, exact observed rows, screenshot keys and source hashes. All seed inputs except the UI stamp in spec.json are unchanged. The only modified existing assertions for prior product features update the expected v6.8.1 UI string to v6.8.2. The test database fixture applies the additional migration. The existing launch test file adds a real handler test against a disposable database. No expected engine values or audit denominators changed.

## Reproduce without credentials

The source ZIP includes dist. The Git bundle also includes the comparison commits for reproducing parity. Use a trusted, private directory and Node 24 (tested 24.22.3), npm, Git, Python 3, Chromium (tested 156.0.8078.79), Playwright 1.62.1, jsdom 20.0.3 and the optional Linux Playwright WebKit runtime. Unpack the evidence ZIP in an adjacent directory named evidence682. Unpack the candidate ZIP to get HQ.bundle or use the bundle directly. All examples below operate in a new disposable directory. No provider secrets are needed. Use approved local browser dependencies if offline.

```sh
git clone --branch release/v6.8.2-rc HQ.bundle review682
cd review682
npm install --ignore-scripts --no-package-lock
export HQ_TEST_CHROMIUM=/usr/bin/chromium
export NODE_PATH="$PWD/node_modules"
export BASE="$PWD/../evidence682"
export E="$PWD/.tmp/pinned681" B671="$PWD/.tmp/pinned671"
mkdir -p "$E" "$B671" .tmp/captures
git archive eea21051f6f39bfeac21a76d4445140548dcb729 | tar -x -C "$E"
git archive 6154c9ded760772ef2b1ee4dad8d9b383b8e4d7f | tar -x -C "$B671"
(cd "$E" && node build.mjs)
(cd "$B671" && node build.mjs)
cp -R "$BASE/saved" .tmp/
npm run build
node scripts/reader682.cjs --demo
```

Visit http://127.0.0.1:4713/history?mode=quant&date=2026-03-17 and stop with Ctrl+C. The demo is local and read-only with a historical provider fixture. Do not interpret its home screen as a current market check. To use the prebuilt ZIP directly, enter its source folder and run the last line with Node 24. For the study, omit --demo after building both historical references, then open http://127.0.0.1:4710/ on the moderator display. See STUDY-682.md. The HTML portable replay is a convenience subset. Its fetches are restricted, so use the loopback server for other tools.

```sh
# First command intentionally fails on the pinned bundle with a missing eligible candle.
node tests/archive682.cjs "$E"
node tests/archive682.cjs "$E" --baseline
node tests/sweep682.cjs
node tests/priors682.cjs
python3 tests/exceptions682.py "$BASE/input/HQ-v681-Replay-Exceptions.csv" "$(git rev-parse HEAD)"
npm test
node tests/charter.test.mjs
node scripts/verify-overview.mjs
node tests/operations682.test.mjs
node tests/attribution682.cjs
node tests/continuity681.cjs
node tests/evidence682.cjs
node tests/late682.cjs
node tests/render682.cjs before
node tests/render682.cjs after
node tests/render682.cjs after webkit
node scripts/standalone682.cjs
node tests/reader-smoke682.cjs
node tests/study682.cjs
npm run release:prepare
npm run test:layout
# After individual review only. With the supplied pending record this blocks.
npm run release:check
```

The archival adapter test runs the shipped browser logic with painting suppressed. Separate expected values come from original dated seed columns and locked boundaries. Some inputs are already-derived dated studies, so this validates the display against them without a new vendor reconstruction. The comparison checks original units, current and prior readings, labels, directions, severity, evidence destinations, effective authority and dates. BTC uses a completed UTC candle at each independent cutoff. Unknown observation times remain unrecorded. Precision tolerance for the supplied CSV is 0.0000005 in its stated units. Numeric comparisons of unformatted series use less than 1e-8 tolerance. Engine parity requires exact bytes. The two models and two copy paths in the sweep include a comparison/client logic permutation which the client UI does not offer. The 72 Chromium screenshot pairs are sampled renders. The Linux WebKit captures are additional phone-width checks, not iOS Safari. The saved Dec 28 case supplies four archived API responses and deliberately returns 503 for other studies. Never confuse the recorded events with this additional fixture outage.

## Operations and next eligible check

Dec 28 Eastern time, from the archived public responses in saved/:

* 17:33:35 first comparison matched 12. A later 17:48:09 job receipt refers to a scheduled read.
* 20:01:34 the 12 Yahoo recheck dates were absent. Tiingo corroborated the earlier three Core observations. An earlier saved close outside month-end is for display only. This fallback cannot grant a new lock, alert or settlement.
* 20:11:34 the signed correction job arrived before the allowed interval, with zero symbols verified.
* 20:15:11.461 the ledger recorded degraded comparison coverage. The saved verify response reports 12 valid seals. Integrity of the chain does not certify current prices.

The earlier 3/9 count could come from sectorReading and the intelligence_daily c06_cnt capture while a subsequent nine-symbol grid was unavailable. The exact capture instant and qualifying grid cannot be substantiated from the older archive. Do not backfill. Withhold it from current evidence. A separate historical label requires a recorded capture timestamp. A new sectorCapturedAt records capture time, not the time the exchange published a price. It appears as sector_capture_utc. display_coin carries the existing dated observation. No scoring field was changed.

A same-session permissibly reused Yahoo observation inside the original comparison is different from the provisional dashboard fallback. For slot 2 the comparison now contains yahoo_lineage, yahoo_reuse when applicable, provider, symbols, observed_at and compared_at before the conditional write. Legacy provenance can be marked yahoo_provenance_unknown. The protected comparator and quotas are unchanged. One correction claim is stored per ET market date in the additive migration drizzle/0023_correction_delivery.sql. Job responses may include retry_at_et, checked_at, resolution and duplicate. The receipts response adds corrections. No ledger table or seal changed.

**Owner scheduler configuration for a later approved rollout.** Keep the current dispatch and all EOD schedules intact. Apply migration 0023 once before enabling new code. Configure an independent follow-up, exactly once on weekdays at 20:20 America/New_York, with missed-run catch-up and automatic retries disabled. Have the scheduler inject HQ_CORRECTION_SECRET from the existing owner signing secret for HQ_SCHEDULE_IDS.correction_verification only. Never put it in a URL, browser or logs. On a cron implementation supporting CRON_TZ, install the candidate source at the path shown and use:

```
CRON_TZ=America/New_York
20 20 * * 1-5 cd /srv/market-regime-hq && /usr/bin/node scripts/correction-dispatch.mjs
```

The Worker also enforces exchange holidays and the unchanged [20:15, 21:30) ET window. The independent follow-up covers early dispatch even if its response is lost. A prior in-window delivery returns its stored receipt. A missing or bad comparison remains unresolved. Inspect the underlying receipt after a timeout, provider failure or crash between claim and completion. Never delete the claim, infer completion or force a second settlement. An in-progress claim without a completed receipt needs owner investigation. If no job arrives at all, the absence must be detected by the scheduler monitor, not inferred from the application. No external schedule was modified. Retain this as an open operational requirement until the next approved eligible run shows the scheduled instant, actual attempt, result, symbol count, original observation/comparison times and a single effective delivery. Check for orphaned claims and duplicate effects, preserve any miss and record its resolution. No retrospective success can be asserted.

## Promotion and rollback

Hold promotion pending independent review, human results and live operational confirmation under the release process. Do not deploy in the Dec 29 through Jan 4 16:15 ET freeze. The packaged release:check output is a deliberate stop, not authorization. To inspect the baseline locally use `git worktree add --detach ../rollback681 eea21051f6f39bfeac21a76d4445140548dcb729` then `(cd ../rollback681 && node build.mjs)`. Nothing was promoted. If a later rollout misstates an allocation, provenance or access, revert the application to saved Sites 59 (or the checked baseline build), remove only the new follow-up after accounting for any outstanding delivery, and retain original schedules, DB bindings, additive tables, immutable evidence and all historical seals. Do not downgrade, restore or recreate the database. Compare the UI and engine stamps, active/pending/conditional values, receipts, ledger count and hashes against the pre-switch inventory. Preserve new records for investigation.
