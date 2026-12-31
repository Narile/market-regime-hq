const observationMeta = {
  small: {
    id: "ca242_smallcap_breadth",
    research_evidence: {
      sample: "2009-2026 (17.5y)",
      crash10_63d_stress_pct: 4.5,
      crash10_63d_calm_pct: 2.1,
      ref_sr: 1.072,
      boot_p_6040: 0.049,
    },
  },
  metal: {
    id: "ca222_dollar_gold",
    research_evidence: {
      sample: "2009-2026 (17.5y)",
      crash10_63d_q3_pct: 6.6,
      crash10_63d_other_pct: 2.1,
      ref_sr: 0.998,
      maxdd_pct: -13,
    },
  },
  coin: {
    id: "ca542_btc_liquidity",
    sample_badge: liquiditySample,
    research_evidence: {
      sample: "2015-2026 (11.7y)",
      crash10_63d_stress_pct: 8.3,
      crash10_63d_calm_pct: 2.1,
      fwd63_spread_pct: 2.76,
      fy2022_pct: -3.3,
    },
  },
};
function goldAverage67(series, day) {
  const t = indexByDay.get(day);
  if (!(t >= 125)) return null;
  const vals = dates.slice(t - 125, t + 1).map((d) => series?.get(d));
  if (!vals.every(positive)) return null;
  const ticks = vals.map(decimal);
  const unit = ticks.reduce((u, [, d]) => (d > u ? d : u), 1n);
  const total = ticks.reduce((sum, [v, d]) => sum + v * (unit / d), 0n);
  const [n, d] = ticks.at(-1);
  return fraction(100n * (n * (unit / d) * 126n - total), total);
}
async function cryptoYahoo67() {
  const r = await fetchVendor(
    "https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?range=2y&interval=1d",
  );
  return r.json();
}
async function cachedBars67(db, now, load) {
  const utc = stamp(now).slice(0, 10);
  let bars = contextSeed.bars.filter(([day]) => day < utc);
  try {
    const row = await db
      .prepare("SELECT * FROM liquidity670 WHERE id=1")
      .first();
    if (row?.latest >= bars.at(-1)?.[0])
      bars = JSON.parse(row.bars).filter(([day]) => day < utc);
    const last = bars.at(-1)?.[0];
    if (
      !load ||
      !last ||
      (last >= dateShift67(utc, -1) && !(load.preferTiingo && bars.at(-1)[2]!=="Tiingo Crypto")) ||
      (row && now - row.checked < 1800)
    )
      return bars;
    // A leased refresh prevents fan-out. Keep the previous complete window on failure.
    const lease = await db
      .prepare(
        "INSERT INTO liquidity670 (id,checked,latest,bars) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET checked=excluded.checked WHERE checked=? AND checked<=?",
      )
      .bind(now, last, JSON.stringify(bars), row?.checked ?? -1, now - 1800)
      .run();
    if (!lease.meta.changes) return bars;
    const value=await load();
    const native=value?.complete;
    const next=native??completeCoinBars(value,utc);
    if(!next.length||next.at(-1)[0]<last||(!native&&next.at(-1)[0]===last))return bars;
    // Switch providers as one whole window. A partial Yahoo response must
    // never be appended to a Tiingo moving average.
    const changing=bars.at(-1)[2]==="Tiingo Crypto"&&!native;
    if(changing && (next.length<410||next.slice(-410).some(([d],i)=>d!==dateShift67(utc,i-410))))return bars;
    const merged=native??[...new Map([...(changing?[]:bars), ...next])]
      .sort(([a],[b])=>a.localeCompare(b)).slice(-410);
    // A truncated response must not erase the previous computable reading.
    const day = sectorDay(now);
    const series = coinSeries(
      dates.slice(indexByDay.get(day) - 279, indexByDay.get(day) + 1),
      merged,
    );
    if (!series.length) return bars;
    await db
      .prepare(
        "UPDATE liquidity670 SET latest=?,bars=? WHERE id=1 AND checked=? AND latest<=?",
      )
      .bind(merged.at(-1)[0], JSON.stringify(merged), now, merged.at(-1)[0])
      .run();
    return merged;
  } catch {
    return bars;
  }
}
async function liquidityReading(db, now, load = null, officialDay=null) {
  const through = officialDay??sectorDay(now),
    utc = stamp(now).slice(0, 10);
  const bars = await cachedBars67(db, now, load);
  if (!through || !bars.length) return null;
  const calendar = dates.filter((d) => d <= through && d >= bars[0][0]);
  const reading = visibleLiquidity(
    coinSeries(calendar, bars),
    bars.at(-1)[0],
    utc,
    through,
  );
  if(reading)reading.source=bars.find(b=>b[0]===reading.bar_date_utc)?.[2]??"Yahoo Finance";
  return reading;
}
// These inputs are captured by the existing verified-close work. There are no
// separate price requests or cross-checks from either ETF endpoint.
async function etfPanel67(env, now, key,edition=null) {
  const through = edition?.day??sectorDay(now);
  if (!through || through < contextSeed.latest.day) return null;
  const current = key === "metal" ? edition?.panels["growth-dollar"]??await growthReading(env, now) : null;
  const g = current?.growth_dollar_quad;
  const items = [
    {
      ...contextSeed.latest,
      usdDistance: growthSeed.growth_dollar_quad.metrics.uup_dist_ma126_pct,
      verification: growthSeed.verification,
    },
    contextSeed.month,
  ];
  if (through > contextSeed.latest.day) {
    const filter = key === "small" ? "$.inputs.iwm_spy" : "$.context67.gold";
    const rows = await env.DB.prepare(
      "SELECT record,revision FROM intelligence_daily WHERE day<=? AND (json_extract(record,?) IS NOT NULL OR day=?) ORDER BY day DESC LIMIT 36",
    )
      .bind(through, filter, through)
      .all();
    const proofs=typeof sourceBatch88==="function"&&rows.results.some(x=>JSON.parse(x.record).proof88)
      ?await sourceBatch88(env.DB,contextSeed.latest.day,through,now):new Map();
    for (const { record,revision } of rows.results) {
      const original=JSON.parse(record),r=original.proof88?original:reviewed701(original,revision,now),proof=proofs.get(r.day);
      if(original.disputed||edition&&original.day===through&&revision!==edition.revision)continue;
      if(r.proof88&&(!proof||proof.disputed||!advisory88.matches(proof,r.proof88)||
        (key==="small"?["small"]:["gold","dollar"]).some(k=>proof.blocked.includes(k))))continue;
      items.push({ day: r.day, small: r.inputs.iwm_spy, ...r.context67 });
    }
  }
  items.sort((a, b) => b.day.localeCompare(a.day));
  const live = items.find((x) =>
    key === "small"
      ? Number.isFinite(x.small)
      : Number.isFinite(x.gold) &&
        (x.day === g?.as_of_live || Number.isFinite(x.usdDistance)),
  );
  if (!live) return null;
  const lag = indexByDay.get(sectorDay(now)) - indexByDay.get(live.day);
  const month = items.find(
    (x) =>
      x.day <= live.day &&
      isME(x.day) &&
      (key === "small"
        ? Number.isFinite(x.small)
        : Number.isFinite(x.gold) && typeof x.usd === "boolean"),
  );
  if (key === "small")
    return smallPanel(
      live.day,
      live.small,
      month && { day: month.day, change: month.small },
      lag,
    );
  const same = g?.as_of_live === live.day;
  const dollar = same
    ? g.metrics
    : { usd_up: live.usd, uup_dist_ma126_pct: live.usdDistance };
  // Never pair a newer dollar observation with an older gold session.
  const end = month && {
    day: month.day,
    quad: goldQuad(
      month.day === live.day ? dollar.usd_up : month.usd,
      month.gold,
    ),
  };
  return {
    ...metalPanel(live.day, dollar, live.gold, end, lag),
    verification: uupEvidence(same ? current.verification : live.verification, dollar.uup_dist_ma126_pct),
  };
}
async function researchResponse67(env, now, key,edition=null) {
  let result;
  try {
    result =
      key === "coin"
        ? await liquidityReading(env.DB, now, coinLoader(env,now),edition?.day)
        : await etfPanel67(env, now, key,edition);
  } catch {
    result = null;
  }
  return send({
    ...contextOnly,
    ...observationMeta[key],
    ...(result ?? {
      as_of_live: null,
      halted: true,
      metrics: null,
      status: "unavailable",
    }),
  });
}
