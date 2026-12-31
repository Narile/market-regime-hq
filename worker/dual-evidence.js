// Prospective read-only equivalence check. The closing policy can admit
// Tiingo alone. The research protocols below still require both providers.
const dualEvidence=(registration=>{
  const identical=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const t='Tiingo EOD',y='Yahoo Finance';
  // A request-local capability only. Disabling this reader preserves the
  // scheduled writers, records an abstention and leaves legacy reads alone.
  const disabled=Symbol('dual-proof-disabled');
  function context(env){
    if(env.HQ_DUAL_PROOF_DISABLED!=='1')return env;
    const db=env.DB;
    return Object.create(env,{DB:{value:{[disabled]:true,prepare:sql=>db.prepare(sql),batch:qs=>db.batch(qs)}}});
  }
  const failed=reason=>({reason:'DUAL_'+reason});
  const tagged=(s,q,d)=>!!(s?.diagnostics?.cross_check?.policy||q?.policy||d?.policy);
  // Reconstruct an independent observation from the recorded final request,
  // never from the primary lock, a tolerated delta, or a cached first pass.
  function fresh(q,k,day){
    const x=q.checks.find(v=>v.symbol===k);
    const bars=q.yahoo_observations?.[k]?.filter(v=>v.day===day&&v.status==='complete');
    const b=bars?.[0];
    if(!sameSession(x,day)||x.pending.length||x.divergent||bars?.length!==1||
      b.provider!==y||b.symbol!==k||(k==='SPY'&&b.split_checked!==true)||b.observed_at!==q.checked_at||
      b.bar_at?.slice(0,10)!==day||!(instant(b.bar_at)<=instant(q.checked_at))||
      !identical([b.close,b.adj],x.secondary))return false;
    if(!coreSymbols.includes(k))return true;
    const p=q.yahooPrints?.[k];
    return p?.symbol===k&&p.day===day&&p.source===y&&p.bar_at===b.bar_at&&
      p.observed_at===q.checked_at&&p.close===b.close&&p.adjClose===b.adj;
  }
  async function read(db,s,q,done,claimed,day,now,receipts,priceOnly=false){
    // A legacy record uses its original compiled evidence reader verbatim.
    if(!tagged(s,q,done))return null;
    if(db[disabled])return failed('READER_DISABLED');
    try{
      if(day<registration.effective_session||!primary717.active(q)||!primary717.active(done)||
        !primary717.tagged(s)||!primary717.snapshotValid(s)||s.day!==day||s.inputs.day!==day||
        s.diagnostics.price_dates?.SPY!==day)return failed('ORIGINAL_LOCK');
      const checked=instant(q.checked_at),claim=instant(claimed);
      if(receipts.length!==1||!sameCorrection(day,claimed,done.receipt,receipts[0]))return failed('STALE_RECEIPT');
      if(q.slot!==2||q.day!==day||q.quarantine||done.checked_at!==q.checked_at||
        done.receipt?.market_date!==day||done.receipt.run_at_et!==writtenET(claimed)||
        !(instant(s.as_of)<=checked&&claim<=checked&&checked<=now)||
        checkSlot(day,claim)!==2||checkSlot(day,checked)!==2)return failed('FINAL_TIME');
      validateComparison(q,day,now);
      if(!primary717.receiptMatches(done,q))return failed('RECEIPT_POLICY');
      const lineage=q.yahoo_lineage;
      if(lineage?.provider!==y||lineage.observed_at!==q.checked_at||lineage.compared_at!==q.checked_at||
        lineage.symbols?.length!==0||done.observed_at!==q.checked_at||done.reused?.length!==0||
        q.yahoo_reuse||q.yahoo_provenance_unknown)return failed('SECONDARY_NOT_FRESH');
      const kset=priceOnly?['SPY']:twelve;
      if(!kset.every(k=>fresh(q,k,day)))return failed('MISSING_OR_DISPUTED_LEG');
      if(!kset.every(k=>!coreSymbols.includes(k)||q.checks.find(v=>v.symbol===k).bps<=10))
        return failed('RESEARCH_DELTA');
      const spy=q.yahooPrints.SPY,p=q.tiingoPrints.SPY;
      if(s.inputs.spy!==spy.close||s.inputs.spy!==p.close||p.spy!==p.close||spy.spy!==spy.close||
        p.bar_at?.slice(0,10)!==day||!(instant(p.bar_at)<=checked))return failed('EXACT_SPY');
      if(!kset.filter(k=>coreSymbols.includes(k)).every(k=>{
        const old=s.diagnostics.tiingo_prints[k],last=q.tiingoPrints[k];
        return ['close','adjClose'].every(a=>Math.abs(percentChange(last[a],old[a]))*100<=10);
      }))return failed('LOCK_DELTA');
      if(!priceOnly){
        const review=primary717.review(s,q,now);
        if(q.state!=='verified'||q.secondary_status!=='matched'||!review.yahoo||review.status!=='verified'||
          done.receipt.status!=='verified'||done.receipt.symbols_verified!==12||
          done.coverage?.length!==12||!twelve.every(k=>done.coverage.includes(k))||
          !['pending','missing','divergent'].every(k=>done[k]?.length===0))return failed('COVERAGE');
      }
      // Resolve the newest core pair and their final revisions, rather than
      // trusting a second self-consistent old receipt for the same date.
      const pair=(await db.prepare(`SELECT b.*,a.audit_id,a.payload mark,a.row_sha256 seal,
        a.previous_sha256 parent,(SELECT MAX(j.audit_id) FROM journal465 j WHERE j.core_id=b.row_id) latest
        FROM ledger46 b LEFT JOIN audit465 a ON a.core_id=b.row_id AND a.slot=2
        WHERE b.reading_date_et=? ORDER BY b.row_id DESC LIMIT 2`).bind(day).all()).results;
      const [other,base]=pair,cut=sessions[indexByDay.get(day)+1][1];
      if(!base?.mark||!other?.mark||base.mode!=='base_me'||other.mode!=='extra_patient_me'||
        other.row_id!==base.row_id+1||other.previous_sha256!==base.row_sha256||
        other.audit_id!==base.audit_id+1||other.parent!==base.seal||
        (done.receipt.status==='verified'&&done.ledger_head!==other.seal))return failed('LINKED_SEALS');
      const audit=provenance(q,day,now);
      let sealed=checked;
      for(const row of [base,other]){
        const mark=JSON.parse(row.mark),lock=JSON.parse(row.snapshot);
        const written=instant(row.write_timestamp_utc),time=instant(mark.write_timestamp_utc);
        if(row.latest!==row.audit_id||mark.row_id!==row.audit_id||mark.mode!==row.mode||
          mark.primary_vendor!==t||row.primary_vendor!==t||mark.reading_date_et!==day||
          !(instant(s.as_of)<=written&&written<=checked&&sealed<=time&&time<=now&&time<cut)||
          row.row_sha256!==await digestRow(row,row.previous_sha256)||mark.coreRowId!==row.row_id||
          mark.coreWriteUtc!==row.write_timestamp_utc||mark.coreSha256!==row.row_sha256||
          mark.previous_sha256!==row.parent||row.seal!==await auditHash(mark)||
          mark.checkSlot!==2||mark.checkedAt!==q.checked_at||(!priceOnly&&mark.crossCheckStatus!==audit.crossCheckStatus)||
          mark.etfChecks!==audit.etfChecks||mark.etfExceptions!==audit.etfExceptions||mark.spy_close!==p.close||
          lock.as_of!==s.as_of||lock.inputs.spy!==p.close||!primary717.snapshotValid(lock)||
          !identical(lock.diagnostics.tiingo_prints,s.diagnostics.tiingo_prints))
          return failed('REVISION_OR_PRICE_SEAL');
        sealed=time;
        const tied=JSON.parse(mark.near_tie_quotes||'null');
        if(!primary717.active(tied)||tied.day!==day||tied.slot!==2||tied.checked_at!==q.checked_at||
          !kset.filter(k=>coreSymbols.includes(k)).every(k=>
            identical(tied.locked[k],s.diagnostics.tiingo_prints[k])&&
            identical(tied.tiingo[k],q.tiingoPrints[k])&&identical(tied.fresh_yahoo[k],q.yahooPrints[k])))
          return failed('SEALED_PRINT');
      }
      return {yahoo:spy,source:{evidence_reader:registration.id,reader_sha256:registration.digest,
        research_policy:q.policy,evidence_scope:priceOnly?'SPY_PRICE_ONLY':'TWELVE_DUAL',
        locked_spy:s.diagnostics.tiingo_prints.SPY,base_revision:base.audit_id,base_seal:base.seal,
        revision:other.audit_id,seal:other.seal}};
    }catch{return failed('INVALID_COMPARISON_OR_SEAL');}
  }
  return {read,context};
})(__DUAL_PROTOCOL__);
