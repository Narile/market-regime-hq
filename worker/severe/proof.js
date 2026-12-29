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
  // A missing monthly decision does not become a previous or new position.
  // Compute the expected execution from the calendar, never the latest book row.
  const at=monthEnds.findLast(d=>d<day);
  if(at==='2026-11-30'){
    const m=await db.prepare("SELECT * FROM journal465 WHERE audit_id=0").first();
    const g=JSON.parse(m?.payload||'null');
    if(g?.mode==='base_me'&&g.decision_date_et===at&&g.share_in_force_pct===0&&
       g.source==='manual_genesis_handoff'&&await auditHash(g)===m.row_sha256)
      return {day:at,pct:0,source:{base_revision:0,base_seal:m.row_sha256,manual:true}};
    return {day:at,pct:null,reason:'GENESIS_UNVERIFIED'};
  }
  const x=await proofAt(db,at,now);
  return x.reason?{day:at,pct:null,reason:'HOLDING_'+x.reason}:
    {day:at,pct:x.daily.projected_share_pct,effective_at:stamp(fillTime(at)),source:x.source};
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
