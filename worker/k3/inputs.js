// Projection-free adapter. The study can read verified prints and evidence,
// never the governing share, projected allocation or order state.
const domains=['trend','credit','breadth','vol','rates','liquidity','hedge'];
const cents=v=>present(v)?Number(v.toFixed(2)):null;
function checkedPrint(primary,asOf,comparison,day){
  if(asOf!==day||!present(primary))return 'UNDATED_OR_MISSING';
  if(comparison?.day!==day||!present(comparison?.value))return 'SECOND_SOURCE_MISSING';
  return cents(primary)===cents(comparison.value)?'OK':'CONFLICT';
}
async function independent(ticker,day,fromCboe,clock){
  const source=fromCboe?'Yahoo Finance':'Cboe';
  try{
    const data=await curveGet(ticker,day,!fromCboe);
    return {day,source,received_at:stamp(clock()),value:data.get(day)??null};
  }catch{return {day,source,received_at:stamp(clock()),value:null,error:'UNAVAILABLE'};}
}
function rawMatch(snap,q,day,now){
  const p=snap?.inputs?.spy, y=snap?.diagnostics?.yahoo_prints?.SPY, b=q?.tiingoPrints?.SPY;
  const close=sessions[indexByDay.get(day)][2];
  const good=(print,source)=>print?.day===day&&print.symbol==='SPY'&&print.source===source&&
    print.bar_at?.slice(0,10)===day&&instant(print.bar_at)<=instant(print.observed_at)&&
    instant(print.observed_at)>=close&&instant(print.observed_at)<=now&&present(print.close);
  return snap?.day===day&&snap.locked&&snap.inputs.day===day&&snap.diagnostics?.price_dates?.SPY===day&&
    good(y,'Yahoo Finance')&&good(b,'Tiingo EOD')&&p===y.close&&Math.abs(p/b.close-1)<=0.001&&
    q?.day===day&&q.state==='verified'&&q.checks?.some(x=>x.symbol==='SPY'&&sameSession(x,day)&&!x.divergent&&!x.pending.length);
}
async function book(db,day){
  const row=await db.prepare("SELECT row_id,snapshot FROM book45 WHERE reading_date_et=? AND mode='base_me' ORDER BY row_id DESC LIMIT 1").bind(day).first();
  return {row:row?.row_id,snap:JSON.parse(row?.snapshot||'null')};
}
async function bridge(db,now){
  // This date predates K3. A dual-checked spot price is only a lag input.
  // It cannot authorize an origin or substitute for a final decision receipt.
  const day='2026-12-28', {snap}=await book(db,day),q=await cachedCheck(db,day,1);
  const ok=rawMatch(snap,q,day,now);
  return {day,spy:ok?snap.inputs.spy:null,slot:1,observed:q?.checked_at??null,
    yahoo:snap?.diagnostics?.yahoo_prints?.SPY?.close??null,tiingo:q?.tiingoPrints?.SPY?.close??null,
    purpose:'HISTORICAL_PRICE_ONLY',decision_verified:false};
}
async function finalProof(db,day,now){
  // Bounded lookup for this exact day, never "latest eligible decision".
  const row=await db.prepare(`SELECT c.claimed_at,c.completed,j.audit_id,j.payload,j.row_sha256,
       (SELECT COUNT(*) FROM discrepancies46 WHERE day=c.market_date AND reviewed IS NULL) disputed
     FROM correction_delivery c JOIN audit465 j ON j.row_sha256=json_extract(c.completed,'$.ledger_head')
     WHERE c.market_date=?`).bind(day).first();
  if(!row||row.disputed)return null;
  const receipts=(await db.prepare("SELECT * FROM receipts465 WHERE market_date=? AND job_name='correction_verification' AND status NOT IN ('skipped','outside_window') LIMIT 2").bind(day).all()).results;
  const proof=JSON.parse(row.completed),seal=JSON.parse(row.payload),r=receipts[0];
  const q=await cachedCheck(db,day,2), {snap,row:bookId}=await book(db,day);
  if(!q)return null;
  try{validateComparison(q,day,now);}catch{return null;}
  if(receipts.length!==1||!sameCorrection(day,row.claimed_at,proof.receipt,r)||r.status!=='verified'||
    ![instant(row.claimed_at),instant(proof.checked_at),instant(seal.write_timestamp_utc)].every(t=>t<=now&&t>=sessions[indexByDay.get(day)][2])||
    proof.resolution!=='verified'||proof.decision_status!==(isME(day)?'verified':'no month-end decision')||
    proof.coverage?.length!==12||!twelve.every(x=>proof.coverage.includes(x))||proof.yahoo_unresolved?.length||
    q?.slot!==2||q.state!=='verified'||q.checked_at!==proof.checked_at||
    seal.reading_date_et!==day||seal.checkedAt!==q.checked_at||seal.crossCheckStatus!=='verified'||
    seal.checkSlot!==2||seal.spy_close!==snap?.inputs?.spy||await auditHash(seal)!==row.row_sha256||
    !rawMatch(snap,q,day,now))return null;
  if(isME(day)){
    const review=JSON.parse(seal.near_tie_quotes||'null')?.decision_review;
    if(review?.status!=='verified'||review.checked_at!==q.checked_at)return null;
  }
  const primary=await db.prepare("SELECT payload,row_sha256 FROM audit465 WHERE core_id=? AND slot=2").bind(bookId).first();
  const mark=JSON.parse(primary?.payload||'null');
  if(mark?.checkedAt!==q.checked_at||mark?.reading_date_et!==day||mark.crossCheckStatus!=='verified'||
    seal.previous_sha256!==primary.row_sha256||await auditHash(mark)!==primary.row_sha256)return null;
  return {snap,source:{day,close_at:snap.as_of,revision:row.audit_id,seal:row.row_sha256,
    final_checked_at:q.checked_at,receipt_at_et:r.run_at_et,sealed_at:seal.write_timestamp_utc,
    source_dates:snap.diagnostics.price_dates,bar_times:snap.diagnostics.observedAt??null,tiingo_spy:q.tiingoPrints.SPY,yahoo_spy:snap.diagnostics.yahoo_prints.SPY,
    yahoo_reuse:q.yahoo_reuse??null}};
}
async function inputs(db,day,proof,clock){
  const {source,snap}=proof;
  const load=async(sql,...keys)=>{
    try{return JSON.parse((await db.prepare(sql).bind(...keys).first())?.data||'null');}
    catch{return null;}
  };
  const [record,curve]=await Promise.all([
    load("SELECT record AS data FROM intelligence_daily WHERE day=? AND revision=?",day,source.revision),
    load("SELECT payload AS data FROM curve633 WHERE day=?",day)]);
  const ok=record?.day===day&&record.asOf?.spy===day&&record.prints?.spy===snap.inputs.spy;
  const c=curve?.vix_curve_radar,termSource=curve?.sources?.vix3m_close;
  const [front,back]=await Promise.all([independent('^VIX',day,false,clock),
    independent('^VIX3M',day,termSource==='Cboe',clock)]);
  const v=snap.inputs.vix, u=c?.metrics?.vix3m_close;
  let spot=checkedPrint(v,snap.diagnostics.price_dates['^VIX'],front,day);
  let term=checkedPrint(u,c?.as_of_live,back,day);
  if(ok&&record.asOf.vix===day&&present(record.prints.vix)&&cents(record.prints.vix)!==cents(v))spot='CONFLICT';
  if(c?.as_of_live===day&&present(c?.metrics?.vix_close)&&cents(c.metrics.vix_close)!==cents(v))spot='CONFLICT';
  if(term==='OK'&&(!ok||record.asOf.vix3m!==day||record.asOf.vix!==day||c.stale||c.status!=='ok'||
     !['Yahoo Finance','Cboe'].includes(termSource)||!present(record.prints.vix3m)||
     cents(record.prints.vix3m)!==cents(u)||!finite(record.inputs?.vix_ratio)||
     Math.abs(record.inputs.vix_ratio-cents(v)/cents(u))>1e-8))term='UNVERIFIED_CURVE';
  let bits=domains.map(()=>null),unavailable=[];
  if(ok){
    try{
      const snapshot=intelligenceSnapshot(record,intelEvidence);
      const original=sixEvidence().warnings(record,snapshot);
      bits=domains.map(k=>[0,1].includes(original[k])?original[k]:null);
      unavailable=[...snapshot.missing_inputs,...snapshot.stale_sources.map(s=>s.id)];
    }catch{unavailable=['WARNING_INPUTS_UNAVAILABLE'];}
  }else unavailable=['MISSING_MATCHING_INTELLIGENCE'];
  if(spot!=='OK'||term!=='OK')bits[3]=null;
  return {spy:snap.inputs.spy,vix:spot==='OK'?cents(v):null,bits,spot,term,
    rv20_pct:ok?record.inputs?.rv20_pct??null:null,
    source:{...source,unavailable,intelligence_dates:ok?record.asOf:null,
      spot:{value:v,source:'Yahoo Finance',independent:front},
      term:{value:u??null,source:termSource??null,as_of:c?.as_of_live??null,independent:back}}};
}
