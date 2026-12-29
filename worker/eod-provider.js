// The late Yahoo chart sometimes has a null close and adjclose for a session
// it reported in full several hours earlier. Keep the actual pair of daily
// bars together: the previous adjustment factor matters on ex-dividend dates.
// This adapter is scoped to the ETF comparison, never the primary lock.
async function repeatYahooBar(symbol, day, priorDay) {
  // Bounded query on the other Yahoo host. Only an explicit null pair
  // permits reusing a confirmed observation. A lagging date does not.
  const from = sessions[indexByDay.get(priorDay)][1] - 3600;
  const until = sessions[indexByDay.get(day)][2] + 3600;
  const response = await fetchVendor(
    "https://query2.finance.yahoo.com/v8/finance/chart/" +
      symbol +
      "?period1=" +
      from +
      "&period2=" +
      until +
      "&interval=1d&includeAdjustedClose=true&events=div%2Csplits",
  );
  const payload = await response.json();
  const retry = decodePrices(payload, symbol);
  const r = payload.chart.result[0];
  const blank =
    iso(r.timestamp.at(-1)) === day &&
    r.indicators.quote[0].close.at(-1) === null &&
    r.indicators.adjclose?.[0]?.adjclose.at(-1) === null;
  return { retry, blank };
}

async function eodCheck(env, now, ctx) {
  const day = sectorDay(now),
    slot = checkSlot(day, now);
  const db = env.DB,
    priorDay = dates[indexByDay.get(day) - 1];
  const observed = {},
    reused = [];
  let saved;
  async function firstBars() {
    const first = await cachedCheck(db, day, 1);
    if (
      first?.slot !== 1 ||
      first.state !== "verified" ||
      !validateComparison(first, day, now)
    )
      return null;
    const row = await db
      .prepare("SELECT observed_at,bars FROM yahoo_eod_bars WHERE day=?")
      .bind(day)
      .first();
    if (
      !row ||
      row.observed_at !== first.checked_at ||
      checkSlot(day, instant(row.observed_at)) !== 1
    )
      return null;
    return { at: row.observed_at, bars: JSON.parse(row.bars) };
  }
  const valid = (bar, date) =>
    positive(bar?.close) &&
    positive(bar.adj) &&
    instant(bar.bar_at) <= now &&
    bar.bar_at.slice(0, 10) === date;
  class ClosingYahoo extends YahooProvider {
    async getEquityHistory(symbol, date) {
      const rows = await super.getEquityHistory(symbol, date);
      if (date !== day || rows.source !== "Yahoo Finance") return rows;
      const today = rows.get(day),
        prior = rows.get(priorDay);
      if (slot === 1 && valid(today, day) && valid(prior, priorDay)) {
        observed[symbol] = [prior, today];
      }
      // Never replace a returned price, invalid adjustment, later session,
      // outage, or revised prior-day factor with the earlier observation.
      if (
        slot !== 2 ||
        rows.has(day) ||
        !valid(prior, priorDay) ||
        Array.from(rows.keys()).at(-1) !== priorDay
      )
        return rows;
      const attempt = await repeatYahooBar(symbol, day, priorDay).catch(
        () => null,
      );
      const previous = attempt?.retry.get(priorDay);
      if (
        !previous ||
        previous.close !== prior.close ||
        previous.adj !== prior.adj
      )
        return rows;
      const corrected = attempt.retry.get(day);
      if (valid(corrected, day)) {
        rows.set(day, corrected);
        return rows;
      }
      if (!attempt.blank) return rows;
      saved ??= firstBars().catch(() => null);
      const pair = (await saved)?.bars?.[symbol];
      if (
        !Array.isArray(pair) ||
        !valid(pair[0], priorDay) ||
        !valid(pair[1], day) ||
        pair[0].close !== prior.close ||
        pair[0].adj !== prior.adj
      )
        return rows;
      rows.set(day, pair[1]);
      reused.push(symbol);
      return rows;
    }
  }
  async function attachSource(q) {
    if (q.slot !== 2) return q;
    const observed_at = reused.length ? (await saved).at : q.checked_at;
    const lineage = {
      provider: "Yahoo Finance",
      observed_at,
      compared_at: q.checked_at,
      symbols: reused.slice().sort(),
    };
    q.yahoo_lineage = lineage;
    if (reused.length) q.yahoo_reuse = lineage;
    return q;
  }
  const result = await etfModuleWith(ClosingYahoo, attachSource).eodCheck(
    env,
    now,
    ctx,
  );
  if (
    slot === 1 &&
    result.state === "verified" &&
    result.slot === 1 &&
    result.checked_at === stamp(now) &&
    twelve.every((k) => observed[k])
  ) {
    try {
      await db
        .prepare(
          "INSERT OR IGNORE INTO yahoo_eod_bars(day,observed_at,bars) VALUES(?,?,?)",
        )
        .bind(day, result.checked_at, JSON.stringify(observed))
        .run();
    } catch {
      /* Cache failure cannot invalidate real vendor evidence. */
    }
  }
  if (result.slot === 2 && result.checked_at && !result.yahoo_lineage) {
    // Old comparisons may have lost a separate reuse marker. Absence is not
    // proof of a new observation. Leave the original stored payload untouched.
    try {
      const r = await db
        .prepare(
          "SELECT observed_at,symbols FROM yahoo_eod_reuse WHERE day=? AND checked_at=?",
        )
        .bind(day, result.checked_at)
        .first();
      if (r)
        result.yahoo_reuse = {
          provider: "Yahoo Finance",
          observed_at: r.observed_at,
          compared_at: result.checked_at,
          symbols: JSON.parse(r.symbols),
        };
    } catch {
      /* Unknown provenance below. */
    }
    if (!result.yahoo_reuse) result.yahoo_provenance_unknown = true;
  }
  return result;
}
