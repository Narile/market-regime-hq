// New settlements only. Never reinterpret an earlier receipt, even if its
// secondary source was missing. Only the installed database sets the policy.
const primary717=(()=>{
  const source="Tiingo EOD", policy="tiingo_primary_15_v1";
  const active=q=>q?.policy===policy;
  const tagged=s=>active(s?.diagnostics?.cross_check);
  async function enabled(db,day){
    if(day<"2026-12-31")return false;
    // An archived pre-migration database retains its old dual-required rule.
    if(!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hq_closing_policy'").first())return false;
    const p=await db.prepare("SELECT * FROM hq_closing_policy WHERE id=1").first();
    check(p?.policy===policy&&p.effective==="2026-12-31"&&p.tolerance_bps===15,"Closing policy unavailable");
    return true;
  }
  function history(k,day,bars){
    const dates=dailyFeeds.calendar(k,day);
    check(bars?.length===dates.length&&bars.every(([d,c,a,div,split],j)=>
      d===dates[j]&&positive(c)&&positive(a)&&Number.isFinite(div)&&div>=0&&split===1),k+" Tiingo history or split");
    const map=new Map(bars.map(([d,close,adj,div])=>[d,{close,adj,div,bar_at:d+"T00:00:00.000Z"}]));
    map.source=source;
    if(k!=="SPY")creditCheck(map,indexByDay.get(day));
    return map;
  }
  // The initial 16:15 sample and the two separately claimed vendor passes
  // never use a Yahoo ETF close to fill a gap in the authoritative tape.
  async function observeClose(env,day,now,prior,manual){
    ensure(env.TIINGO_API_KEY?.trim(),"SPY · Tiingo key unavailable");
    const provider=resilientQuotes(env);
    provider.getEquityHistory=async k=>{
      if(env[verificationRun]){
        const frame=env.primaryFrames?.[k];
        ensure(frame?.source===source&&frame.has(day),k+" missing Tiingo evidence");
        return frame;
      }
      const x=await dailyFeeds.equities(env,k,day,fetch,true);
      ensure(x.source===source);
      return history(k,day,x.bars);
    };
    const [frames,events]=await Promise.all([quotes(day,now,provider),Promise.all(["HYG","LQD"].map(async k=>[k,await issuerDates(k)])).then(Object.fromEntries)]);
    const snap={...calculate(frames,day,now,events,prior),locked:true};
    const d=snap.diagnostics;
    d.tiingo_prints={};
    for(const k of coreSymbols){
      d.tiingo_prints[k]=observedPrint(k,frames[k],day,snap.as_of);
      // Tiingo's midnight bar identifier names the session, not publication.
      d.observedAt[k]=stamp(sessions[indexByDay.get(day)][2]);
    }
    await confirmPrices(snap,events,true,crossCheck,manual);
    d.cross_check={...d.cross_check,policy,primary:source,tolerance_bps:15};
    return snap;
  }
  function checkedPrint(k,p,day,at,vendor){
    const i=indexByDay.get(day);
    return !!(p?.symbol===k&&p.source===vendor&&p.day===day&&p.observed_at===at&&
      p.bar_at?.slice(0,10)===day&&instant(p.bar_at)<=instant(at)&&positive(p.close)&&positive(p.adjClose)&&
      (k==="SPY"?p.spy===p.close&&positive(p.sma)&&Number.isInteger(p.epPassCount)&&p.epPassCount>=0&&
        p.epPassCount<=126&&p.epPct===p.epPassCount*100/126:
        p.start===dates[i-63]&&p.start_bar_at?.slice(0,10)===p.start&&Number.isFinite(instant(p.start_bar_at))&&
        positive(p.start_adj)&&positive(p.start_close)&&p.end_adj===p.adjClose&&p.return_pct===roc(p.end_adj,p.start_adj)));
  }
  function inputs(p){
    return {spy:p.SPY.close,sma:p.SPY.sma,epPct:p.SPY.epPct,epPassCount:p.SPY.epPassCount,
      hyg:p.HYG.return_pct,lqd:p.LQD.return_pct};
  }
  function snapshotValid(snap){
    const {day,diagnostics:d,inputs:s}=snap,prints=d.tiingo_prints;
    const at=instant(snap.as_of);
    return tagged(snap)&&snap.locked&&coreSymbols.every(k=>checkedPrint(k,prints?.[k],day,snap.as_of,source))&&
      at>=sessions[indexByDay.get(day)][2]+900&&
      Object.entries(inputs(prints)).every(([k,v])=>s[k]===v)&&
      ["HYG","LQD"].every(k=>["start_adj","end_adj"].every(a=>d.credit[k][a]===prints[k][a]));
  }
  // Retain both actual legs, including a missing secondary. Never create
  // synthetic Yahoo bars, or count a Tiingo-only check as dual evidence.
  function partialSignal(leg,r,now){
    const {symbol:k,day}=leg,i=indexByDay.get(day);
    if(leg.last_bar!==day||r.timestamp.at(-1)>now)return;
    const values=k==="SPY"?r.indicators?.quote?.[0]?.close:r.indicators?.adjclose?.[0]?.adjclose;
    const series=new Map(r.timestamp.map((at,j)=>[iso(at),{close:values?.[j]}]));
    if(!positive(series.get(day)?.close))return;
    if(k==="SPY"){
      try{leg.partial_input=verificationTrend(series,i)}catch{/* no complete trend */}
    }else if(positive(series.get(dates[i-63])?.close)){
      leg.partial_input={return_pct:roc(values.at(-1),series.get(dates[i-63]).close)};
    }
  }
  function signals(q){
    const observations=[];
    for(const [provider,prints] of [[source,q.tiingoPrints],["Yahoo Finance",q.yahooPrints]]){
      const usable=k=>checkedPrint(k,prints?.[k],q.day,q.checked_at,provider);
      const point=k=>usable(k)?prints[k]:provider===source?null:q.partial_inputs?.[k];
      const s=point("SPY"),h=point("HYG"),l=point("LQD");
      const add=(signal,keys,inputs,complete)=>{
        const trace=keys.map(symbol=>({symbol,...q.observation_trace?.[provider]?.[symbol]}));
        observations.push({day:q.day,slot:q.slot,provider,checked_at:q.checked_at,trace,signal,inputs,complete});
      };
      if(positive(s?.spy)&&positive(s.sma)){
        const ep=Number.isInteger(s.epPassCount)&&s.epPct===s.epPassCount*100/126;
        add("trend",["SPY"],{spy:s.spy,sma:s.sma,...(ep?{epPct:s.epPct,epPassCount:s.epPassCount}:{})},
          usable("SPY")||s.complete_raw===true);
      }
      if(Number.isFinite(h?.return_pct)&&Number.isFinite(l?.return_pct))
        add("credit",["HYG","LQD"],{hyg:h.return_pct,lqd:l.return_pct},usable("HYG")&&usable("LQD"));
    }
    return observations;
  }
  function classify(q,frames,secondary,meter,previous){
    q.policy=policy;
    q.tolerance_bps=15;
    q.tiingoPrints={};q.yahooPrints={};
    q.yahoo_missing=[];q.missing=[];q.pending=[];q.divergent=[];
    const {day,checked_at}=q;
    const priorPass=previous?.day===day&&previous.slot<q.slot&&instant(previous.checked_at)<instant(checked_at)?previous:null;
    q.evidence_version=2;
    q.price_conflicts=[];
    q.observation_trace={[source]:{}, "Yahoo Finance":{}};
    q.partial_inputs={};
    const bad=new Set(["corporate_action","unit_mismatch","conflicting_quote"]);
    for(const x of q.checks){
      const k=x.symbol,a=frames[k],b=secondary[k],actual=a?.get(day),other=b?.get(day);
      const core=coreSymbols.includes(k),t=actual&&x.status===200;
      const y=positive(other?.close)&&positive(other?.adj)&&b.source==="Yahoo Finance"&&
        other.bar_at?.slice(0,10)===day&&instant(other.bar_at)<=instant(checked_at)&&!q.yahoo_reuse?.symbols.includes(k);
      x.tiingoDate=t?day:null;x.tiingoSource=t?source:null;
      x.yahooDate=y?day:null;x.yahooSource=y?"Yahoo Finance":null;
      x.primary=t?[actual.close,actual.adj]:null;x.secondary=y?[other.close,other.adj]:null;
      if(!t)q.missing.push(k);
      if(!y)q.yahoo_missing.push(k);
      if(core&&t)q.tiingoPrints[k]=observedPrint(k,a,day,checked_at);
      if(core&&y)try{
        const p=observedPrint(k,b,day,checked_at);
        if(checkedPrint(k,p,day,checked_at,"Yahoo Finance"))q.yahooPrints[k]=p;
        else if(k==="SPY"&&p.spy===p.close&&positive(p.sma)&&p.epPassCount===null)
          q.partial_inputs.SPY={spy:p.spy,sma:p.sma,complete_raw:true};
      }catch{/* A valid closing pair can still be checked without the Yahoo lookback. */}
      x.bps=t&&y?primaryDelta717(x):null;
      const prior=priorPass?.checks?.find(z=>z.symbol===k);
      const attempts=meter.attempts(k);
      const last=attempts.at(-1);
      if(core){
        if(t){
          const leg=meter.attempts(k,"Tiingo").at(-1);
          q.observation_trace[source][k]={attempt:leg?.attempt??null,received_at:leg?.received_at??checked_at};
        }
        const leg=y?last:attempts.find(r=>r.partial_input);
        if(leg){
          q.observation_trace["Yahoo Finance"][k]={attempt:leg.attempt,received_at:leg.received_at};
          if(!y&&leg.partial_input)q.partial_inputs[k]=leg.partial_input;
        }
      }
      // Missing/partial data never supersede an earlier disagreement.
      // Only a subsequently validated, same-symbol pair can settle it.
      if(prior?.divergent){
        const carried=priorPass.price_conflicts?.filter(z=>z.symbol===k&&!z.resolved_at);
        q.price_conflicts.push(...(carried?.length?carried:[{day,symbol:k,provider:"Yahoo",slot:priorPass.slot,
          received_at:priorPass.checked_at,reason:"prior_divergence"}]));
      }
      for(const r of attempts){
        const fields=["raw","adjusted"].filter((key,j)=>t&&positive(r.current?.[key])&&
          Math.abs(percentChange(r.current[key],x.primary[j]))*100>15);
        if(fields.length||bad.has(r.reason))
          q.price_conflicts.push({day,symbol:k,provider:r.provider,slot:q.slot,attempt:r.attempt,
            received_at:r.received_at,fields,reason:bad.has(r.reason)?r.reason:"price_difference"});
      }
      const conflicts=q.price_conflicts.filter(z=>z.symbol===k);
      if(t&&y&&x.bps<=15&&!bad.has(last?.reason))
        for(const z of conflicts)if(z.slot<q.slot||z.attempt<last.attempt)z.resolved_at=checked_at;
      x.divergent=!!(x.bps>15||conflicts.some(z=>!z.resolved_at));
      x.pending=core&&t&&y&&actual.div>0&&!reflects(b,day,actual.div)?[day]:
        (!y&&prior?.pending?.length?[day]:[]);
      if(x.divergent)q.divergent.push(k);
      if(x.pending.length)q.pending.push(k);
    }
    q.signal_history=[...(priorPass?(priorPass.signal_history??signals(priorPass)):[]),...signals(q)];
    const measured=q.checks.filter(x=>coreSymbols.includes(x.symbol)&&x.bps!==null);
    q.max_core_bps=measured.length?Math.max(...measured.map(x=>x.bps)):null;
    q.state=q.missing.length?"single":q.divergent.length||q.pending.length?"warning":"verified";
    q.secondary_status=q.divergent.length||q.pending.length?"review":q.yahoo_missing.length?"delayed":"matched";
    q.yahoo_unresolved=q.yahoo_missing.slice();
    return q;
  }
  function reflects(rows,day,amount){
    const prev=rows.get(dates[indexByDay.get(day)-1]),cur=rows.get(day);
    if(!positive(prev?.adj)||!positive(prev?.close))return false;
    const ratio=(cur.adj/cur.close)/(prev.adj/prev.close);
    return ratio>1&&Math.min(Math.abs(prev.close*(1-1/ratio)-amount),Math.abs(cur.close*(ratio-1)-amount))<=0.0006;
  }
  function review(snap,q,now){
    const read=(v,name)=>{
      const {trend,credit,trend_diff,credit_spread,projected_share_pct}=model(v,"base_me");
      return {source:name,trend,credit,trend_diff,credit_spread,projected_share_pct,epPct:v.epPct,epPassCount:v.epPassCount};
    };
    const original=read(snap.inputs,"Locked close"),changed=[],missing=[],priceIssues=[];
    const valid=(prints,vendor)=>coreSymbols.every(k=>checkedPrint(k,prints?.[k],snap.day,q.checked_at,vendor));
    const primary=valid(q.tiingoPrints,source)?inputs(q.tiingoPrints):null;
    const secondary=valid(q.yahooPrints,"Yahoo Finance")?inputs(q.yahooPrints):null;
    if(!primary)missing.push(source);
    if(!active(q)||q.day!==snap.day||!snapshotValid(snap)||!(instant(q.checked_at)<=now)||
      checkSlot(q.day,instant(q.checked_at))!==q.slot||q.state!=="verified")priceIssues.push("Close evidence");
    else {
      validateComparison(q,snap.day,now);
      for(const k of coreSymbols){
        const p=q.tiingoPrints[k],old=snap.diagnostics.tiingo_prints[k];
        if(!p||Math.abs(percentChange(p.close,old.close))*100>15||Math.abs(percentChange(p.adjClose,old.adjClose))*100>15)
          priceIssues.push(k);
      }
    }
    // Re-evaluate the recorded observations against the actual locked
    // prices. Never net opposite light changes or mix vendors or slots.
    const outstanding=new Map(),history=q.evidence_version===2?q.signal_history:signals(q);
    if(q.evidence_version===2)ensure(JSON.stringify(history.filter(r=>r.slot===q.slot))===JSON.stringify(signals(q)),
      "Missing or inconsistent decision observations");
    for(const r of history){
      ensure(r.day===snap.day&&r.slot<=q.slot&&instant(r.checked_at)<=instant(q.checked_at),"Decision evidence chronology");
      for(const mode of modes){
        if(r.signal==="trend"&&mode!=="base_me"&&!Number.isInteger(r.inputs.epPassCount))continue;
        const a=model(snap.inputs,mode),b=model({...snap.inputs,...r.inputs},mode);
        const key=r.provider+" "+mode+" "+r.signal;
        if(a[r.signal]!==b[r.signal])outstanding.set(key,{...r,mode,reason:"signal_disagreement"});
        else if(r.complete)outstanding.delete(key);
      }
    }
    for(const r of outstanding.values()){
      const label=r.provider+" "+r.mode;
      if(!changed.includes(label))changed.push(label);
    }
    return {policy,original,...(q.evidence_version===2?{signal_conflicts:[...outstanding.values()]}:{}),yahoo:secondary?read({...snap.inputs,...secondary},"Yahoo Finance"):null,
      tiingo:primary?read({...snap.inputs,...primary},source):null,changed,missing,priceIssues,
      checked_at:q.checked_at,recorded_at:stamp(now),status:missing.length?"incomplete":
        changed.length||priceIssues.length?"review":"verified"};
  }
  function proof(snap,q,now){
    return {policy,day:snap.day,slot:q.slot,checked_at:q.checked_at,locked:snap.diagnostics.tiingo_prints,
      tiingo:q.tiingoPrints,fresh_yahoo:q.yahooPrints,yahoo_missing:q.yahoo_missing,
      ...(q.evidence_version===2?{evidence_version:2,signal_history:q.signal_history,price_conflicts:q.price_conflicts}:{}),
      decision_review:review(snap,q,now)};
  }
  function verify(snap,p,now){
    ensure(snapshotValid(snap)&&active(p)&&p.day===snap.day&&p.decision_review?.status==="verified"&&
      !p.decision_review.changed?.length&&!p.decision_review.signal_conflicts?.length&&
      !p.price_conflicts?.some(r=>!r.resolved_at)&&instant(p.checked_at)<=now&&p.checked_at===p.decision_review.checked_at&&
      JSON.stringify(p.locked)===JSON.stringify(snap.diagnostics.tiingo_prints)&&
      coreSymbols.every(k=>checkedPrint(k,p.tiingo?.[k],snap.day,p.checked_at,source)),"Invalid Tiingo evidence");
    return true;
  }
  async function record(db,snap,q,now){
    ensure(active(q)&&q.day===snap.day&&[1,2].includes(q.slot),"NEAR-TIE · Awaiting Tiingo closing data");
    const p=proof(snap,q,now),ok=p.decision_review.status==="verified";
    await db.prepare("INSERT OR IGNORE INTO tie_evidence465(day,slot,checked_at,status,quotes) VALUES(?,?,?,?,?)")
      .bind(snap.day,q.slot,stamp(now),ok?"agreed":p.decision_review.status==="incomplete"?"pending":"disagreement",JSON.stringify(p)).run();
    // An incomplete first pass may recover on a new, complete second pass.
    if(!ok){
      if(q.slot===1)throw Error("SPY · Tiingo close awaiting final verification");
      const r=p.decision_review;
      throw Object.assign(Error(mismatchMessage),{code:"POLARITY",details:{primary:r.original,
        secondary:r.yahoo??r.tiingo??r.original,decision_review:r,near_tie_quotes:p}});
    }
    verify(snap,p,now);
    snap.diagnostics.near_tie_quotes=p;
  }
  function evidence(q){
    return {policy,tolerance_bps:15,secondary_status:q.secondary_status,yahoo_missing:q.yahoo_missing};
  }
  function receiptMatches(done,q){
    if(!active(q))return !active(done)&&!done.yahoo_unresolved?.length&&!q.yahoo_unresolved?.length;
    return active(done)&&done.tolerance_bps===15&&done.secondary_status===q.secondary_status&&
      JSON.stringify(done.yahoo_unresolved)===JSON.stringify(q.yahoo_missing)&&
      JSON.stringify(done.yahoo_missing)===JSON.stringify(q.yahoo_missing);
  }
  // A comparison can finish before its correction receipt commits. The
  // public status must refer to the same final seal and observation.
  async function confirmation(db,q,now){
    if(!active(q)||q.slot!==2||q.state!=="verified"||q.quarantine)return null;
    validateComparison(q,q.day,now);
    const done=(await correctionDetails(db,now)).find(x=>x.market_date===q.day);
    if(!done?.reconciled||!receiptMatches(done,q)||done.checked_at!==q.checked_at)return null;
    const tip=await db.prepare("SELECT * FROM journal465 WHERE json_extract(payload,'$.reading_date_et')=? ORDER BY audit_id DESC LIMIT 1").bind(q.day).first();
    if(!tip||tip.row_sha256!==done.ledger_head)return null;
    const row=recordOf(tip);
    if(await auditHash(row)!==done.ledger_head||row.checkedAt!==q.checked_at||
       row.etfChecks!==JSON.stringify(q.checks)||row.crossCheckStatus!=="verified")return null;
    if(await db.prepare("SELECT day FROM discrepancies46 WHERE day=? AND reviewed IS NULL").bind(q.day).first())return null;
    return {day:q.day,status:"confirmed_tiingo_primary",...evidence(q),checked_at:q.checked_at,
      allocation_authority_pct:0,ledger_head:done.ledger_head};
  }
  async function present(db,b,edition,now){
    if(!tagged(b)||!b.locked||b.hold)return;
    const q=await cachedCheck(db,b.day,2);
    const core=await confirmation(db,q,now);
    b.feed_edition="Tiingo EOD · Verification pending";
    if(!core)return;
    const research_day=edition?.day??null;
    b.vintage={...b.vintage,price_day:b.day,core,verified:b.day,
      official:{day:b.day,checked_at:core.checked_at,pending_session:null,
        research_day,id:research_day===b.day?edition.id:null}};
    b.feed_edition=q.yahoo_missing.length?"Tiingo EOD · Yahoo cross-check delayed":"Tiingo EOD · Yahoo within 15 bps";
    b.diagnostics.cross_check={...b.diagnostics.cross_check,confirmation_status:core.status,secondary_status:q.secondary_status};
  }
  return {partialSignal,confirmation,present,active,tagged,enabled,observeClose,history,classify,review,proof,record,verify,snapshotValid,evidence,receiptMatches};
})();
