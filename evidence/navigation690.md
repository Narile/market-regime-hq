# Navigation inventory before implementation

Baseline v6.8.4 (60726abc), December 24 reference close. The frozen engine supplies the readings. Client retains its existing permissions. Research and the numerical board are Quant destinations.

| Before | Destination | Retained functions or reading link |
|---|---|---|
| Position and decision record | Today → Position record | In force, effective dates, pending, conditional projection, review and order dates, policy, execution caveats, rationale, historical methodology |
| Close & status | Today / More → Price verification | Session, refresh, verification, comparison, holds, source details, digital seals, correction notices and escalation links |
| Executive overview | Today → Market state & changes | Attention, drivers, leading development, unresolved risk, all changes and thresholds |
| Market intelligence | Signals → seven groups | Interpretation, change, thresholds, condition, overlap, related evidence and prior values |
| Full Signal Board | Signals → Full Signal Board | All 25 readings, reference, delta, condition, source and date, freshness, shared inputs and authority |
| Allocation drivers | Today → Trend / Credit or Signals | Driver details, charts, reference lines, time windows, methodology, research, validation, quick views |
| Context map and radar | Signals → Context | Mood, election cycle, volatility, rates, participation, growth and dollar, correlations, curve, slope, small companies |
| Market Backdrop | Signals → Backdrop | Four pillars, directional summary and overlaps |
| Attention | Signals → Attention | Breakdown, independent evidence, uncertainty and validation |
| Material developments | Signals → Developments | Priorities, all changes, ongoing risks, thresholds and evidence |
| Decision workbench | Today → Workbench | What changed, why unchanged, decision history, sandbox controls and resets |
| History picker | History → Change date | Session and month-end steps, date correction, presets, link copy, read-only stamp |
| Historical dashboard | History → Historical signals | Archived model switching, allocation and changes, historical details, charts, paired dates, context, forecasters, matrix and analogues |
| Decision Matrix | Research → Decision Matrix | Read-only diagnostics, agreement, conflicting evidence and shared inputs |
| Macro forecasters | Research → Macro forecasters | Real yields, physical inflation, dollar and gold, liquidity, attribution and evidence drawers |
| Regime studies | Research → Analogues & forecast validation | Similar closes, outcomes, attention study, validation evidence and limits |
| Model selector | Research → Low-Turnover comparison | Parallel comparison, selected policy, date and live return |
| Scenario Sandbox | Research → Scenario Sandbox | Locks, conditional inputs, undo, rebase, reset, forward table, unavailable cases and exit |
| Simulator | Research → Simulator & Checks | Scenarios, presets, editor, stale and missing quote tests, ten checks, feedback, undo, reset and return |
| Stress Test Lab | Research → Stress Test | Windows, presets, overlays, attribution, scale, charts, metrics, scheduled average, steady mix, protection, catch-up, disagreement study, switches and assumptions |
| Verification & files | More → Audit & Files | Ledger download, combined audit, JSON, legacy CSVs, methodology, month-end checklist, research and attention exports |
| Notifications & settings | More → Alerts / Settings | Saved preferences, delivery status, policy and verification settings |
| Reporting | More → Share | Committee briefing, copy summary, printable view, print and exit |
| View and theme | Header / More → Appearance | Client and Quant, four themes and existing URL preferences |
| Legacy routes | Main navigation + contextual links | Dashboard, history, historical evidence and model links, stress, files and fragments |
| Equity trend (#trend) | Signals → Trend → Equity trend | #signals/reading/trend · Pass at 0% or above |
| Context score (#audit) | Signals → Trend → Context score | #signals/reading/score · Descriptive tier |
| Election cycle (#calendar) | Signals → Trend → Election cycle | #signals/reading/cycle · Calendar context |
| Credit health (#credit) | Signals → Credit → Credit health | #signals/reading/credit · Pass above 0 bps |
| Sector participation (#breadth) | Signals → Breadth → Sector participation | #signals/reading/sectors · Narrow ≤2 · washout ≤1 |
| Small-cap breadth (#smallcap) | Signals → Breadth → Small-cap breadth | #signals/reading/small · Narrow below 0% |
| Cyclical leadership (#growth) | Signals → Breadth → Cyclical leadership | #signals/reading/cyclicals · Cyclicals lead above 0% |
| Volatility stress (#move) | Signals → Volatility → Volatility stress | #signals/reading/equityVol · VIX gap above +5 |
| Bond volatility (#move) | Signals → Rates → Bond volatility | #signals/reading/bondVol · Stress at +15 |
| Volatility curve (#curve) | Signals → Volatility → Volatility curve | #signals/reading/volatilityCurve · Inversion at 1.00 |
| Realized volatility (#intelEvidence) | Signals → Volatility → Realized volatility | #signals/reading/rv · 20 sessions |
| Volatility percentile (#intelEvidence) | Signals → Volatility → Volatility percentile | #signals/reading/percentile · Elevated ≥80 · high ≥90 |
| 10-year yield range (#gate) | Signals → Rates → 10-year yield range | #signals/reading/yieldRange · Pressure above 80% |
| Yield curve (#slope) | Signals → Rates → Yield curve | #signals/reading/slope · Inverted below 0 |
| Real yield change (#macro10) | Signals → Rates → Real yield change | #signals/reading/real · Watch >10 · alert >25 |
| Term premium change (#macro10) | Signals → Rates → Term premium change | #signals/reading/premium · Pressure ≥35 |
| Physical inflation · gold (#macro11) | Signals → Rates → Physical inflation · gold | #signals/reading/physical · Positive above 0% |
| Broad commodities (#macro11) | Signals → Rates → Broad commodities | #signals/reading/commodities · Positive above 0% |
| Dollar trend (#macro12) | Signals → Liquidity → Dollar trend | #signals/reading/dollar · Above 0% · rising |
| Gold trend (#macro12) | Signals → Liquidity → Gold trend | #signals/reading/gold · Joint stress if both >0% |
| Global liquidity (#macro13) | Signals → Liquidity → Global liquidity | #signals/reading/btc · Tighter below 0% |
| Stocks / bonds (#triangle) | Signals → Correlations → Stocks / bonds | #signals/reading/spy_ief · Joint flag if both ≥+0.15 |
| Stocks / gold (#triangle) | Signals → Correlations → Stocks / gold | #signals/reading/spy_gld · Joint flag if both ≥+0.15 |
| Bonds / gold (#triangle) | Signals → Correlations → Bonds / gold | #signals/reading/ief_gld · Related evidence |
| Bond return on weak days (#triangle) | Signals → Correlations → Bond return on weak days | #signals/reading/weak · Downside study |

## Verification guide for UI v6.9.0

The navigation layer consumes the same dated board as the former dashboard. A board link selects the reading key within the active date and model. An unavailable entry opens its gap explanation. The current position, pending change and projection are distinct. Today always returns to the live Month-End view.

| Evidence | Procedure | Expected behavior |
|---|---|---|
| Numerical parity | `node scripts/verify-overview.mjs` and `node tests/sweep682.cjs` | Both policy histories and all archived observations match. Missing values remain missing. |
| Prior build and replacement | Build a sibling checkout of tag v6.8.4, then run `node tests/navigation690.cjs /path/to/previous-checkout` | The same fixture yields identical model values, 25 rows, prior readings and changes. Screenshots and dimensions are saved under `.tmp/navigation/`. |
| Reach and return | `node tests/route-matrix690.cjs` | Check all directed main-tab pairs, two-tap destinations, role separation, enlarged text, touch sizes, bar clearance and incomplete data. |
| Evidence links | `node tests/directory690.cjs` | Open all 50 entries and 24 named fragments, compare a saved Low-Turnover link, then test historical Back, Client and return to the governing model. |
| Keyboard and accessibility tree | `node tests/landmarks690.cjs` | Each named destination accepts focus and Enter. Exactly one destination has current-page semantics. |
| Research, checks and printing | `npm run release:prepare`, `npm run test:layout` and `node tests/acceptance683.cjs` | Recheck the role-specific tools, verification failures, replay, charts, scenario locks, printer view, audit and research features. |

Run the isolated tests from the built checkout with the project dependencies, Playwright and Chromium available. The browser checks use local fixture responses with outbound traffic disabled. Browser measurements do not establish physical device ergonomics or speed of human comprehension.
