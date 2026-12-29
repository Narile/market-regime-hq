# UI v6.8.0 engineering review

**Candidate only.** See the [review and reader criteria](README.md) and [machine-readable checks](checks.json). No deployment, ledger write, production data refresh or trade execution is part of this review.

## Numerical regression

Run `node scripts/verify-overview.mjs` with the full Git history. It reconstructs both replay models with the v6.7.1 release and candidate code and compares the serialized records. It validates the archived expected targets at all 233 month-ends, then checks the full daily records for both models. The test uses archived inputs, including the 2007 opening period. It does not regenerate the archive.

| Check | Result |
| --- | --- |
| Historical month-ends from July 2007 through November 2026 | 233/233 in each model |
| All archived closes | 4,897/4,897 in each model, 9,794 byte-identical daily snapshots |
| Allocation changes | 0 |
| Engine, governance, validation and archived hashes | v4.6.5 unchanged |
| API, database, cron, ledger and historical series | No changes |
| Version metadata in the existing spec | UI version only |

Month-end results digest

`175c6990132fc7dc7a68dcc40c476f0fd74f745f88db63a73de6607a570115d3`

Daily snapshot digest

`15e32ff6b4813acfe2a83bd441da87bff71aaf734492a740139cda15fedc1fde`

## Browser and functional review

The final run passed 170 of 170 Node tests, all six validation scenarios, 10 of 10 dashboard checks, and 40 Chromium layouts across four themes at 390 × 844 and 1280 × 800. The separate DOM review reported zero console or runtime errors across 40 states. The engineering release check passed for this exact build on December 28, 2026 at 7:55 PM ET. The reader study is still pending.

The test database is isolated. Its December 24 close uses an archived single-source case and a synthetic cross-check response to exercise verified status. The dashboard result is a test-fixture result. Production feed health is outside this test.

| Surface | Checks |
| --- | --- |
| Overview | Four fixed sections, model in force, pending confirmation and conditional estimate, next decision, seven groups, no increase in allocation authority |
| Verification | A 150% projection in the isolated browser retained the last verified 0%, withheld the preview and showed the governing hold. Restoring valid data returned the view to provisional. Delayed research was localized. |
| Time Machine | November 30 and December 1 checks verify activation timing. Earlier history remains available as context only. March 2020 stress, 2008 history, calendar navigation, eight charts at five ranges, four observational drawers and shared links were exercised. |
| Workbench | Header model control, keyboard entry, detail drawers, decision matrix, evidence, Sandbox entry and exit, comparison history, chart overlays, stress controls, tool dialogs, confirmation labels and forecast views |
| Audit | Fresh checks, raw JSON, malformed data, failed seals, offline retry and unchanged ledger. The methodology and verification pages preserve the active theme and mode on return from the audit route. |
| Scope and privacy | Client and Quant separation, keyboard paths, console, runtime failures and clipping. Pattern checks scanned 632,013 fields in test API responses and seeds. No sensitive-field, credential or email matches. |
| Reader kit | The offline exercise runs through 12 questions on phone and desktop with no network requests. Programmatic checks are excluded from human results. |

The seven additional Playwright WebKit cases used 390, 820 and 1280 pixel widths and included position-drawer interaction. At 390 × 844 the verified-close overview ended at 769 px in Quant and 759 px in Client, rounded up. The November 30 Quant transition ended at 829 px and March 23, 2020 Client stress at 770 px. These are browser-engine measurements. Physical iPhone testing remains outstanding. Exceptions, large text settings and expanded controls may require scrolling.

## Test exception retained for investigation

One release-suite run of the existing correlation test returned a different result after changing a synthetic price dated after the evaluation date. The unchanged test passed in 12 subsequent isolated processes, a run with JIT disabled, and 250 further comparisons that varied the future price. The cause remains unresolved. The correlation code and its regression test are unchanged. No independent confirmation or allocation authority is assigned to that research panel. Investigate with saved test inputs and an independent runtime if it recurs.

## Reproduction

Use Node 24 with the project's existing browser-test dependencies and full Git history. Run `npm run release:prepare`, `npm run test:layout`, and `node scripts/verify-overview.mjs`. Inspect the generated screenshots and record the review for the exact build before `npm run release:check`. The existing engineering script treats a reader result as optional. Revision 2.1 adds a separate human release criterion. The engineering worksheet keeps that field unset until a real reader exercise has been evaluated.
