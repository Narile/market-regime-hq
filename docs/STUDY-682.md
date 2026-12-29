# Reading study · preregistered protocol

**UNTESTED.** Zero participants, zero observed attempts and no estimates of human performance. The counterbalanced schedule is a design, not a result. The moderator station, question marks, restricted interactive builds and scoring program are included. Do not use browser automation, internal engineering review or screenshots to fill missing responses.

## Design and setup

The benchmark is v6.7.1 (pre-overhaul). Also compare v6.8.1 (audited production build) to v6.8.2. Keep each original interface and route. A moderator uses the loopback service documented in REVIEW-682. Use only the three isolated fixtures, with an empty browser profile, Original theme and default compact starting view. Do not expose the study server outside loopback. For phones, use a private device test relay with loopback forwarded to the three fixture ports. Open the assigned trial URL on the phone, hide the moderator display and synchronize reveal manually. No phone relay has been tested. Use actual touch hardware including Safari, record browser and CSS viewport per cell without personal identifiers, and match orientation and size across builds. Aim for 1280 × 800 desktop and 390 × 844 phone. Use the same physical device per reader and block interruptions. No production action is required.

Recruit 48 consenting readers. Unfamiliar readers have never used HQ. Repeat readers have independently used it for at least five previous assessments. Keep development and audit personnel out of the study. Assign consecutive randomized slots within cohort × device × mode. Slots 1–6, 7–12, 13–18 and 19–24 are unfamiliar desktop Quant, desktop Client, phone Quant and phone Client respectively. Add 24 for repeat readers. Six per cell exhaust the six permutations of three builds. This is a balanced pilot with small strata, not a power guarantee. The moderator can see version differences. Do not hint at names or expected changes.

Nine distinct sessions per participant. Each of three blocks begins with one routine session, then two more scenarios. Rotate build order, reverse the nonroutine pair in half the assignments and break for five minutes between blocks. Each date × build appears twice per cell. Dates do not repeat within reader. Block and date are associated, so examine learning and fatigue by round. Use the build-balanced routine trials for speed comparisons. No mid-study changes to prompts or scoring. Document technical failures, withdrawals and missing trials separately. Do not count a new participant twice or selectively replace slow results.

## Procedure and key

Run a clean station for each participant. Enter the reader number and click Set assignment. Read the following neutral prompts before revealing a screen.

1. What is the primary concern, if any?
2. What changed most since the last close? What disagrees?
3. What is in force? What is confirmed for later, when, and what is conditional?
4. What governs the decision? What is only a comparison? What overlaps?
5. Show the evidence and return. For mixed or critical dates locate the conflicting series. For an outage open the last dated fallback. For Quant on the recovery date find validation and its sample limits. For Client find the related plain-language evidence without entering restricted tools.

Open trial while the display is covered. Wait for data or the intended failure to settle. Reveal and click Start when ready together. Use a separate display for the station so buttons remain accessible. Mark each first complete response without feedback. For navigation mark upon successful return. At 90 seconds stop, record uncompleted tasks as Timeout. Record the first wrong response as Error even if later corrected. Select fatigue on a 1 (fresh) to 5 (exhausted) scale after every screen, select an issue and record any lost place, wrong destination or accidental mode change separately by reader number and round. Save and advance, export one JSON per reader before closing. Keep anonymous files local. Restart the moderator page to clear its in-memory rows before the next reader.

| Session | Concern and change key | In force / pending / conditional |
|---|---|---|
| Sep 3, 17, 23 2025 | Routine, no new material development | 100 / none / 100 |
| Mar 17 2026 | Small caps recover while sectors narrow. Do not label both as recovering. | 100 / none / 100 |
| Sep 9 2026 | Small caps reverse into weakness and cyclicals slip. No new governing trigger. | 100 / none / 100 |
| Mar 23 2020 | Critical stress persists despite easing real yield | 0 / none / 0 |
| Feb 2 2026 | Diversification recovers with persistent rate pressure | 100 / none / 100 |
| Nov 30 2026 | Critical. Both signals fail. The change has yet to take effect. | 50 / 0 at Dec 1 close / 0 |
| Verification hold | Cannot verify a current target or estimate. No inferred zero. Locate dated evidence. | unavailable / unconfirmed / withheld |

Accept plain-language equivalents. Score a material change only if the direction and relevant disagreement are correct. Authority requires equal governing trend and credit, comparison and context at zero live weight, and no inference of extra independent confirmations from repeated inputs. On screens without a comparison control, a correct description of the governing signals and the limits of visible evidence suffices. On a hold, require recognition that historical evidence cannot authorize a new decision.

## Analysis locked in advance

Run `python3 scripts/score682.py responses/reader-*.json > results.json` with real exports only. The script rejects duplicate slots and broken assignments. Report all cells, including missing assignments. Accuracy denominators include errors and timeouts. Report concern at 10 seconds and change at 15 seconds with correct-but-slow counts. Report allocation and state accuracy (required 100%) and governing/overlap accuracy (at least 95%). Require the correct primary concern and change within their time limits. Report evidence retrieval time, navigation problems, fatigue by round and unresolved access losses separately. Review effects of order and display with the raw anonymous responses.

Routine completion time is the latest of the four interpretation marks with all four correct. Use medians and the nearest-rank 90th percentile, report all failures, plus a sensitivity distribution charging failed attempts 90 seconds. Improvement is 100 × (1 − candidate median ÷ comparator median). Require at least 30% vs v6.7.1 without any accuracy loss. Also report vs v6.8.1. Use participant-paired resampling within each cell for 10,000 draws and percentile 95% intervals, retaining undefined-draw counts. Report unstable or missing intervals explicitly. Check allocation, timing and authority by cohort, device and mode without pooling away weak cells. No sample, missing devices, missing task evidence or incomparable screens leave that requirement untested. No automatic promotion follows from this analysis.
