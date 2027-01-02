# HQ design guide

New Home (`?mode=quant&today=home`) is the reference. Every Quant page behind it uses the same parts. Guide has its own look in `app/guide.css` and `app/guide.js`: plain answers, no projections, no jargon, no question marks. Do not mix the two.

### Guide

Guide answers in this order: the weather, what followed it before, what it could mean, then this month's plan.

- The weather is HQ's regime and nothing else: how many of the two month-end checks pass. Neither is Rainy, one is Cloudy, both is Sunny. HQ's attention level may add "with storms building". Never add a second model.
- Past results come from `scripts/guide-history.mjs`, which reads the bundled archive when the app is built. A new period starts after 21 sessions without that regime. Always show how many periods there are, and the result from any starting day beside it.
- The takeaway says what conditions favor. It never tells the reader to buy or sell, and it never replaces the plan.
- Each layer is one tap: the answer, the reasons, the readings with a link into Quant.
- `npm run test:guide` recomputes every past result from the seeds.

## How to add a feature

1. Say in one sentence what the reader learns from it.
2. Find its home. A new reading joins `factors` in `app/home.js` and then appears in Factors, in the star sets and on All readings. A new study goes through `dailyContext.study`. Only a new question earns a new page.
3. Build it from `hqParts`. Give plain text. The parts escape it, size it and handle all four themes.
4. Link it from a New Home page, so `npm run test:design` finds and checks it.

```js
// A complete page. No CSS needed.
const ui = hqParts;
const page = ({ s }) => ui.page({ view: "funding", title: "Funding stress", intro: "How easily banks borrow from each other." },
  ui.big({ value: "Calm", text: "Below its usual range for the third week." }),
  ui.section("Readings",
    ui.row({ name: "Overnight spread", value: "4 bps", basis: "Against its 1-year average", note: "was 5 bps", to: "signals/reading/funding" }),
    ui.fold({ key: "detail", name: "How it is measured", value: "3 sources" }, ui.list(["First source", "Second source", "Third source"]))),
  ui.soft("No say in the target."));
```

Put pages in `app/pages.js` and route them beside the others in `renderPage`, in `app/navigation.js`.

## The parts

| Part | Use it for |
| --- | --- |
| `page` | The whole screen: one title and at most one sentence |
| `big` | The one answer the screen exists to give |
| `section`, `linked` | A heading and its rows. `linked` adds one way onward |
| `row` | Name and value, then what it measures and what to compare. The default for any reading |
| `gauge` | A row with a bar showing how near a reading is to its line |
| `fold` | The same row, opening in place. Give it a `key` that never changes |
| `facts` | Label and value pairs |
| `points` | Short questions answered in a sentence |
| `list` | Plain lines of supporting detail |
| `tip` | Something needs attention. Rare. Only the decline watch may pulse |
| `soft` | One quiet sentence |
| `choices` | Filters and views |
| `columns` | Sections side by side on a wide screen |
| `main` | The single main action. One per screen |
| `link`, `more` | A text link, and the links at the end of a page |
| `number`, `day`, `words` | Numbers with a true minus, short dates, and codes turned into words |
| `tidy` | Gives an older panel the same dates and minus signs |
| `keepOpen` | Used by the router. Keeps opened rows open when data refreshes |

A detail panel is `dialog(title, '<div class="hm-sheet">' + ... + "</div>")` with the same parts inside.

## The rules

**Reveal in steps.** The answer first, the reasons next, the evidence behind a tap. If a screen needs a paragraph to explain itself, it shows too much.

**The target comes first.** Trend and credit set it. Everything else says it has no say in the target. Never let context look like an instruction.

**Rows, not cards.** A line under each row. No boxes, badges, pills around statuses, icons as decoration or shadows. A status is a colored word.

**Show the last close, with its date.** For most of a trading day the context readings for today do not exist yet. Use `homeView.last(reading)` and say "Dec 24 close". "No data" is only for a reading with no recent close. Never list missing inputs in a warning. A dated value never becomes a pass or a fail for today.

**Check four moments.** After a verified close, at 1 PM on a trading day, the morning after a price check that did not finish, and when the prices fail to load. `npm run test:design` opens every page in the first three. `tests/intraday-fixture.cjs` and `tests/partial-fixture.cjs` supply the second and third.

**Say the state of a close once.** The header owns it. Its label is one of Verified, Core verified, Provisional, Pending, On hold or Halted, and it opens to say what is on screen, what went wrong and what happens next, in that order (`closeReason711`). A page may repeat "Provisional" only beside trend and credit. Never add a banner.

**Show each reading once per page.** A reading held out of today's check keeps its row, with its date and "For reference" or "Sources differ". Don't list it again in a second section.

**Home, in order.** The target. What changed since the last visit. The two tests, each with a month of direction beside it, where the open test carries its chart. The second opinion and market attention. Your risk factors. The plan. Explore comes last. A new feature gets one row in Explore, saying what the reader will find there, not a number without a name.

**The signal board is the one panel of boxes.** The owner asked for it, so that 23 signals cost one glance instead of 23 rows. `app/signal-board.js` draws it and `#signals/matrix` holds it. Home shows the same panel, small, in place of the Signal Radar list.

- Size is evidence: the low end of the 95% range for the hit rate, less the usual rate. A pattern whose study gave no number of cases takes the smallest size. Never size by today's reading, so a signal keeps its place.
- Light is today. Lit means on. It never flashes: the owner asked for that. An outline means it turned off while its study window is still running, or it ranks below the pattern showing. Dark means off. Stripes mean no reading. Never show a missing reading as off, and never say "All off" while one is missing.
- Hue is the group: red for falls, green for rebounds, yellow for swings, blue for bonds. The name and the state are always written too.
- The header says "Core verified" until every live signal has a reading, and opens to say how many are waiting. A signal HQ does not calculate yet does not hold it back.
- Background readings such as the bond hedge are rows under the board. They never get a square.
- It reads the two radars and adds no rule. A new signal needs a seed entry and a line in `words`. A new stress pattern needs a line in `patterns`. The layout makes room by itself.
- Plain words describe one exact rule. If the formula changes, they disappear until someone rewrites them, and the exact rule stays.

**Live prices take one line on Home.** The line gives the estimate and its time, and opens for the rest. Nothing sits between the target and the two tests except that line. Signed out, it is a row in Explore.

**Leave out what is missing.** A page of "Unavailable" says nothing. Give the reason once at the top, then show only the readings that exist. `earlyWarningView` is the example.

**Links stay inside the app.** Use `ui.row({ to })` with a route such as `signals/capital`. A full address reloads everything and loses the way back. History, Stress Test and Files are the only separate documents.

**Old panels don't belong on new pages.** Give a study one row, and let the row open the panel's own evidence. `evidencePages.macro` is the example.

**History, Stress Test and Files are separate documents.** `app/records.css` gives them the same type, pills and rows. Style a new control there, not in `stress.css` or `replay.css`.

**Color means one thing.** `tone: "good"` passes, `"bad"` fails, `"watch"` needs a look. None of them means buy or sell. Leave tone out when a reading is only observed.

**Words a person would say.** Sentence case everywhere. "Small caps", not "IWM/SPY 63d". "Dec 24", not "2026-12-24". "Under stress", not `NARROW_STRESS`. A true minus sign. Tickers and methods belong in the evidence.

**Say what is missing.** "No data" and the reason. Never a zero, a dash or an old value without its date.

**Readable for everyone.** Text contrast of 4.5 to 1 or better, tap targets of 44 px, no sideways scrolling from 320 px up, and all four themes. Use tokens such as `var(--text-primary)`, never fixed colors.

## Motion

Motion has three jobs: show what changed, show where a screen came from, and answer a tap. If a movement does none of these, leave it out.

| What happens | What moves |
| --- | --- |
| First look at a new close | Trend and credit count from the last reading this browser showed to the new one. Once per close |
| The chart first appears | The line draws once, then its fill and the path ahead |
| A new range or test | The line glides to its new shape |
| A deeper page, and back | It arrives from the right, and leaves to the right |
| A row opens | It grows in place |
| A star, a set, a plan choice | A short answer under the finger |

- Use `hqMotion` in `app/motion.js`. Don't write a second animation helper.
- Nothing runs longer than one second, loops, or blocks a tap. Only the decline watch may pulse.
- A number that is still counting never sits beside "Passing" or "Not passing". The text at rest is always the exact reading.
- New data can redraw the page at any time. Look elements up on each frame and resume, as `roll` does.
- No confetti, streaks, badges or sounds. A decision is not a prize.
- Under "reduce motion" everything appears finished. The browser tests run that way.

**What changed since last time.** Home keeps one line under the target: the last close this browser showed, and what moved. It needs two verified closes. It never appears on hold, in a replay or on a first visit.

## The checks

`npm run design:check` compares the code with `evidence/design-parts.json`. It fails on new class names and on more uppercase, shadows, fixed colors or inline styles than are already on record. The record only shrinks. A new part needs the owner's approval, an entry in the table above, and then `node scripts/design-check.mjs --accept`.

`npm run test:design` follows every link from New Home and opens each page in four themes. It checks sideways scrolling, titles, uppercase, contrast, tap targets, machine dates, codes, minus signs, and labels that run together.
