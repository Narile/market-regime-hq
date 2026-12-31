# Intraday prices on Quant Home

A signed-in owner sees the price monitor directly below the confirmed target. Guide links the signed-in owner to Quant Home and never loads private prices or a hypothetical allocation. The public Quant page offers sign-in. A valid owner session is required on every request, including on a separately installed iPhone home screen. Quotes are never placed in local storage, public snapshots, prints, the closing book, research or alerts.

## Refresh

A visible Quant session follows the existing three-minute shared market-data cache even away from Home. Navigation cannot reset the clock. The worker reports the next cache renewal as refresh_after_utc on the funds and indices views. Refresh, reconnecting, foregrounding and a restored browser tab recheck the server immediately, without bypassing the provider limit. An inactive or closed browser does not collect background ticks. This is a price monitor, not a tick archive. No new scheduled jobs or database migrations.

The exchange calendar, including shortened sessions, controls activation. Funds aged five minutes or more disappear together with any dependent estimate. Index data can be delayed and carries its own time and delay label. The previous close is never a live quote. After hours the dated closing views replace the intraday view. A Tiingo indicative observation is identified as such, even if its timestamp is current.

## Conditional estimate

Private GET /api/market-tape?projection reads the active cache and prior-session Tiingo EOD windows. The separate request keeps issuer and index outages from delaying the fund prices. Today's unadjusted SPY replaces the oldest observation in the rolling trend test. HYG and LQD chain yesterday's adjusted close through today's price plus the issuer's ex-date cash distribution, divided by yesterday's raw close. The same issuer reconciliation, 63-session adjusted credit, 200-session trend and Month-End rules are used in memory. The estimate assumes the observed prices held through the review. It has no authority to establish, verify, or change an allocation.

Response fields are day, feed_mode (intraday_preview), official_close (false), allocation_authority_pct (0), alert_authority_pct (0), changes_the_share (false), estimate, and on success through (prior session) and quotes (three symbols with prices, sources, types and timestamps). The estimate includes trend_pct, credit_bps, trend, credit and if_held_pct. Failure returns a null estimate with reason outside_session, quotes, history or distributions. A mismatch with any displayed price, source or timestamp withholds the estimate. A hold suppresses it as well. Existing confirmation fields are unchanged.

Run node build.mjs and node --test tests/market-tape.test.mjs tests/intraday718.test.mjs. Test navigation, stale quotes, loss of authorization, the closing bell and return from suspension in a browser. Roll back to Sites 100 (v7.1.7) without changing production data or schedules.
