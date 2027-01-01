# Market stress radar · UI v7.2.0

## Change note

Add two observational radar readings and Treasury context to distinguish confirmed shocks from washouts. No change to mandates or allocations. No personal inputs transmitted. Engine v4.6.5 unchanged. Restore Sites 112 code only if needed.

## Where to look

Open Market stress radar from Guide, Quant Home → Explore, or the Attention feed. The route is `#signals/regime`. The two readings and the separate Treasury row use the existing disclosure controls. Open each for its checklist, then open Dates and method for provenance.

## Boundaries

The only new endpoint is `GET /api/research/regime-radar`. It accepts no arguments. The Worker reads the latest sealed base record, validates its hash, checks for unresolved disputes and compares its date with the scheduled completed NYSE session. The browser requires agreement with its verified close. A hold, offline copy, replay, comparison or simulation cannot start an episode.

The response carries status, day, weight, changes_the_share, transition eligibility, two Core booleans, component states and checks, selected derived measures, source dates and provider labels. Partial responses omit unavailable evidence. No raw histories, credentials, position sizes, feedback or identity data enter the response. Existing endpoints and tables are unchanged. The radar has no path to sizing, confidence, orders, settlement, the ledger or the alert service.

## As-of conventions

- Read the sealed base trend from raw SPY and its 200-session average. Credit passes only above zero on the existing adjusted HYG minus 0.42 times LQD spread. Neither calculation is changed.
- Use whole adjusted fund series. Reuse the daily store where complete. For shorter or absent ranges request a complete history for that instrument from Yahoo. Use raw prices only for the SPY trend break and unadjusted index levels for the VIX, MOVE and dollar index. No additional Tiingo requests.
- Obtain BAA10Y from FRED and use the existing DFII10 cache with FRED fallback. Truncate at the observed day. Carry only published FRED observations forward. A print older than five calendar days relative to the required close or a market series more than two sessions behind halts transitions. Market series must cover the actual close. Gaps are never assigned zero.
- The MOVE percentile uses the previous 756 actual observations, excluding today. Skip missing prints on known Treasury holidays only. A missing normal session invalidates that history. The threshold uses linear interpolation.
- The Worker caches derived context by required date and ledger hash for up to one hour, or five minutes when incomplete. Only a request for the radar or its feed loads the context. It never initiates a settlement or a scheduled refresh.

## Rules in priority order

1. The short-term radar mutes unless both Core tests pass. Air pocket requires the Baa spread above its 252-session mean, VIX above 20, and either discretionary trailing staples or small caps trailing SPY over 63 sessions. Chop watch requires VIX above 20 and equal weight lagging SPY. Otherwise calm.
2. Macro shock requires a rise of at least 50 bps in the real yield over 126 sessions **and** a dollar gain of at least 5%, elevated MOVE or failing Core credit. The owner confirmed this stricter rule. A yield shock alone blocks the washout reading. The next priority is a fresh drop below −5% in the 63-session XLI/XLU return 5–30 sessions before a fresh SPY break below its average. Count the break as the first of 21 sessions. A washout requires at most one of nine sectors above its 50-session average, IWM/SPY down more than 8% over 63 sessions and neither the real-yield nor MOVE shock. Otherwise neutral.
3. The Treasury row requires a dollar rise of at least 6% and gold above its 200-session average, or 63-session daily TLT/GLD return correlation above 0.25 with a real-yield shock.

Independent confirmation is required for the macro label even during a washout. No additional red-regime stacks, standalone correlation signals or Bitcoin badges. The historical estimates are attributed to the supplied study. Neither the study statistics nor forecast lift were independently established here. Descriptive wording avoids trading instructions.

## Episode limits and testing

Track confirmed transitions locally per browser, shared between Guide and Quant. A first visit or gap starts an observed run with no retrospective notification. Adjacent closes establish exact observed onset. Repeated opens cannot increment the count, and the feed allows one event per state per 21 trading sessions. No external pushes. Clearing site storage resets the device history.

Run `npm run build`, `node tests/regime720.test.mjs` and `node tests/regime720.cjs` with the project's Chromium binary. The first test checks the assembled script and rule boundaries. The second uses the actual page with synthetic observations in both modes. Follow the full release review as well.
