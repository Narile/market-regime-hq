# Market Regime HQ release review

Use this workflow for a UI candidate before publishing to the existing site. It runs locally and issues no deployment requests. The engineering tools themselves are excluded from the shipped Worker. Use Node 24 and the test dependency declared in package.json.

## Release calendar and records

Block every production update from midnight Eastern on the second NYSE session before month-end through 4:15 PM Eastern on the next NYSE session after month-end, inclusive. The first interval runs December 29, 2026 through January 4, 2027. The release command reads the session table and checks the New York clock. Recheck immediately before publishing. Keep scheduled market checks active.

Record the UI version, engine, Eastern timestamp, whether any share changed and every added, renamed or removed server field in the release notice. Retain the current Sites version and source bundle for recovery. Stop promotion on any allocation difference. Defer locked-order persistence and correction broadcasts for separate server review after the first freeze.

For v6.3, `evidence/safety-v63.json` records the three reviewed changes to protected support files. They isolate input faults, keep the prior decision across a skipped month and disable retired alerts. The check requires the original frozen digests and the exact reviewed replacements. All other protected files, including the allocation engine, remain pinned to their original bytes.

## 1. Prepare the candidate

Run `npm run release:prepare` at the repository root. It builds the Worker and checks the destination, protected files, all historical allocation pairs, six score fixtures, mandate scenarios, UI behavior and theme contrast. It also opens 40 combinations of routes, views, sizes and themes in JSDOM using an isolated SQLite database. JSDOM verifies markup, behavior and errors. Only a rendered browser can establish layout and visual quality.

The command removes a previous automated pass before it starts. On success it writes `.tmp/release/automated.json` and prints the path to `browser-<artifact>.json`. The artifact fingerprint covers the Worker, hosting manifest and SQL migrations. Rebuilding the same artifact retains its review worksheet. New bytes require a new review. A failed run cannot grant approval.

The protected fingerprints in `evidence/core-v465.json` originate from the v6.2.0 tag. Investigate differences against that baseline. Never refresh a fingerprint just to make a test pass. If the audited archive grows, preserve its existing decisions and compare the extension with independent evidence. Leave sealed production rows intact.

After building, run `npm run test:layout` with Playwright and Chromium installed. Set `HQ_TEST_CHROMIUM` to choose a local browser binary. The suite uses an isolated in-memory Worker, blocks external requests and writes screenshots and PDFs under `.tmp/layout/<artifact>/`. The temporary dual-source response exercises Sandbox controls only. It provides no evidence of current vendor agreement. The suite never completes the review worksheet or updates a live ledger.

## 2. Review the actual build

Use an isolated preview of the candidate. Keep production credentials out of fixtures. Use the browser console to record actual error counts. Open the same routes in Original, Daylight Brief, Financial Paper and Obsidian Gold at **390 × 844** and **1280 × 800** CSS pixels. Test each route at normal zoom, then check keyboard focus and text enlargement. Use the query options `?mode=client` and `?mode=quant` for the two audiences.

| Screen | What a reviewer should see |
| --- | --- |
| Dashboard · Client | Active governing target and next review are easy to find. The printable briefing contains no hypothetical returns, Sandbox controls or internal research labels. |
| Dashboard · Quant | Live target, next review and projection remain distinct. Enter and exit Sandbox, then verify the target has not changed. Inspect the feed status and ledger drawer. |
| History · Client and Quant | The historical date and read-only label stay visible. Inspect an older close and return to live. Client mode has no Stress Test link. |
| Stress Test · Quant | Check both a short period and the full study. Drawdowns, lag dates and the cost disclosure remain readable. A Client visit redirects away from the lab. |

Check headers, gutters, cards, drawer backdrops, date controls and tables for clipping or horizontal page overflow. Confirm the UI and Engine v4.6.5 stamps in every footer. A fresh reader should be able to name the active target and next review and distinguish simulations from verified readings in 15 seconds. A timed reader exercise is optional. Leave `comprehensionWithin15s` null if untested. A missed readability goal goes in follow-up work. Do not ask the owner to open review files before publishing.

In the generated worksheet set each checked view to `true` only after it passes. Leave unreviewed entries `null` and record failures as `false`. Enter measured integer counts in `consoleErrors` and `runtimeErrors`. Set `comprehensionWithin15s`, `clientSeparation` and `privacyReviewed` from actual review. Include a concise `changeNote` stating what changed, why it helps and how Engine v4.6.5 and the zero-PII boundary were preserved. Copy it into the changelog. Keep the worksheet free of credentials, user details or account information.

## 3. Check and release

Run `npm run release:check` immediately before packaging. It rebuilds and compares the candidate against both records. Missing views, mismatched artifacts, runtime or console errors and incomplete privacy or audience checks stop the command. The calendar message uses NYSE open and close timestamps and the next scheduled trading date. Daylight saving time, holidays, weekends and early closes are accounted for.

These commands provide a local release check. Record the actual review method, such as inspecting rendered test screenshots. Publish completed handoffs directly to the existing site after engineering checks. The Sites service does not enforce them. Apply this workflow before promotion, retain the results with the release record and preserve the prior saved version. Never include `.tmp` in a deployment.

Publish only the checked Worker, binding manifest and migrations. Verify the public version, current vendor status, dashboard checks and all ledger seals. Record the source commit and saved Sites version. For a regression that breaks access or misstates the target, follow the [recovery procedure](../EXECUTIVE-MANDATE.md#release-and-rollback-procedure).
