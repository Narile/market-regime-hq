// Hypothetical research only. The only mutable storage is a disposable cache.
// This file never submits a signal, trade, alert, receipt or policy change.
const stressFloor = "2007-07-11";
const stressModes = ["base", "shadow"];
function newStressBook(base, shadow) {
  // One opening close, computed from that day's observations only. This
  // is separate from the audited sequence of month-end decisions.
  const opening = stressTarget(base, shadow);
  return {
    version: spec.engineVersion,
    opening,
    dates: [],
    spy: [],
    cash: [],
    base: [],
    shadow: [],
    baseReturn: [],
    shadowReturn: [],
    decisions: [],
    switches: [],
    carried: [],
  };
}
function stressTarget(base, shadow) {
  ensure(base.credit === shadow.credit, "Mismatched decisions");
  for (const r of [base, shadow])
    ensure([0, 50, 100].includes(r.projected_share_pct), "Invalid target");
  return {
    base: base.projected_share_pct / 100,
    shadow: shadow.projected_share_pct / 100,
    trend: base.trend,
    patient: shadow.trend,
    credit: base.credit,
  };
}
function stressDecision(day, next, base, shadow) {
  ensure(day < next, "Execution lag");
  return { signal_date: day, exec_date: next, ...stressTarget(base, shadow) };
}
function addStressDay(book, day, spyTR, rate, rateDay, decision = null) {
  const prior = book.dates.at(-1);
  ensure(
    (prior ? day > prior : day === stressFloor) &&
      Number.isFinite(spyTR) &&
      spyTR > -1,
    "Invalid SPY return",
  );
  ensure(
    Number.isFinite(rate) &&
      rateDay <= day &&
      (rateDay === day || rateDay === prior),
    "Invalid bill yield",
  );
  const cash = Math.max(0, rate / 25200 - 0.0037 / 252);
  const active = book.decisions.at(-1),
    previous = book.decisions.at(-2) ?? book.opening;
  if (rateDay !== day) book.carried.push({ day, source: rateDay });
  for (const key of stressModes) {
    const before = book[key].at(-1) ?? book.opening[key];
    // The old position earns the execution day's return. At the close
    // the new target replaces it, so only the following return uses it.
    book[key + "Return"].push(
      !prior ? null : before * spyTR + (1 - before) * cash,
    );
    const execute = active?.exec_date === day;
    const after = execute ? active[key] : before;
    book[key].push(after);
    if (execute && before !== after) {
      const trendKey = key === "base" ? "trend" : "patient";
      const reasons = [];
      if (previous[trendKey] !== active[trendKey])
        reasons.push("Trend " + (active[trendKey] ? "ON" : "OFF"));
      if (previous.credit !== active.credit)
        reasons.push("Credit " + (active.credit ? "ON" : "OFF"));
      book.switches.push({
        model: key,
        signal_date: active.signal_date,
        exec_date: day,
        from_weight: before,
        to_weight: after,
        reason: reasons.join(" · "),
      });
    }
  }
  book.dates.push(day);
  book.spy.push(spyTR);
  book.cash.push(cash);
  if (decision) book.decisions.push(decision);
}
function stressBounds(days, start, end) {
  const valid = (s) =>
    typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  ensure(valid(start) && valid(end), "Choose two valid dates.");
  ensure(start <= end, "Start date must be no later than end date.");
  ensure(
    start >= days[0] && end <= days.at(-1),
    "Choose dates from " + days[0] + " through " + days.at(-1) + ".",
  );
  const first = days.findIndex((day) => day >= start),
    last = days.findLastIndex((day) => day <= end);
  ensure(last - first + 1 >= 21, "Select at least 21 trading sessions.");
  return { first, last };
}
function stressWindow(book, start, end, shadow = false) {
  const { first, last } = stressBounds(book.dates, start, end);
  const days = book.dates.slice(first, last + 1),
    n = days.length;
  const switches = book.switches.filter(
    (s) =>
      (shadow || s.model === "base") &&
      s.exec_date >= days[0] &&
      s.exec_date <= days.at(-1),
  );
  const series = { dates: days },
    metrics = {};
  for (const key of shadow ? ["base", "spy", "shadow"] : ["base", "spy"]) {
    const benchmark = key === "spy";
    const daily = benchmark ? book.spy : book[key + "Return"];
    const equity = (series[key + "_equity"] = new Array(n));
    const dd = (series[key + "_drawdown"] = new Array(n));
    const weights = benchmark
      ? null
      : (series[key + "_weight"] = book[key].slice(first, last + 1));
    let wealth = 100000,
      peak = wealth,
      worst = 0,
      invested = 0,
      observations = 0;
    let mean = 0,
      m2 = 0,
      meanExcess = 0,
      m2Excess = 0;
    for (let i = 0; i < n; i++) {
      const weight = benchmark ? 1 : weights[i];
      invested += weight;
      const j = i + first,
        ret = daily[j];
      if (i > 0 && ret !== null) {
        const ex = ret - book.cash[j];
        observations++;
        const delta = ret - mean,
          extra = ex - meanExcess;
        mean += delta / observations;
        m2 += delta * (ret - mean);
        meanExcess += extra / observations;
        m2Excess += extra * (ex - meanExcess);
        wealth *= 1 + ret;
      }
      equity[i] = wealth;
      peak = Math.max(peak, wealth);
      dd[i] = wealth / peak - 1;
      worst = Math.min(worst, dd[i]);
    }
    const vol =
      observations > 1 ? Math.sqrt((m2 / (observations - 1)) * 252) : null;
    const excessVol =
      observations > 1 ? Math.sqrt((m2Excess / (observations - 1)) * 252) : 0;
    metrics[key] = {
      total_return: wealth / 100000 - 1,
      cagr: n >= 252 ? Math.pow(wealth / 100000, 252 / (n - 1)) - 1 : null,
      max_dd: worst,
      ann_vol: vol,
      excess_sharpe:
        n >= 126 && excessVol > 0 ? (meanExcess * 252) / excessVol : null,
      avg_equity: invested / n,
      switches: switches.filter((s) => s.model === key).length,
    };
  }
  return {
    meta: {
      engine_version: spec.version,
      requested_start: start,
      requested_end: end,
      effective_start: days[0],
      effective_end: days.at(-1),
      trading_days: n,
      data_floor: stressFloor,
      latest_date: book.dates.at(-1),
      cash_source: "^IRX",
      cash_fee_bps: 37,
      carried_rates: book.carried.filter(
        (r) => r.day > days[0] && r.day <= days.at(-1),
      ),
      opening_weights: {
        base: book.opening.base,
        shadow: shadow ? book.opening.shadow : undefined,
      },
      first_execution: book.decisions[0].exec_date,
      hypothetical: true,
    },
    series,
    metrics,
    switches,
  };
}
const stressMemory = new WeakMap();
async function readStressBook(db) {
  const tip = await db
    .prepare("SELECT through, revision FROM stress520 WHERE id=1")
    .first();
  if (!tip) return { book: stressSeed, revision: -1 };
  const cached = stressMemory.get(db);
  if (cached?.revision === tip.revision) return cached;
  const row = await db.prepare("SELECT * FROM stress520 WHERE id=1").first();
  const book = JSON.parse(row.payload);
  ensure(
    book.version === spec.engineVersion && book.dates.at(-1) === row.through,
    "Research archive invalid",
  );
  const entry = { book, revision: row.revision };
  stressMemory.set(db, entry);
  return entry;
}
async function stressResponse(db, url, now) {
  const q = url.searchParams;
  const { book } = await readStressBook(db);
  const start = q.get("start") ?? stressFloor,
    end = q.get("end") || book.dates.at(-1);
  const shadow = q.get("include_shadow") ?? "false";
  if (!["true", "false"].includes(shadow))
    return send({ error: "include_shadow must be true or false." }, 400);
  try {
    stressBounds(book.dates, start, end);
  } catch (e) {
    return send(
      {
        error: e.message,
        latest_date: book.dates.at(-1),
        data_floor: stressFloor,
      },
      422,
    );
  }
  const result=stressWindow(book, start, end, shadow === "true");
  if(shadow==="true" && q.get("analysis")==="disagreements"){
    try {
      const live=await liveStudy(db,sectorDay(now),now).catch(()=>null);
      result.disagreement=disagreementReport(book,studyInputs,live);
    } catch {result.disagreement=null}
  }
  return send(result);
}
// Run only after the normal verified replay job. Fetch no data from a lab GET.
async function refreshStress(env, day, revision, provider = providerFor(env)) {
  const db = env.DB;
  const previous = await readStressBook(db);
  const last = previous.book.dates.at(-1);
  if (revision <= previous.revision || day < last || day <= initial.day) return;
  const index = indexByDay.get(day);
  const start = day === last ? index : indexByDay.get(last) + 1;
  ensure(index && start <= index, "Missing verified research session");
  const { through, archive } = await archivedFile(db);
  ensure(through === day);
  const body = new Response(archive).body.pipeThrough(
    new DecompressionStream("gzip"),
  );
  // Recover from a temporary research-provider outage on the next good
  // refresh. Never bridge a missing verified close with a synthetic return.
  const captured = (await new Response(body).json()).captured.slice(
    start - index - 1,
  );
  ensure(
    captured.length === index - start + 1 &&
      captured.every(
        (c, i) => c.day === dates[start + i] && c.inputs.day === c.day,
      ),
    "Missing verified research session",
  );
  const [spy, bills] = await Promise.all([
    provider.getEquityHistory("SPY", day),
    provider.getVolatilityAndRates("^IRX", day),
  ]);
  const book = structuredClone(previous.book);
  if (last === day) {
    for (const key of [
      "dates",
      "cash",
      "spy",
      "base",
      "shadow",
      "baseReturn",
      "shadowReturn",
    ])
      book[key].pop();
    book.switches = book.switches.filter((s) => s.exec_date !== day);
    book.decisions = book.decisions.filter((s) => s.signal_date !== day);
    book.carried = book.carried.filter((s) => s.day !== day);
  }
  for (const [i, { day: session, inputs }] of captured.entries()) {
    const priorDay = dates[start + i - 1],
      a = spy.get(priorDay)?.adj,
      b = spy.get(session)?.adj;
    ensure(
      Number.isFinite(a) &&
        Number.isFinite(b) &&
        a > 0 &&
        b > 0 &&
        spy.get(session).close === inputs.spy,
      "Invalid adjusted close",
    );
    const rateDay = Number.isFinite(bills.get(session)?.close)
      ? session
      : priorDay;
    const decision = isME(session)
      ? stressDecision(
          session,
          dates[start + i + 1],
          model(inputs, "base_me", session),
          model(inputs, "extra_patient_me", session),
        )
      : null;
    addStressDay(
      book,
      session,
      b / a - 1,
      bills.get(rateDay)?.close,
      rateDay,
      decision,
    );
  }
  await db
    .prepare(
      "INSERT INTO stress520(id,through,revision,payload) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET through=excluded.through,revision=excluded.revision,payload=excluded.payload WHERE stress520.through<=excluded.through AND stress520.revision<excluded.revision",
    )
    .bind(day, revision, JSON.stringify(book))
    .run();
}
function stressClient(request, url) {
  return (
    url.searchParams.getAll("mode").includes("client") ||
    /(?:^|;\s*)hq_view_mode=client(?:;|$)/.test(
      request.headers.get("Cookie") || "",
    )
  );
}
