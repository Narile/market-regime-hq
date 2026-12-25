# Market Regime Super-Composite HQ · Production v4.3

This public app uses server-side market data, a shared append-only daily ledger, a simulator, server alerts and an owner-only feedback inbox. The public /files/ page contains verification results and the CSV link. The installed web app keeps its existing service worker URL so prior installations can upgrade.

## Build

Use Node 24. After editing the client, run npm ci, npm run check, npm test and npx expo export --platform web --output-dir ../client from web/. From the site root run node build.mjs and node tests/backend.test.mjs. Apply ordered Drizzle migrations with the Sites deployment. Set the project identifier in .openai/hosting.json when creating a separate instance. Preserve the DB binding.

## Data and audit

MARKET_DATA_PROVIDER defaults to yahoo. HYG and LQD require adjusted closes, a shared 63-session window and reconciled distributions. Same-session ^TNX must be timestamped before 16:00 Eastern. The optional tiingo setting and TIINGO_TOKEN change the equity feed. Index and live rate observations stay on Yahoo. The worker/providers.js MarketDataProvider contract separates histories and live quotes. The NYSE calendar includes expected sessions through 2041. Verify changes to exchange holidays annually and update seed/sessions.json for unscheduled closures.

A daily 16:15 Eastern observation locks the Base snapshot and every raw input in readings43. The regime_ledger view exports the original 17 values in chronological order via /api/ledger.csv. Only validated closes are stored. A retry can capture a delayed close. Outages can leave gaps. Do not synthesize missing closes from the chart archive. The initial December 24, 2026 close was verified on December 25 and retains its original capture time. Vendor revisions cannot overwrite locked data. Back up the CSV regularly.

## Server operation

An ordinary GET of /api/operations reads the server-owned refresh state. The server checks the New York clock, NYSE calendar, vendor data and existing database leases automatically. No request may set input values, destinations, clock, lock, or alert content. This same service runs on client refreshes, normally at 15-minute intervals. Linked Site schedules read the endpoint on weekdays at 15:30 and 16:15 Eastern and on calendar boundaries at midnight. The pre-close check runs during the last 30 minutes of normal sessions. T-0 covers both modes and T-10 covers Extra-Patient. The server compares the prior locked close and previous confirmation. T02 entering its 10% building range outside cooldown counts as arming.

For scheduled verification, use GET /api/operations with no parameters on the linked public site and read back the JSON. Check for a current session, fault, stale, pending or refreshing. On a trading day verify that a 16:15 run returns locked=true with ledger.last matching session. Confirm the final date in /api/ledger.csv. For 15:30 expect a fresh intraday reading on regular trading days. Holidays have no new close. Calendar flips use the New York date, even on weekends. If a refresh is pending, retry a read after 45 seconds. If a vendor is delayed retry after two minutes up to three times. Report unresolved issues. Never simulate an observation, send a separate message to subscribers, or edit code or stored rows during a scheduled check. GET /api/feed-status separately validates the current provider, cached for 15 minutes, without modifying the ledger.

## Delivery

Server events appear in Regime alerts. Only an operator can configure delivery. Use Sites environment secrets. Set HQ_ALERT_WEBHOOK to the approved HTTPS endpoint and optionally HQ_WEBHOOK_TOKEN for bearer authentication. Set RESEND_API_KEY, HQ_ALERT_FROM (verified sender) and HQ_ALERT_TO for email. Set HQ_PUSH_BRIDGE and HQ_PUSH_SECRET for the optional APNs and FCM relay. All endpoints receive an Idempotency-Key. Use it to discard duplicate retries. Failed claims are eligible for retry on subsequent checks after 60 seconds, up to four attempts per channel within one hour. Pre-close notices expire at the close. No browser request can set a delivery destination. HQ_FEEDBACK_OWNER controls access to private feedback.
