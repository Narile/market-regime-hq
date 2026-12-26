// Daily verification is independent of the decision lock and sealed records.
const coreETFs = ["SPY", "HYG", "LQD"];
const etfs = [...coreETFs, ...sectorSymbols];
const eodClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});
function checkSlot(day, now) {
  if (et(now).day !== day || !indexByDay.has(day)) return 0;
  const clock = eodClock.format(new Date(now * 1000));
  return clock >= "20:00" ? 2 : clock >= "17:30" ? 1 : 0;
}
const validPrice = (v) => Number.isFinite(v) && v > 0;
async function tiingoHistory(token, symbol, start) {
  ensure(etfs.includes(symbol) && indexByDay.has(start));
  const res = await fetch(
    "https://api.tiingo.com/tiingo/daily/" +
      symbol +
      "/prices?startDate=" +
      start,
    {
      headers: { Authorization: "Token " + token, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(7200),
    },
  );
  if (res.status !== 200) return { status: res.status };
  const rows = new Map();
  const data = await res.json();
  ensure(Array.isArray(data));
  for (const q of data) {
    const day = q.date.slice(0, 10);
    ensure(!rows.has(day));
    rows.source = "Tiingo EOD";
    rows.set(day, {
      close: q.close,
      bar_at: q.date,
      adj: q.adjClose,
      div: q.divCash,
    });
  }
  return { status: 200, rows };
}
// A distribution changes the adjustment factor of the PREVIOUS session.
// Checking only today's raw vs adjusted price misses an unprocessed ex-date.
function reflectsDividend(yahoo, day, cash) {
  const cur = yahoo?.get(day),
    prev = yahoo?.get(dates[indexByDay.get(day) - 1]);
  if (![cur?.close, cur?.adj, prev?.close, prev?.adj].every(validPrice))
    return false;
  const ratio = cur.adj / cur.close / (prev.adj / prev.close);
  const implied = prev.close * (1 - 1 / ratio),
    reinvested = cur.close * (ratio - 1);
  return (
    ratio > 1 &&
    Math.min(Math.abs(implied - cash), Math.abs(reinvested - cash)) <= 0.0006
  );
}
function compareETF(symbol, day, yahoo, secondary, prior) {
  const core = coreETFs.includes(symbol),
    limit = core ? 10 : 25;
  const adj = yahoo?.get(day)?.adj,
    t = secondary?.rows?.get(day);
  const complete =
    validPrice(adj) &&
    validPrice(t?.adj) &&
    (!core || (Number.isFinite(t.div) && t.div >= 0));
  // Decimal arithmetic preserves exact equality at 10 and 25 basis points.
  const bps = complete ? Math.abs(percentChange(adj, t.adj)) * 100 : null;
  const divergent = complete ? bps > limit : !!prior?.divergent;
  const pending = new Set(prior?.pending || []);
  if (core && t?.div > 0) pending.add(day);
  for (const ex of pending) {
    const quote = secondary?.rows?.get(ex);
    const price = yahoo?.get(ex)?.adj;
    if (
      validPrice(price) &&
      validPrice(quote?.adj) &&
      Math.abs(percentChange(price, quote.adj)) * 100 <= limit &&
      (quote.div === 0 ||
        (validPrice(quote.div) && reflectsDividend(yahoo, ex, quote.div)))
    )
      pending.delete(ex);
  }
  return {
    symbol,
    day,
    yahooDate: validPrice(adj) ? day : null,
    tiingoDate: validPrice(t?.adj) ? day : null,
    yahooSource: yahoo?.source ?? null,
    tiingoSource: secondary?.rows?.source ?? null,
    status: secondary?.status ?? null,
    bps,
    divergent,
    pending: [...pending],
  };
}
async function reconcileClose(token, day, now, slot, previous) {
  const yahoo = new YahooProvider(),
    checks = [],
    tiingoPrints = {};
  let cursor = 0;
  async function next() {
    while (cursor < etfs.length) {
      const i = cursor++,
        symbol = etfs[i];
      const prior = previous?.checks.find((q) => q.symbol === symbol);
      const from = prior?.pending[0] || day;
      const depth = isME(day) && i < 3 ? (i === 0 ? 324 : 63) : 1;
      const start =
        dates[Math.min(indexByDay.get(from) - 1, indexByDay.get(day) - depth)];
      const [a, b] = await Promise.all([
        yahoo.getEquityHistory(symbol, day).catch(() => null),
        tiingoHistory(token, symbol, start).catch(() => null),
      ]);
      checks[i] = compareETF(symbol, day, a, b, prior);
      if (isME(day) && i < 3 && b?.rows) {
        try {
          tiingoPrints[symbol] = observedPrint(symbol, b.rows, day, stamp(now));
        } catch {
          /* A short history must not clear the tie gate. */
        }
      }
    }
  }
  await Promise.all([next(), next(), next()]);
  const missing = checks.filter((x) => x.bps == null).map((x) => x.symbol);
  const divergent = checks.filter((x) => x.divergent).map((x) => x.symbol);
  const pending = checks.filter((x) => x.pending.length).map((x) => x.symbol);
  const core = checks.slice(0, 3);
  const max_core_bps = core.some((x) => x.bps == null)
    ? null
    : Math.max(...core.map((x) => x.bps));
  const state = missing.length
    ? "single"
    : divergent.length || pending.length
      ? "warning"
      : "verified";
  return {
    state,
    day,
    slot,
    checked_at: stamp(now),
    max_core_bps,
    missing,
    divergent,
    pending,
    checks,
    ...(isME(day) ? { tiingoPrints } : {}),
  };
}
async function eodCheck(env, now, ctx) {
  const day = sectorDay(now);
  const q = await dailyComparison(env, now, ctx);
  if (q.state === "verified" || q.state === "warning") {
    try {
      return validateComparison(q, day, now);
    } catch (err) {
      return {
        day,
        state: "single",
        slot: q.slot,
        quarantine: err.invalidPayload ? err.message : "ETF evidence",
      };
    }
  }
  return q;
}
async function dailyComparison(env, now, ctx) {
  const day = sectorDay(now);
  const token = env.TIINGO_API_KEY?.trim();
  if (!token) return { state: "unconfigured", day };
  const db = env.DB;
  const last = await db
    .prepare(
      "SELECT day,slot,started,payload FROM eod_checks WHERE day<=? ORDER BY day DESC, slot DESC LIMIT 1",
    )
    .bind(day)
    .first();
  // On first activation during a market holiday/weekend, the last close has
  // already passed BOTH ET gates. Spend only its final slot, never a trading
  // day's quota or a second catch-up run.
  const slot =
    !last &&
    indexByDay.has(day) &&
    !indexByDay.has(et(now).day) &&
    day < et(now).day
      ? 2
      : checkSlot(day, now);
  if (last?.day === day && last.payload && last.slot >= slot) {
    const previous = JSON.parse(last.payload);
    // One-time independent, dated verification of the undated pre-launch cache.
    // Use a non-trading day only. Never relabel the old comparisons as dated.
    if (
      day !== initial.day ||
      indexByDay.has(et(now).day) ||
      !previous.checks?.every((q) => !Object.hasOwn(q, "day"))
    )
      return previous;
    const proof = await db
      .prepare("SELECT * FROM proof465 WHERE day=?")
      .bind(day)
      .first();
    if (proof)
      return proof.payload
        ? JSON.parse(proof.payload)
        : { state: now - proof.started < 90 ? "checking" : "single", day };
    const recent = (
      await db
        .prepare("SELECT started FROM eod_checks WHERE started>=?")
        .bind(now - 86400)
        .all()
    ).results;
    if (recent.filter((r) => et(r.started).day === et(now).day).length >= 2)
      return { state: "single", day };
    const lock = await db
      .prepare("INSERT OR IGNORE INTO proof465(day,started) VALUES(?,?)")
      .bind(day, now)
      .run();
    if (!lock.meta.changes) return { state: "checking", day };
    const job = (async () => {
      const result = {
        ...(await reconcileClose(token, day, now, 2, previous)),
        proof: true,
      };
      await db
        .prepare(
          "UPDATE proof465 SET payload=? WHERE day=? AND payload IS NULL",
        )
        .bind(JSON.stringify(result), day)
        .run();
      return result;
    })();
    ctx?.waitUntil?.(job.catch(() => {}));
    return job;
  }
  const recent = last?.payload
    ? last
    : await db
        .prepare(
          "SELECT payload FROM eod_checks WHERE day<=? AND payload IS NOT NULL ORDER BY day DESC,slot DESC LIMIT 1",
        )
        .bind(day)
        .first();
  const previous = recent?.payload ? JSON.parse(recent.payload) : null;
  const fallback = (state) => ({
    state,
    day,
    pending: previous?.pending ?? [],
    divergent: previous?.divergent ?? [],
  });
  if (!slot && last?.day !== day) return fallback("waiting");
  if (last?.day === day && !last.payload && now - last.started < 90)
    return fallback("checking");
  if (!slot || (last?.day === day && last.slot >= slot))
    return fallback("single");
  // Unique claim across visitors, scheduled runs, retries and Worker isolates.
  const claim = await db
    .prepare("INSERT OR IGNORE INTO eod_checks(day,slot,started) VALUES(?,?,?)")
    .bind(day, slot, now)
    .run();
  if (!claim.meta.changes) return fallback("checking");
  const job = (async () => {
    const result = await reconcileClose(token, day, now, slot, previous);
    await db
      .prepare(
        "UPDATE eod_checks SET payload=? WHERE day=? AND slot=? AND payload IS NULL",
      )
      .bind(JSON.stringify(result), day, slot)
      .run();
    return result;
  })();
  ctx?.waitUntil?.(job.catch(() => {}));
  return job;
}
