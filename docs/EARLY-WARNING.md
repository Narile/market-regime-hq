# Early warning · v7.1.2

Quant → Research → Early warning shows the dated research record. The two governing lights and the comparison book are unchanged. The reader has no allocation, trading, alert or confidence authority. No personal data is involved.

## Records

The existing signed SD-1 automation remains the only coordinated writer. Its post-close delivery follows the 9:30 p.m. Eastern verification window. The following morning's retry can complete an interrupted write before the next NYSE open. The server chooses the session from the exchange calendar and ignores caller-supplied dates. An earlier schedule on the independent SD-2 transport stays paused. Its signed path is read-only after migration. The pre-existing disable controls remain effective.

The first eligible new close is December 31, 2026. GET /api/research/early-warning reads the three issue summaries, preserved gaps, the count of clean verification days and the redacted benchmark contract under telemetry. An earlier missed day only receives a gap marker. An original abstention remains distinct from a missed record. No previous forecast is synthesized. The full input string, including the smaller-company comparison, is retained only inside the research store. Never run a market, settlement or correction job to test this feature.

Migration 0037 adds hq_ew and hq_ew_check with first-write, update and delete protections. Identity is the model ID, close date and schema version. The hash covers the UTF-8 bytes of the actual serialized snapshot. The envelope has a separate seal. Persistent database time and the service timestamp must both precede the next exchange open. Each insert is read back and checked, including retries. The verifier checks the payload, independently matched spot VIX, probability ranges, context, date and original input digest. Missing spot VIX creates a failed verification receipt with an abstention. It cannot count toward a clean streak. A successful readback of a deliberate abstention only certifies that record.

After ten consecutive verified shadow cycles the following session can use the registered SD-2 writer. A gap, failed receipt, unavailable verification or schema or hash failure breaks the sequence. Each gated record remains an abstention, with the dry-run calculation retained as private evidence. Live records and simulated tests never share a store. The registered code fingerprints include a historical intelligence reader. Its exact bytes are pinned in evidence/severe/registered-intelligence.js to isolate the two procedures from dashboard copy changes.

## Measurement

The conditional study counts the first 5% closing loss from a qualifying raw SPY high, strictly before 10%. A tied or higher 252-session high resets it. A later rebound alone does not reset the count. Full and half exposure are distinct. The comparison targets are 17% and 20% in 126 sessions, 15% in 63 and 20% in 252. The primary target is 18% in 126. A new high competes with an unresolved episode. Dates without complete horizons are excluded from fitting.

The fixed pre-launch cohort uses HQ's revised history through December 24, 2026. Training is separate from the forward ledger. The reference rates 22.7% and 12.9% and the 4-of-14 historical warning budget are supplied study references. They are not measured forward performance. Overlapping horizon groups count once for the effective positive count. Each interval uses 500 deterministic resamples of those groups within the scheduled stratum. The two standardized ridge-logistic fits use unit penalty with an unpenalized intercept and a half-event prior. Both include trend, credit, distance to the 200-session average and existing loss. The benchmark adds spot VIX. The exploratory candidate adds the continuous adjusted credit spread instead. The independent bootstrap fits run at build time. The service evaluates them only on eligible closes. Sparse groups and wide intervals force the low-power message. No out-of-sample improvement is claimed.

The fast cluster averages three historical percentile ranks once. The slow channel shows the two existing lights plus optional trailing inversion evidence. The separate 63-return hedge study requires 64 dated adjusted SPY and TLT closes. IEF cannot stand in for TLT. IWM minus SPY over 21 sessions is private observation only. The existing disagreement gate is unchanged.

Treasury carry applies only on named Treasury nonpublication days and never exceeds three calendar days. The nominal-yield window ends on the previous market session. The term-premium reader checks initial releases and rejects future timestamps. Without an actual publication timestamp, date-only vintages must clear five exchange business days and seven calendar days. No midnight publication is inferred. These controls apply to the new shadow study, with no retroactive updates to the original studies.

## Reproduce and recover

Run node build.mjs and node tests/early-warning.test.mjs. Follow docs/RELEASE-REVIEW.md for the full release review. The signed-route test uses an isolated SQLite fixture and simulated market data. Verify real scheduled service through the read-only research endpoint and the paired database receipts. No historical rerun is permitted. For code rollback use Sites version 94 and retain every table, record and seal.
