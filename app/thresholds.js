// One presentation surface shared by New Home, Factors and historical replay.
// The aligned lengths never enter a model, study, badge or decision.
const thresholdRadar=(()=>{
  const labels=['Governing Core','Volatility','Breadth & participation','Rates & valuation',
    'Inflation & commodities','Global liquidity','Diversification & hedges','Capital cycle · Slow macro','Decline watch'];
  const keys=['trend','credit','flat','count','volatilityCurve','percentile','rv','equityVol',
    'joint','dispersion','sectors','small','cyclicals','score','bondVol','yieldRange','slope','real','premium',
    'tightening','physical','commodities','cycle','btc','dollar','gold','spy_ief','spy_gld','ief_gld','weak',
    'TOTCI','DRTSCILM','privateMoney','decline'];
  const headline=['volatilityCurve','sectors','yieldRange','physical','btc','spy_ief'];
  const palette=radarConfig.colors,finite=Number.isFinite;
  const fmt=(x,n=2)=>finite(x)?Number(x.toFixed(n)).toLocaleString('en-US',{maximumFractionDigits:n}):'—';
  const units=(spec,plain)=>({'%':'%',bps:plain?' basis points':' bps',pctile:'th pct.',x:'×',
    '/9':' / 9','/15':' / 15','/100':' / 100','days/126':' / 126',r:'','% DD':'%','pp off 52w peak':' pp',pts:' pts'})[spec.unit]||'';
  const pretty=(x,r,p)=>r.unit==='pctile'?fmt(x,2)+' / 100':fmt(x,r.unit==='r'||r.unit==='x'?3:2)+units(r,p);
  const home=()=>typeof homeChosen==='function'&&homeChosen();
  const now=(s)=>s.replay?machine?.thresholds?.(s.day):home()?dailyContext.latest(s):dailyContext.read(s);
  const valid=s=>!!(s.replay||(!s.blocked&&s.settled&&s.agree&&!sim));
  const sessionGap=s=>indexByDay.get(monthEnds.find(d=>d>=s.day))-indexByDay.get(s.day);
  const inWindow=s=>sessionGap(s)>=0&&sessionGap(s)<5;
  const legName=(k,i)=>k==='tightening'?['Real yield','Breakeven'][i]:k==='joint'?['VIX','MOVE'][i]:'';
  let expanded=false,closest=false,flatResult=null,historyReader=null,previous=new Map();
  const extra={
    flat:'The last five sessions of the month only. The forward calculation holds prices flat through month-end. It cannot change the current model target.',
    count:'The Low-Turnover comparison needs at least 26 qualifying closes in 126 sessions. It does not govern.',
    joint:'Each index must close strictly above its own prior 756-print 80th percentile. This and Volatility Stress share inputs and count as one evidence family.',
    dispersion:'Sample spread of nine adjusted sector returns, averaged over 21 sessions. The reference is the preceding 252 averages. The daily tile uses the selected close.',
    tightening:'Matched 10-year real yields and breakevens over 63 sessions, lagged one trading session. Both changes must cross their lines.',
    TOTCI:'Weekly business loans. Annual growth compared with the highest annual growth of the prior 52 weeks. The feed watches a 2.5 percentage point decline and marks 5 points as active.',
    DRTSCILM:'Quarterly survey of banks tightening loans to large and middle-market firms. More than 10% is near the line. At least 20% is active.',
    privateMoney:'The value of corporate equity liabilities is compared with the same quarter a year ago. Growth of 8.5% or more is elevated. Prices can move the figure even without new issuance.',
    decline:'A first decline of at least 10% from the fixed closing high consumes the check. A tied or new 252-session high rearms it. A first loss of 20% or more skips escalation.',
  };
  function slow(x,key,day){
    const r=x?.capital?.[key];
    if(key==='privateMoney')return null;
    if(r?.state?.startsWith('Stale'))return {...r,value:null};
    if(!r||r.allocation_authority_pct!==0||!r.released||r.released>day||!r.period||r.period>r.released)return null;
    const age=(Date.parse(day)-Date.parse(key==="privateMoney"?r.released:r.period))/86400000;
    if(!Number.isInteger(age)||age<0)return null;
    return age>(key==='TOTCI'?21:105)?{...r,state:'Stale — Halted',value:null}:r.eligible===false||r.history_only?{...r,value:null}:r;
  }
  function detail(row,plain) {
    const {spec:r,key,values,reading,info}=row;
    const rules=r.leg1?[r.leg1,r.leg2]:key==='joint'?[r,r]:[r];
    const text=rules.map((item,j)=>{
      const n=values[j],u=item.unit;
      const label=legName(key,j),gap=n-item.trigger;
      const dist=!finite(n)?'No verified data':gap===0?'At the line':
         fmt(Math.abs(gap),6)+(u==='%'||u==='% DD'?' pp':u==='pctile'?' percentile points':units(item,plain))+(gap<0?' below':' above');
      return (label?label+' · ':'')+dist+' · Line '+pretty(item.trigger,item,plain);
    });
    return [reading?.reason,info,extra[key],...text].filter(Boolean).join(' · ');
  }
  function rows(b,x,plain){
    const s=b.s,day=s.day,confirmed=valid(s),map=new Map(b.rows.map(z=>[z.key,z]));
    // Only a date-bound verified edition can supply a held reading. No fallback from an offline, quarantined or simulated screen.
    const dated=!s.replay&&!sim&&s.blocked&&typeof pendingEdition704==='function'&&
      (pendingEdition704()?.day===day||typeof bundle!=='undefined'&&bundle?.locked&&!bundle.offline&&!bundle.suspended&&
        !quarantineReason&&bundle.vintage?.official?.day===day&&validatedClose?.day===day&&
        validatedClose.state==='verified'&&bundle.vintage.official.checked_at===validatedClose.checked_at);
    const item=dated&&[b.item,...(Array.isArray(b.reports)?b.reports:[])].find(z=>z?.as_of_et===day);
    const history=item&&savedColumn(day,item,s.shadow,null);
    if(dated)x=dailyContext.datedOnly(s);
    const watch=watch82(dated?null:x,indexByDay);
    // New Home shows the last completed close, with its date, wherever this
    // session has no reading yet. A held or simulated session shows nothing.
    const fill=home()&&!s.blocked&&!s.replay&&!sim,early=fill&&!confirmed;
    const list=[];
    for (const [j,original] of radarConfig.rows.entries()){
      const key=keys[j];
      if(key==='score')continue; // Retain the source index and protected dependency map.
      const line=attentionLines[key];
      const spec=line?{...original,trigger:key==='TOTCI'?-line[2]:line[2],severe:key==='TOTCI'?-10:original.severe}:original;
      const group=+spec.section[0],reading=map.get(key),core=spec.weight>0;
      const comparison=key==='count',flat=key==='flat',rare=key==='decline';
      if(flat&&!inWindow(s))continue;
      if(rare&&watch.state==='HIDDEN')continue;
      const route=radarConfig.routes?.[j];
      const proof=b.item?.eligibility?.day===day?b.item.eligibility.rows?.[key]:reading?.evidence;
      let values=[reading?.current],info='',stale=proof?.state==='STALE_HALTED',stamp='',state='',historical=null;
      if(key==='trend')values=[s.r.trend_diff];
      if(key==='credit')values=[s.r.credit_bps];
      if(comparison)values=[s.i.epPassCount];
      if(flat)values=[s.replay||plain?x?.flat:flatResult&&flatResult.id===s.id?flatResult.value:null];
      if(key==='percentile')values=[x?.rv_rank??(home()&&!s.blocked&&!s.replay&&!sim&&finite(reading?.current)?reading.current:null)];
      if(key==='joint'){
        values=[x?.joint?.vix_rank,x?.joint?.move_rank];
        if(finite(x?.joint?.vix_p80))info='VIX '+fmt(x.joint.vix)+' vs '+fmt(x.joint.vix_p80)+' · MOVE '+fmt(x.joint.move)+' vs '+fmt(x.joint.move_p80);
      }
      if(key==='dispersion'){
        values=[x?.dispersion?.rank];
        if(finite(x?.dispersion?.disp21))info='21-session average '+fmt(x.dispersion.disp21*100,4)+'% · Line '+fmt(x.dispersion.disp_p90*100,4)+'%';
      }
      if(key==='tightening'){
        const t=x?.tightening;
        values=[t?.real_bps,t?.breakeven_bps];stamp=t?.real_date||'';
      }
      if(group===7){
        const a=slow(x,key,day);values=[a?.value];
        const raw=x?.capital?.[key];
        if(dated&&a&&raw?.history_only&&!raw.disputed&&raw.series===key&&finite(raw.value)&&!a.state?.startsWith('Stale'))values=[raw.value];state=a?.state||'';
        stale=stale||state.startsWith('Stale');stamp=a?.released?'As of '+a.released:'';
        if(a)info=[a.reason,a.period&&a.released?'Observation '+a.period+' · Released '+a.released:''].filter(Boolean).join(' · ')+
          (key==='TOTCI'&&finite(a.yoy)&&finite(a.peak)?' · Annual growth '+fmt(a.yoy)+'% · Prior peak '+fmt(a.peak)+'%':'');
      }
      if(rare){
        const e=watch.lock||x.escalation;
        values=[100*(e.spy/e.high-1)]; stamp=e.asOf;
      }
      if(reading?.observationDate&&reading.observationDate!==day){
        const date=reading.observationDate;
        const age=indexByDay.get(day)-indexByDay.get(date);
        if(key==='btc'){
          // A closed UTC candle and its availability are distinct from NYSE sessions.
          const at=Date.parse(reading.availableAt),closed=Date.parse(date)+86400000;
          if(!(at>=closed&&at<=Date.parse(day))||!reading.sourceSession||reading.sourceSession>day)values=[null];
        }else if(!['premium','real','slope','tightening'].includes(key)){
          if(age>=2)stale=true;
          values=values.map(()=>null);
        }
        stamp=date;
      }
      const own=key==='trend'||key==='credit'||comparison;
      if(dated&&!flat&&!rare&&!stale&&!['DISPUTED','QUARANTINED','STALE_HALTED'].includes(proof?.state)){
        const z=history&&Object.hasOwn(closeStudies,key)?history(reading||{key}):null;
        const held=own||group===7||['percentile','dispersion','joint','tightening'].includes(key)?values:
          z&&finite(z.n)?[z.n]:[];
        if(held.length&&held.every(finite)&&key!=='dollar'&&(!proof||proof.eligible===true||own)){
          stamp=stamp||z?.date||day;
          historical={date:stamp,n:held[0],parts:held};
        }
        if(!historical&&!info)info=key==='dollar'?'Adjusted history must agree across providers.':proof?.reason||'No validated observation for this date.';
      }
      if(early){
        const last=reading&&!own&&!finite(reading.current)&&homeView.last(reading);
        if(last&&!stale&&finite(last.n)&&last.date<day){historical=last;stamp=last.date;}
        else if(!own&&!finite(reading?.current)&&x&&x.day!==day&&!stamp)stamp=x.day;
        if(flat)values=[x?.flat];
      }else if(!confirmed||stale||reading&&reading.asOf!==day)values=values.map(()=>null);
      if(fill&&!early&&reading&&!own&&!values.some(finite)){
        const last=homeView.last(reading);
        if(last&&!stale&&finite(last.n)&&last.date<day){historical=last;stamp=last.date;}
      }
      // An older quote is available for inspection only. Never cross-fill an active score.
      if(!s.replay&&!own&&x?.day&&x.day!==day&&(flat||['joint','dispersion','tightening','percentile'].includes(key))){
        if(values.length===1&&finite(values[0])&&x.day<day&&!stale)historical={n:values[0],date:x.day};
        stamp=x.day;values=values.map(()=>null);
      }
      if(early&&reading&&!own&&reading.asOf!==day)values=values.map(()=>null);
      if(proof&&proof.eligible!==true&&!own&&!s.replay){
        values=values.map(()=>null);
        info=[proof.reason,info].filter(Boolean).join(' · ');
        if(proof.state==='DISPUTED'||proof.state==='QUARANTINED')historical=null;
      }
      const observation=!own&&!flat&&!rare&&!stale&&!s.replay&&!sim&&typeof homeView!=="undefined"&&
        !["DISPUTED","QUARANTINED","STALE_HALTED"].includes(proof?.state)&&homeView.observation?.(s,key);
      if(observation&&(!values.every(finite)||historical||key==="privateMoney"||observation.note==="Feed adjustment review")){
        historical={...observation,parts:[observation.n]};
        stamp=observation.date;info=observation.note+" · "+observation.source;
      }
      if(stale)historical=null;
      if(historical||stale||key==='privateMoney')values=values.map(()=>null);
      const m=threshold82(spec,values),score=m?.score;
      const n=values[0];
      const fail=key==='trend'?n<0:key==='count'?n<26:n<=0;
      const attention=attentionLevel(key,n);
      const color=!m?'transparent':core?fail?palette.governing_fail:palette.governing_pass:
        flat?fail?palette.governing_projection_fail:palette.governing_pass:
        attention!=null?[palette.context_calm,palette.context_approaching,palette.context_breached][attention]:
        score>=1?palette.context_breached:score>=.8?palette.context_approaching:palette.context_calm;
      const status=historical?'Earlier close':!m?stale?'Stale — Halted':'No verified data':
        core||flat||comparison?fail?'Fail':'Pass':rare?watch.state==='TRIGGERED'?'Triggered':'Near':
        attention!=null?['Calm','Near','Active'][attention]:state|| (score===1?'At line':score>1?'Beyond':score>=.8?'Near':'Calm');
      const output=historical?pretty(historical.n,spec,plain):m?values.map((n,i)=>pretty(n,spec.leg1?[spec.leg1,spec.leg2][i]:spec,plain)).join(' / '):status;
      const title=spec.label.replace(/ \(Hidden Unless.*$/,'').replace('RV20','20 days');
      const row={key,attention,spec,historical,route,proof,provisional:early,group,core,comparison,flat,rare,reading,stamp,info,values,m,status,color,output,title,
        description:''};
      if(dated&&!historical&&!m){
        row.unavailable=flat?'On hold':key==='dollar'?'Under review':stale?'Expired':'Unavailable';
        row.status=row.output=row.unavailable;
        row.description=flat?'Projection suspended until close verification succeeds.':info||'No validated observation for this period.';
      }
      if(historical?.parts){
        row.output=historical.parts.map((v,k)=>pretty(v,spec.leg1?[spec.leg1,spec.leg2][k]:spec,plain)).join(' / ');
        row.description='Dated reading only. Excluded from current distances, decisions and studies. '+info;
      }else if(!row.unavailable)row.description=detail(row,plain);
      if(key==='privateMoney'){
        row.title='Corporate equity liabilities';
        row.description='No validated annual change for this period. No credit or allocation weight.';
        row.output='Annual change unavailable';
        row.equityOnly=true;
      }
      if(group===7&&key!=='privateMoney'){
        const slowRow=x?.capital?.[key];
        if(slowRow?.period&&slowRow.period<=slowRow.released&&slowRow.released<=day&&slowRow.allocation_authority_pct===0){
          if(stale&&finite(slowRow.value)){
            row.output=pretty(slowRow.value,spec,plain);
            row.historical={date:slowRow.period,n:slowRow.value};
            row.description='Outside release cadence. For reference only. '+info;
          }
          row.stamp=slowRow.period+' · Released '+slowRow.released;
          row.release=stale?'Last available':historical&&slowRow.history_only?'Archived release':row.m||historical?'Latest release':'Unavailable';
        }
      }
      // Separate, non-scoring observation. Never use this as a credit series.
      const q=x?.capital?.privateMoney;
      if(key==='privateMoney'&&(confirmed&&!s.blocked||dated)&&!s.replay&&!sim&&x?.day===day&&
         q?.measure==='corporate_equity_liabilities'&&q.series==='NCBEILQ027S'&&
         q.credit_eligible===false&&q.allocation_authority_pct===0&&finite(q.yoy)&&
         q.period<q.released&&q.released<=day&&q.age>=0&&q.age<=105&&['Elevated','Clear'].includes(q.state)){
        delete row.unavailable;
        row.equityOnly=true;
        row.title='Corporate equity liabilities';
        row.output=fmt(q.yoy,2)+'%';
        row.cycleElevated=q.state==='Elevated';
        row.status=dated?'Earlier release · Equity only':q.state+' · Equity only';
        row.stamp=q.period+' · Released '+q.released;
        row.description=extra[key]+' FRED reports corporate equity liabilities. This observation has no private-credit or allocation weight.';
      }
      if(historical?.displayOnly){
        row.release=historical.note;
        if(key==="privateMoney"){
          row.output=fmt(historical.n,2)+"%";
          row.status="Equity only";
          row.description=extra[key]+" "+info+". No credit or allocation weight.";
        }
      }
      list.push(row);
    }
    return list;
  }
  const percent=x=>100*x/1.5+'%';
  function renderRow(z,preview=false){
    const {key,core,flat,m,title,stamp,status,color,output,comparison}=z;
    const href=z.reading&&key!=='count'?'href="#signals/reading/'+key+'"':'type="button" data-radar-info="'+key+'"';
    const node=href.startsWith("href")?'a':'button';
    const value=core?'50% weight':flat?'Projection':comparison?'Comparison only':'';
    const label=preview?({flat:'Flat to month-end',credit:'Credit health',trend:'Equity trend'}[key]||title.split(' (')[0]):title;
    return '<'+node+' '+href+' class="tr-line" data-key="'+key+'" data-score="'+(m?m.score:'')+'" title="'+esc(z.description)+'" aria-label="'+esc([label,output,status,value,stamp,z.description].filter(Boolean).join(' · '))+'">'+
      '<span class="tr-name">'+esc(label)+(stamp||value?'<small>'+esc([value,stamp].filter(Boolean).join(' · '))+'</small>':'')+'</span>'+
      '<span class="tr-read">'+esc(output)+((m||z.historical)&&!preview?'<small>'+esc(status)+'</small>':'')+'</span>'+
      '<span class="tr-track'+(!m?' tr-empty':'')+'">'+(m?'<i style="--end:'+percent(m.score)+';--ink:'+color+'"></i>'+
        (m.tick!=null?'<b class="tr-other" style="left:'+percent(m.tick)+'"></b>':''):'')+'</span></'+node+'>';
  }
  const byDistance=(a,b)=>(a.m?.distance??2)-(b.m?.distance??2)||(a.key<b.key?-1:a.key>b.key?1:0);
  const scale='<div class="tr-axis" aria-hidden="true"><span>Calm</span><span>Halfway</span><span>Threshold</span><span>Beyond</span></div>';
  const link=()=>'<a class="tr-link" href="#signals/thresholds"><span>'+ovIcon("threshold",19)+'Threshold Radar</span><span>View all thresholds →</span></a>';
  // New Home draws the same rows in its own parts. See evidencePages.radar.
  // A watch lasts 21 sessions, so it also shows while the next one trades.
  const state=s=>watch82(s.replay?now(s):dailyContext.latest(s),indexByDay);
  function board(b,preview=false){
    if(home())return evidencePages.radar(rows(b,now(b.s),false),preview,closest,b);
    const plain=clientView(),showAll=!plain||expanded||preview;
    const x=now(b.s),all=rows(b,x,plain),pinned=all.filter(z=>z.core||z.flat||z.comparison);
    const context=all.filter(z=>z.group>0&&(showAll||headline.includes(z.key)||z.rare));
    let html='<section class="tr-board'+(preview?' tr-preview':'')+'" data-radar="'+(preview?'preview':'full')+'" aria-label="Threshold Radar">';
    if(preview)return html+'<h3>Threshold Radar</h3><p>Two model tests and nearby context lines</p>'+scale+
       pinned.filter(z=>z.core).map(z=>renderRow(z,true)).join('')+
       '<h4>Nearest context · 0% weight</h4>'+evidencePages.previewGauges(context).map(z=>renderRow(z,true)).join('')+
       link()+'</section>';
    html+='<h2 tabindex="-1">Threshold Radar</h2><p>'+esc(b.s.day)+' · '+(b.s.replay?'Historical reconstruction':valid(b.s)?'Verified close':'Awaiting verification')+
      ' · Only trend and credit set the month-end target.</p>'+
      '<div class="tr-tools"><button type="button" data-sort82="group" aria-pressed="'+!closest+'">Grouped</button><button type="button" data-sort82="near" aria-pressed="'+closest+'">Closest to flip</button>'+
      (plain?'<button type="button" data-sort82="expand" aria-expanded="'+expanded+'">'+(expanded?'Show headlines':'Expand all indicators')+'</button>':'')+
      '</div><p>Black line marks the threshold. A thin tick shows the other input of a paired test.</p>'+scale;
    const visible=showAll?pinned:pinned.filter(z=>z.core);
    const section=(label,zz)=>zz.length?'<h4>'+esc(label)+'</h4>'+zz.map(z=>renderRow(z)).join(''):'';
    if(closest){
      html+=section("Distance to line · Only the two 50% tests govern",[...visible,...context].filter(z=>z.m).sort(byDistance))+section("Unranked",[...visible,...context].filter(z=>!z.m));
    }else{
      html+=section(labels[0],visible.filter(z=>z.core))+'<div class="tr-divider">Observational · 0% allocation weight</div>'+
        section("Comparison & outlook",visible.filter(z=>!z.core));
      labels.slice(1).forEach((title,i)=>html+=section(title,context.filter(z=>z.group===i+1)));
    }
    return html+'<p>Lengths are scaled to each measure’s own threshold. They do not measure probabilities or independent votes.</p></section>';
  }
  function matrix(b){
    if(!b)return '';
    const x=now(b.s);
    if(home())return evidencePages.radarSheet(rows(b,x,false).filter(z=>z.group===7||z.key==='tightening'));
    return '<section class="tr-board tr-macro"><h4>Real yields & capital cycle · 0% weight</h4>'+
      rows(b,x,false).filter(z=>z.group===7||z.key==='tightening').map(z=>renderRow(z)).join('')+'</section>';
  }
  function watch(s,plain){
    const x=now(s),w=watch82(x,indexByDay);
    if(w.state==='HIDDEN'&&(!w.incomplete||plain))return '';
    const lock=w.lock,active=w.state==='TRIGGERED';
    const title=w.incomplete?'First 10% decline · Incomplete comparison':active?'First 10% decline · Escalation':
      (w.state==='PRE_ALERT'?'Both escalation conditions live':'Approaching the 10% check')+' · '+w.gap.toFixed(2)+' pp from the line';
    const kind=v=>v==null?'Unavailable':v?'Yes':'No';
    const info=w.incomplete?'The first 10% decline occurred on '+s.day+'. The comparison was incomplete.':
      active?'On '+lock.asOf+', SPY reached the first 10% decline from its '+lock.anchorDay+' high. Nine-sector dispersion on '+lock.prior_dispersion.day+' was '+(100*lock.prior_dispersion.disp21).toFixed(3)+'% versus '+(100*lock.prior_dispersion.disp_p90).toFixed(3)+'%. The rate gap averaged '+lock.curve_bps.toFixed(2)+' bps across '+lock.curve_dates.join(', ')+'. '+w.remaining+' of 21 sessions left.':
        'If the next close crosses, the comparison uses today’s dispersion and the five matched rate dates through the previous session.';
    return '<details class="context-tile context-crossing tr-watch" data-watch="'+w.state+'" open><summary><strong>'+esc(title)+'</strong>'+
      '<small>'+ (plain?'Severe-Decline Watch · Rare historical warning (context only — does not change your model target) · 0% allocation weight':'Rare-Event Escalation Radar · Limited sample · SPY and nine sector ETFs · 0% allocation weight')+'</small></summary>'+
      (!lock?'<span>High dispersion · '+kind(w.high)+'</span> <span>Flat or inverted · '+kind(w.flat)+'</span>':'')+
      '<p>'+(s.replay?'Historical reconstruction · ':'')+esc(info)+' This observation does not change the model target.</p></details>';
  }
  function historyNote(s){
    const e=now(s)?.escalation;
    if(!e?.crossing||!['skipped_20','not_flagged'].includes(e.result))return '';
    return '<p class="nav-note">−10% Check: Clear · '+esc(e.asOf)+(e.skipped||e.result==='skipped_20'?' · First crossing reached 20%, check skipped':'')+'</p>';
  }
  function draw(root,b){
    const view=root.querySelector('[data-radar]');
    if(!b||!view)return;
    const update=()=>{
      if(!view.isConnected||lastBoard?.s.id!==b.s.id)return;
      const saved=document.activeElement?.dataset.sort82;
      const original=view.querySelectorAll('.tr-line');
      const positions=new Map([...original].map(r=>[r.dataset.key,r.dataset.score]));
      view.outerHTML=board(b,view.dataset.radar==='preview');
      if(saved)root.querySelector('[data-sort82="'+saved+'"]')?.focus({preventScroll:true});
      animate(root,b,positions);
    };
    animate(root,b);
    const s=b.s;
    if(!s.replay&&valid(s)&&inWindow(s)&&!clientView()&&flatResult?.id!==s.id){
      const id=s.id;
      (async()=>{
        let value=null;
        try{
          const c=s.day===forwardSeed.day?[]:await forward.captures(s);
          value=forwardRows(s,forwardWindow(forwardSeed,c,s.i),{spy:0,credit:0}).at(-1).spread;
        }catch{}
        if(lastBoard?.s.id!==id||s.blocked)return;
        flatResult={id,value};update();
      })();
    }
  }
  function animate(root,b,from=previous){
    const items=[...root.querySelectorAll('[data-radar] .tr-line')];
    previous=new Map(items.map(el=>[el.dataset.key,el.dataset.score]));
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    for(const el of items){
      const start=from.get(el.dataset.key),bar=el.querySelector('i');
      if(bar&&start&&start!==el.dataset.score)bar.animate?.([{width:percent(+start)},{width:percent(+el.dataset.score)}],{duration:220,easing:'ease-out'});
    }
  }
  document.addEventListener('click',e=>{
    const target=e.target.closest?.('[data-radar-info],[data-sort82]');
    if(!target||!lastBoard)return;
    if(target.dataset.sort82){
      const key=target.dataset.sort82;
      if(key==='expand')expanded=!expanded;else closest=key==='near';
      const current=target.closest('[data-radar]');
      current.outerHTML=board(lastBoard);
      draw($('reader'),lastBoard);
      $('reader').querySelector('[data-sort82="'+key+'"]')?.focus({preventScroll:true});
      return;
    }
    const r=rows(lastBoard,now(lastBoard.s),clientView()).find(row=>row.key===target.dataset.radarInfo);
    if(!r)return;
    if(home()){evidencePages.radarRow(r,lastBoard.s.day);return;}
    const html=para(lastBoard.s.day+' · '+r.output+' · '+r.status)+para(r.description)+para(r.core?'Month-end signal · 50% weight':'Observational only · No change to the model target.');
    if(historicalPanels)openResearchSheet(r.title,html+lineage7.sheet(r.key),lastBoard.s.day,true);
    else dialog(r.title,html+lineage7.sheet(r.key));
  });
  return {keys,board,matrix,watch,state,link,draw,historyNote, snapshot:b=>rows(b,now(b.s),false)};
})();
