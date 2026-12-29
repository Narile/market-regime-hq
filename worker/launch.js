// Keep the vendor's daily bar timestamp distinct from the time HQ saw it.
function observedPrint(symbol, rows, day, at) {
  const i = indexByDay.get(day),
    q = rows.get(day);
  ensure(
    positive(q?.close) && positive(q.adj) && q.bar_at?.slice(0, 10) === day,
  );
  const print = {
    symbol,
    day,
    source: rows.source,
    bar_at: q.bar_at,
    observed_at: at,
    close: q.close,
    adjClose: q.adj,
  };
  if (symbol === "SPY") return { ...print, ...verificationTrend(rows, i) };
  const start = dates[i - 63],
    prior = rows.get(start);
  ensure(positive(prior?.adj));
  return {
    ...print,
    start,
    start_adj: prior.adj,
    start_close: prior.close,
    start_bar_at: prior.bar_at,
    end_adj: q.adj,
    return_pct: roc(q.adj, prior.adj),
  };
}
function nearTieEvidence(snap, q) {
  ensure(
    q?.day === snap.day && [1, 2].includes(q.slot),
    "NEAR-TIE · Awaiting dual quotes",
  );
  return {
    day: snap.day,
    slot: q.slot,
    yahoo: snap.diagnostics.yahoo_prints,
    tiingo: q.tiingoPrints,
    comparison_status: comparisonEvidenceStatus(snap.inputs, {
      yahoo: snap.diagnostics.yahoo_prints,
      tiingo: q.tiingoPrints,
    }),
  };
}
function verifyTie(snap, evidence, now) {
  const { day, inputs: s } = snap;
  const missing = "NEAR-TIE · Both dated vendor prints required";
  ensure(evidence?.day === day && (isME(day) || snap.locked), missing);
  const readings = [];
  for (const [source, prints] of [
    ["Yahoo Finance", evidence.yahoo],
    ["Tiingo EOD", evidence.tiingo],
  ]) {
    for (const symbol of coreSymbols) {
      const p = prints?.[symbol];
      ensure(
        p?.symbol === symbol &&
          p.day === day &&
          p.source === source &&
          positive(p.close) &&
          positive(p.adjClose) &&
          instant(p.observed_at) >= sessions[indexByDay.get(day)][2] + 900 &&
          instant(p.observed_at) <= now &&
          instant(p.bar_at) <= instant(p.observed_at) &&
          p.bar_at.slice(0, 10) === day,
        missing,
      );
      if (symbol === "SPY")
        ensure(p.spy === p.close && positive(p.sma), missing);
      else
        ensure(
          p.start === dates[indexByDay.get(day) - 63] &&
            positive(p.start_adj) &&
            p.end_adj === p.adjClose &&
            p.return_pct === roc(p.end_adj, p.start_adj),
          missing,
        );
    }
    const { SPY, HYG, LQD } = prints;
    const raw = {
      spy: SPY.close,
      sma: SPY.sma,
      hyg: HYG.return_pct,
      lqd: LQD.return_pct,
    };
    if (source === "Yahoo Finance")
      ensure(
        Object.keys(raw).every((k) => s[k] === raw[k]) &&
          ["HYG", "LQD"].every((k) =>
            ["start_adj", "end_adj"].every(
              (field) => prints[k][field] === snap.diagnostics.credit[k][field],
            ),
          ),
        missing,
      );
    readings.push({
      source,
      trend_diff: percentChange(raw.spy, raw.sma),
      credit_spread: adjustedSpread(raw.hyg, raw.lqd),
      epPct: SPY.epPct,
    });
  }
  const [primary, secondary] = readings;
  const dispute = thresholdDispute(primary, secondary);
  if (
    dispute ||
    (isME(day) &&
      dailyState(s).results.base_me.near_tie &&
      (primary.trend_diff >= 0 !== secondary.trend_diff >= 0 ||
        primary.credit_spread > 0 !== secondary.credit_spread > 0))
  )
    throw Object.assign(new Error(mismatchMessage), {
      code: "POLARITY",
      details: { primary, secondary, dispute, near_tie_quotes: evidence },
    });
  return true;
}
// Compare each independent price history with the ORIGINAL locked rule
// outcome. Agreement between two revised feeds cannot ratify a changed lock.
function reviewDecision(snap, q, now) {
  const {day, inputs} = snap;
  const read = (values, source) => {
    const {trend, credit, trend_diff, credit_spread, projected_share_pct} = model(values, "base_me");
    return {source, trend, credit, trend_diff, credit_spread, projected_share_pct,
      epPct: values.epPct, epPassCount: values.epPassCount};
  };
  const original = read(inputs, "Locked close");
  const missing = [], changed = [];
  const fresh = (source, prints) => {
    const bad = [];
    for (const symbol of coreSymbols) {
      const p = prints?.[symbol];
      const quote = q.checks?.find(x => x.symbol === symbol);
      if (!p || p.symbol !== symbol || p.day !== day || p.source !== source ||
          !positive(p.close) || !positive(p.adjClose) ||
          p.observed_at !== q.checked_at || !(instant(q.checked_at) <= now) ||
          checkSlot(day, instant(q.checked_at)) !== q.slot ||
          !(instant(p.bar_at) <= instant(q.checked_at)) || p.bar_at.slice(0,10) !== day ||
          (source === "Yahoo Finance"
            ? quote?.yahooDate !== day || quote.yahooSource !== source ||
              q.yahoo_reuse?.symbols?.includes(symbol) || q.yahoo_unresolved?.includes(symbol)
            : quote?.tiingoDate !== day || quote.tiingoSource !== source || quote.status !== 200) ||
          (symbol === "SPY" ? !positive(p.sma) || p.spy !== p.close :
            p.start !== dates[indexByDay.get(day)-63] || !positive(p.start_adj) ||
            !positive(p.start_close) || p.start_bar_at?.slice(0,10) !== p.start ||
            !Number.isFinite(instant(p.start_bar_at)) || p.end_adj !== p.adjClose ||
            !Number.isFinite(p.return_pct) || p.return_pct !== roc(p.end_adj,p.start_adj))) {
        bad.push(symbol);
      }
    }
    if (bad.length) {
      missing.push(source + " · " + bad.join(", "));
      return null;
    }
    const {SPY, HYG, LQD} = prints;
    const outcome = read({...inputs, spy:SPY.close, sma:SPY.sma,
      epPct:SPY.epPct, epPassCount:SPY.epPassCount,
      hyg:HYG.return_pct, lqd:LQD.return_pct}, source);
    for (const k of ["trend","credit","projected_share_pct"])
      if (outcome[k] !== original[k]) changed.push(source + " · " +
        (k === "projected_share_pct" ? "target" : k));
    return outcome;
  };
  const yahoo = fresh("Yahoo Finance",q.yahooPrints);
  const tiingo = fresh("Tiingo EOD",q.tiingoPrints);
  const priceIssues = coreSymbols.filter(k => {
    const row = q.checks?.find(x=>x.symbol===k);
    return !row || !sameSession(row,day) || !Number.isFinite(row.bps) ||
      row.bps > 10 || row.divergent || row.pending?.length !== 0;
  });
  return {original, yahoo, tiingo, changed, missing, priceIssues,
    checked_at:q.checked_at ?? null, recorded_at:stamp(now),
    status:changed.length ? "review" : missing.length ? "incomplete" :
      priceIssues.length ? "review" : "verified"};
}
async function recordTie(db, snap, q, now) {
  const evidence = nearTieEvidence(snap, q);
  const decision = isME(snap.day) ? reviewDecision(snap, q, now) : null;
  if (decision) {
    evidence.decision_review = decision;
    evidence.fresh_yahoo = q.yahooPrints ?? {};
    evidence.yahoo_observations = Object.fromEntries(coreSymbols.map(k =>
      [k, q.yahoo_observations?.[k] ?? []]));
  }
  let error = null;
  try {
    verifyTie(snap, evidence, now);
  } catch (e) {
    if (e.code !== "POLARITY" && (!decision || decision.status === "verified")) throw e;
    error = e;
  }
  if (decision && decision.status !== "verified") {
    // Preserve an absent vendor as null in the review. Only populated
    // observations may appear in the compact discrepancy summary.
    const baseline = decision.original;
    const candidate = [decision.yahoo, decision.tiingo].find(x =>
      x && (x.trend !== baseline.trend || x.credit !== baseline.credit))
      ?? decision.yahoo ?? decision.tiingo;
    const secondary = candidate && Number.isFinite(candidate.epPct) ? candidate : baseline;
    error = Object.assign(new Error(mismatchMessage), { code:"POLARITY", details:{
      primary:baseline, secondary, dispute:thresholdDispute(baseline,secondary),
      decision_review:decision, near_tie_quotes:evidence,
    }});
  }
  const coreOK = coreSymbols.every((k) => {
    const row = q.checks?.find((x) => x.symbol === k);
    return sameSession(row, snap.day) && row.bps <= 10 && !row.pending.length;
  });
  await db
    .prepare(
      "INSERT OR IGNORE INTO tie_evidence465(day,slot,checked_at,status,quotes) VALUES(?,?,?,?,?)",
    )
    .bind(
      snap.day,
      q.slot,
      stamp(now),
      decision?.status === "incomplete" ? "pending" : error ? "disagreement" : coreOK ? "agreed" : "pending",
      JSON.stringify(evidence),
    )
    .run();
  if (error) {
    await db
      .prepare(
        "INSERT INTO discrepancies46(day,detected,details) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET detected=excluded.detected,details=excluded.details,reviewed=NULL,reason=NULL",
      )
      .bind(snap.day, now, JSON.stringify(error.details))
      .run();
    throw error;
  }
  ensure(coreOK, "NEAR-TIE · Core vendor check pending");
  snap.diagnostics.near_tie_quotes = evidence;
}
async function verifyObservation(env, snap, now, review = false) {
  validateInputs(snap.inputs, snap.diagnostics, snap.day);
  checkObservation(snap);
  check(
    instant(snap.as_of) <= now &&
      instant(snap.as_of) >=
        sessions[indexByDay.get(snap.day)][snap.locked ? 2 : 1] +
          (snap.locked ? 900 : 0),
    "observation timestamp",
  );
  if (!snap.locked) return;
  if (!isME(snap.day)) {
    if (review)
      await recordTie(
        env.DB,
        snap,
        await cachedCheck(env.DB, snap.day, 2),
        now,
      );
    return;
  }
  ensure(now < fillTime(snap.day), "NEAR-TIE · Execution window passed");
  await env.DB.prepare(
    "INSERT OR IGNORE INTO staged465(day,snapshot) VALUES(?,?)",
  )
    .bind(snap.day, JSON.stringify(snap))
    .run();
  ensure(
    checkSlot(snap.day, now) > 0 || et(now).day > snap.day,
    "NEAR-TIE · Awaiting Tiingo EOD confirmation",
  );
  const q =
    sectorDay(now) === snap.day
      ? await eodCheck(env, now)
      : await cachedCheck(env.DB, snap.day, 2);
  await recordTie(env.DB, snap, q, now);
}

// One proof for operational copy and for the cutoff. An initial comparison,
// an empty claim or an unlinked receipt is never final authorization.
function reconciledClose(proof) {
  return !!(proof?.reconciled && proof.ledger_matched &&
    proof.decision_status==="verified" && proof.coverage?.length===12 &&
    twelve.every(k=>proof.coverage.includes(k)) && !proof.yahoo_unresolved?.length);
}
// The official book is a positive list. A lock, a first comparison, absence
// of a dispute, or even a receipt for another revision cannot confer authority.
// Select both latest revisions and their final evidence in ONE database read.
async function officialBook(db, now, through=et(now).day) {
  const {results}=await db.prepare(`
    WITH chosen AS (
      SELECT reading_date_et, mode, MAX(row_id) id FROM book45
      WHERE reading_date_et IN (SELECT reading_date_et FROM book45 WHERE decision=1 AND reading_date_et<=?)
      GROUP BY reading_date_et,mode
    ), runs AS (
      SELECT market_date, COUNT(*) n, MAX(status) status, MAX(run_at_et) run_at_et,
        MAX(symbols_verified) symbols_verified FROM receipts465
      WHERE job_name='correction_verification' AND status NOT IN ('skipped','outside_window') GROUP BY market_date
    )
    SELECT b.*, chosen.reading_date_et day, a.payload mark, a.audit_id revision,
      a.row_sha256 seal, a.previous_sha256 parent, c.claimed_at,c.completed, r.n,r.status,r.run_at_et,
      r.symbols_verified, x.payload comparison,
      EXISTS(SELECT 1 FROM discrepancies46 d WHERE d.day=chosen.reading_date_et AND d.reviewed IS NULL) disputed,
      (SELECT MAX(j.audit_id) FROM journal465 j WHERE j.core_id=chosen.id) latest_revision
    FROM chosen LEFT JOIN ledger46 b ON b.row_id=chosen.id
    LEFT JOIN audit465 a ON a.core_id=chosen.id AND a.slot=2
    LEFT JOIN correction_delivery c ON c.market_date=chosen.reading_date_et
    LEFT JOIN runs r ON r.market_date=chosen.reading_date_et
    LEFT JOIN eod_checks x ON x.day=chosen.reading_date_et AND x.slot=2
    ORDER BY day DESC,chosen.id
  `).bind(through).all();
  const days=new Map(), accepted=new Map();
  for(const row of results){
    if(!days.has(row.day))days.set(row.day,[]);
    days.get(row.day).push(row);
  }
  for(const [day,pair] of days){
    try{
      if(await finalPair(day,pair,now))accepted.set(day,pair);
    }catch(error){
      // Malformed evidence withholds this vintage. Database read errors above
      // must propagate, never silently degrade a holding to a default.
      if(!(error.invalidPayload || error instanceof SyntaxError || error instanceof TypeError))throw error;
    }
  }
  return {days,accepted};
}
async function finalPair(day,pair,now) {
  const [base,extra]=pair;
  if(pair.length!==2 || !indexByDay.has(day)||!isME(day)||base.disputed||base.n!==1||
    base.status!=="verified"||!base.completed||!base.comparison||!base.mark||!extra.mark||
    extra.previous_sha256!==base.row_sha256||extra.row_id!==base.row_id+1||
    extra.parent!==base.seal||extra.revision!==base.revision+1)return false;
  const done=JSON.parse(base.completed),q=JSON.parse(base.comparison);
  const within=(iso,start)=>{
    const t=instant(iso);
    if(!(t<=now&&t<fillTime(day))||et(t).day!==day)return false;
    const clock=eodClock.format(new Date(t*1000));
    return clock>=start && clock<"21:30";
  };
  if(!within(base.claimed_at,scheduledJobs.correction_verification)||
    !sameCorrection(day,base.claimed_at,done.receipt,base)||done.ledger_head!==extra.seal||
    done.resolution!=="verified"||done.decision_status!=="verified"||
    !Array.isArray(done.coverage)||done.coverage.length!==12||!twelve.every(k=>done.coverage.includes(k))||
    ["missing","pending","divergent","yahoo_unresolved"].some(k=>done[k]?.length||q[k]?.length)||
    done.checked_at!==q.checked_at||q.slot!==2||q.state!=="verified"||!within(q.checked_at,"20:00"))return false;
  validateComparison(q,day,now);
  const checks=provenance(q,day,now).etfChecks;
  let inputs;
  for(const [i,b] of pair.entries()){
    const mark=JSON.parse(b.mark),snap=JSON.parse(b.snapshot),s=snap.inputs;
    const locked=instant(b.write_timestamp_utc);
    if(b.mode!==modes[i]||b.decision!==1||b.reading_date_et!==day||b.latest_revision!==b.revision||
       b.row_sha256!==await digestRow(b,b.previous_sha256)||mark.row_id!==b.revision||
       mark.previous_sha256!==b.parent||b.seal!==await auditHash(mark)||
       mark.mode!==b.mode||mark.reading_date_et!==day||mark.source!=="locked_core"||
       mark.coreRowId!==b.row_id||mark.coreSha256!==b.row_sha256||mark.corePreviousSha256!==b.previous_sha256||
       mark.coreWriteUtc!==b.write_timestamp_utc||mark.checkSlot!==2||mark.checkedAt!==q.checked_at||
       mark.crossCheckStatus!=="verified"||mark.etfChecks!==checks||
       !within(mark.write_timestamp_utc,"20:00")||!(locked>=sessions[indexByDay.get(day)][2]+900&&
       locked<=instant(q.checked_at)&&instant(q.checked_at)<=instant(mark.write_timestamp_utc))||
       !snap.locked||snap.day!==day||s.day!==day||mark.spy_close!==s.spy||mark.sma200!==s.sma||
       mark.ep_pct_126d!==s.epPct||mark.hyg_63d_tr!==s.hyg||mark.lqd_63d_tr!==s.lqd||
       !coreSymbols.every(k=>snap.diagnostics.price_dates[k]===day)||
       (i && inputs!==JSON.stringify(s)))return false;
    inputs=JSON.stringify(s);
    validateInputs(s,snap.diagnostics,day);
    const proof=JSON.parse(mark.near_tie_quotes),review=proof.decision_review;
    try { verifyTie(snap,proof,now); } catch { return false; }
    const expected=reviewDecision(snap,q,instant(review.recorded_at));
    if(proof.day!==day||proof.slot!==2||expected.status!=="verified"||
       !within(review.recorded_at,"20:00")||JSON.stringify(review)!==JSON.stringify(expected)||
       JSON.stringify(proof.fresh_yahoo)!==JSON.stringify(q.yahooPrints)||
       JSON.stringify(proof.tiingo)!==JSON.stringify(q.tiingoPrints)||
       JSON.stringify(proof.yahoo)!==JSON.stringify(snap.diagnostics.yahoo_prints))return false;
    const result=model(s,b.mode),target=result.projected_share_pct;
    if(!shareValid(target)||target!==b.projected_share_pct||target!==mark.projected_share_pct||
       !["trend","credit","projected_share_pct"].every(k=>result[k]===snap.recorded?.[k]))return false;
    for(const p of [q.yahooPrints,q.tiingoPrints]){
      const test=model({...s,spy:p.SPY.close,sma:p.SPY.sma,epPassCount:p.SPY.epPassCount,
        epPct:p.SPY.epPct,hyg:p.HYG.return_pct,lqd:p.LQD.return_pct},b.mode);
      if(!Number.isInteger(p.SPY.epPassCount)||p.SPY.epPassCount<0||p.SPY.epPassCount>126||
        test.trend!==result.trend||test.credit!==result.credit||test.projected_share_pct!==target)return false;
    }
  }
  return true;
}
async function provenHandoff(db) {
  const rows=(await db.prepare("SELECT * FROM journal465 WHERE core_id IS NULL ORDER BY audit_id").all()).results;
  if(rows.length!==2)return false;
  for(const [i,row] of rows.entries()){
    let s;
    try {s=JSON.parse(row.payload);}catch{return false;}
    const expected=i?parallelHandoff:handoff;
    if(!s||(!i&&(row.audit_id!==0||row.previous_sha256!==genesis))||s.row_id!==row.audit_id||
      s.previous_sha256!==row.previous_sha256||await auditHash(s)!==row.row_sha256||
      !["mode","source","entryType","reading_date_et","decision_date_et","effectiveFrom",
      "next_decision_date_et","share_in_force_pct"].every(k=>s[k]===expected[k]))return false;
  }
  return true;
}
async function closingLabels(db,now) {
  const {accepted,days}=await officialBook(db,now);
  return (day,entry)=>{
    if (!day || day<=initial.day || !isME(day)) return "";
    const pair=accepted.get(day);
    if(pair && (!entry||pair.some(r=>r.row_id===entry.coreRowId&&r.mode===entry.mode)))return "Final verification complete";
    const attempted=days.get(day)?.some(r=>r.disputed||r.completed||r.n);
    return !attempted && day===et(now).day && eodClock.format(new Date(now*1000))<"21:30" ? "Final verification pending" : "Withheld";
  };
}
async function gatePresentation(db,b,now) {
  const day=b.decisions.base_me.pending?.day ?? lastME(now);
  if(!day || day<=initial.day || b.hold || day<=b.decisions.base_me.decision_date_et || day>b.day)return;
  assessReading(expose(b,"base_me",now),now);
  const state=(await closingLabels(db,now))(day);
  for(const mode of modes) {
    const a=b.allocations[mode];
    a.evidence.final_review={day,state};
    if(state==="Final verification complete")continue;
    delete b.decisions[mode].pending;
    delete a.evidence.pending;
    a.targetEquityPct=b.projections[mode];
  }
  if(state!=="Final verification complete") b.issues=[...b.issues,state];
}
const preJobs={pre_close:false,early_pre_close:true};
function previewHealth(b,now) {
  const session=target(now), age=now-instant(b.as_of);
  const active=!session.locked && now<sessions[session.i][2];
  return {expected:session.day,observed:b.day,snapshot_at:b.as_of,age_seconds:age,
    delayed:b.day!==session.day || (active && (b.locked || age<0 || age>120))};
}
// A preview that missed its 120s freshness objective uses the existing
// retry cadence. Keep the same DB lease and the reserved pre-close slot.
async function refreshPreview(env,now,reader=observe) {
  const db=env.DB, session=target(now);
  if(session.locked || now>=sessions[session.i][2])return;
  const info=await db.prepare("SELECT * FROM sync45 WHERE id=1").first();
  const prior=await latest(db);
  if(!prior)return;
  const preview=info?.intraday && JSON.parse(info.intraday);
  const expired=preview && !preview.locked && preview.day===session.day &&
    now-instant(preview.as_of)>=120 && info.finished && !info.problem;
  await sync(env,now,prior,expired?{...info,problem:"Preview refresh due"}:info,reader);
}
async function capturePreClose(env,now,clock,name,reader=observe) {
  const db=env.DB, day=et(now).day, row=sessions[indexByDay.get(day)];
  const receipt={job_name:name,market_date:day,run_at_et:writtenET(stamp(now)),symbols_verified:0,status:"failed"};
  const existing=()=>db.prepare("SELECT job_name,market_date,run_at_et,symbols_verified,status FROM receipts465 WHERE job_name=? AND market_date=? AND status='captured' LIMIT 1").bind(name,day).first();
  const notice=async()=>!!await db.prepare("SELECT 1 FROM notices43 WHERE token=?").bind("pre-"+day).first();
  if(!row || (row[2]-row[1]===12600)!==preJobs[name])
    return {receipt:{...receipt,status:"skipped"}};
  if(now<row[2]-1800 || now>=row[2])
    return {receipt:{...receipt,status:"outside_window"}};
  const prior=await existing();
  if(prior) {
    await deliver(env,now);
    return {receipt:prior,duplicate:true,notice:await notice()};
  }
  await seedClose(db,now,env,clock);
  await refreshPreview(env,now,async(...args)=>{
    const snap=await reader(...args);
    ensure(clock()<row[2] && instant(snap.as_of)>=row[2]-1800,"Pre-close collection expired");
    return snap;
  });
  const info=await db.prepare("SELECT * FROM sync45 WHERE id=1").first();
  const snap=info?.intraday && JSON.parse(info.intraday);
  const at=clock();
  if(info && !info.finished && now-info.started<60)return {receipt:{...receipt,status:"refreshing"}};
  if(!info?.problem && snap && snap.day===day && snap.locked===false &&
     instant(snap.as_of)>=row[2]-1800 && instant(snap.as_of)===info.started &&
     !previewHealth(snap,at).delayed && at<row[2] &&
     coreSymbols.every(k=>snap.diagnostics?.price_dates?.[k]===day)) {
    validateInputs(snap.inputs,snap.diagnostics,day);
    receipt.status="captured";
    receipt.symbols_verified=coreSymbols.length;
  }
  // A capture is an intraday observation. Never advance latest_verified or
  // acquire a verification slot. Concurrent requests share a single success.
  const res=await db.prepare(`INSERT INTO receipts465(job_name,market_date,run_at_et,status,symbols_verified)
    SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM receipts465 WHERE job_name=? AND market_date=? AND (status='captured' OR run_at_et=?))`)
    .bind(name,day,receipt.run_at_et,receipt.status,receipt.symbols_verified,name,day,receipt.run_at_et).run();
  const saved=await existing();
  if(saved)await deliver(env,at);
  return {receipt:saved||receipt,duplicate:!res.meta.changes,notice:await notice(),
    observation:saved?snap?.as_of:null,fault:saved?null:info?.problem||"Same-session preview unavailable"};
}

// Once the final dispatch window has closed, an absent job is an outage,
// never an approval. Persist the existing suspension exactly once before
// any T+1 decision is read. No edits to prices, sealed rows or model weights.
async function enforceClosingEvidence(db, now) {
  const {accepted,days}=await officialBook(db,now);
  for(const [day,rows] of days){
    if(accepted.has(day)||rows[0].disputed||day<=initial.day||!isME(day)||
       (day===et(now).day && eodClock.format(new Date(now*1000))<"21:30"))continue;
    const row=rows.find(r=>r.mode==="base_me");
    if(!row?.snapshot)continue;
    let primary;
    try {primary=reviewDecision(JSON.parse(row.snapshot),{},now).original;}
    catch {continue;} // malformed lock already withheld in officialBook
  const details={reason:"final_confirmation_missing",primary,secondary:primary,
    decision_review:{status:"incomplete",original:primary,yahoo:null,tiingo:null,
      recorded_at:stamp(now),changed:[],priceIssues:[],checked_at:null,missing:["Final confirmation absent or mismatched"]}};
  // Same compact comparison convention as recordTie. Both missing vendor
  // observations stay null. Never manufacture a dispute or mark it reviewed.
  await db.prepare("INSERT OR IGNORE INTO discrepancies46(day,detected,details) VALUES(?,?,?)")
    .bind(day,now,JSON.stringify(details)).run();
  }
}
async function publicOperations(env, now, clock) {
  const db=env.DB;
  await enforceClosingEvidence(db,now);
  let b;
  try { b=await readBundle(env,now,false,clock); }
  catch(error) {
    if(!error.invalidPayload)throw error;
    return {version:VERSION,withheld:true,decisions:null,fault:error.message,stale:true};
  }
  const q=await publishedCheck(env,now);
  const ledger=await db.prepare("SELECT COUNT(*) AS rows,MAX(reading_date_et) AS last FROM book45").first();
  const recent=await db.prepare("SELECT token FROM notices43 ORDER BY id DESC LIMIT 1").first();
  const pending=await db.prepare("SELECT COUNT(*) AS n FROM dispatch43 JOIN notices43 ON notice=id WHERE stamp>? AND state!='sent'").bind(now-3600).first();
  return {version:VERSION,authorityRelease:74,day:b.day,locked:b.locked,serverTime:stamp(now),decisions:b.decisions,
    session:target(now).day,score:b.daily.results.base_me.score,ledger,
    refreshing:b.refreshing,fault:b.hold?.message||b.issues.join(" · ")||null,
    freshness:previewHealth(b,now),stale:previewHealth(b,now).delayed || expose(b,"base_me",now).stale,lastAlert:recent?.token||null,pending:pending.n,channels:channels(env),
    etfCheck:{state:q.state,slot:q.slot,checkedAt:q.checked_at,day:q.day},
    audit:await verifyLedger(db),settlement:"scheduled"};
}

// An owner-linked job signs its own ET date and fixed job name. The request
// cannot supply prices, outcomes, dates, counters or fabricated historical runs.
const scheduledJobs = {
  early_close: "13:15",
  eod_close: "16:15",
  eod_verification: "17:45",
  correction_verification: "20:15",
};
async function signedJob(request, env, name, now) {
  const pre=Object.hasOwn(preJobs,name);
  if (!pre && !Object.hasOwn(scheduledJobs,name)) return false;
  const ids=pre?env.HQ_PRE_CLOSE_IDS:env.HQ_SCHEDULE_IDS;
  if(!ids)return false;
  const id=JSON.parse(ids)[name];
  const signature = request.headers.get("X-HQ-Run") || "";
  if (!id || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(id),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(signature.match(/../g), (h) => parseInt(h, 16)),
    enc.encode(name + "|" + et(now).day),
  );
}
// One effective delivery for a correction session, even across isolates.
// Earlier authenticated triggers only record the miss and a retry time.
// The external dispatcher must send the separately authenticated follow-up.
// A prepared result proves the job finished evaluating the lock. Only the
// receipt may be recovered from it. A reservation alone proves no outcome.
async function correctionEvidence(db, day) {
  const check = await cachedCheck(db, day, 2);
  if (check?.slot !== 2) return {};
  const reused = check.yahoo_reuse;
  return {
    checked_at: check.checked_at,
    observed_at:
      reused?.observed_at ?? check.yahoo_lineage?.observed_at ?? null,
    reused: reused?.symbols ?? [],
    missing: check.missing ?? [],
    divergent: check.divergent ?? [],
    pending: check.pending ?? [],
    yahoo_unresolved: check.yahoo_unresolved ?? [],
    coverage: (check.checks || [])
      .filter((x) => sameSession(x, day) && !x.divergent && !x.pending.length)
      .map((x) => x.symbol),
  };
}
async function finishCorrection(db, day, prepared) {
  const data = JSON.parse(prepared),
    r = data.receipt;
  ensure(r.job_name === "correction_verification" && r.market_date === day);
  // A competing retry can finish first. The conditional insert and completion
  // commit atomically, and a mismatched old receipt never becomes a match.
  const [insert, complete] = await db.batch([
    db
      .prepare(
        "INSERT INTO receipts465(job_name,run_at_et,market_date,status,symbols_verified) " +
          "SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM receipts465 WHERE market_date=? AND job_name=? AND status NOT IN ('outside_window','skipped')) " +
          "AND EXISTS (SELECT 1 FROM correction_delivery WHERE market_date=? AND completed IS NULL)",
      )
      .bind(
        r.job_name,
        r.run_at_et,
        day,
        r.status,
        r.symbols_verified,
        day,
        r.job_name,
        day,
      ),
    db
      .prepare(
        "UPDATE correction_delivery SET completed=? WHERE market_date=? AND completed IS NULL " +
          "AND EXISTS (SELECT 1 FROM receipts465 WHERE market_date=? AND job_name=? AND run_at_et=? AND status=? AND symbols_verified=?)",
      )
      .bind(
        prepared,
        day,
        day,
        r.job_name,
        r.run_at_et,
        r.status,
        r.symbols_verified,
      ),
  ]);
  if (!complete.meta.changes) {
    const row = await db
      .prepare("SELECT completed FROM correction_delivery WHERE market_date=?")
      .bind(day)
      .first();
    ensure(row?.completed === prepared, "Conflicting correction receipt");
  }
  return { ...data, inserted: !!insert.meta.changes };
}
async function correctionTrace(db, day) {
  return db
    .prepare(
      "SELECT c.*,t.last_attempt_at,t.attempts,t.prepared FROM correction_delivery c " +
        "LEFT JOIN correction_trace t USING(market_date) WHERE market_date=?",
    )
    .bind(day)
    .first();
}
function unresolvedCorrection(day, name, reason) {
  return {
    duplicate: true,
    resolution: "unresolved",
    receipt: {
      job_name: name,
      market_date: day,
      status: "unresolved",
      symbols_verified: 0,
    },
    reason,
  };
}
// A stored receipt alone is insufficient. A verified completion must describe
// the same attempt, status and complete coverage as the immutable receipt.
function sameCorrection(day, claimed, saved, receipt) {
  return !!(claimed && saved && receipt &&
    saved.job_name === "correction_verification" &&
    saved.market_date === day &&
    saved.run_at_et === writtenET(claimed) &&
    receipt.run_at_et === saved.run_at_et &&
    receipt.status === saved.status &&
    receipt.symbols_verified === saved.symbols_verified &&
    (saved.status !== "verified" || saved.symbols_verified === twelve.length));
}
async function reconcileCorrection(db, day, name, now) {
  const claim = await correctionTrace(db, day);
  const conflict = () => unresolvedCorrection(
    day, name, "Correction records disagree. Review before any further action.",
  );
  if (!claim) return conflict();
  const rows = (await db.prepare(
    "SELECT job_name,run_at_et,market_date,status,symbols_verified FROM receipts465 " +
    "WHERE market_date=? AND job_name=? AND status NOT IN ('outside_window','skipped') LIMIT 2",
  ).bind(day, name).all()).results;
  const row = rows[0];
  if (rows.length > 1 || (row && !sameCorrection(day, claim.claimed_at, row, row)))
    return conflict();
  if (claim.completed) {
    const data = JSON.parse(claim.completed);
    if (!sameCorrection(day, claim.claimed_at, data.receipt, row)) return conflict();
    return { duplicate: true, ...data };
  }
  if (row && claim.prepared &&
      !sameCorrection(day, claim.claimed_at, JSON.parse(claim.prepared).receipt, row))
    return conflict();
  // Re-acknowledge a verified check only while independent stored evidence
  // still supports that result. Never re-fetch or re-settle on this path.
  const prepared = claim.prepared && JSON.parse(claim.prepared);
  if ((prepared?.receipt ?? row)?.status === "verified") {
    try {
      const report = await verifyLedger(db);
      const check = await cachedCheck(db, day, 2);
      if (!report.verified || report.latest?.reading_date_et !== day ||
          report.latest.crossCheckStatus !== "verified" ||
          check?.state !== "verified" || check.slot !== 2 ||
          !validateComparison(check, day, instant(claim.claimed_at)) ||
          (prepared && (check.checked_at !== prepared.checked_at ||
            report.head_sha256 !== prepared.ledger_head))) return conflict();
    } catch {
      return conflict();
    }
  }
  if (claim.prepared) {
    const outcome = await finishCorrection(db, day, claim.prepared);
    return { ...outcome, duplicate: true, recovered: outcome.inserted };
  }
  // A pre-upgrade crash may have committed the immutable receipt but lost
  // the acknowledgement. Require the exact claimed execution time.
  if (row) {
    const evidence = await correctionEvidence(db, day);
    const data = {
      receipt: row,
      ...evidence,
      ledger_head: row.status === "verified" ? (await auditTip(db))?.row_sha256 : null,
      resolution: row.status === "verified" ? "verified" : "unresolved",
    };
    if(row.status==="verified"&&isME(day)){
      // Recover lost acknowledgement only if the original record and both
      // linked final reviews still prove this exact decision.
      const pair=(await officialBook(db,instant(claim.claimed_at),day)).days.get(day);
      if(!pair)return conflict();
      data.decision_status="verified";
      const proof=JSON.stringify(data);
      if(!await finalPair(day,pair.map(r=>({...r,completed:proof})),now))return conflict();
    }
    await db
      .prepare(
        "UPDATE correction_delivery SET completed=? WHERE market_date=? AND completed IS NULL",
      )
      .bind(JSON.stringify(data), day)
      .run();
    return { ...data, duplicate: true, recovered: true };
  }
  return {
    duplicate: true,
    resolution: "unresolved",
    receipt: {
      job_name: name,
      market_date: day,
      run_at_et: writtenET(claim.claimed_at),
      status: "unresolved",
      symbols_verified: 0,
    },
    reason:
      "Claim exists without a durable result. Settlement was not repeated.",
  };
}
async function runScheduled(env, now, ctx, clock, name) {
  if (name !== "correction_verification")
    return performScheduled(env, now, ctx, clock, name);
  const day = et(now).day,
    at = eodClock.format(new Date(now * 1000));
  const db = env.DB,
    start = scheduledJobs[name];
  if (!indexByDay.has(day) || at < start || at >= "21:30") {
    const outcome = await performScheduled(env, now, ctx, clock, name);
    if (outcome.receipt.status === "outside_window" && at < start)
      outcome.retry_at_et = day + " 20:20";
    return outcome;
  }
  const [claim] = await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO correction_delivery(market_date,claimed_at) " +
        "SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM receipts465 WHERE market_date=? " +
        "AND job_name=? AND status NOT IN ('outside_window','skipped'))",
      )
      .bind(day, stamp(now), day, name),
    db
      .prepare(
        "INSERT INTO correction_trace(market_date,last_attempt_at,attempts) " +
          "SELECT ?,?,1 + (claimed_at < ?) FROM correction_delivery WHERE market_date=? " +
          "ON CONFLICT(market_date) DO UPDATE SET " +
          "last_attempt_at=max(last_attempt_at,excluded.last_attempt_at),attempts=attempts+1",
      )
      .bind(day, stamp(now), stamp(now), day),
  ]);
  if (!claim.meta.changes) {
    const known = await reconcileCorrection(db, day, name, now);
    // A retry that inserted the first durable receipt is the only process
    // allowed to start the usual post-receipt work. Never replay settlement.
    if (known.inserted) await afterReceipt(env, now, ctx, clock, known.receipt);
    return known;
  }
  return performScheduled(
    env,
    now,
    ctx,
    clock,
    name,
    async (receipt, result) => {
      const data = {
        receipt,
        ...(await correctionEvidence(db, day)),
        ledger_head: result.audit?.head_sha256 ?? null,
        decision_status: result.decision_status ?? "unresolved",
        checked_at: result.checked_at ?? null,
        resolution: receipt.status === "verified" ? "verified" : "unresolved",
      };
      const prepared = JSON.stringify(data);
      const staged = await db
        .prepare(
          "UPDATE correction_trace SET prepared=? WHERE market_date=? AND prepared IS NULL",
        )
        .bind(prepared, day)
        .run();
      ensure(staged.meta.changes === 1);
      return finishCorrection(db, day, prepared);
    },
  );
}
async function performScheduled(env, now, ctx, clock, name, commitCorrection) {
  const local = et(now).day,
    session = sessions[indexByDay.get(local)];
  const receipt = {
    job_name: name,
    run_at_et: writtenET(stamp(now)),
    market_date: local,
    status: "failed",
    symbols_verified: 0,
  };
  let result = {};
  const time = eodClock.format(new Date(now * 1000)),
    start = scheduledJobs[name];
  const early = session && session[2] - session[1] === 12600;
  const verification = name.endsWith("_verification");
  try {
    if (!session || (!verification && early !== (name === "early_close")))
      receipt.status = "skipped";
    else if (
      time < start ||
      Number(time.slice(0, 2)) * 60 +
        Number(time.slice(3)) -
        Number(start.slice(0, 2)) * 60 -
        Number(start.slice(3)) >=
        75
    )
      receipt.status = "outside_window";
    else {
      const authority = verification ? {...env,[verificationRun]:name} : env;
      result = await settlementRun(authority, now, ctx, clock);
      const report = await verifyLedger(env.DB);
      const locked =
        result.locked && result.day === local && result.ledger.last === local;
      if (locked) {
        const snap = await latest(env.DB);
        validateInputs(snap.inputs, snap.diagnostics, local);
        receipt.symbols_verified = symbols.length;
      }
      let ok = locked && report.verified && !result.fault && !result.stale;
      if (verification) {
        const q = await cachedCheck(env.DB, local, ledgerSlot(local, now));
        result.checked_at = q?.checked_at ?? null;
        const dispute = await env.DB.prepare(
          "SELECT 1 FROM discrepancies46 WHERE day=? AND reviewed IS NULL"
        ).bind(local).first();
        const reviewed = report.latest?.reading_date_et === local &&
          report.latest.near_tie_quotes && JSON.parse(report.latest.near_tie_quotes).decision_review;
        result.decision_status = dispute ? "withheld" : !locked ? "unresolved"
          : !isME(local) ? "no month-end decision"
          : reviewed?.status === "verified" && reviewed.checked_at === q?.checked_at
            ? "verified" : "unresolved";
        if (dispute || result.decision_status === "unresolved") ok = false;
        receipt.symbols_verified = twelve.filter((k) =>
          q?.checks?.some(
            (x) =>
              x.symbol === k &&
              sameSession(x, local) &&
              !x.divergent &&
              !x.pending.length,
          ),
        ).length;
        ok =
          ok &&
          q?.state === "verified" &&
          q.slot === (name === "eod_verification" ? 1 : 2) &&
          validateComparison(q, local, now) &&
          report.latest.reading_date_et === local &&
          report.latest.crossCheckStatus === "verified" &&
          report.head_sha256 === result.audit?.head_sha256;
      }
      receipt.status = ok
        ? "verified"
        : result.refreshing || !locked || result.etfCheck?.state === "checking"
          ? "pending"
          : "review";
    }
  } catch {
    receipt.status = "failed";
  }
  const outcome = commitCorrection
    ? await commitCorrection(receipt, result)
    : {};
  if (!commitCorrection)
    await env.DB.prepare(
      "INSERT INTO receipts465(job_name,run_at_et,market_date,status,symbols_verified) VALUES(?,?,?,?,?)",
    )
      .bind(
        name,
        receipt.run_at_et,
        local,
        receipt.status,
        receipt.symbols_verified,
      )
      .run();
  if (!commitCorrection || outcome.inserted)
    await afterReceipt(env, now, ctx, clock, receipt);
  return { ...result, receipt, ...outcome };
}
async function afterReceipt(env, now, ctx, clock, receipt) {
  const local = receipt.market_date,
    name = receipt.job_name;
  const verification = name.endsWith("_verification");
  // Build only after the full verification receipt. A display cache fault
  // must never change the receipt, decision, ledger or job response.
  let publish;
  if (verification && receipt.status === "verified" && local > initial.day) {
    publish = refreshReplay(env, now, local).catch(() =>
      console.warn("Replay update unavailable", local),
    );
    if (ctx?.waitUntil) ctx.waitUntil(publish);
    else await publish;
  }
  // Share the existing refresh with research so it cannot race the BTC cache lease.
  // This worker only appends research records. It cannot affect the job response.
  if (ctx?.waitUntil) {
    if (publish && typeof researchSix !== "undefined" && !researchSix.disabled(env)) {
      ctx.waitUntil(publish.then(session => researchSix.capture(env,session,receipt,clock))
        .catch(() => console.warn("Research record unavailable", local)));
    }
    const bitcoin = ["verified", "pending", "review"].includes(receipt.status)
      ? liquidityReading(env.DB, now).catch(() => null)
      : null;
    if (bitcoin) ctx.waitUntil(bitcoin);
    if (
      verification &&
      local >= hedgeStart &&
      !["outside_window", "skipped"].includes(receipt.status)
    ) {
      const inputs = (...args) => hedgeInputs(...args, publish, bitcoin);
      ctx.waitUntil(
        runHedgeResearch(env, now, clock, name, inputs).catch(() => {
          console.error("Research log write failed", local);
        }),
      );
    }
  }
}
async function correctionDetails(db, now, allMonths=false) {
  // Report an absent attempt only after the actual 75-minute window, in
  // Eastern time. The weekday correction schedule began on December 28.
  const date = et(now).day;
  const closed = eodClock.format(new Date(now * 1000)) >= "21:30";
  const due = sessions.findLast(([day]) => day < date || (day === date && closed))?.[0];
  const since = "2026-12-28";
  // An entirely missing session has no receipt and no claim. Enumerate
  // expected NYSE dates first, including half days and excluding holidays.
  const expected = dates.filter(d => d >= since && d <= due);
  const records = (
    await db
      .prepare(
        `WITH days AS (
           SELECT market_date FROM correction_delivery
           UNION SELECT market_date FROM receipts465 WHERE job_name='correction_verification' AND status!='skipped'
           UNION SELECT value FROM json_each(?)
         ), runs AS (
           SELECT market_date, count(*) n, sum(status='outside_window') early,
             max(CASE WHEN status!='outside_window' THEN run_at_et END) run_at_et,
             max(CASE WHEN status!='outside_window' THEN status END) status,
             max(CASE WHEN status!='outside_window' THEN symbols_verified END) symbols_verified,
             max(run_at_et) last_et
           FROM receipts465 WHERE job_name='correction_verification' AND status!='skipped' GROUP BY market_date
         )
         SELECT days.market_date,c.claimed_at,c.completed,t.last_attempt_at,t.attempts,t.prepared,
           r.n,r.early,r.run_at_et,r.status,r.symbols_verified,r.last_et,
           json_extract(j.payload,'$.reading_date_et') AS sealed_day,
           json_extract(j.payload,'$.crossCheckStatus') AS sealed_status,
           json_extract(j.payload,'$.checkedAt') AS sealed_at
         FROM days LEFT JOIN correction_delivery c USING(market_date) LEFT JOIN correction_trace t USING(market_date)
         LEFT JOIN runs r USING(market_date)
         LEFT JOIN audit465 j ON j.row_sha256=json_extract(c.completed,'$.ledger_head')
         ORDER BY days.market_date DESC`,
      )
      .bind(JSON.stringify(expected))
      .all()
  ).results;
  const result = [];
  const monthly = records.some(r=>r.completed && isME(r.market_date))
    ? (await officialBook(db,now)).accepted : new Map();
  let verifiedCount = 0;
  for (const row of records) {
    const open = !!row.claimed_at && !row.completed;

    const data = JSON.parse(row.completed || row.prepared || "{}");
    const activeReceipts = (row.n || 0) - (row.early || 0);
    const matches = !!row.completed && activeReceipts === 1 &&
      sameCorrection(row.market_date, row.claimed_at, data.receipt, row);
    const linked = row.sealed_day === row.market_date &&
      row.sealed_status === "verified" && !!row.sealed_at && row.sealed_at === data.checked_at;
    const verified = matches && linked && (!isME(row.market_date)||monthly.has(row.market_date)) && row.status === "verified" &&
      data.resolution === "verified" && twelve.every(k => data.coverage?.includes(k));
    // Keep all unresolved dates even after the recent activity list rolls over.
    if (verified && ++verifiedCount > 30 && !(allMonths && isME(row.market_date))) continue;
    let phase;
    if (verified) phase = "Verified";
    else if (matches && row.status === "verified") phase = "Ledger evidence incomplete";
    else if (matches) phase = "Review required";
    else if (activeReceipts > 1) phase = "Conflicting receipts";
    else if (open && activeReceipts) phase = "Receipt recorded · completion pending";
    else if (open) phase = row.prepared ? "Receipt pending" : "No durable result";
    else if (row.completed) phase = activeReceipts ? "Receipt mismatch" : "Receipt missing";
    else if (activeReceipts) phase = "Job record missing";
    else phase = row.early ? "Outside window only" : "No correction attempt";
    const meta =
      open && !row.prepared
        ? await correctionEvidence(db, row.market_date)
        : data;
    const count = row.attempts ?? (row.claimed_at ? 1 : 0);
    const last = row.last_attempt_at ?? row.claimed_at;
    const info = {
      market_date: row.market_date,
      scheduled_et: row.market_date + " " + scheduledJobs.correction_verification + " ET",
      backup_et: row.market_date >= "2026-12-29" ? row.market_date + " 20:20 ET" : null,
      completed_jobs: row.completed ? 1 : 0,
      reconciled: verified,
      ledger_matched: linked,
      decision_status: data.decision_status ?? (verified ? "verified" : "unresolved"),
      attempts: Math.max(row.n || 0, count + (row.early || 0)),
      resolution: verified ? "verified" : "unresolved",
      phase,
      receipt_at_et: row.run_at_et ?? null,
      requires_reconciliation: (!matches && (activeReceipts > 0 || !!row.claimed_at)) ||
        (row.status === "verified" && !verified),
      open,
      claimed_at: row.claimed_at,
      last_attempt_at: last,
      last_run_et: row.last_et,
      age_seconds: open
        ? Math.max(0, Math.floor(now - instant(row.claimed_at)))
        : null,
      checked_at: meta.checked_at ?? null,
      observed_at: meta.observed_at ?? null,
      ledger_head: meta.ledger_head ?? null,
      coverage: meta.coverage ?? [],
      reused: meta.reused ?? [],
      missing: meta.missing ?? [],
      divergent: meta.divergent ?? [],
      pending: meta.pending ?? [],
      yahoo_unresolved: meta.yahoo_unresolved ?? [],
    };
    info.notice = correctionDescription(info);
    result.push(info);
  }
  return result;
}
function correctionDescription(x) {
  const affected = [
    ...new Set([
      ...x.missing,
      ...x.divergent,
      ...x.pending,
      ...x.yahoo_unresolved,
    ]),
  ];
  return [
    (x.resolution === "verified"
      ? "Verified correction"
      : "Unresolved correction") +
      " · " +
      x.market_date,
    x.resolution === "verified" ? "" : x.phase,
    "Scheduled " + x.scheduled_et + (x.backup_et ? " · Backup 20:20 ET" : ""),
    "Attempts " + x.attempts,
    "Last attempt " +
      (x.last_attempt_at
        ? writtenET(x.last_attempt_at)
        : x.last_run_et || "unknown"),
    x.open ? "Open " + Math.floor(x.age_seconds / 60) + " min" : "",
    "Yahoo observed " + (x.observed_at ? writtenET(x.observed_at) : "unknown"),
    x.reused.length ? "Earlier prices " + x.reused.join(", ") : "",
    "Compared " + (x.checked_at ? writtenET(x.checked_at) : "unknown"),
    x.checked_at ? "Matched " + x.coverage.length + "/12" : "Coverage unknown",
    "Decision " + x.decision_status,
    affected.length ? "Review " + affected.join(", ") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
async function correctionNotice(db, now) {
  try {
    return (await correctionDetails(db, now))
      .filter(
        (x) =>
          x.open || x.requires_reconciliation ||
          (x.market_date === sectorDay(now) && x.resolution !== "verified"),
      )
      .map((x) => x.notice)
      .join("\n");
  } catch {
    return "Correction log unavailable. Check the automation receipts.";
  }
}
async function receipts(db, now) {
  const corrections = await correctionDetails(db, now);
  const last = corrections.find((c) => c.resolution === "verified");
  const latest_verified = await db
    .prepare(
      "SELECT job_name,run_at_et,market_date,status,symbols_verified FROM receipts465 " +
      "WHERE status='verified' AND (job_name!='correction_verification' OR (market_date=? AND run_at_et=?)) " +
      "ORDER BY run_at_et DESC,id DESC LIMIT 1",
    )
    .bind(last?.market_date ?? null, last?.receipt_at_et ?? null)
    .first();
  const recent = (
    await db
      .prepare(
        "SELECT job_name,run_at_et,market_date,status,symbols_verified FROM receipts465 ORDER BY id DESC LIMIT 30",
      )
      .all()
  ).results;
  // Preserve the raw statuses for audit. An unreconciled verified receipt
  // must never act as proof that the corresponding job completed.
  for (const r of recent) {
    if (r.job_name !== "correction_verification" || r.status !== "verified") continue;
    r.reconciled = corrections.some((x) => x.market_date === r.market_date &&
      x.receipt_at_et === r.run_at_et && x.resolution === "verified");
  }
  // Monitoring never treats a bare verified receipt as a completed job.
  // A signed retry of an existing claim only reconciles durable evidence.
  const local = et(now).day;
  const today = corrections.find(r => r.market_date === local);
  const monitor = {
    market_date: local,
    applicable: indexByDay.has(local),
    action: !indexByDay.has(local) ? "closed" :
      today?.reconciled ? "complete" :
      eodClock.format(new Date(now * 1000)) >= "21:30" ? "escalate" :
      today?.open ? "reconcile" :
      !today || today.phase === "Outside window only" ? "check" : "escalate",
  };
  return { latest_verified, recent, corrections, monitor };
}
function receiptLabel(x) {
  if (x.reconciled === false) return "Unresolved · receipt needs reconciliation";
  if (x.status === "skipped") {
    const d = new Date(x.market_date + "T12:00:00Z").getUTCDay();
    return d === 0 || d === 6
      ? "Weekend · scheduled skip"
      : !indexByDay.has(x.market_date)
        ? "Exchange holiday · scheduled skip"
        : "Different close schedule · skipped";
  }
  return x.status === "failed"
    ? "Run failed · review feeds and job logs"
    : x.status;
}
function receiptPanel(log) {
  const last = log.latest_verified;
  return (
    log.corrections
      .filter((x) => x.resolution === "unresolved")
      .map((x) => '<p class="sub">' + escapeText(x.notice) + "</p>")
      .join("") +
    (log.corrections.length
      ? "<details><summary>Correction evidence</summary>" +
        log.corrections
          .map(
            (x) =>
              '<p class="sub">' +
              escapeText(
                x.notice +
                  " · Completed jobs " + x.completed_jobs +
                  (x.ledger_matched ? " · Ledger matched " + x.ledger_head : " · Ledger match unconfirmed") +
                  (x.coverage.length
                    ? " · Matched " + x.coverage.join(", ")
                    : ""),
              ) +
              "</p>",
          )
          .join("") +
        "</details>"
      : "") +
    '<h2>Latest verified cron run</h2><p class="sub">' +
    (last
      ? escapeText(
          last.run_at_et +
            " · " +
            last.job_name +
            " · " +
            last.symbols_verified +
            " symbols verified",
        )
      : "No verified scheduled close yet. Weekends, exchange holidays and inapplicable early-close checks are expected skips. Failed runs require review.") +
    "</p><details><summary>Automation run log</summary>" +
    log.recent
      .map(
        (x) =>
          '<p class="sub">' +
          escapeText(
            [
              x.job_name,
              x.run_at_et,
              "Market date " + x.market_date,
              receiptLabel(x),
              x.symbols_verified + " symbols verified",
            ].join(" · "),
          ) +
          "</p>",
      )
      .join("") +
    '<a href="/api/receipts">View receipts (JSON)</a></details>'
  );
}
