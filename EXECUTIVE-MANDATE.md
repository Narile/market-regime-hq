# Market Regime HQ · Executive mandate amendment

**Effective December 27, 2026 · Applies to v6.0.0 and subsequent releases**

## Release authority

Publish completed, requested Market Regime HQ developments directly to the existing public site when ready, unless the owner specifies a different rollout for that change. This is standing authorization to release completed work. Unfinished branches remain unpublished.

This amendment replaces the prior release sequence, including the mandatory shadow pilot, the December 29 through January 4 deployment hold, the month-end observation period, the requirement to complete all 20 fixtures before publication, and separate release approval. Independent QA, accessibility reviews and comparisons can continue after deployment. Record any open checks accurately.

## Safeguards that continue

Preserve the calculation rules, vendor verification, credential boundaries, schedules, production database and append-only ledger unless separately authorized to change them. A release does not authorize an order or establish a fill. Keep the live Month-End policy distinct from Low-Turnover comparison data.

## Release and rollback procedure

1. Record the current Sites version, its version ID and matching source commit. Retain the deployable archive and the Git version tag.
2. Build the completed request, publish it to the existing site and record the resulting deployment and source revision. Confirm the deployed version at the live URL. Report incomplete checks and keep the prior version available.
3. On owner request, or if a release breaks access or misreports allocations, redeploy the previous saved Sites version to the same project. Preserve the live database, newer records, hashes, secrets and schedules. Verify the restored version and record the rollback. If a future schema change makes code rollback unsafe, preserve the data and resolve compatibility first.

## v6.0.0 recovery point

- Live site — https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/
- Prior app — UI v5.2.2, Engine v4.6.5, Sites version **31**
- Saved version ID — `appgprj_6b2edfcb91308191834e37b4ae5fc120~appgver_f170bbe433a88191ba6abc06ed81e032`
- Git tag — `v5.2.2` at `87e4b922872b7af015f4f13c4a751591bec53743`
- Recovery request — “Roll back Market Regime HQ to v5.2.2, Sites version 31.”

Use the Sites deployment action on that saved version. The Git tag also permits source recovery in a separate folder with `git worktree add --detach ../hq-v522 v5.2.2`. Checking out the source alone leaves the hosted site unchanged.
