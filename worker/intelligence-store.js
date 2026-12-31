// Bridges verified closes into a distinct, non-binding projection. No updates
// from public reads. Only the first verified reading is written to the shadow log.
async function writeIntelligenceShadow(db, record, now) {
  if (record.day < "2027-01-01") return;
  const snap = intelligenceSnapshot(record, intelEvidence);
  const c = snap.clusters;
  const flags = Object.values(c).map((v) =>
    v.stressed == null ? null : +v.stressed,
  );
  await db
    .prepare(
      "INSERT INTO intelligence_shadow_log (market_date,logged_at_utc,attention_level,cluster_a,cluster_b,cluster_c,cluster_d,joint_state,dfii10_badge,macro_json,raw_features,data_vintage,app_version,frozen_forecasts) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM intelligence_shadow_log WHERE market_date=?)",
    )
    .bind(
      record.day,
      stamp(now),
      snap.attention.level,
      ...flags,
      c.B_credit_breadth.joint_state,
      c.C_rates_bondvol.context_badge,
      JSON.stringify(snap.macro ?? null),
      ...forecastPayload(record, snap, now),
      record.day,
    )
    .run();
  await matureForecasts(db, record.day, now);
}
async function captureIntelligence(
  env,
  snap,
  revision,
  breadth,
  observations,
  now,
  getFeeds = intelligenceFeeds,
  reviewOnly = false,
) {
  const { DB: db } = env,
    day = snap.day,
    t = indexByDay.get(day);
  ensure(
    snap.locked && day > initial.day && t >= 20 && snap.inputs.day === day,
  );
  const previous = await db
    .prepare(
      "SELECT record FROM intelligence_daily WHERE day<? ORDER BY day DESC LIMIT 1",
    )
    .bind(day)
    .first();
  const prior = previous
    ? JSON.parse(previous.record)
    : { ...intelSeed.latest };
  const { results: past } = await db
    .prepare(
      "SELECT day,spy,rv FROM intelligence_daily WHERE day<? ORDER BY day DESC LIMIT 20",
    )
    .bind(day)
    .all();
  const prices = new Map([
    ...intelSeed.closes,
    ...past.map((row) => [row.day, row.spy]),
    [day, snap.inputs.spy],
  ]);
  const rv = realized20(dates.slice(t - 20, t + 1).map((d) => prices.get(d)));
  const extra = await db
    .prepare(
      "SELECT count(rv) n, count(CASE WHEN rv<=? THEN 1 END) n_lower FROM intelligence_daily WHERE day<?",
    )
    .bind(rv, day)
    .first();
  const base = intelSeed.vols;
  const rv20_pct =
    rv == null
      ? null
      : (100 * (1 + extra.n_lower + base.filter((v) => v <= rv).length)) /
        (1 + extra.n + base.length);
  const dayOf = (g) =>
    g?.status === "ok" && !g.stale && (g.as_of_live ?? g.as_of) === day
      ? g
      : null;
  const growth = dayOf(observations[0]?.growth_dollar_quad),
    triangle = dayOf(observations[1]?.corr_triangle),
    curve = dayOf(observations[2]?.vix_curve_radar),
    slope = dayOf(observations[3]?.yield_curve);
  // Observe the two-session evidence allowance independently of the
  // stricter same-day settlement rules and the separate yield-curve tile.
  const billSpread = slope?.T10Y3M;
  const billLag = t - indexByDay.get(billSpread?.date);
  const s = snap.inputs,
    r = dailyState(s).results.base_me,
    m = triangle?.metrics;
  const { macroInput, goldDistance, termDelivery, ...feeds } = await getFeeds(env, day).catch(() => ({
    iwm_status: "unavailable",
    iwm_spy: null,
    ief_worst_day: null,
    ...realYieldObservation(null, day),
  }));
  const input = {
    core_trend: +r.trend,
    core_credit: +r.credit,
    core_lights: r.lights,
    trend_diff: r.trend_diff,
    credit_spread: r.credit_spread,
    rv20: rv,
    rv20_pct,
    vix_ratio: curve?.metrics.vix_ratio ?? null,
    c06_cnt: breadth,
    vb2_alert: null,
    vix_gap: positive(s.vix) && positive(s.vixMA) ? s.vix - s.vixMA : null,
    t65: s.t65,
    move: s.move,
    move_gap: positive(s.move) && positive(s.moveMA) ? s.move - s.moveMA : null,
    t10y3m: billLag >= 0 && billLag <= 2 ? billSpread.value : null,
    spy_ief: m?.corr_spy_ief_63d ?? null,
    spy_gld: m?.corr_spy_gld_63d ?? null,
    ief_gld: m?.corr_ief_gld_63d ?? null,
    ief_worst: triangle?.downside?.IEF?.worst_mean_pct ?? null,
    xli_xlu: growth?.metrics.xli_xlu_63d_pct ?? null,
    t11_active: !!r.t11Start,
    ...feeds,
  };
  const downside=triangle?.downside?.IEF;
  if(Number.isFinite(downside?.ief_single_worst_day)){
    input.ief_worst_day=downside.ief_single_worst_day;
    input.ief_worst_date=downside.ief_worst_date;
  }else if(observations[1]?.verification?.source==="Tiingo"){
    input.ief_worst_day=input.ief_worst_date=null;
  }
  // A skipped session cannot count toward a consecutive streak. Corrections
  // recompute from the previous day, never from the first pass of this day.
  if (prior.day !== dates[t - 1])
    prior.state = {
      ...prior.state,
      up_streak: 0,
      dn_streak: 0,
      days_in_state: 0,
    };
  const record = packIntel(day, input, prior);
  const previousMacro =
    prior.day === dates[t - 1] ? macroUnpack(prior.day, prior.macro) : null;
  record.macro = macroPack(
    macroInput ?? macroSample(dates, t, {}),
    previousMacro,
  );
  const priceDates = snap.diagnostics?.price_dates ?? {};
  record.prints = {
    ...Object.fromEntries(
      [
        "spy",
        "sma",
        "epPassCount",
        "vix",
        "move",
        "moveMA",
        "vixMA",
        "y10",
        "t65",
      ].map((k) => [k, s[k] ?? null]),
    ),
    hyg: snap.diagnostics?.credit?.HYG?.end_adj ?? null,
    lqd: snap.diagnostics?.credit?.LQD?.end_adj ?? null,
    hyg_tr63: s.hyg,
    lqd_tr63: s.lqd,
    vix3m: curve?.metrics.vix3m_close ?? null,
  };
  if(Number.isInteger(breadth))record.sectorCapturedAt=stamp(now);
  record.asOf = {
    spy: priceDates.SPY,
    hyg: priceDates.HYG,
    lqd: priceDates.LQD,
    vix: priceDates["^VIX"],
    move: priceDates["^MOVE"],
    y10: priceDates["^TNX"],
    t10y3m: observations[3]?.yield_curve?.T10Y3M?.date,
    vix3m: observations[2]?.vix_curve_radar?.as_of_live,
  };
  record.asOf = JSON.parse(JSON.stringify(record.asOf));
  if (termDelivery) record.termDelivery = termDelivery;
  record.endpoints = macroInput?.endpoints ?? null;
  record.context67 = {
    gold:goldDistance??triangle?.gold_pct??null,usd:growth?.metrics.usd_up??null,
    usdDistance:growth?.metrics.uup_dist_ma126_pct??null,
    verification:growth?observations[0].verification:null,
    // Archive only crypto candles available at this NYSE close, including on early closes.
    coin:await liquidityReading(db,sessions[t][2],null).catch(()=>null),
  };
  const sourceDates = {
    ...priceDates,
    VIX3M: record.asOf.vix3m,
    T10Y3M: record.asOf.t10y3m,
  };
  record.delays = Object.entries(sourceDates)
    .filter(([id,d])=>d && (id==='T10Y3M' ? (()=>{
      let due=t-1;
      while(due>0&&typeof contextRules!=='undefined'&&contextRules.treasuryClosed(dates[due]))due--;
      return dates.slice(indexByDay.get(d)+1,due+1).filter(day=>typeof contextRules==='undefined'||!contextRules.treasuryClosed(day)).length>=2;
    })():t-indexByDay.get(d)>=2))
    .map(([id, d]) => ({
      id: id.replace(/^\^/, ""),
      as_of: d,
      lag_sessions: t - indexByDay.get(d),
      halted: true,
    }));
  if (!prior || prior.day !== dates[t - 1])
    record.prior_lights = record.prior_level = null;

  if(reviewOnly)return {...record,reviewed_at:stamp(now)};
  // Store a separate knowledge receipt only for the authorized capture, never on GET.
  // A failed receipt isolates the new advisory projection. Settlement has already finished.
  if(typeof advisory88!=="undefined" && getFeeds===intelligenceFeeds){
    try{
      record.proof88=env.HQ_ADVISORY_DISABLED==="1"?"disabled":await advisory88.capture(db,record,snap,revision,observations,macroInput?.provenance,macroInput?.providerProvenance);
    }catch{
      record.proof88="unproven";
      console.warn("Advisory evidence unavailable",day);
    }
  }
  const saved = await db
    .prepare(
      "INSERT INTO intelligence_daily(day,revision,spy,rv,record) VALUES(?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET revision=excluded.revision,spy=excluded.spy,rv=excluded.rv,record=excluded.record WHERE excluded.revision>intelligence_daily.revision",
    )
    .bind(day, revision, s.spy, rv, JSON.stringify(record))
    .run();
  const persisted = saved.meta.changes
    ? record
    : JSON.parse(
        (
          await db
            .prepare("SELECT record FROM intelligence_daily WHERE day=?")
            .bind(day)
            .first()
        ).record,
      );
  await writeIntelligenceShadow(db, persisted, now);
  return persisted;
}
// Attach display metadata to a read, never mutate the archived study.
async function evidenceClocks(db, row, revision) {
  const day = row.day;
  const detail = {
    version: "hq-close-1", engine: spec.engineVersion, session: day,
    revision: revision ?? null, dates: row.asOf || {},
    captured: null, observed: {}, inputs: {}, scores: {},
    term: { windowEnd:row.endpoints?.[1]?.as_of ?? null,
      baseline:row.endpoints?.[1]?.baseline ?? null,
      delivery:row.termDelivery ?? null }
  };
  // Only use the exact signed journal revision that produced this study.
  // Archived seed rows have no tick metadata. Never synthesize a quote time.
  // Seed and post-launch rows retain separate vintages. Static launch
  // history has a known snapshot time but no individual tick timestamps.
  const scoresOf = snap => {
    const r=dailyState(snap.inputs).results;
    return Object.fromEntries(modes.map(k=>[k,{score:r[k].score,cycle:r[k].calPts}]));
  };
  if (day===initial.day) return {...detail, captured:initial.as_of,
    inputs:{count:initial.inputs.epPassCount}, scores:scoresOf(initial)};
  if (!Number.isSafeInteger(revision) || day < initial.day) return detail;
  try {
    const raw = await db.prepare(
      "SELECT b.snapshot, j.payload FROM journal465 j JOIN book45 b ON b.row_id=j.core_id WHERE j.audit_id=? AND b.reading_date_et=?"
    ).bind(revision,day).first();
    if (!raw) return detail;
    const snap = JSON.parse(raw.snapshot), record = JSON.parse(raw.payload);
    if (record.reading_date_et !== day || record.crossCheckStatus !== "verified" ||
        !snap.locked || snap.day !== day || snap.inputs.day !== day) return detail;
    checkObservation(snap);
    const v = snap.diagnostics, selected = {};
    for(const name of ["SPY","HYG","LQD","^VIX","^MOVE","^TNX"]) {
      const at = v.observedAt?.[name] ?? (name==="^TNX"?v.tnx_at:null);
      if (v.price_dates[name]===day && at?.slice(0,10)===day && instant(at)<=instant(snap.as_of))
        selected[name]=at;
    }
    const scores = scoresOf(snap);
    return {...detail,captured:snap.as_of,observed:selected,scores,
      inputs:{count:snap.inputs.epPassCount}};
  } catch { return detail; }
}
async function intelligenceRead(env, date, now = Date.now()/1000, official=false, review=null) {
  if (
    date !== null &&
    (!/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  )
    return send({ error: "Invalid close date" }, 400);
  const db=env.DB??env;
  let row, revision;
  if(review&&review.record.day===date){row=review.record;revision=review.revision;}
  else if (date && date < initial.day) {
    const rows = await archivedIntelligence();
    row = rows.findLast((r) => r.day <= date);
  } else {
    const last = await db
      .prepare(
        "SELECT record,revision FROM intelligence_daily WHERE day<=? ORDER BY day DESC LIMIT 1",
      )
      .bind(date ?? "9999-12-31")
      .first();
    row = last ? JSON.parse(last.record) : intelSeed.latest;
    revision = last?.revision;
  }
  if (!row) return send({ error: "No historical reading" }, 404);
  if((!date||official) && !row.proof88 && !row.disputed)row=reviewed701(row,revision,now);
  const evidence=typeof advisory88!=="undefined"?await advisory88.forRow(db,row,revision,now):null;
  const denied=new Set(evidence?.rejected??[]);
  const blocked=new Set(evidence?.blocked??[]);
  if(evidence){
    // Nothing is written back. Isolate affected legs before deriving any displayed relationships.
    row=structuredClone(row);
    for(const key of denied)row.inputs[key]=null;
    if(blocked.has('small'))row.inputs.iwm_status='unavailable';
    if(blocked.has('real')&&row.macro)row.macro[6]=null;
    if(blocked.has('premium')&&row.macro)row.macro[7]=null;
    if(blocked.has('trend')||blocked.has('credit'))row.inputs.core_lights=null;
    if(row.macro)for(const [i,key] of ['real','premium','physical','commodities'].entries()){
      if(blocked.has(key))row.macro[0][i]=null;
    }
    if(row.context67)for(const [key,prop] of [['dollar','usdDistance'],['gold','gold'],['btc','coin']])
      if(blocked.has(key))row.context67[prop]=null;
  }
  const fix710=official&&!row.disputed&&!blocked.has("sectors")&&!denied.has("c06_cnt")&&reviewedSector710(row.day);
  if(fix710&&Number.isInteger(row.inputs.c06_cnt)){
    row={...row,inputs:{...row.inputs,c06_cnt:fix710.count}};
  }
  const result = intelligenceSnapshot(row, intelEvidence);
  if(fix710)result.breadth_basis=fix710.basis;
  if(evidence){
    result.eligibility=evidence;
    if(blocked.has('trend')&&result.clusters.A_trend_vol.stressed===false)result.clusters.A_trend_vol.stressed=null;
    if(blocked.has('credit')&&result.clusters.B_credit_breadth.stressed===false)result.clusters.B_credit_breadth.stressed=null;
    if(denied.size){
      result.uncertainty=true;
      result.evidence_status='INCOMPLETE_EVIDENCE';
      if(['trend','credit','percentile','volatilityCurve','sectors'].some(k=>blocked.has(k))){
        result.attention={...result.attention,uncertain:true,reason:'Missing inputs. Earlier attention cannot certify this close.'};
      }
    }
  }
  let gold=row.context67?.gold;
  if(!blocked.has("gold")&&!Number.isFinite(gold)&&row.day>=initial.day&&typeof context81!=="undefined"&&Number.isFinite(now)){
    const context=await context81.read(env,row.day,now,true).catch(()=>null);
    if(context?.day===row.day&&context.as_of&&context.allocation_authority_pct===0)
      gold=context.gold_pct;
  }
  const { results } = await db
    .prepare(
      "SELECT market_date,attention_level,cluster_a,cluster_b,cluster_c,cluster_d,joint_state,dfii10_badge,macro_json FROM intelligence_shadow_log WHERE market_date<=? ORDER BY market_date DESC LIMIT 20",
    )
    .bind(row.day)
    .all();
  const prints = results.length
    ? await forecastRows(db, results.at(-1).market_date, row.day)
    : new Map();
  const display=await evidenceClocks(db,row,revision);
  if(blocked.has('score'))display.scores={};
  return send({
    ...result,
    // Display-only observations from the exact dated row already in use.
    // Missing fields stay null. Never reprice the archive or score them again.
    display_evidence: {...display,reconstructed_at:row.reviewed_at??null},
    sector_capture_utc: row.sectorCapturedAt ?? null,
    display_coin: row.context67?.coin ?? null,
    display_inputs: {
      usd: row.context67?.usdDistance ?? null,
      gold: Number.isFinite(gold)?gold:null,
      ief_single_worst_day:row.inputs.ief_worst_day??null,
      ief_worst_date:row.inputs.ief_worst_date??null,
      btc: row.context67?.coin?.halted ? null : row.context67?.coin?.metrics?.btc_dist_ma200_pct ?? null,
      ...Object.fromEntries([
      "trend_diff","credit_spread","iwm_spy","xli_xlu","c06_cnt","rv20","rv20_pct",
      "vix_ratio","vix_gap","move","move_gap","t65","t10y3m","spy_ief","spy_gld",
      "ief_gld","ief_worst","real_yield","t11_active",
    ].map(k => [k, Number.isFinite(row.inputs[k]) || typeof row.inputs[k]==="boolean" ? row.inputs[k] : null])),
    },
    shadow_log: results.map(({ macro_json, ...r }) => ({
      ...r,
      ...prints.get(r.market_date),
      macro: macro_json ? JSON.parse(macro_json) : null,
    })),
  });
}
