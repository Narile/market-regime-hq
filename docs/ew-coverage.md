# Early-warning verification and model coverage

The early-warning research page and GET API separate a checked volatility print, the stored receipt, readback, governing close, holding, raw price, usable high, target eligibility, available estimates, shadow calculations and issued estimates. The ten-session streak still measures verification progress. A clean verification day can have zero usable estimates.

The `coverage` field gives the latest close and a trailing ten-exchange-session window, beginning no earlier than the prospective ledger. Each key is study, close date and schema. Check totals count known passes, known failures and unknowns separately. `reason_counts` counts unavailable forecasts on that close. The summary counts dates by reason. The two severe studies count 22 forecast arms each. Escalation counts the five target pairs. The original benchmark and allocation roles are unchanged.

During verification only, the second study has no issued journal entry. The next daily price observation can read yesterday’s raw anchor from the separately sealed, timely and verified shadow packet. It must have the registered price proof, matched volatility, holding, macro coverage and clean cycle. Gaps, failed checks and mixed receipts break this link. Nothing is added to a past ledger. No shadow forecast or feature is included in training. The original price rule alone advances or replaces the anchor.

Server rollback controls are `HQ_EW_COUNTS_DISABLED=1` for the extra report and `HQ_SD2_ANCHOR_DISABLED=1` for shadow price continuity. Neither stops the signed coordinator or activates a standalone writer. Run `node tests/ew-coverage.test.mjs` after building. Fixtures use isolated databases and simulated prices. The reported test counts measure reliability and coverage only.

## Retry recovery

Conflicting FAILED and VERIFIED receipts are retained. An authentic, timely second packet with two such receipts returns HTTP 200 and `status=PARTIAL`. Its `issues` entry gives the study, date, schema and `RETRY_CONFLICT`. No affected inputs or probabilities are public. Independent verified records remain available. The affected session cannot advance the verification streak or provide the next carried shadow price. A disputed benchmark supplies no comparison or carried previous benchmark anchor.

A missing receipt, failed write, invalid timestamp, damaged packet or storage error has its own fault category. When no current trusted record can accompany that fault, the result stays HTTP 503. The server control `HQ_EW_CONFLICT_RECOVERY_DISABLED=1` reverts conflicting reads to a hold without modifying data. Run `node tests/ew-recovery.test.mjs` to replay the isolated mixed-status, duplicate, missing, late, tamper and outage cases.
