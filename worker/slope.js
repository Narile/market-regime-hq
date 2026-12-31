// Read-only Treasury context. FRED observation dates are retained through
// alignment. A gap must never shorten the 63-session comparison.
const slopeKeys = ["T10Y2Y", "T10Y3M"];
function slopeFredRows(csv, key, day) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  ensure(
    slopeKeys.includes(key) &&
      ["observation_date," + key, "DATE," + key].includes(header.trim()),
  );
  const first = dates[indexByDay.get(day) - 128];
  const rows = new Map();
  for (const line of lines) {
    const [date, value] = line.trim().split(",");
    if (date < first || date > day || !indexByDay.has(date)) continue;
    const raw = value?.trim();
    if (!raw || raw === ".") continue;
    ensure(
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) &&
        Number.isFinite(Number(raw)) &&
        !rows.has(date),
    );
    rows.set(date, Number(raw));
  }
  ensure(rows.size > 0);
  return rows;
}
async function slopeFred(key, day, db, apiKey) {
  ensure(slopeKeys.includes(key));
  const source=await publications701.load(key,db,{apiKey,accept:csv=>slopeFredRows(csv,key,day).size>0});
  return slopeFredRows(source.csv, key, day);
}
async function slopeRates(db, day) {
  // The existing daily Yahoo series already includes the sealed ^TNX observation.
  // Never replace it with a later vendor revision or a Treasury proxy.
  const first = dates[indexByDay.get(day) - 128];
  const rates = new Map(
    charts.T65.filter(([d]) => d >= first && d <= day).map(([d, , n]) => [
      d,
      n,
    ]),
  );
  const { results } = await db
    .prepare(
      "SELECT reading_date_et AS day, json_extract(snapshot,'$.inputs.y10') AS rate " +
        "FROM ledger46 WHERE mode='base_me' AND reading_date_et BETWEEN ? AND ? " +
        "AND row_sha256 IS NOT NULL ORDER BY row_id",
    )
    .bind(first, day)
    .all();
  for (const r of results) rates.set(r.day, r.rate);
  return rates;
}
function slopeHeld(last, day, reason) {
  return {
    ...last,
    status: "stale",
    stale: true,
    checked_through: day,
    reason,
  };
}
function slopeResult(two, three, rates, day, prior = null) {
  const end = indexByDay.get(day);
  ensure(end >= 125);
  // Forward-fill only printed observations from this session or earlier.
  function at(map, i, rate = false) {
    for (let j = i; j >= i - 3; j--) {
      const value = map.get(dates[j]);
      if (Number.isFinite(value) && (!rate || value > 0))
        return {
          date: dates[j],
          value: rate ? Number(value.toFixed(3)) : value,
        };
    }
    return null;
  }
  const start = end - 63,
    a = at(two, end),
    b = at(three, end),
    y = at(rates, end, true);
  const missing = [
    !a && "T10Y2Y",
    !b && "T10Y3M",
    y?.date !== day && "^TNX",
  ].filter(Boolean);
  if (missing.length) return slopeHeld(prior, day, missing.join(" / "));
  const base = at(two, start),
    rateBase = at(rates, start, true);
  if (!base || !rateBase) return slopeHeld(prior, day, "63-session history");
  const tail = [];
  for (let i = end - 62; i <= end; i++) {
    const one = at(two, i),
      prev = at(two, i - 63);
    const r = at(rates, i, true),
      prevRate = at(rates, i - 63, true);
    if (one && prev && r && prevRate)
      tail.push({
        date: dates[i],
        dc: slopeChange(one.value, prev.value),
        dr: slopeChange(r.value, prevRate.value),
      });
  }
  const { dc, dr } = tail.at(-1);
  return {
    id: "yield_curve",
    tier: "observational",
    allocation_authority_pct: 0,
    checked_through: day,
    as_of: day,
    status: "ok",
    stale: false,
    T10Y2Y: a,
    T10Y3M: b,
    TNX: y,
    baseline: { session: dates[start], T10Y2Y: base, TNX: rateBase },
    dc,
    dr,
    quadrant: slopeQuadrant(dc, dr),
    shape: slopeShape(a.value, b.value),
    tail,
  };
}
function slopeAge(last, day) {
  // A cached hold already names the failing feed. Its two displayed dates
  // belong to the prior valid quadrant, not to the last fetch attempt.
  if (last.checked_through === day) return last;
  const lag = indexByDay.get(day) - indexByDay.get(last.as_of);
  const missing = slopeKeys.filter(
    (k) => indexByDay.get(day) - indexByDay.get(last[k].date) > 3,
  );
  return missing.length || lag || last.stale
    ? slopeHeld(
        last,
        day,
        missing.join(" / ") || last.reason || "Pending close",
      )
    : last;
}
// An atomic lease keeps page visits from multiplying the public feed requests.
// Retry incomplete releases after 30 minutes, including next-morning publication.
async function slopeReading(env, now, get = slopeFred, readRates = slopeRates) {
  const day = sessions.findLast((s) => s[2] <= now)?.[0];
  if (!day || day < slopeSeed.reading.as_of) return { yield_curve: null };
  let last = slopeSeed.reading;
  if (day === last.as_of) return { yield_curve: last };
  const db = env.DB;
  try {
    const row = await db
      .prepare("SELECT day,started,payload FROM slope640 WHERE singleton=1")
      .first();
    if (row?.day > day) return { yield_curve: null };
    const cache = row ? JSON.parse(row.payload) : structuredClone(slopeSeed);
    last = cache.reading;
    const held = slopeAge(last, day);
    const retry = last.reason?.includes("^TNX") ? 300 : 1800;
    if (
      row?.day === day &&
      (now - row.started < retry ||
        (!held.stale && slopeKeys.every((k) => last[k].date === day)))
    )
      return { yield_curve: held };
    const lease = await db
      .prepare(
        "INSERT INTO slope640(singleton,day,started,payload) VALUES(1,?,?,?) " +
          "ON CONFLICT(singleton) DO UPDATE SET day=excluded.day,started=excluded.started " +
          "WHERE started=? AND (day<? OR started<=?)",
      )
      .bind(
        day,
        now,
        JSON.stringify(cache),
        row?.started ?? -1,
        day,
        now - retry,
      )
      .run();
    if (!lease.meta.changes) return { yield_curve: held };
    const first = dates[indexByDay.get(day) - 128];
    const feeds = await Promise.all(
      slopeKeys.map(async (k) => {
        const rows = new Map(
          (cache[k] || []).filter(([d]) => d >= first && d <= day),
        );
        if (!rows.has(day)) {
          const fresh = await get(k, day, db, env.FRED_API_KEY).catch(() => null);
          if (fresh)
            for (const [d, n] of fresh)
              if (d <= day && d >= first) rows.set(d, n);
        }
        cache[k] = [...rows];
        return rows;
      }),
    );
    const rates = await readRates(db, day);
    const value = slopeResult(...feeds, rates, day, last);
    cache.reading = value;
    await db
      .prepare(
        "UPDATE slope640 SET payload=? WHERE singleton=1 AND started=? AND day=?",
      )
      .bind(JSON.stringify(cache), now, day)
      .run();
    return { yield_curve: value };
  } catch {
    return { yield_curve: slopeHeld(last, day, "Data unavailable") };
  }
}
