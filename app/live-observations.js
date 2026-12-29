// Only included on the live dashboard. Replay binds the same views to its selected date.
function validateGrowth(data) {
  const g = data?.growth_dollar_quad,
    m = g?.metrics,
    h = g?.last_12_month_ends;
  const quad = (k) => typeof k === "string" && Object.hasOwn(growthNames, k);
  if (
    !g ||
    g.id !== "ca266_growth_dollar" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== g.stale_days >= 2 ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !Number.isFinite(m?.xli_xlu_63d_pct) ||
    !Number.isFinite(m?.uup_dist_ma126_pct) ||
    m.xli_xlu_63d_pct <= -100 ||
    m.uup_dist_ma126_pct <= -100 ||
    m.cyc_up !== m.xli_xlu_63d_pct > 0 ||
    m.usd_up !== m.uup_dist_ma126_pct > 0 ||
    g.live_quad !==
      (m.cyc_up ? (m.usd_up ? "Q2" : "Q1") : m.usd_up ? "Q4" : "Q3") ||
    !Array.isArray(h) ||
    h.length > 12
  )
    return null;
  const ends = monthEnds.filter((d) => d <= g.as_of_live).slice(-12);
  if (
    h.some(
      (v, i) =>
        !quad(v?.quad) ||
        !ends.some((d) => d.slice(0, 7) === v.month) ||
        (i > 0 && v.month <= h[i - 1].month),
    ) ||
    g.as_of_month_end !==
      (ends.find((d) => d.slice(0, 7) === h.at(-1)?.month) ?? null) ||
    g.month_end_quad !== (h.at(-1)?.quad ?? null)
  )
    return null;
  return data;
}
async function refreshGrowth() {
  const id = ++growthRequest;
  let data = null;
  try {
    const response = await fetch("/api/growth-dollar", {
      cache: "no-store",
      signal: hqDeadline(16000),
    });
    if (response.ok) data = validateGrowth(await response.json());
  } catch {
    /* No error from an observational endpoint can quarantine Core. */
  }
  if (id !== growthRequest) return;
  growthPending = false;
  growthData = data;
  if (bundle || quarantineReason) {
    renderGrowth();
    if (activeBrief && !sim) showLiveLevels(latestIntel?.as_of_et===intelligenceClose(bundle)?latestIntel:null);
    if (inspected === "growth" && $("sheet").open) updateInspection("growth");
  }
}
function shownGrowth() {
  const g = growthData?.growth_dollar_quad;
  if (!g) return null;
  // On a sleeping tab, only increase the lag. Never advance a stored state.
  const end = sessions.findLast(
    (s) => s[2] + 900 <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (g.as_of_live > end) return null;
  const days = Math.max(
    g.stale_days,
    indexByDay.get(end) - indexByDay.get(g.as_of_live),
  );
  return { ...g, stale: days >= 2, stale_days: days };
}
function validateTriangle(payload) {
  const g = payload?.corr_triangle,
    m = g?.metrics,
    h = g?.last_12_month_ends;
  const valid = (state, bond, gold, pair, downside) =>
    [bond, gold, pair].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) &&
    1 + 2 * bond * gold * pair - bond ** 2 - gold ** 2 - pair ** 2 >= -1e-9 &&
    state === triangleState(bond, gold) && validDownside(downside);
  if (
    g?.id !== "corr_triangle_63d" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== g.stale_days >= 2 ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !valid(g.live_state, m?.corr_spy_ief_63d, m?.corr_spy_gld_63d, m?.corr_ief_gld_63d, g.downside) ||
    ![m.delta_ief_gld_vs_63d_ago, m.delta_spy_ief_vs_63d_ago, m.delta_spy_gld_vs_63d_ago].every(
      (n) => n === null || (Number.isFinite(n) && Math.abs(n) <= 2),
    ) ||
    !Array.isArray(h) ||
    h.length > 12
  )
    return null;
  const ends = monthEnds.filter((d) => d <= g.as_of_live).slice(-12);
  if (
    h.some(
      (r, i) =>
        !valid(r?.state, r?.corr_spy_ief, r?.corr_spy_gld, r?.corr_ief_gld, r?.downside) ||
        !ends.some((d) => r.month === d.slice(0, 7)) ||
        (i > 0 && r.month <= h[i - 1].month),
    ) ||
    g.as_of_month_end !==
      (ends.find((d) => d.slice(0, 7) === h.at(-1)?.month) ?? null) ||
    g.month_end_state !== (h.at(-1)?.state ?? null)
  )
    return null;
  return payload;
}
async function refreshTriangle() {
  const id = ++triangleRequest;
  let data = null;
  try {
    const response = await fetch("/api/corr-triangle", {
      cache: "no-store",
      signal: hqDeadline(16000),
    });
    if (response.ok) data = validateTriangle(await response.json());
  } catch {
    /* Missing observations affect this tile only. */
  }
  if (id !== triangleRequest) return;
  triangleData = data;
  trianglePending = false;
  if (bundle || quarantineReason) {
    renderTriangle();
    if (activeBrief && !sim) showLiveLevels(latestIntel?.as_of_et===intelligenceClose(bundle)?latestIntel:null);
    if (inspected === "triangle" && $("sheet").open)
      updateInspection("triangle");
  }
}
function shownTriangle() {
  const g = triangleData?.corr_triangle;
  const end = sessions.findLast(
    (s) => s[2] + 900 <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (!g || !end || g.as_of_live > end) return null;
  const days = Math.max(
    g.stale_days,
    indexByDay.get(end) - indexByDay.get(g.as_of_live),
  );
  return { ...g, stale: days >= 2, stale_days: days };
}
function validateCurve(payload) {
  const g = payload?.vix_curve_radar,
    m = g?.metrics,
    h = g?.trailing_30d;
  if (
    g?.id !== "vix_curve_radar" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    !indexByDay.has(g.as_of_live) ||
    !Number.isSafeInteger(g.stale_days) ||
    g.stale_days < 0 ||
    g.stale !== (g.stale_days >= 2 || g.status === "error") ||
    !["ok", "error", "stale"].includes(g.status) ||
    (g.status !== "error" && g.status !== (g.stale ? "stale" : "ok")) ||
    !positive(m?.vix_ratio) ||
    curveRatio(m.vix_close, m.vix3m_close) !== m.vix_ratio ||
    g.live_state !== curveState(m.vix_ratio) ||
    ![null, 0, 1, 2].includes(g.core_lights) ||
    curveCross(m.vix_ratio, g.core_lights) !== g.cross_read_key ||
    !Array.isArray(h) ||
    !h.length ||
    h.length > 30
  )
    return null;
  const i = indexByDay.get(g.as_of_live);
  if (
    h.some(
      (p, j) =>
        !positive(p?.ratio) ||
        !indexByDay.has(p.date) ||
        indexByDay.get(p.date) < i - 29 ||
        (j && p.date <= h[j - 1].date),
    ) ||
    h.at(-1).date !== g.as_of_live ||
    h.at(-1).ratio !== m.vix_ratio
  )
    return null;
  const earlier = h.find((p) => p.date === dates[i - 5]);
  if (m.delta_5d !== (earlier ? m.vix_ratio - earlier.ratio : null))
    return null;
  if (
    g.as_of_month_end === null
      ? g.month_end_state !== null
      : g.as_of_month_end !== monthEnds.findLast((d) => d <= g.as_of_live) ||
        !Object.hasOwn(curveNames, g.month_end_state)
  )
    return null;
  return g;
}
async function refreshCurve() {
  const id = ++curveRequest;
  let payload = null;
  try {
    const response = await fetch("/api/vix-curve-radar", {
      cache: "no-store",
      signal: hqDeadline(16000),
    });
    if (response.ok) {
      const data = await response.json();
      if (validateCurve(data)) payload = data;
    }
  } catch {
    /* Never route a side observation into Core quarantine. */
  }
  if (id !== curveRequest) return;
  curvePayload = payload;
  curvePending = false;
  if (bundle || quarantineReason) {
    renderCurve();
    if (activeBrief && !sim) showLiveLevels(latestIntel?.as_of_et===intelligenceClose(bundle)?latestIntel:null);
    if (inspected === "curve" && $("sheet").open) updateInspection("curve");
  }
}
function shownCurve() {
  const g = curvePayload?.vix_curve_radar;
  const day = sessions.findLast(
    (s) => s[2] + 900 <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (!g || !day || g.as_of_live > day) return null;
  const age = Math.max(
    g.stale_days,
    indexByDay.get(day) - indexByDay.get(g.as_of_live),
  );
  return { ...g, stale: g.stale || age >= 2, stale_days: age };
}
function validateSlope(g) {
  if (
    g?.id !== "yield_curve" ||
    g.tier !== "observational" ||
    g.allocation_authority_pct !== 0 ||
    typeof g.stale !== "boolean" ||
    g.status !== (g.stale ? "stale" : "ok") ||
    !indexByDay.has(g.checked_through) ||
    !indexByDay.has(g.as_of) ||
    g.as_of > g.checked_through ||
    (!g.stale && g.as_of !== g.checked_through)
  )
    return null;
  const t = indexByDay.get(g.as_of),
    base = g.baseline;
  const valid = (p, i) =>
    Number.isFinite(p?.value) &&
    indexByDay.get(p.date) <= i &&
    indexByDay.get(p.date) >= i - 3;
  if (
    t < 125 ||
    base?.session !== dates[t - 63] ||
    !valid(g.T10Y2Y, t) ||
    !valid(g.T10Y3M, t) ||
    !valid(g.TNX, t) ||
    g.TNX.date !== g.as_of ||
    g.TNX.value <= 0 ||
    !valid(base.T10Y2Y, t - 63) ||
    !valid(base.TNX, t - 63) ||
    base.TNX.value <= 0 ||
    g.dc !== slopeChange(g.T10Y2Y.value, base.T10Y2Y.value) ||
    g.dr !== slopeChange(g.TNX.value, base.TNX.value) ||
    g.quadrant !== slopeQuadrant(g.dc, g.dr) ||
    g.shape !== slopeShape(g.T10Y2Y.value, g.T10Y3M.value)
  )
    return null;
  const h = g.tail;
  if (
    !Array.isArray(h) ||
    !h.length ||
    h.length > 63 ||
    h.some(
      (p, j) =>
        !Number.isFinite(p?.dc) ||
        !Number.isFinite(p.dr) ||
        !indexByDay.has(p.date) ||
        indexByDay.get(p.date) < t - 62 ||
        (j > 0 && p.date <= h[j - 1].date),
    ) ||
    h.at(-1).date !== g.as_of ||
    h.at(-1).dc !== g.dc ||
    h.at(-1).dr !== g.dr
  )
    return null;
  return g;
}
async function refreshSlope() {
  const id = ++slopeRequest;
  let g;
  try {
    const r = await fetch("/api/yield-curve", {
      cache: "no-store",
      signal: hqDeadline(15000),
    });
    if (r.ok) g = validateSlope((await r.json()).yield_curve);
  } catch {
    /* Hold only this card if the side feed is unavailable. */
  }
  if (id !== slopeRequest) return;
  if (
    g &&
    (!slopeData ||
      (g.as_of >= slopeData.as_of &&
        g.checked_through >= slopeData.checked_through))
  )
    slopeData = g;
  else if (slopeData)
    slopeData = {
      ...slopeData,
      stale: true,
      status: "stale",
      reason: "Data unavailable",
    };
  slopePending = false;
  if (bundle || quarantineReason) {
    renderSlope();
    if (activeBrief && !sim) showLiveLevels(latestIntel?.as_of_et===intelligenceClose(bundle)?latestIntel:null);
    if (inspected === "slope" && $("sheet").open) updateInspection("slope");
  }
}
function shownSlope() {
  const g = slopeData;
  const day = sessions.findLast(
    (s) => s[2] <= (instant(bundle?.serverTime) || now()),
  )?.[0];
  if (!g || !day || g.as_of > day) return null;
  return day > g.checked_through
    ? { ...g, stale: true, reason: "Pending close" }
    : g;
}
function matchesCurveClose(g) {
  return !!bundle && g.core_lights !== null && g.as_of_live === bundle.lastLocked &&
    (bundle.day !== g.as_of_live || bundle.daily.results.base_me.lights === g.core_lights);
}
function liveCurveConflict(g){
  const aligned = bundle && g && !g.stale && !g.stale_days && !breadthFromCache &&
    !sim && !bundle.hold && !bundle.suspended && !bundle.offline &&
    breadth?.day === g.as_of_live && matchesCurveClose(g);
  showObservationConflict(aligned ? breadth.count : null, g?.metrics.vix_ratio, g?.cross_read_key);
}
function curveAligned(g){
  return !!bundle && !g.stale && !g.stale_days && !bundle.suspended &&
    !bundle.hold && matchesCurveClose(g);
}

const panelIndex=d=>indexByDay.get(d);
