# Market Regime HQ · UI v6.0.0 · Shadow candidate

**Status on December 27, 2026** — Branch build only. Live UI v5.2.2 remains authoritative. The candidate has no hosted destination or production credentials. Keep deployment on hold for fixture 18.

## Governance review · HQ-04

Read-only inspection of the production policy table and paired December 24 records found the following.

| Audit row | Core row | Mode | Role | Equity in force | Projected equity |
| --- | --- | --- | --- | ---: | ---: |
| 6 | 1 | Month-End | Governing | 0% | 50% |
| 7 | 2 | Low-Turnover | Comparison | 50% | 50% |

The production policy row contained `base_me`. Its owner-only API allows a change in v5.2.2. The isolated candidate pins `base_me`, rejects policy changes and reports `latestGoverning` and `latestShadow` separately. The `latest` field remains the physical head of the hash chain. Interpreting row 7 as live authority would overstate exposure by 50 percentage points. The mandate’s 50% examples are synthetic test states. No historical correction was authorized or applied.

All eight production CSV entries verified. The head matched the read-only database inspection.

```text
1515645d4e86a9d8a3746adaeba636b9660a582644da32a362543f56a8bf49b0
```

## Review the isolated build

Use Node 24 from the source folder. Running locally uses a separate SQLite database. The generated ledger has its own seals. Leave live provider secrets and dispatch channels unset for fixture runs.

```sh
npm install --ignore-scripts
npm test
npm run test:mandate
npm run test:ui
node tests/themes.cjs
npm run dev
```

Open [Advisor](http://localhost:8787/?mode=quant), [Client](http://localhost:8787/?mode=client), [Time Machine](http://localhost:8787/history?date=2026-12-24&mode=quant), or [Stress Test](http://localhost:8787/stress-test?mode=quant) from an Advisor session. The sandbox unlocks only on a verified close. The automated suite supplies matching synthetic prints and exercises the control without a live token. The production key remains outside the archive.

The model file matches v5.2.2 byte for byte. Its SHA-256 digest is `cf26e6942359b2a53e52ef914aaa36a7d409efaf1273ea94261abebc539e5a00`. The engine remains v4.6.5. The release metadata for the signed evidence stays v5.0.0.

## Behavior and assumptions

- One captured view drives the five opening clauses, evidence sheet and plain-text copy. An already-open export retains its vintage through a refresh. Reconstructed history never borrows timestamps from today. The opening comparison uses the dated archive where daily ledger coverage is missing and leaves the prior projection blank.
- The independent check uses signed trend and credit gaps on the same session. It expands the three existing core requests to retrieve sufficient observations. A change of side across zero by more than five basis points suspends promotion. Existing stricter near-tie checks still apply. A decision awaits dated secondary evidence. No averages of disputed vendor values enter the engine.
- The operator correction path retains the earlier sealed pair. The diff compares successive Core revisions. A second verification of the same unchanged inputs does not count as a new model decision.
- The sandbox replaces the last SPY observation in its 200-session window and adjusts that observation’s contribution to the 126-session count. All other bars stay fixed. The credit slider shifts the signed spread. Rebase transfers edits only on explicit request. Switching to Client ends the scenario.
- A model target describes the model. The app has no evidence of broker fills.

## Acceptance evidence

The executive PDF describes scenarios. The automated tests construct their inputs locally. No supplied ledger entry doubles as an invented test allocation.

| Cases | Automated coverage |
| --- | --- |
| 01–04 | First failed load, quiet target, 59 → 64 calendar rollover, transient reversal |
| 05–07 | Pending and effective dates, unknown broker fill, negative 0.04 bp |
| 08–10 | Signed disagreement, healthy-feed selloff, missing sector context |
| 11–13 | Delayed observation age, sealed v1 → v2 correction, holiday and early close |
| 14–17 | Scenario rebase, pinned historical session, delayed and duplicate notices, offline recovery |
| **18** | **Partial**. Keyboard, focus restoration and CSS checks ran. The managed browser relay timed out. Actual device geometry, zoom and VoiceOver remain open. |
| 19–20 | Copy pinned to the original observation, required fields, engine-version rejection |

The backend suite covers 81 tests, including 4,897 sessions and 233 paired decisions. All six original preset scores, tiers and projections matched. The dashboard checks returned 10/10 in test databases. DOM interaction tests cover 390, 768, 1200 and 1440 px configurations. Color calculations on 16 new text/background combinations per theme yielded minimum ratios of 7.65 (Original), 4.64 (Daylight Brief), 6.06 (Kyoto Jade) and 6.27 (Ultraviolet Noir). These tests do not certify rendered WCAG compliance.

## Remaining release gates

1. On a 390 px phone and at 200% browser zoom, check for horizontal overflow and clipped signs, dates and units in all four themes. Verify a 44 × 44 CSS pixel minimum on each interactive target, visible focus, reduced motion, keyboard navigation and VoiceOver. Open the five evidence buttons and check Escape returns focus to the originating clause. Repeat on a 1440 px desktop. Record the device, browser and observed outcome.
2. After all 20 cases pass, provision a separate private shadow site with an independent database. The checked-in manifest is deliberately local. Keep the live site ID, existing job IDs, ledger and alert recipients out of the pilot. Respect the production deployment freeze.
3. Compare both versions against the same readings on December 31, 2026 and January 4, 2027. Capture observation, policy, signed gaps, target in force, projection, pending target, effective time, warnings and chain status. Check the 3:45–3:55 PM ET window and 4 PM ET model transition. Stop on any numerical difference or misleading execution claim.
4. Require independent QA and CIO approval of HQ-04 for production. Track the mandate’s review success goal of 95%, zero critical misinterpretations, state location under five seconds and driver explanation under 30 seconds.

To exit the candidate, stop its local process. The existing production build needs no rollback. For a clean source comparison in a separate directory use `git worktree add --detach ../hq-v522 v5.2.2` from a repository containing the tag.
