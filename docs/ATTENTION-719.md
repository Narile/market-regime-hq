# Attention feed · UI v7.1.9

Quant Home shows fresh crossings below the equity target. The active and near counts include continuing conditions. They open Factors → Attention feed in either view. An acknowledgement dismisses a specific event and leaves the threshold count intact. The seven readings can overlap. A shared shock groups a same-close move in trend, credit and bond volatility, or in bond volatility, broad commodities and term premium. The grouping makes no claim of independent confirmation or a common cause.

## What counts

Only eligible closed-session observations for the governing model can create events. A first visit needs a dated, immediately preceding close for the comparison. Without one, a current value establishes the baseline. A move into Near or Active produces one event, including a direct jump from Calm to Active. The series needs three consecutive calm closes to reset. A refresh or a correction to the same close cannot advance the count. A higher level can still produce a new event. Held, simulated, replay and comparison views do not write events.

The browser stores a bounded checkpoint, event values and acknowledgement IDs under `hq_crossings_v1`. No identity or account information is used. Other devices and browser profiles have separate histories. The feed does not run in the background, reconstruct missed sessions or send push notifications. Blocking storage limits persistence to the current page.

| Reading | Near | Active |
| --- | --- | --- |
| Trend vs 200-day average | 0 through +1.5% | Below 0 |
| Credit spread | 0 through +50 bps | Below 0 |
| Bond volatility vs 756-day average | +8 to under +10 points | At least +10 |
| Broad commodities over 126 sessions | +8.5% to under +10% | At least +10% |
| Term premium change over 126 sessions | +35 to under +50 bps | At least +50 bps |
| Loan growth below one-year peak | 2.5 to under 5 percentage points | At least 5 points |
| Net tightening | Above 10% to under 20% | At least 20% |

The capital-cycle checklist includes the existing corporate equity liabilities measure alongside lending and tightening. A dated release can be shown there without qualifying as a fresh crossing. Missing observations are excluded from threshold counts. Coverage is shown whenever fewer than seven are available.

## Allocation and compatibility

Engine v4.6.5 retains the two 50% tests. Trend passes at zero, credit requires a positive spread. The feed marks both as Near at zero. Context has 0% weight. Existing calculations, export fields, protected dependency indices, historical receipts and schedules stay intact. The composite score has no user-facing card, ranking, detail or comparison row.

Run `node tests/attention719.test.mjs` for boundaries, rearming, duplicates, corrections and grouping. With the Worker built and Playwright available, run `node tests/attention719.cjs` to exercise both modes at 390 and 1280 pixels, including synthetic transitions in the isolated display fixture. Follow the full release workflow in RELEASE-REVIEW.md.
