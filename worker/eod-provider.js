// Capture raw ETF evidence *before* the primary decoder discards partial bars.
// Only the two relevant dates and price fields are kept. Never persist URLs,
// request headers, arbitrary vendor messages or authentication data.
async function closingYahooEvidence(symbol, day, priorDay, now, log, repeat, meter, alternateHost=false) {
  const range = symbol === "SPY" ? "4y" : sectorSymbols.includes(symbol) ? "2y" : "6mo";
  const query = repeat
    ? "period1=" +
      (sessions[indexByDay.get(priorDay)][1] - 3600) +
      "&period2=" +
      (sessions[indexByDay.get(day)][2] + 3600)
    : "range=" + range;
  const host = repeat||alternateHost ? "query2" : "query1";
  const url = (
    "https://" +
      host +
      ".finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(symbol) +
      "?" +
      query +
      "&interval=1d&includeAdjustedClose=true&events=div%2Csplits"
  );
  const res = meter ? await meter.yahoo(url,symbol) : await fetchVendor(url);
  const payload = await res.json();
  const r = payload.chart.result[0];
  ensure(r.meta.symbol === symbol);
  const endpoint = res.url?.startsWith("https://query2.finance.yahoo.com/")
    ? "query2"
    : host;
  const i = r.timestamp.length - 1;
  const marks = r.timestamp.flatMap((at, j) => {
    const date = iso(at);
    if (date !== day && date !== priorDay) return [];
    const raw = r.indicators?.quote?.[0]?.close?.[j];
    const adj = r.indicators?.adjclose?.[0]?.adjclose?.[j];
    return [
      {
        provider: "Yahoo Finance",
        endpoint,
        request: repeat ? "alternate" : "primary",
        symbol,
        day: date,
        bar_at: stamp(at),
        observed_at: stamp(now),
        // Research eligibility only. Never change a verification outcome.
        ...(symbol==="SPY" ? {split_checked: r.events?.splits===undefined ||
          (r.events.splits&&!Array.isArray(r.events.splits)&&typeof r.events.splits==="object" && Object.values(r.events.splits).every(event=>
            Number.isSafeInteger(event?.date)&&event.date>0&&event.date<now&&iso(event.date)<priorDay))} : {}),
        close: Number.isFinite(raw) ? raw : null,
        adj: Number.isFinite(adj) ? adj : null,
        status:
          raw === null && adj === null
            ? "blank"
            : positive(raw) && positive(adj) && at <= now
              ? "complete"
              : "incomplete",
      },
    ];
  });
  log.push(...marks);
  // A usable raw trend or adjusted return can contradict even when
  // the decoder must reject the quote pair. Never promote partial bars.
  if(meter&&coreSymbols.includes(symbol)&&meter.last(symbol)?.reason==="partial")
    primary717.partialSignal(meter.last(symbol),r,now);
  const rows = decodePrices(payload, symbol);
  const today = i >= 0 && iso(r.timestamp[i]) === day ? marks.at(-1) : null;
  return { rows, today, endpoint };
}

// Only an authenticated verification job receives this capability. A URL,
// request header or owner reading the dashboard cannot reserve a comparison.
const verificationRun = Symbol("scheduled closing verification");
async function publishedCheck(env, now) {
  const db = env.DB, day = sectorDay(now);
  if (!env.TIINGO_API_KEY?.trim()) return {day,state:"unconfigured"};
  const due = ledgerSlot(day, now);
  const q = await cachedCheck(db,day,Math.max(checkSlot(day,now),due));
  if (!q) return {day,state:due?"single":"waiting"};
  if (q.slot < due && day!==initial.day) return {day,state:"single"};
  // Retain the original failed comparison for closeContinuity. An old
  // undated or partially validated result cannot turn the badge green.
  if (q.state==="verified" || q.state==="warning") {
    try {
      validateComparison(q,day,now);
      if (q.slot===2 && !q.yahoo_lineage && !q.yahoo_reuse)
        return {...q,yahoo_provenance_unknown:true};
    } catch (err) {
      return {day,state:"single",slot:q.slot,quarantine:err.invalidPayload?err.message:"ETF evidence"};
    }
  }
  return q;
}
async function eodCheck(env, now, ctx) {
  if (!env[verificationRun]) return publishedCheck(env,now);
  const day = sectorDay(now),
    slot = checkSlot(day, now);
  const db = env.DB,
    priorDay = dates[indexByDay.get(day) - 1];
  const observed = {},
    observations = {},
    yahooPrints = {},
    unresolved = new Set(),
    reused = [];
  const primary=await primary717.enabled(db,day);
  const frames={},secondary={};
  let previous=primary&&slot===2?await cachedCheck(db,day,1):null;
  if(primary&&slot===2&&!previous){
    const rows=await db.prepare("SELECT detail FROM hq_leg_attempts WHERE day=? AND slot=1").bind(day).all();
    if(rows.results.length){
      previous=rows.results.map(x=>JSON.parse(x.detail).settlement_trace).find(Boolean);
      ensure(previous?.day===day&&previous.slot===1&&Array.isArray(previous.signal_history)&&
        instant(previous.checked_at)<now,"Unresolved first comparison");
    }
  }
  const meter=vendors91.tracker(db,day,slot,priorDay,now);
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
  // Use the same response for the primary history and the dated check.
  // Validate the whole native adjustment window, including issuer actions.
  async function tiingo(url,opts){
    const r=await meter.tiingo(url,opts);
    const rows=await r.json();
    const k=new URL(url).pathname.split("/")[3];
    const dates=rows.map(v=>v.date.slice(0,10));
    ensure(rows.every((v,i)=>indexByDay.has(dates[i])&&Number.isFinite(instant(v.date))&&
      (!v.ticker||v.ticker.toUpperCase()===k)&&positive(v.close)&&positive(v.adjClose)&&
      Number.isFinite(v.divCash)&&v.divCash>=0&&v.splitFactor===1&&(!i||dates[i]>dates[i-1])));
    const bars=rows.map((v,j)=>[dates[j],v.close,v.adjClose,v.divCash,v.splitFactor]);
    if(coreSymbols.includes(k)){
      frames[k]=primary717.history(k,day,bars.slice(-dailyFeeds.calendar(k,day).length));
    }else{
      const v=rows.at(-1);
      ensure(dates.at(-1)===day);
      frames[k]=new Map([[day,{close:v.close,adj:v.adjClose,div:v.divCash}]]);
    }
    return {status:200,json:async()=>rows};
  }
  class ClosingYahoo extends YahooProvider {
    async getEquityHistory(symbol, date) {
      if (date !== day) return super.getEquityHistory(symbol, date);
      const log = (observations[symbol] = []);
      const read = (repeat,alternate=false) =>
        closingYahooEvidence(symbol, day, priorDay, now, log, repeat, meter,alternate);
      let first=await read(false).catch(()=>null);
      // A transport failure gets the same full history from the other Yahoo
      // host within the existing retry budget, never a Tiingo stand-in.
      if(!first && await meter.retry(symbol))first=await read(false,true).catch(()=>null);
      if(!first){unresolved.add(symbol);return new Map();}
      const {rows,today,endpoint}=first;
      const prior = rows.get(priorDay);
      const withhold = () => {
        unresolved.add(symbol);
        rows.delete(day);
        return rows;
      };
      // Build the decision inputs from this request's entire history. A
      // reused ETF quote is never eligible as a fresh decision observation.
      const fresh = () => {
        if(primary)secondary[symbol]=rows;
        if (coreSymbols.includes(symbol)) {
          try {
            yahooPrints[symbol] = observedPrint(symbol, rows, day, stamp(now));
          } catch {
            // An incomplete lookback cannot verify the decision.
          }
        }
        return rows;
      };
      const ready=()=>{
        if(slot===1&&valid(prior,priorDay))observed[symbol]=[prior,rows.get(day)];
        return fresh();
      };
      if(today?.status==='complete')return ready();
      // An empty date is not a blank print. Only a new same-provider bar may
      // fill an absent date. Compare yesterday before using a short response.
      if(!valid(prior,priorDay)||endpoint!=='query1')return withhold();
      const actions=meter.last(symbol)?.action_vintage?.dividends;
      while(await meter.retry(symbol)){
        const attempt=await read(true).catch(()=>null);
        if(!attempt)continue;
        const previous=attempt.rows.get(priorDay);
        if(!valid(previous,priorDay)||previous.close!==prior.close||previous.adj!==prior.adj||
           JSON.stringify(actions)!==JSON.stringify(meter.last(symbol)?.action_vintage?.dividends)){
          meter.last(symbol).reason='conflicting_quote';return withhold();
        }
        if(today&&today.status!=='blank'||attempt.today?.status==='incomplete')return withhold();
        if(attempt.today?.status==='complete'){
          rows.set(day,attempt.rows.get(day));return ready();
        }
        if(today?.status==='blank'&&attempt.today?.status==='blank'&&slot===2)break;
      }
      if(slot!==2||today?.status!=='blank'||meter.last(symbol)?.reason!=='blank'||meter.last(symbol)?.venue!=='query2')return withhold();
      if(primary)return withhold();
      saved ??= firstBars().catch(() => null);
      const pair = (await saved)?.bars?.[symbol];
      if (
        !Array.isArray(pair) ||
        !valid(pair[0], priorDay) ||
        !valid(pair[1], day) ||
        pair[0].close !== prior.close ||
        pair[0].adj !== prior.adj
      )
        return withhold();
      rows.set(day, pair[1]);
      reused.push(symbol);
      return rows;
    }
  }
  async function attachSource(q) {
    q.yahoo_observations = observations;
    q.yahooPrints = yahooPrints;
    for (const [symbol, marks] of Object.entries(observations))
      if (
        marks.some((x) => x.status === "incomplete") &&
        q.missing.includes(symbol)
      )
        unresolved.add(symbol);
    q.yahoo_unresolved = [...unresolved].sort();
    if(primary){
      primary717.classify(q,frames,secondary,meter,previous);
      if(env.primaryFrames)Object.assign(env.primaryFrames,frames);
    }
    if (q.slot !== 2){await meter.persist(q);return q;}
    const observed_at = reused.length ? (await saved).at : q.checked_at;
    const lineage = {
      provider: "Yahoo Finance",
      observed_at:primary&&q.yahoo_missing.length===12?null:observed_at,
      compared_at: q.checked_at,
      symbols: reused.slice().sort(),
    };
    q.yahoo_lineage = lineage;
    if (reused.length) q.yahoo_reuse = lineage;
    await meter.persist(q);
    return q;
  }
  const result = await etfModuleWith(ClosingYahoo, attachSource, primary?tiingo:meter.tiingo).eodCheck(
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
