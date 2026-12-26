# Market Regime Super-Composite HQ v4.5.0

This release serves a single responsive PWA on the existing public site. It uses the attached v4.5 rule file in seed/spec.json, a shared JavaScript calculator for the site and simulator, and the existing D1 database. The service worker keeps the existing registration URL for installed copies. The browser package does not need credentials.

## Verification and development

Use Node 24. Run npm test to build and verify the service with disposable SQLite databases. Run npm install and npm run test:ui for the DOM interaction checks. npm start serves the built app on port 8787 with a separate local ledger and no external alert recipients. Use the same-origin HTTPS service on iPhone and iPad. In Safari choose Share and Add to Home Screen.

The automated suite checks the six JSON scenarios and A1–A4. The screen-reading study is separate. Two reviewers should each visit /review/, read 12 scenarios and choose the confirmed equity share for three starting allocations per screen. Save each anonymized result before leaving. Target fewer than four misses per set of 36, ideally zero. Automated checks cannot certify these human results.

## Calculation and data

The November 30, 2026 decisions and next decision date come from the supplied specification. Subsequent decisions use the final NYSE session of the month in both modes and take effect at the following session’s opening bell. The displayed projection is independent of that lock. A September reading sits at its tier floor. Year 3 H1 follows the New York calendar. T74, gated T65, T11 and T02 are informational. A stale or missing decision withdraws action text. The pre-tax disclosure comes from the handoff.

The production credit rule is the HYG adjusted 63-session return minus 0.42 times the LQD adjusted return. The ratio and moving average inputs in the six supplied cases are available in the simulator only. The adjusted gap is displayed in percentage points and basis points. Only strictly positive gaps pass. The default provider is Yahoo Finance. Both funds require current-month ex-dividend confirmation, complete issuer dates and consistent adjustment factors. If a fund has no verified current-month payout, the strict gate holds the prior close pending verification. Inspect unavailable issuer records before acting. MARKET_DATA_PROVIDER=tiingo with TIINGO_TOKEN optionally changes the ETF adapter. Yahoo supplies the index data. Same-session ^TNX timestamps must precede the scheduled close. On a near-tie decision day independent Nasdaq prices plus iShares distributions must confirm both Core lights before the server locks a decision.

The December 24 v4.5 seed is a separate replay with a 12:59 ET Yahoo yield observation. The original v4.3 file is available through /api/ledger-v4.3.csv on the hosted service. No original row has been re-scored. The site’s historical price charts show observed values, never simulated decisions. The NYSE calendar extends through 2041. Check for exchange changes and new closures each year.

## Operations

Run node build.mjs with the correct .openai/hosting.json project ID and existing DB binding. Apply ordered schema migrations before serving dist/server/index.js. Never edit applied migrations. Keep runtime credentials in the server environment. No site secrets, feedback records or credentials are in this project.

GET /api/regime-snapshot?mode=base_me or mode=extra_patient_me returns a complete reading. /api/snapshot supports previous query aliases. GET /api/widget returns the confirmed share, dates, warnings and projection. Companion Swift and Kotlin source lives in widgets/. Signing, native host integration and device release are separate from the PWA.

GET /api/operations reads the server-owned clock and refreshes only when due. Weekday schedules cover the pre-close check and closing lock, with the midnight calendar checks on January 1, July 1, September 1 and October 1. GET /api/half-day reads the NYSE calendar and runs the same checks only on a shortened session. The server uses 12:30 and 13:15 ET for such days and 15:30 and 16:15 ET otherwise. The first elapsed NYSE close without a verified lock triggers a stale warning immediately. Quarter-hour checks while the dashboard is in use supplement scheduled checks. A provider delay can leave gaps. Never backfill an unobserved close using an invented reading.

Ledger records are per mode. Data sources, UTC write date, projected share, recorded score and immutable values are exported in /api/ledger.csv. The active share recorded at a decision close is the one in effect before the next session’s fill. Corrections require the owner’s signed-in identity, same-origin POST /api/correction, the latest Base row_id and a reason. They replay validated data and append new records for both modes. The operation fails closed when historical source verification is unavailable. Back up ledger exports regularly.

For the server alert outbox, set HQ_ALERT_WEBHOOK and optionally HQ_WEBHOOK_TOKEN for an approved HTTPS recipient, or RESEND_API_KEY, HQ_ALERT_FROM and HQ_ALERT_TO for email. HQ_PUSH_BRIDGE and HQ_PUSH_SECRET enable an APNs/FCM relay. Use the idempotency header to deduplicate retries. No new destination is enrolled by default. HQ_FEEDBACK_OWNER governs the protected /feedback inbox and corrections.
