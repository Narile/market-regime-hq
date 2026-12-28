# Market Regime HQ · Executive mandate amendment

**Effective December 27, 2026 · Applies to v6.0.0 and subsequent releases**

## Release authority

Publish completed, requested Market Regime HQ developments directly to the existing public site when ready, unless the owner specifies a different rollout for that change. Deploy each completed handoff immediately after engineering checks, without requesting a file review, reader test or separate owner sign-off. Verify the public site after publishing and retain the prior version for rollback. Record minor issues for the next update. Unfinished branches remain unpublished.

The shadow pilot remains retired. The v6.3 monthly freeze below applies to production releases. The [December 27 innovation charter](docs/INNOVATION-CHARTER.md) sets the quality standard for subsequent UI work. The earlier allowance to defer release checks until after publication is superseded for new UI candidates. Existing production versions retain their original release records.

## Engineering scope and pre-release checks

Product, design and engineering can improve readability, accessible interaction, performance, historical research and briefing quality within the boundaries below. Keep each change small enough to evaluate independently. State the user problem, show how the change helps and document the rollback point. A research idea alone does not change policy or authorize deployment to a different destination.

- Keep Engine v4.6.5 fixed pending a future policy decision informed by live 2027 out-of-sample evidence. Equity Trend and Credit each carry 50%. Context carries 0%. Month-End Base alone governs. Low-Turnover remains a research comparison. Calendar passage alone cannot lift the freeze.
- Keep the product research-only. Exclude personally identifiable information, client and account records, broker connections, trade imports, confirmations and execution. Use public market history or synthetic fixtures for QA.
- Preserve a calm Client View and printable briefing. Keep scenario controls, hypothetical results and backtests in Quant research. Label historical and hypothetical contexts prominently and keep a clear path back to the verified live target. Avoid flashing prices, news clutter and prompts to act between reviews.
- Before publishing a UI change, run [the release checks](docs/RELEASE-REVIEW.md) on the exact candidate. Verify both modes across all historical month-ends, current fixtures, error-free browser operation and both required sizes in all four themes. Keep the 15-second readability goal. A reader exercise is optional and may happen after release.
- Block production deployments from midnight ET on the second NYSE session before month-end through 4:15 PM ET on the first session after month-end. The first window runs December 29, 2026 through January 4, 2027. Continue feed, settlement, verification and ledger jobs. Queue releases for the next open window and recheck the calendar before publishing. Defer persistence across releases and network interruptions until a separate server review after this window.

## Safeguards that continue

Preserve the calculation rules, vendor verification, credential boundaries, schedules, production database and append-only ledger unless separately authorized to change them. A release does not authorize an order or establish a fill. Keep the live Month-End policy distinct from Low-Turnover comparison data.

## Release and rollback procedure

1. Record the current Sites version, its version ID and matching source commit. Retain the deployable archive and the Git version tag.
2. Run the release checks, then publish the verified candidate to the existing site and record the deployment and source revision. Confirm the deployed version at the live URL. Report incomplete checks and keep the prior version available.
3. On owner request, or if a release breaks access or misreports allocations, redeploy the previous saved Sites version to the same project. Preserve the live database, newer records, hashes, secrets and schedules. Verify the restored version and record the rollback. If a future schema change makes code rollback unsafe, preserve the data and resolve compatibility first.

## Recovery point at charter adoption

UI v6.2.0, Engine v4.6.5, Sites version 37, commit `089618e5d7df5d8d9607472bab2d97741531af58`. Saved version `appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_b4aeb68ed224819198cb166fd19b6188`. This is the baseline for subsequent work. Always capture the then-current production version before promotion.

## v6.0.0 recovery point

- Live site — https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/
- Prior app — UI v5.2.2, Engine v4.6.5, Sites version **31**
- Saved version ID — `appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_f170bbe433a88191ba6abc06ed81e032`
- Git tag — `v5.2.2` at `87e4b922872b7af015f4f13c4a751591bec53743`
- Recovery request — “Roll back Market Regime HQ to v5.2.2, Sites version 31.”

Use the Sites deployment action on that saved version. The Git tag also permits source recovery in a separate folder with `git worktree add --detach ../hq-v522 v5.2.2`. Checking out the source alone leaves the hosted site unchanged.
