# Market Regime HQ · UI v6.8.0 review

**Release candidate for the December 28, 2026 design mandate, revision 2.1.** The public site remains on Sites version 56. This branch is for review. The mandate did not assign a version, so this candidate uses the next minor version after v6.7.1.

## See the difference

Both images show the November 30, 2026 historical close in the Month-End model. The first 50% figure applies at this close. The 0% target takes effect at the December 1 close. The conditional projection also reads 0%, and the next decision is December 31. These are historical model states.

### Phone · Client

![The previous and revised Client layouts at 390 by 844](comparison-390.png)

### Desktop · Quant

![The previous and revised Quant layouts at 1280 by 800](comparison-1280.png)

The captures use the same historical records, mode, theme and viewport on both sides. The left side is the saved production package for version 56. The right side is the review build. These images show the initial viewport. Scrollable captures appear in the [offline reader exercise](Reader-study.html). Download the raw HTML once and open it locally in a browser. It contains all images, has no external scripts, and makes no requests.

## What changed and what to evaluate

| Problem | Candidate change | Evidence to gather |
| --- | --- | --- |
| The effective target and estimates were far apart. | Current Position separates the model in force, confirmed pending target and conditional projection. The next decision has its own line. | Check all three readings around November 30 and December 1. |
| The regime and the attention level can differ. | Market State pairs the signal summary with the existing attention level, duration or transition progress. | Check whether readers can describe mixed signals during a Critical reading. |
| Repeated warnings competed with changes. | Material Developments ranks up to three items and labels new, persistent and cleared risks. Decision Thresholds shows the existing cutoffs. | Time recognition of a trend recovery, a target change and a persistent risk. |
| Overlapping observations can look like extra votes. | Seven groups explain what the evidence means, why groups agree or disagree, and what would invalidate each interpretation. | Ask readers to distinguish governing tests, shared inputs and unverified independence. |
| Detailed data and research previously occupied the first screen. | Stable navigation leads to details, the original position record and the research workbench. The Time Machine date controls open on demand. | Check the time to reach evidence and return home, including on phones. |

## Operational decisions

- Equity trend and credit retain 50% each. All observational displays retain 0%. Existing engine and verification logic decide freshness and authority. P0 exposes a governing hold. Pending cross-checks display provisional status. Missing research data remains local to its group. An incomplete attention input can still carry an uncertainty warning.
- P1 status is anchored to the position. P2 uses changes across validated thresholds. No count of overlapping groups raises the existing attention level or declares an independent confirmation. Developing disagreements and near-threshold readings expand as attention rises. Ordinary readings stay compact. All attention levels retain the same four anchors.
- A dated, read-only request for the prior intelligence snapshot supports historical comparisons. Without an adjacent observation the view withholds that comparison. A weekly liquidity comparison is explicitly labeled. Replays use archived closes. No new provider, endpoint, schema, feed rule, job, trading action, stored field or server-side calculation was introduced.
- The seven domains are economic categories. Conditional dependence across regimes, nonlinear dependence, common prices, stress convergence and incremental out-of-sample value are not certified together. Independent confirmation is therefore unverified. Neither a separate category nor low raw correlation establishes it.
- The Month-End model remains governing. Low-Turnover is a comparison. Historical views remain read-only. The first available decision and any unsupported prehistory retain their existing availability limits.
- Earlier release guidance allowed reader testing after publication. Revision 2.1 specifies pre-release testing and leadership reconciliation. **Production remains pending** until both reader groups satisfy the mandate or leadership explicitly amends the timing. No human pass is inferred from a software check. The existing deployment freeze still applies from December 29, 2026 at 12:00 AM ET through January 4, 2027 at 4:15 PM ET inclusive. Recheck the calendar and release gate before publishing.

## Reader study and findings

**No first-time or repeat-reader results have been provided.** All human measures remain unscored. The included HTML is a diagnostic exercise using scrollable captures. It supplements moderated testing in the actual Time Machine. Scripted runs validate only the exercise itself.

Use previously unfamiliar readers for the first visit. Alternate sequences A and B across readers to counterbalance order. Have repeat readers return on separate days, keeping the same device and alternating the sequence. Record anonymous group counts and session results only. During the exercise the participant states an answer before revealing the choices. A facilitator should also test unprompted interpretation on cold first views, tool access, and fatigue during repeated use. Do not share the answer key above before the exercise.

| Measure | Acceptance criterion | First visit | Repeat visits |
| --- | --- | --- | --- |
| Correct exposure in force | 100% | Pending | Pending |
| All three states and activation | 100% | Pending | Pending |
| Primary concern identified correctly | Within 10 seconds | Pending | Pending |
| Most consequential change identified correctly | Within 15 seconds | Pending | Pending |
| Authority and independence classification | At least 95% correct | Pending | Pending |
| Routine reading time | At least 30% faster | Pending | Pending |
| Fatigue | Low on repeated exposure | Baseline pending | Pending |

Check November 30 and December 1, 2026 in sequence, then March 23, 2020 and December 24, 2026. Compare routine sessions on December 2, 2025 and August 26, 2026. Time both correct and incorrect responses. Report mistakes alongside timing. Compare matched correct routine readings using 100 × (1 − candidate time / baseline time). Review individual fatigue ratings and comments across sessions. The mandate sets no numerical fatigue threshold.

## Recovery

The saved baseline is Sites **56**, Git tag `v6.7.1-research`, commit `6154c9ded760772ef2b1ee4dad8d9b383b8e4d7f`. For local recovery use `git worktree add --detach ../hq-671-original v6.7.1-research`. For a future production rollback, select saved version 56 on the same Sites project under the release controls. Retain the existing database, credentials, ledger seals and schedules.

See the [engineering review](engineering.md) for the verification record.
