// Loaded only on /history. The build supplies the actual model, radar, rate
// and return functions. No wall clock, network, storage or trading operations.
function createReplay(data) {
  const first = data.days[0],
    baseEnd = data.days.at(-1);
  ensure(
    data.version === spec.engineVersion && first === "2007-07-11",
    "Archive version",
  );
  const n = data.days.length;
  for (const k of [
    "spy",
    "sma",
    "passes",
    "breadth",
    "vix",
    "vixMA",
    "move",
    "moveMA",
    "tnx",
    "hyg_adj",
    "lqd_adj",
  ]) {
    ensure(
      data[k].length === n + (k === "tnx" ? 62 : k.endsWith("_adj") ? 63 : 0),
      "Incomplete archive",
    );
  }
  ensure(
    data.days.every((d, i) => d === dates[i]),
    "Archive calendar",
  );
  const captures = new Map(data.captured.map((x) => [x.day, x]));
  const last = data.captured.at(-1)?.day ?? baseEnd;
  ensure(
    last >= baseEnd &&
      indexByDay.has(last) &&
      (!captures.size || captures.has(baseEnd)),
    "Archive dates",
  );
  const end = indexByDay.get(last);
  const positiveNumber = (x) => Number.isFinite(x) && x > 0;
  const sectorCount = (x) =>
    Number.isInteger(x) && x >= 0 && x <= 9 ? x : null;
  const cache = new Map(),
    clocks = [];
  // Cold starts scan only up to the requested session. Later steps resume
  // from the most recent prefix. A backwards step reads only its own prefix.
  function volatility(i) {
    const values = {};
    for (const k of ["vix", "move", "vixMA", "moveMA"])
      values[k] = positiveNumber(data[k][i]) ? data[k][i] : null;
    return values;
  }
  function clockAt(i) {
    for (let k = clocks.length; k <= i; k++) {
      const prev = clocks[k - 1];
      const state = t11({
        day: dates[k],
        ...volatility(k),
        t11Start: prev?.t11Start,
        t11LastTrigger: prev?.t11LastTrigger,
      });
      clocks.push({
        t11Start: state.t11Start,
        t11LastTrigger: state.t11LastTrigger,
      });
    }
    return clocks[i];
  }
  function point(i, mode) {
    if (i < 0 || i > end) return null;
    const day = dates[i],
      id = mode + day;
    if (cache.has(id)) return cache.get(id);
    const captured = captures.get(day);
    if (!captured && i >= n) return null;
    const passes = data.passes[i];
    let s, lo, hi, breadth;
    if (captured) {
      ({ lo, hi, breadth } = captured);
      s = { ...captured.inputs };
      ensure(
        s.day === day &&
          (!s.t11Start || s.t11Start <= day) &&
          (!s.t11LastTrigger || s.t11LastTrigger <= day),
        "Invalid capture",
      );
      if (day === baseEnd) {
        // Verify the manual baseline's hold against the full causal scan.
        const scan = clockAt(i);
        ensure(
          s.t11Start === scan.t11Start &&
            s.t11LastTrigger === scan.t11LastTrigger,
          "Baseline clock",
        );
      }
    } else {
      // The first 63 adjusted observations and first 62 yields warm up
      // the columns. End indices refer to this session, never tomorrow.
      const tr = (key) => {
        const start = data.creditAnchors[day]?.[key] ?? data[key][i];
        const close = (key === "hyg_adj" ? data.creditAnchors[day]?.hyg_close : null)
          ?? data[key][i + 63];
        return positiveNumber(start) && positiveNumber(close)
          ? roc(close, start)
          : null;
      };
      const range = data.tnx.slice(i, i + 63);
      const rates =
        range.every(positiveNumber) && Math.max(...range) > Math.min(...range)
          ? rateBand(range)
          : null;
      lo = rates?.lo;
      hi = rates?.hi;
      breadth = data.breadth[i];
      s = {
        day,
        spy: data.spy[i],
        sma: data.sma[i],
        epPassCount: passes,
        epPct: (100 * passes) / 126,
        hyg: tr("hyg_adj"),
        lqd: tr("lqd_adj"),
        ...volatility(i),
        ...clockAt(i),
        t65: rates?.t65,
        y10: rates?.y10,
      };
    }
    ensure(
      [s.spy, s.sma].every(positiveNumber) &&
        [s.hyg, s.lqd].every(Number.isFinite) &&
        Number.isInteger(s.epPassCount) &&
        s.epPassCount >= 0 &&
        s.epPassCount <= 126 &&
        s.epPct === (100 * s.epPassCount) / 126,
      "Invalid core reading",
    );
    const hasRate =
      [s.t65, s.y10, lo, hi].every(Number.isFinite) &&
      s.t65 >= 0 &&
      s.t65 <= 100 &&
      hi > lo &&
      lo > 0 &&
      s.y10 >= lo &&
      s.y10 <= hi;
    const hasVol = [s.vix, s.move, s.vixMA, s.moveMA].every(positiveNumber);
    const result = model(s, mode, day);
    // A missing rate cannot be interpreted as zero or assigned a score.
    if (!hasRate) {
      for (const k of [
        "score",
        "bonus",
        "rawCtx",
        "ratePts",
        "t65_gate",
        "t11_tailwind",
      ])
        result[k] = null;
      s.y10 = s.t65 = lo = hi = null;
    }
    const out = {
      day,
      inputs: s,
      result,
      lo,
      hi,
      breadth: sectorCount(breadth),
      hasVol,
      hasRate,
      captured: !!captured,
      proof: captured?.proof ?? null,
    };
    cache.set(id, out);
    return out;
  }
  function snap(request) {
    ensure(
      /^\d{4}-\d\d-\d\d$/.test(request) &&
        !isNaN(Date.parse(request)) &&
        new Date(request).toISOString().slice(0, 10) === request,
      "Invalid date",
    );
    ensure(request >= first && request <= last, "Outside available dates");
    let l = 0,
      r = end;
    while (l < r) {
      const mid = Math.ceil((l + r) / 2);
      if (dates[mid] > request) r = mid - 1;
      else l = mid;
    }
    return dates[l];
  }
  function inForce(i, mode) {
    // An observed month-end point is a projection, not an execution record.
    // Keep prelaunch simulated history distinct from the live authority.
    if(dates[i]>="2026-12-01" && (data.authorized || dates[i]>"2026-12-31")){
      const row=data.authorized?.find(([d])=>indexByDay.get(d)<i);
      const share=row?.[mode==="base_me"?1:2];
      if(!row||![0,50,100].includes(share))return {decided:null,effective:null,share:null};
      return {decided:row[0],effective:dates[indexByDay.get(row[0])+1],share};
    }
    const decided =
      monthEnds.findLast((d) => indexByDay.get(d) + 1 <= i) ?? null;
    const prev = decided ? point(indexByDay.get(decided), mode) : null;
    return {
      decided,
      effective: decided ? dates[indexByDay.get(decided) + 1] : null,
      share: prev?.result.projected_share_pct ?? null,
    };
  }
  function snapshot(request, mode) {
    const day = snap(request),
      i = indexByDay.get(day);
    const current = point(i, mode);
    ensure(current, "No verified close for this session");
    const review = monthEnds.find((d) => d >= day);
    // On a month-end itself, the new decision is still pending. It
    // takes effect exactly at the following session's close.
    return {
      ...current,
      mode,
      request,
      index: i,
      prior: point(i - 1, mode),
      ...inForce(i, mode),
      review,
      next: dates[indexByDay.get(review) + 1],
    };
  }
  function series(view, key, limit = 1260) {
    const out = [];
    for (let i = Math.max(0, view.index - limit + 1); i <= view.index; i++) {
      if (key === "TARGET") {
        out.push([dates[i], inForce(i, view.mode).share]);
        continue;
      }
      const p = point(i, view.mode);
      const values = !p
        ? Array(widths[key] - 1).fill(null)
        : key === "C06"
          ? [p.breadth]
          : historyPoint(key, p.inputs, p.result, {
              rates_min: p.lo,
              rates_max: p.hi,
            });
      out.push([dates[i], ...values]);
    }
    return out;
  }
  // The historical radar needs only the existing cached reading, without a
  // scan for future review dates or a comparison-mode allocation.
  const baseLights = (day) => point(indexByDay.get(day), "base_me")?.result.lights ?? null;
  return { first, last, end, snap, snapshot, series, baseLights };
}
