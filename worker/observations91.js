// Read-only branch of the display. It never mutates the policy bundle, the
// certified panel edition, or the registered research streams.
const observations91=(()=>{
 const veto={allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
 const eligible=display=>({display,scoring:false,decision:false,study:false,alert:false});
 const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
 const ok=n=>Number.isFinite(n);
 function field(source,day,n,quality,reason,meta={}){
   const visible=!!day&&ok(n)&&!['conflict','missing','invalid'].includes(quality);
   return {source,period:day,available_at:null,received_at:null,validated_at:null,verified_through:visible?day:null,eligible:visible,
    next_expected:'Next scheduled close',revision:null,...meta,value:visible?n:null,quality:visible?quality:quality==='conflict'?'conflict':'missing',
    reason:reason||(visible?'Dated observation only':'No eligible observation'),eligibility:eligible(visible)};
 }
 function fields(day,c,i,m,at){
   const d=i?.as_of_et===day&&!i.disputed&&!i.eligibility?.disputed&&(!i.display_evidence||i.display_evidence.session===day)?i.display_inputs:null;
   const good=c?.day===day&&c.allocation_authority_pct===0&&c.changes_the_share===false;
   const t=i?.macro?.tile10,missing=i?.missing_inputs||[];
   const output={};
   for(const [key,source,n] of [
     ['small','IWM/SPY',i?.clusters?.B_credit_breadth?.iwm_status==='ok'?d?.iwm_spy:null],
     ['gold','GLD',d?.gold],['premium','THREEFYTP10',d&&!t?.halted&&ok(t?.d_tp126)?100*t.d_tp126:null],
     ['weak','hedge_triangle',d?.ief_worst],['sectors','breadth',d?.c06_cnt],
     ['credit','HYG/LQD',d?.credit_spread],['trend','SPY',d?.trend_diff],['equityVol','VIX',d?.vix_gap],
     ['bondVol','MOVE',d?.move_gap],['rv','SPY',d?.rv20],['yieldRange','TNX',d?.t65],
     ['btc','BTC-USD',d?.btc],['jointVix','VIX',good&&c.joint?.allocation_authority_pct===0?c.joint.vix_rank:null],
     ['jointMove','MOVE',good&&c.joint?.allocation_authority_pct===0?c.joint.move_rank:null],
     ['realChange','DFII10',good&&c.tightening?.allocation_authority_pct===0?c.tightening.real_bps:null],
     ['inflationChange','T10YIE',good&&c.tightening?.allocation_authority_pct===0?c.tightening.breakeven_bps:null],
     ['percentile','SPY',good?c.rv_rank:null],['dispersion','Sector SPDRs',good?c.dispersion?.rank:null]]){
     const allowed=!missing.some(x=>x===source||typeof x==='string'&&x.startsWith(source+'.'))&&!i?.stale_sources?.some(x=>x.id===source)&&
       i?.eligibility?.rows?.[key]?.eligible!==false;
     output[key]=field(source,day,allowed?n:null,'dated',ok(n)&&allowed?null:source+' evidence missing or outside its window',
       {received_at:key==='percentile'||key==='dispersion'?c?.as_of??null:i?.display_evidence?.captured??null,validated_at:at,revision:i?.display_evidence?.revision??null});
   }
   for(const k of ['TOTCI','DRTSCILM','privateMoney']){
     const r=good&&c.capital?.[k],equity=k==='privateMoney';
     const source=equity?'NCBEILQ027S':k;
     const usable=r&&!r.disputed&&r.state!=='Unavailable'&&r.period&&r.released&&r.series===source&&r.allocation_authority_pct===0&&r.period<=r.released&&r.released<=day&&
       (!equity||r.measure==='corporate_equity_liabilities'&&r.credit_eligible===false);
     const age=(Date.parse(day)-Date.parse(equity?r?.released:r?.period))/86400000;
     const expired=usable&&(!ok(age)||/halt/i.test(r.state)||age>(k==='TOTCI'?21:105));
     const value=usable?(equity?r.yoy:r.value):null;
     output[k]=field('FRED · '+source,usable?r.period:null,value,expired?'expired':r?.history_only?'archive':'latest_release',
       expired?'Outside release cadence':r?.reason,{available_at:r?.published_at||r?.released||null,received_at:r?.received_at||null,
         validated_at:at,next_expected:k==='TOTCI'?'Weekly release':'Quarterly release',credit_eligible:false});
   }
   const matrix=m?.metrics?.through===day&&m?.verified?m.matrix:null;
   output.matrix=(matrix?.families||Array(7).fill(null)).map((v,j)=>field('Family '+(j+1),day,typeof v==='boolean'?Number(v):null,'dated',typeof v==='boolean'?null:'Family input missing',{validated_at:at}));
   return output;
 }
 async function attempt(db,day,now,policy){
   const r=await db.prepare("SELECT job_name,run_at_et,status,symbols_verified FROM receipts465 WHERE market_date=? AND job_name IN ('eod_verification','correction_verification') ORDER BY id DESC LIMIT 1").bind(day).first();
   const q=await cachedCheck(db,day,2);
   const current=q?.day===day?q:null;
   const proof=primary717.active(current)?(policy?.vintage?.core?.status==="confirmed_tiingo_primary"&&policy.day===day?policy.vintage.core:await primary717.confirmation(db,current,now)):null;
   const confirmed=(!primary717.active(current)||!!proof)&&r?.status==='verified'&&r.symbols_verified===12&&current?.state==='verified'&&
     (r.job_name==='correction_verification'?2:1)===current.slot;
   const end=r?.job_name==='correction_verification'&&r.status!=='outside_window';
   const clock=et(now).day===day?eodClock.format(new Date(now*1000)):'23:59';
   const next=confirmed&&end?null:end||clock>='21:30'?'Escalated':
     clock<'17:45'?'17:45 ET':!r&&clock<'17:50'?'17:50 ET watchdog':clock<'20:15'?'20:15 ET':clock<'20:20'?'20:20 ET recovery':'Escalated';
   return {day,job:r?.job_name??null,run_at:r?.run_at_et??null,status:r?.status??'awaiting receipt',
     ...(primary717.active(current)?{...primary717.evidence(current),confirmation_status:proof?.status??"pending"}:{}),
     matched:primary717.active(current)?current.checks.filter(x=>x.bps!==null&&!x.divergent&&!x.pending.length).length:r&&r.status!=='outside_window'?r.symbols_verified:null,confirmed,checked_at:current?.checked_at??null,
     yahoo_missing:current?.checks?.filter(x=>x.yahooDate!==day).map(x=>x.symbol)??[],
     tiingo_missing:current?.checks?.filter(x=>x.tiingoDate!==day).map(x=>x.symbol)??[],
     conflict:current?.divergent||[],pending:current?.pending||[],next};
 }
 async function indicative(db,day,now){
   const out={};
   // Each table has its own source dates. Do not trust a cache key over the embedded date.
   for(const [table,name,keys,source] of [
    ['curve633','vix_curve_radar',{volatilityCurve:'vix_ratio'},'VIX / VIX3M'],
    ['triangle632','corr_triangle',{spy_gld:'corr_spy_gld_63d',spy_ief:'corr_spy_ief_63d',ief_gld:'corr_ief_gld_63d'},'SPY / IEF / GLD'],
    ['growth631','growth_dollar_quad',{cyclicals:'xli_xlu_63d_pct',dollar:'uup_dist_ma126_pct'},'XLI / XLU / UUP']]){
     const row=await Promise.resolve().then(()=>db.prepare('SELECT started,payload FROM '+table+' WHERE day=?').bind(day).first()).catch(()=>null);
     let panel;
     try{panel=row?.payload?JSON.parse(row.payload):null;}catch{panel=null;}
     const q=panel?.[name];
     const valid=q?.as_of_live===day&&!q.stale&&q.allocation_authority_pct===0&&row.started<=now;
     for(const [key,column] of Object.entries(keys)){
       const proof=key==='dollar'&&valid&&uupEvidence(panel?.verification,q.metrics?.[column]);
       const review=proof?.uup_divergence_warning===true&&proof.dollar==='Tiingo';
       const dispute=panel?.verification?.divergent;
       out[key]=field(review?'Tiingo · UUP adjusted':source,day,valid?q.metrics?.[column]:null,dispute?'conflict':review?'adjustment_review':'indicative',
         review&&!dispute?'Feed adjustment review':dispute?'Historical adjustments disagree':valid?'Independent panel, not a verified close':'No same-session panel',
         {...(review&&!dispute?{adjustment_review:true,gap_bps:proof.uup_divergence_bps}:{}),revision:row?.started??null,validated_at:stamp(now),next_expected:"Next scheduled close"});
     }
   }
   const raw=await Promise.resolve().then(()=>db.prepare('SELECT payload FROM slope640 WHERE day=?').bind(day).first()).catch(()=>null);
   let slope;
   try{slope=JSON.parse(raw?.payload||'null')?.reading;}catch{}
   const matched=slope?.as_of===day&&!slope.stale&&slope.allocation_authority_pct===0&&slope.status==='ok'&&slope.T10Y3M?.date<=day;
   out.slope=field('FRED · T10Y3M',matched?slope.T10Y3M.date:null,matched&&ok(slope.T10Y3M.value)?100*slope.T10Y3M.value:null,'indicative',matched?'Independent release':'No dated yield spread',{validated_at:stamp(now)});
   return out;
 }
 async function manifest(env,now,e,policy){
   const db=env.DB,day=sectorDay(now),cut=stamp(now);
   const [latest,external,saved]=await Promise.all([attempt(db,day,now,policy),indicative(db,day,now),
     db.prepare("SELECT revision,body FROM hq_field_manifest WHERE day=? AND recorded<=? ORDER BY recorded DESC,rowid DESC LIMIT 1").bind(day,cut).first()]);
   const base=saved&&await hash(saved.body)===saved.revision?JSON.parse(saved.body):null;
   const support=base&&base.day===day?base.fields:{};
   const releases=typeof capital82==='undefined'?null:await capital82.read(db,day,now*1000,true).catch(()=>null);
   if(releases){
     const slow=fields(day,{day,capital:releases,allocation_authority_pct:0,changes_the_share:false},null,null,cut);
     for(const k of ['privateMoney','TOTCI','DRTSCILM'])support[k]=slow[k];
   }
   if(!policy){
     try{
       const decisions=await decisionsAt(db,now),pending=decisions.base_me.pending;
       if(pending&&(await closingLabels(db,now))(pending.day)!=='Final verification complete')delete decisions.base_me.pending;
       policy={decisions,day:e?.day,hold:!latest.confirmed};
     }catch{/* Policy remains unavailable, never infer a target. */}
   }
   const status=policy?{active:policy.decisions.base_me.share_in_force_pct,decision:policy.decisions.base_me.decision_date_et,pending:policy.decisions.base_me.pending??null,held:!!(policy.hold||policy.stale||policy.issues?.length||(latest.day>policy.day||policy.vintage?.core?.day===latest.day)&&!latest.confirmed)}:null;
   // Preserve field-level origin when a supplemental observation arrives.
   const signature=JSON.stringify([day,base?saved.revision:null,e?.id,latest,support,external],(k,v)=>k==='validated_at'?undefined:v);
   return {...veto,session:day,revision:await hash(signature),saved_revision:base?saved.revision:null,display_edition:e?.id??null,
     verified_through:latest.confirmed&&primary717.active(latest)?day:e?.day??null,latest,policy:status,fields:{...support,...external},eligibility:eligible(true)};
 }
 async function capture(env,day,now){
   if(day!==sectorDay(now))return;
   const db=env.DB,at=stamp(now);
   const safe=p=>Promise.resolve().then(p).catch(()=>null);
   const [c,i]=await Promise.all([safe(()=>context81.read(env,day,now,true)),safe(async()=>await (await intelligenceRead(env,day,now,true)).json())]);
   const m=await safe(()=>i?.as_of_et===day&&independence7(env,day,now,i,{context:c,edition:i.display_evidence?.revision}));
   const [external,latest,decision]=await Promise.all([indicative(db,day,now),attempt(db,day,now),safe(()=>decisionsAt(db,now))]);
   const policy=decision?{active:decision.base_me.share_in_force_pct,decision:decision.base_me.decision_date_et}:null;
   const edition=await safe(()=>official704.select(db,now));
   const body=JSON.stringify({...veto,day,at,policy,latest,verified_through:edition?.day??null,fields:{...fields(day,c,i,m,at),...external}});
   await db.prepare('INSERT OR IGNORE INTO hq_field_manifest(day,revision,recorded,body) VALUES(?,?,?,?)').bind(day,await hash(body),at,body).run();
 }
 return {fields,manifest,capture,attempt};
})();
