# Yahoo close recovery · UI v6.8.0 · Engine v4.6.5

December 28, 2026 · 8:28 PM Eastern engineering review · changes_the_share: no

At 5:33:35 PM Eastern, the December 28 comparison passed for all 12 funds. At 8:01:34 PM Tiingo returned 12 dated prices with HTTP 200. Yahoo supplied a session timestamp with empty close and adjusted-close fields. On a new browser the incomplete comparison hid the separately locked reading.

## Reading a saved close

For a non-decision close with an incomplete repeat Yahoo check, validate the ledger chain, both receipts for the same Core row, the earlier 12-fund comparison and both vendors’ three Core observations. Only show the locked reading when those checks pass and the repeated Tiingo inputs are unchanged. Display the earlier check time and an amber saved-close label. A missing sector comparison is still unavailable. No late check receives a green badge by inheritance. Never pass this read-only result to a settlement, alert or lock. No historical update or manual vendor refresh is required.

For new sessions the EOD-only provider retains both Yahoo bars for all 12 funds following a successful first comparison. An empty last bar gets one bounded Yahoo lookup on the second host. A returned fresh quote takes priority. Only an explicit pair of nulls with a matching prior adjustment and verified same-session cache permits comparison against the saved pair. Do not replace a raw-only price or a different session. Tiingo still supplies the new prices, dividend flags and dates. All original comparison rules run again. An outage of the cache leaves the standard check in force.

## Operations

- The existing GET /api/eod-cross-check can additionally return earlier_check (the prior verified comparison) or yahoo_reuse (observed_at and symbols). The latter identifies saved observations used against fresh Tiingo prices. Other fields, decision inputs, schedule, Tiingo quota and user settings are unchanged.
- Migration 0022 adds only the independent yahoo_eod_bars and yahoo_eod_reuse tables. No data is backfilled or changed in any existing table.
- Run node tests/eod.test.mjs for missing bars, raw-only prices, late revisions, price divergence, dividend and older sealed evidence tests. The December 28 replay passed eight negative cases with the same chain head. Across 233 month-ends and 4,897 daily results per model both allocation histories were byte-identical.
- Roll back by redeploying saved Sites version 57 from revision 6bd09adf5f447d3d932cafa82ef7d27e14b8e4f9. Leave the additive tables intact. The old build ignores them.
