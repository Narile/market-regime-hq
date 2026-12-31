# Owner market preview

Quant Home separates current market observations from the sealed decision. Sign in with the existing site owner account. Anonymous visitors, other accounts, Client mode and the historical replay never load an owner price panel. A server-side check on every preview request enforces the existing operator identity. Access to a signed-in page does not grant permission to redistribute market data.

## Sources and timing

The market preview uses the NYSE session table including holidays, shortened sessions and daylight saving time. While the page is visible, it reads one server-wide Tiingo IEX batch every three minutes. Refresh checks the server cache without bypassing the rate limit. A valid sale uses the sale timestamp. A current tngoLast uses the provider timestamp and is explicitly indicative. A missing, invalid or stale result can use a current same-symbol Yahoo quote. Prices five minutes old, previous closes and future observations are ineligible. No intraday observations enter the closing book, alerts, history, models or research.

The owner endpoint /api/market-tape accepts GET only. The default view contains the 18 funds, oldest valid quote time and individual timestamps. The separate ?indices view labels delayed Yahoo quotes. Daily ?index-close reports available Yahoo data with same-date cached FRED VIXCLS and DGS10 fallbacks under their own names. No FRED yield substitutes for a time-specific TNX input. MOVE has no fabricated replacement. The ?close comparison reads date-matched Tiingo EOD histories from the existing evening cache. It uses unadjusted SPY for trend and adjusted 63-session HYG and LQD total returns for credit. These returns differ from the raw endpoint prices. A secondary difference above 15 bps is a diagnostic only.

## Boundaries and recovery

Neither the preview nor a late three-fund agreement marks the twelve-fund settlement verified. The existing decision checks, thresholds, disclosure, official edition, schedules, credentials and historical seals are unchanged. No token or original vendor response is returned. Migration 0038 adds a two-row disposable cache. Reverting to v7.1.5 requires only the previous worker and leaves the unused cache in place. Do not change the ledger, forecasts or prior verification records.

Run node build.mjs and node --test tests/market-tape.test.mjs. Run the release suite, check sign-in isolation and verify that refresh preserves the target. Vendor availability can be measured during a live session. Comparing to actual trade prints requires independent tape evidence. A successful intraday quote cannot establish a completed close.
