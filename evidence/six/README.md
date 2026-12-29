# Incremental evidence · six-1

This independent supplement to UI v6.9.1 starts from v6.9.0. Engine v4.6.5, the seven domain warnings, 25 underlying readings, attention and settlement rules retain their existing authority. Neither research reading has a vote, a notification or a confidence increment.

Quant users can expand **VIX minus realized volatility** in Volatility and **Equal-weight narrowing** in Breadth. The Full Signal Board and the corresponding individual observations use the same details. The optional read-only document at `/data/six-1/YYYY-MM-DD.json` never queries vendors. Each document must match the requested date.

## What the experiment can support

The two hypothetical substitutions increased effective dimension from 4.541508 to 5.563079 on 750 common dates. The median reached 5.448113. They fell short of six in both tests. Separate comparisons adding both flags to the original seven raised mean squared probability error by 4.06% over 21 sessions and 3.77% over 63 sessions. A historical drop in correlation cannot justify increasing confidence. The earlier standalone credit variant and the enlarged panel remain outside production decisions. See protocol.json for forward criteria.

## Vintage boundaries

* The supplied replay starts May 1, 2003 and ends Dec 24, 2026. Its single-source closes are revised historical evidence. The packed tape is a read-only reconstruction. The first observed dates after it in 2026 are still labeled REPLAY. Never backfill missed first prints.
* During the two existing verification slots, a separate task may run after verified 12-ETF publication. At most two Yahoo and two Tiingo requests per slot use adjusted and raw SPY and RSP with dated splits and distributions. The existing sealed VIX closes and dated intelligence remain separate from the research feeds. The initial claim bounds retries. An interrupted first slot can recover at the later verified slot. If both are missed, the read returns an explicit gap. There is no scheduled retry outside these slots.
* Yahoo quotes are already split-adjusted. Rebase both adjustments to the comparison end close, compare raw prices on one split basis and require distributions on the same ex-date. Allow only Yahoo's observed mill precision when reconciling rounded dividend amounts. Prices use the 10 bps gate. Thresholds must agree exactly on both reconstructed paths before using Tiingo as the primary print. An outage produces no default state.
* Application code under worker/six owns the journal. six_attempt bounds requests. six_capture freezes the first print. six_event carries parent-linked changes and delayed, raw closing-price outcomes. A later change can flag the original for review and cannot replace its stored forecasts. A missing exchange slot invalidates any target path crossing it. An unavailable forecast has no numeric score.
* The first eligible prospective date is Jan 4, 2027. The 2027–2048 single review design in protocol.json is a planning assumption derived from a resampling power exercise. It needs calendar extension before 2041 and a storage review as the journal grows. It never changes the allocation automatically.
* HQ_SIX_DISABLED=1 stops both captures and reads. Existing records remain in place. Alternatively redeploy the saved v6.9.0 version (Sites 63), preserving the additive 0025 tables. Do not reverse migrations or rerun a close.

## Reproduce

Run from the source root with the existing Node and browser dependencies.

```sh
node build.mjs
node tests/six691.mjs
node tests/six-isolation.mjs
node tests/six-ui.cjs
node scripts/verify-overview.mjs
```

The isolation test uses a memory database, synthetic verification and blocked external requests. The comparison fixture gauges.csv.gz was generated from the supplied Python reference. To reproduce training.json, use make-training.py with an unpacked copy of the engineering kit, its pinned environment and a separate temporary output directory. A new seed or revised convention requires a new specification and independent review.
