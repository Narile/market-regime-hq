// Read-only access. Reuse the pinned dual-source evidence predicates in a
// private closure. Never consult any other study's issue, outcome or fit.
async function proofAt(db,day,now) {
  const failure=reason=>({reason,day});
  const proof=await finalProof(db,day,now);
  if(!proof)return failure('FINAL_VERIFICATION_MISSING_OR_DISPUTED');
  const row=await db.prepare("SELECT * FROM ledger46 WHERE mode='base_me' AND reading_date_et=? ORDER BY row_id DESC LIMIT 1").bind(day).first();
  const mark=await db.prepare('SELECT * FROM audit465 WHERE core_id=? AND slot=2').bind(row.row_id).first();
  const seal=JSON.parse(mark.payload),s=proof.snap,q=await cachedCheck(db,day,2),d=s.diagnostics;
  const locked=instant(row.write_timestamp_utc),cut=sessions[indexByDay.get(day)+1][1];
  if(!(locked>=sessions[indexByDay.get(day)][2]+900&&locked<=instant(q.checked_at)&&
    instant(q.checked_at)<=instant(seal.write_timestamp_utc)&&instant(proof.source.sealed_at)<cut&&
    instant(seal.write_timestamp_utc)<=now&&instant(proof.source.sealed_at)>=instant(seal.write_timestamp_utc))||
    row.decision!==+isME(day)||row.row_sha256!==await digestRow(row,row.previous_sha256)||
    mark.audit_id+1!==proof.source.revision||seal.mode!=='base_me'||seal.coreRowId!==row.row_id||
    seal.coreSha256!==row.row_sha256||seal.checkSlot!==2||seal.coreWriteUtc!==row.write_timestamp_utc||
    seal.etfChecks!==provenance(q,day,now).etfChecks||!coreSymbols.every(k=>d.price_dates[k]===day)||
    !shareValid(row.projected_share_pct)||row.projected_share_pct!==s.recorded?.projected_share_pct||
    seal.projected_share_pct!==row.projected_share_pct||seal.spy_close!==s.inputs.spy||
    seal.sma200!==s.inputs.sma||seal.hyg_63d_tr!==s.inputs.hyg||seal.lqd_63d_tr!==s.inputs.lqd)
    return failure('REVISION_OR_PROOF_MISMATCH');
  const review=reviewDecision(s,q,now);
  if(review.status!=='verified'||review.original.projected_share_pct!==row.projected_share_pct||
    review.original.trend!==s.recorded.trend||review.original.credit!==s.recorded.credit)
    return failure('LOCK_OR_VENDOR_DISAGREEMENT');
  if(isME(day)){
    const r=JSON.parse(seal.near_tie_quotes||'null')?.decision_review;
    if(r?.status!=='verified'||r.checked_at!==q.checked_at||
      JSON.stringify(r.original)!==JSON.stringify(review.original))return failure('MONTH_END_PROOF_MISMATCH');
  }
  return {day,proof,source:{...proof.source,base_revision:mark.audit_id,base_seal:mark.row_sha256,
    core_row:row.row_id,core_seal:row.row_sha256,locked_at:row.write_timestamp_utc,
    crosscheck_sha256:await k3Hash(JSON.stringify(q)),review:review.status},daily:review.original};
}
async function official(db,day,now){
  const active=(await decisionsAt(db,sessions[indexByDay.get(day)][2])).base_me;
  const date=active.decision_date_et;
  if(date==='2026-11-30'){
    const m=await db.prepare("SELECT row_sha256 FROM journal465 WHERE audit_id=0").first();
    return {day:date,pct:active.share_in_force_pct,source:{base_revision:0,base_seal:m.row_sha256,manual:true}};
  }
  const pair=(await officialBook(db,now,date)).accepted.get(date);
  if(!pair||pair[0].projected_share_pct!==active.share_in_force_pct)return {reason:'UNPROVEN_HOLDING',pct:null};
  return {day:date,pct:active.share_in_force_pct,effective_at:stamp(fillTime(date)),
    source:{base_revision:pair[0].revision,base_seal:pair[0].seal,revision:pair[1].revision}};
}
// Authentication is separate from decision approval. Even when another
// input is disputed, a price needs its own two dated independent prints,
// an intact core lock and paired settlement, plus a single job receipt.
async function priceAt(db,day,now) {
  const reject=(status,source=null)=>({day,status,source,spy:null});
  const row=await db.prepare(`SELECT b.*,a.payload mark,a.row_sha256 seal,a.audit_id revision,
    z.previous_sha256 parent,z.row_sha256 tip,z.payload sibling,c.claimed_at,c.completed,
    x.payload comparison FROM ledger46 b LEFT JOIN audit465 a ON a.core_id=b.row_id AND a.slot=2
    LEFT JOIN audit465 z ON z.audit_id=a.audit_id+1 AND z.slot=2
    LEFT JOIN correction_delivery c ON c.market_date=b.reading_date_et
    LEFT JOIN eod_checks x ON x.day=b.reading_date_et AND x.slot=2
    WHERE b.mode='base_me' AND b.reading_date_et=? ORDER BY b.row_id DESC LIMIT 1`).bind(day).first();
  if(!row?.comparison||!row.mark||!row.sibling||!row.completed)return reject('PRICE_MISSING');
  const q=JSON.parse(row.comparison), lock=JSON.parse(row.snapshot), a=JSON.parse(row.mark),
    b=JSON.parse(row.sibling),done=JSON.parse(row.completed);
  const receipts=(await db.prepare("SELECT * FROM receipts465 WHERE market_date=? AND job_name='correction_verification' AND status NOT IN ('outside_window','skipped') LIMIT 2").bind(day).all()).results;
  const source={date:day,vintage:row.revision,core:row.row_sha256,seal:row.seal,paired:row.tip,
    checked_at:q.checked_at,receipt_et:receipts[0]?.run_at_et,observed:lock.as_of,
    yahoo:lock.diagnostics?.yahoo_prints?.SPY,tiingo:q.tiingoPrints?.SPY,
    comparison_sha256:await k3Hash(row.comparison)};
  const fail=()=>reject('PRICE_DISPUTED',source);
  const quote=q.checks?.find(x=>x.symbol==='SPY');
  const close=sessions[indexByDay.get(day)][2];
  if(receipts.length!==1||!sameCorrection(day,row.claimed_at,done.receipt,receipts[0])||
    !['verified','review'].includes(receipts[0].status)||done.checked_at!==q.checked_at||
    (receipts[0].status==='verified'&&done.ledger_head!==row.tip)||
    ![a.write_timestamp_utc,b.write_timestamp_utc,q.checked_at,row.claimed_at].every(x=>instant(x)>=close+900&&instant(x)<=now)||
    instant(a.write_timestamp_utc)<instant(q.checked_at)||instant(row.write_timestamp_utc)>instant(q.checked_at)||
    row.row_sha256!==await digestRow(row,row.previous_sha256)||row.seal!==await auditHash(a)||row.tip!==await auditHash(b)||
    a.mode!=='base_me'||b.mode!=='extra_patient_me'||b.previous_sha256!==row.seal||a.coreSha256!==row.row_sha256||
    a.coreRowId!==row.row_id||a.row_id!==row.revision||a.reading_date_et!==day||b.reading_date_et!==day||
    ![a,b].every(x=>x.checkSlot===2&&x.checkedAt===q.checked_at&&x.spy_close===lock.inputs.spy)||
    q.slot!==2||checkSlot(day,instant(q.checked_at))!==2||!sameSession(quote,day)||quote.bps>10||
    q.yahoo_unresolved?.includes('SPY')||q.yahoo_reuse?.symbols?.includes('SPY')||
    !['verified','warning','single'].includes(q.state)||!lock.locked||lock.day!==day||q.day!==day||
    lock.inputs.day!==day||lock.diagnostics.price_dates?.SPY!==day||quote.divergent||quote.pending.length||
    source.yahoo?.close!==lock.inputs.spy||!present(source.tiingo?.close)||
    Math.abs(lock.inputs.spy/source.tiingo.close-1)>0.001)return fail();
  for(const [p,v] of [[source.yahoo,'Yahoo Finance'],[source.tiingo,'Tiingo EOD']])
    if(!positive(p?.close)||p.symbol!=='SPY'||p.source!==v||p.day!==day||p.bar_at?.slice(0,10)!==day||
       !(instant(p.bar_at)<=instant(p.observed_at)&&instant(p.observed_at)>=close&&instant(p.observed_at)<=now))return fail();
  return {day,status:'VERIFIED',spy:lock.inputs.spy,source};
}
async function adjustedPair(db,day,spy,prior,now){
  const r=await db.prepare("SELECT observed_at,json_extract(bars,'$.SPY') pair FROM yahoo_eod_bars WHERE day=?").bind(day).first();
  const [a,b]=JSON.parse(r?.pair||'[]'),i=indexByDay.get(day);
  if(!present(spy)||!present(prior)||a?.close!==prior||b?.close!==spy||
    !present(a?.adj)||!present(b?.adj)||a.bar_at?.slice(0,10)!==dates[i-1]||b.bar_at?.slice(0,10)!==day||
    !(instant(r.observed_at)>=sessions[i][2]&&instant(r.observed_at)<=now))return null;
  // Use two adjacent adjusted closes from ONE vendor vintage, never levels
  // stitched across an ex-date. This sensitivity is single-source.
  return {ratio:b.adj/a.adj,observed:r.observed_at,raw:[a.close,b.close],adjusted:[a.adj,b.adj]};
}
async function observe(db,day,checked,clock){
  const {proof,daily,source}=checked;
  const v=await inputs(db,day,proof,clock);
  const r=await db.prepare('SELECT record FROM intelligence_daily WHERE day=? AND revision=?').bind(day,source.revision).first();
  const record=JSON.parse(r?.record||'null'),s=record?.inputs;
  const aligned=record?.day===day&&record?.asOf?.spy===day&&record?.prints?.spy===v.spy&&
    record.asOf.hyg===day&&record.asOf.lqd===day&&s?.core_trend===+daily.trend&&s.core_credit===+daily.credit&&
    s.trend_diff===daily.trend_diff&&s.credit_spread===daily.credit_spread;
  const stampOK=aligned&&instant(record.sectorCapturedAt)>=sessions[indexByDay.get(day)][2]&&instant(record.sectorCapturedAt)<=clock();
  const sectors=stampOK&&Number.isInteger(s.c06_cnt)&&s.c06_cnt>=0&&s.c06_cnt<=9?s.c06_cnt:null;
  const ratio=aligned&&v.spot==='OK'&&v.term==='OK'&&present(s.vix_ratio)?s.vix_ratio:null;
  const move=aligned&&record.asOf.move===day&&finite(s.move_gap)?s.move_gap:null;
  const bits=aligned?v.bits:[null,null,null,null,null,null,null];
  bits[0]=+!daily.trend;bits[1]=+!daily.credit;
  if(sectors==null)bits[2]=null;
  if(ratio==null)bits[3]=null;
  if(move==null||record.asOf.y10!==day)bits[4]=null;
  const att=aligned&&ratio!=null&&sectors!=null&&bits.every(finite)&&[0,1,2,3].includes(record.state?.level)&&
    !intelligenceSnapshot(record,intelEvidence).attention_uncertain?record.state.level:null;
  return {spy:v.spy,daily,trend:daily.trend_diff,credit:daily.credit_spread,bits,sectors,ratio,move,attention:att,
    source:{...v.source,...source,spot_status:v.spot,term_status:v.term,aligned,
      intelligence_sha256:r?await k3Hash(r.record):null,sector_at:record?.sectorCapturedAt??null}};
}
