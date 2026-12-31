const schema='hq-ew-v1.0.0',benchmark='ew_bench_lights_sma200_vix',models=['sd-1','sd-2',benchmark];
const contract={engine_version:'4.6.5',overlay_live_weight:0,authority:'OBSERVATIONAL_ONLY_NO_TRADE_SIGNAL'};
const veto={allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
const reasons=['SD2_DISABLED','VERIFICATION_FAILED','STALE_INPUT','INSUFFICIENT_HISTORY','INSUFFICIENT_SAMPLE'];
const first='2026-12-31';
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const assertEW=(ok,reason='SCHEMA')=>{if(!ok)throw Error(reason);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function contractBody(id,day,at,input,sha){
  const k=indexByDay.get(day),d=input.data,v=d.vix,a=d.anchor,core=input.core;
  const corr=d.prices?.corr??null,share=core.share;
  const base=input.estimates[0],low=base.confidence_tier==='LOW_POWER_EXPLORATORY';
  const ok=pos(d.spot_vix)&&d.spot_vix===v.value&&v.obs_date===day&&v.yahoo===v.value&&v.cboe===v.value;
  return {schema_version:schema,engine_contract:contract,...veto,
    record_meta:{model_id:id,as_of_close_date:day,recorded_at_utc:at,next_executable_close:dates[k+1],
      next_session_open_utc:stamp(sessions[k+1][1]),status:input.reason?'ABSTENTION':'FORECAST',
      abstention_reason:input.reason,input_snapshot_sha256:sha,verification_passed:ok,
      mode:input.mode},
    data_lineage:{dgs10:d.macro?.dgs10??null,threefytp10:d.macro?.threefytp10??null,vix_spot:v,
      training_through:seed.through,training_sha256:seed.digest},
    spot_vix:d.spot_vix,
    context_state:{in_5pct_pullback_episode:a?!!a.start:null,episode_start:a?.start??null,
      first_crossing:a?.trigger??false,scheduled_equity_pct:share,
      trend_light:core.trend,credit_light:core.credit,spy_dist_sma200_pct:core.dist,
      stocks_bonds_corr_63d:{value:corr,cushion_regime:corr===null?'UNKNOWN':corr>=.15?'REDUCED':'BELOW_THRESHOLD'}},
    channel_1_escalation_prob:{...base,base_rate_prior_2007_2026:.227,base_rate_prior_1956_2026:.129,
      historical_precision_at_budget:4/14,parallel_targets:input.estimates.slice(1)},
    channel_2_two_speed:{fast_shock_cluster:d.fast,slow_erosion_context:{
      drivers:['trend_spy_sma200','credit_hyg_lqd_63d','curve_12m_inv'],credit_spread_pct:core.spread,
      curve_12m_inv:d.macro?.curve??null}},
    ui_guardrails:{suppress_binary_crash_badge:true,show_base_rate_anchor:true,
      show_historical_false_alarm_ratio:'4 of 14 escalated to -18%; 10 did not',
      banner_text:'SHADOW LEDGER · 0% MODEL WEIGHT. Advisory telemetry only'+(low?' (low effective sample).':'.')}};
}
function validateBody(body,input,day,id,at){
  const i=indexByDay.get(day),m=body.record_meta,d=input.data;
  assertEW(models.includes(id)&&body.schema_version===schema&&m.model_id===id&&m.as_of_close_date===day&&d.day===day&&
    m.recorded_at_utc===at&&instant(at)>=sessions[i][2]&&instant(at)<sessions[i+1][1]&&
    m.next_session_open_utc===stamp(sessions[i+1][1])&&m.next_executable_close===dates[i+1],'CLOCK');
  assertEW(same(body.engine_contract,contract)&&Object.entries(veto).every(([k,v])=>body[k]===v));
  assertEW((m.status==='FORECAST'&&m.abstention_reason===null&&m.verification_passed===true)||
    (m.status==='ABSTENTION'&&reasons.includes(m.abstention_reason)));
  assertEW(/^[0-9a-f]{64}$/.test(m.input_snapshot_sha256)&&m.abstention_reason===input.reason);
  assertEW([null,0,50,100].includes(input.core.share)&&['trend','credit'].every(k=>[null,'GREEN','RED'].includes(input.core[k])));
  assertEW(['SHADOW_VERIFY','PROSPECTIVE'].includes(m.mode)&&
    (m.mode!=='SHADOW_VERIFY'||id==='sd-2'&&input.reason==='SD2_DISABLED'));
  if(m.verification_passed)assertEW(pos(body.spot_vix)&&body.spot_vix===d.vix.value&&d.vix.obs_date===day,'SPOT_VIX');
  else assertEW(m.status==='ABSTENTION'&&body.spot_vix===null,'SPOT_VIX');
  const bounded=p=>valid(p)&&p>=0&&p<=1;
  assertEW(input.estimates.length===5);
  for(const [j,t] of input.estimates.entries()){
    const b=t.benchmark_prob_lights_sma200_vix,p=t.candidate_prob,ci=t.ci_95;
    assertEW(t.target===targetEW(horizonsEW[j])&&t.stratum_pct===input.core.share&&
      Number.isInteger(t.n_effective_positive_episodes)&&t.n_effective_positive_episodes>=0&&
      t.n_effective_positive_episodes<=t.n_mature&&ci.length===2&&
      (p===null?b===null&&ci.every(x=>x===null):[b,p,...ci].every(bounded)&&ci[0]<=ci[1]));
    const low=p==null||t.n_effective_positive_episodes<5||ci[1]-ci[0]>.35;
    assertEW(t.confidence_tier===(low?'LOW_POWER_EXPLORATORY':'EXPLORATORY'));
  }
  if(id===benchmark)assertEW((m.status==='FORECAST')===(input.estimates[0].candidate_prob!=null));
  if(m.status==='FORECAST')assertEW(input.core.trend&&input.core.credit&&valid(input.core.dist)&&valid(input.core.spread)
    &&input.core.share!=null&&!d.macro?.stale&&d.macro?.dgs10&&d.macro.threefytp10&&input.verified);
  const issue=input.issue;
  if(issue){
    assertEW(issue.forecasts.length===22&&issue.n===issue.forecasts.filter(v=>!v.reason).length);
    for(const r of [...issue.forecasts,...(issue.challenger||[])])
      assertEW(r.reason?r.probability===null:bounded(r.probability));
  }
  if(id!==benchmark&&m.status==='FORECAST')assertEW(issue?.n>0);
  assertEW(same(body,contractBody(id,day,at,input,m.input_snapshot_sha256)));
}
async function decode(row){
  const {digest,snapshot,body,as_of_close_date:day,model_id:id,recorded_at_utc:at}=row;
  assertEW(row.schema_version===schema&&digest===await hash(body),'RECORD_HASH');
  const data=JSON.parse(body),input=JSON.parse(snapshot);
  assertEW(await hash(snapshot)===data.record_meta.input_snapshot_sha256,'INPUT_HASH');
  validateBody(data,input,day,id,at);
  assertEW(row.next_session_open_utc===data.record_meta.next_session_open_utc&&
    instant(row.persisted_at)>=sessions[indexByDay.get(day)][2]&&instant(row.persisted_at)<instant(row.next_session_open_utc),'CLOCK');
  return {data,input,digest,persisted:row.persisted_at};
}
const find=(db,id,day)=>db.prepare('SELECT * FROM hq_ew WHERE model_id=? AND as_of_close_date=? AND schema_version=?').bind(id,day,schema).first();
async function receipt(db,id,day,digest,status,reason=null){
  const sql='SELECT * FROM hq_ew_check WHERE model_id=? AND day=? AND version=? AND status=?';
  const read=()=>db.prepare(sql).bind(id,day,schema,status).first();
  let r=await read();
  if(!r){
    try{await db.prepare('INSERT INTO hq_ew_check(model_id,day,version,digest,status,reason) VALUES(?,?,?,?,?,?)')
      .bind(id,day,schema,digest,status,reason).run();}
    catch(e){if(!await read())throw e;}
    r=await read();
  }
  assertEW(r?.status===status&&r.digest===digest,'RECEIPT');
  return r;
}
async function seal(db,id,day,clock,input){
  try{
    let row=await find(db,id,day);
    if(!row){
      const snapshot=JSON.stringify(input),sha=await hash(snapshot),at=stamp(clock());
      const body=contractBody(id,day,at,input,sha);
      validateBody(body,input,day,id,at);
      const payload=JSON.stringify(body),digest=await hash(payload);
      let inserted=false;
      try{
        await db.prepare('INSERT INTO hq_ew(model_id,as_of_close_date,schema_version,recorded_at_utc,next_session_open_utc,snapshot,body,digest) VALUES(?,?,?,?,?,?,?,?)')
          .bind(id,day,schema,at,body.record_meta.next_session_open_utc,snapshot,payload,digest).run();
        inserted=true;
      }catch(e){if(!await find(db,id,day))throw e;}
      row=await find(db,id,day);
      assertEW(row&&(!inserted||row.digest===digest&&row.snapshot===snapshot),'WRITE_MISMATCH');
    }
    const r=await decode(row);
    const ok=r.data.record_meta.verification_passed;
    await receipt(db,id,day,r.digest,ok?'VERIFIED':'FAILED',ok?null:'SPOT_VIX');
    return r;
  }catch(e){
    await receipt(db,id,day,null,'FAILED',['CLOCK','SCHEMA','RECORD_HASH','INPUT_HASH','WRITE_MISMATCH'].includes(e.message)?e.message:'WRITE_OR_READ_FAILED').catch(()=>{});
    throw e;
  }
}
// A ten-session window must be gap-free on the exchange calendar. A retry
// cannot erase a failed read, and an overnight retry is not a second cycle.
async function streak(db,i){
  const records=await db.prepare(`SELECT e.*,v.checked_at FROM hq_ew e JOIN hq_ew_check v
    ON e.model_id=v.model_id AND e.as_of_close_date=v.day AND e.schema_version=v.version
    WHERE e.model_id='sd-2' AND e.schema_version=? AND e.as_of_close_date BETWEEN ? AND ?
    AND v.digest=e.digest AND v.status='VERIFIED' AND v.checked_at>=e.persisted_at AND v.checked_at<e.next_session_open_utc
    AND NOT EXISTS (SELECT 1 FROM hq_ew_check c WHERE c.model_id=e.model_id AND c.version=e.schema_version AND c.day=e.as_of_close_date AND c.status!='VERIFIED')
    ORDER BY e.as_of_close_date DESC`).bind(schema,dates[i-9],dates[i]).all();
  let count=0;
  for(const row of records.results){
    if(row.as_of_close_date!==dates[i-count])break;
    try{
      const r=await decode(row);
      if(!r.data.record_meta.verification_passed||!r.input.clean_cycle)break;
    }catch{break;}
    count++;
  }
  return count;
}
