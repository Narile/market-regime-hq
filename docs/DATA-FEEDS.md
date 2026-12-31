# Market Regime HQ data feeds

The [status page](/feed-health) shows the date and provider of each available end-of-day window. The matching JSON is at `/api/provider-health`. Both GET routes read the server cache. They never issue vendor requests, expose upstream errors or publish a price history. The expected ETF and volatility date advances 15 minutes after the exchange closes. Bitcoin uses the last complete UTC date. Economic prints retain their original observation dates and can follow different publication schedules.

## Daily operation

- The existing authenticated evening verification jobs start a detached cache refresh. The first request per session and slot wins an atomic database claim. The second slot revisits ETFs without a complete Tiingo window. The cache accepts one full window per symbol and never fills missing adjusted prices with raw prices. Public status reads cannot reserve a slot.
- The 18 funds are SPY, HYG, LQD, IWM, GLD, IEF, UUP, DBC, RSP, XLB, XLE, XLF, XLI, XLK, XLP, XLU, XLV and XLY. The Tiingo daily endpoint supplies close, adjClose, divCash and splitFactor. Yahoo supplies an independent adjusted series if a primary window is incomplete. The EOD cache adds at most 18 Tiingo equity requests per slot, normally 18 on the first and zero on the second. Watch provider limits before adding other consumers.
- The added tape supplies aligned Tiingo prices to the small-cap, metals, bonds and commodities research calculations. IWM still needs independent confirmation. Existing verified dollar, correlation and equal-weight studies keep their own pairing rules. UUP's historical adjustment warning is preserved.
- The original Yahoo lock, issuer checks, nine-sector breadth rule, Tiingo comparisons and frozen decision rules remain independent. The 12 required ETF comparisons never substitute a fallback for the missing side of a pair. Feed coverage alone does not release a close.
- Tiingo Crypto uses BTCUSD daily candles with a complete 410-day history. The separate Yahoo backup must supply the whole window to replace a Tiingo history. Quotes stamped at the start of a day cannot enter the reading until that UTC date has ended. A lease bounds retries.
- The curve requests Cboe first for VIX and VIX3M. Missing VIX dates can come from FRED VIXCLS. Yahoo covers remaining missing dates. A dated, invalid value stops that reading. The original decision-day radar keeps a separate Yahoo history. MOVE gets one initial call and up to three retries, alternating Yahoo endpoints. These changes never replace the same-session TNX observation with a lagging rate.
- FRED observations use the authenticated v1 JSON API for DFII10, T10YIE, T10Y2Y, T10Y3M, THREEFYTP10, TOTCI, DRTSCILM, NCBEILQ027S, DGS10, VIXCLS and DFF. Server normalization preserves existing validation, evidence and cache formats. An authenticated outage uses validated cache entries with their original receipt times. The two bank series also require an independent match against the published FRED release page. The previous graph CSV client is available to unconfigured installations only.

## Configuration and verification

Use server secrets `TIINGO_API_KEY` and `FRED_API_KEY`. Never send them to visitors. The one-time deployment check uses an expiring SHA-256 digest in `HQ_FEED_PROBE` and a random 256-bit bearer token held only in session memory. It accepts no ticker, date or URL overrides. It can populate the same bounded cache only during a valid evening slot and cannot create a settlement or schedule. The digest expires within one hour. Remove it from configuration after the check. The normal signed schedule does not use this value.

Run `node build.mjs` and `node tests/daily-feeds.test.mjs` for provider fixtures. The full release suite includes the feed tests. Run `node tests/provider-view.cjs` with the project browser installation for the status screen. Compare the latest displayed edition, both policy states, eight panels, independent UUP warning and ledger verification before and after deployment.

## Recovery

The previous saved Sites version is 89, ID `appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_65a14c76cee481918f02164a0fe12ef6`, source `e8007c348276f0d9bf310e995ccbd36727642343`. Migration 0034 adds two disposable tables. Redeploy the saved version to roll back without deleting records, rotating provider credentials or changing any schedule.

Provider references include the [FRED observation API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html), [Cboe index history](https://www.cboe.com/tradable-products/vix/vix-historical-data), [Tiingo daily prices](https://www.tiingo.com/documentation/end-of-day) and [Tiingo Crypto](https://www.tiingo.com/documentation/crypto).
