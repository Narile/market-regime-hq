// No allocation or notification dependencies. Both the offline reproduction
// and the live comparison use the unmodified registered R98 fit and labels.
export function makeEWStudy({train,scoreEW,hitEW,horizonsEW,targetEW,horizonBlocks}){
  const columns={
    benchmark:[0,1,2,3,4],candidate:[0,1,2,4,5],
    smoothed_rate:[],trend_distance:[2],continuous:[2,4,5]
  };
  const protocol={
    version:'ew-common-1',order_version:'ew-order-l2-1',
    models:{benchmark:'R98',candidate:'R98',smoothed_rate:'prior-1',trend_distance:'ridge-trend-1',continuous:'ridge-three-1'},
    features:['trend_pass','credit_pass','distance_pct','spot_vix','drawdown_pct','credit_spread_pct'],columns,
    training:'Fixed R98. Same exposure and target only. No online refits.',
    prior:'(positive + 0.5) / (mature + 1)',minimum:5,classes:2,minimum_groups:2,
    targets:horizonsEW.map(targetEW),primary:'candidate vs trend_distance at 18/126, 100% scheduled equity',
    series:'SPY raw close',reset:'Tied or higher 252-session closing high, before loss check',
    origin:'First close at least 5% but less than 10% below active high, 100 or 50 separately',
    outcome:'Threshold at any subsequent close before competing reset. Require the full contiguous horizon.',
    matching:'Match all five raw models on every eligible mature origin. Score order-adjusted forecasts separately.',
    alert_probability:0.25,execution:'Simulate selling the scheduled fraction at next close, skip if reset or already down 10%',
    reentry:'First close after reset or final horizon close, whichever is earlier',
    returns:'Chain same-vintage daily adjusted returns. Zero cash yield. No taxes. No trading authority.',
    cost_bps_per_leg:5,rebounds:'From lowest adjusted wealth while out to re-entry, scaled by exposure',
    uncertainty:'Paired overlap-group bootstrap and omit-one-group. Descriptive only. Fewer than 5 positive groups is low power.',
    bootstrap:{forward:500,offline:2000,seed:220413,interval:0.95},
    offline_ablation:{benchmark_without_spot:[0,1,2,4],method:'Same matured training mask and test origins. No online refit.'},
    objective:'5% relative Brier reduction. No selection or promotion.',allocation_authority_pct:0,
    alert_authority_pct:0,confidence_change:0,changes_the_share:false
  };
  const requireValue=(ok,why)=>{if(!ok)throw Error(why);};
  const prob=p=>Number.isFinite(p)&&p>=0&&p<=1;
  const sum=(r,f)=>r.reduce((s,x)=>s+f(x),0);
  const mean=(r,f)=>r.length?sum(r,f)/r.length:null;
  const key=horizonsEW.map(p=>p.join('/'));
  const anchors=['day','model','revision','series','peak','high','reset','exposure','cutoff'];
  const edges=[[1,0],[0,2],[1,2],[4,2]];
  function review(points){
    requireValue(points.length===key.length&&points.every((p,j)=>p.target===key[j]&&
      anchors.every(a=>p[a]!=null&&p[a]===points[0][a])),'INCOMPARABLE_VECTOR');
    const raw=points.map(row=>row.p);
    requireValue(raw.every(x=>x===null||prob(x)),'INVALID_PROBABILITY');
    const pairs=edges.filter(([a,b])=>raw[a]!=null&&raw[b]!=null);
    const checked=pairs.map(([a,b])=>key[a]+' >= '+key[b]);
    const violations=pairs.filter(([a,b])=>raw[a]<raw[b]).map(([a,b])=>key[a]+' < '+key[b]);
    // Every face is specified by some set of tight inequalities. Project
    // onto that face by averaging each connected equality component.
    let constrained=raw.slice(),loss=Infinity;
    if(violations.length)for(let mask=1;mask<2**pairs.length;mask++){
      let groups=raw.map((_,i)=>i);
      pairs.forEach(([a,b],j)=>{
        if(mask&(1<<j))groups=groups.map(g=>g===groups[b]?groups[a]:g);
      });
      const projected=raw.map((x,i)=>x===null?null:mean(raw.filter((_,j)=>groups[i]===groups[j]),v=>v));
      if(pairs.some(([a,b])=>projected[a]<projected[b]))continue;
      const sse=projected.reduce((s,p,j)=>p===null?s:s+(p-raw[j])**2,0);
      if(sse<loss){loss=sse;constrained=projected;}
    }
    requireValue(pairs.every(([a,b])=>constrained[a]>=constrained[b]),'INFEASIBLE_ORDER');
    return {version:protocol.order_version,raw,checked,violations,count:violations.length,constrained};
  }
  function inspect(meta,vectors){
    return Object.fromEntries(Object.entries(vectors).map(([model,ps])=>[model,review(ps.map((p,j)=>({
      ...meta,model,revision:protocol.models[model],series:protocol.series,reset:protocol.reset,target:key[j],p
    })))]));
  }
  function fit(history,share,k,offline=false){
    const pool=history.filter(r=>r.share===share&&[0,1].includes(r.y[k])).map(r=>({...r,label:r.y[k]}));
    const n=pool.length,hits=sum(pool,x=>x.label),groups=horizonBlocks(pool,horizonsEW[k][1]).length;
    const reason=n<protocol.minimum?'TOO_FEW_MATURE':!hits||hits===n?'ONE_CLASS':
      !offline&&groups<protocol.minimum_groups?'TOO_FEW_GROUPS':null;
    const specs=offline?{...columns,without_spot:protocol.offline_ablation.benchmark_without_spot}:columns;
    const coefficients=reason?{}:Object.fromEntries(Object.entries(specs).map(([name,cols])=>
      [name,cols.length?train(pool,cols):[(hits+.5)/(n+1)]]));
    return {target:protocol.targets[k],share,n,hits,groups,reason,coefficients};
  }
  function predict(fit,x){
    requireValue(!fit.reason&&x?.length===6&&x.every(Number.isFinite),'UNAVAILABLE_FIT');
    return Object.fromEntries(Object.entries(fit.coefficients).map(([name,b])=>{
      const cols=name==='without_spot'?protocol.offline_ablation.benchmark_without_spot:columns[name];
      const p=cols.length?scoreEW(b,x,cols):b[0];
      requireValue(prob(p),'INVALID_PROBABILITY');
      return [name,p];
    }));
  }
  // Path begins one session after the issue. Never compact a gap. The
  // loss target always uses raw closes. Rebound cost uses reinvested returns.
  function outcome(point,path,k){
    const [loss,h]=horizonsEW[k];
    if(path.length!==h||path.some((p,j)=>p?.i!==point.i+j+1||!(p.price>0&&Number.isFinite(p.price))||
      !(p.gross>0&&Number.isFinite(p.gross))||typeof p.reset!=='boolean'))return null;
    const reset=path.findIndex(p=>p.reset);
    const episode=reset<0?path:path.slice(0,reset);
    const ten=episode.findIndex(p=>hitEW(p.price,point.peak,10));
    const breach=episode.find(p=>hitEW(p.price,point.peak,loss));
    const late=ten===0,trade=!late&&reset!==0;
    const end=reset<0?h-1:Math.min(h-1,reset+1);
    const fraction=point.share/100;
    let wealth=1,trough=1;
    if(trade)for(let j=1;j<=end;j++){
      wealth*=path[j].gross;
      trough=Math.min(trough,wealth);
    }
    const leg=protocol.cost_bps_per_leg/10000;
    const cost=trade?fraction*(1-(1-leg)**2):0;
    return {y:+!!breach,event:breach?.day??null,mature:path.at(-1).day,ten:ten<0?null:episode[ten].day,
      lead_sessions:ten>0?ten:null,already_through_10:late,reset_before_exit:reset===0,
      exit:trade?path[0].day:null,reentry:trade?path[end].day:null,
      missed_rebound:fraction*(wealth-trough),round_trip_cost:cost,net_vs_hold:fraction*(1-wealth)-cost};
  }
  const brier=(r,m)=>(r.p[m]-r.y)**2;
  const log=(r,m)=>-Math.log(Math.max(1e-15,r.y?r.p[m]:1-r.p[m]));
  const alert=(r,m)=>r.p[m]>=protocol.alert_probability;
  function losses(y,p){
    const row={p,y};
    return Object.fromEntries(Object.keys(columns).map(m=>[m,prob(p[m])&&[0,1].includes(y)?
      {brier:brier(row,m),logLoss:log(row,m),warning_simulation:alert(row,m)}:null]));
  }
  function stats(rows,m){
    if(!rows.length)return null;
    const hits=rows.filter(r=>r.y),miss=rows.filter(r=>!r.y),signals=rows.filter(r=>alert(r,m));
    const exits=signals.filter(r=>r.exit),leads=exits.filter(r=>r.lead_sessions!=null);
    const predicted=mean(rows,r=>r.p[m]),observed=hits.length/rows.length;
    return {n:rows.length,hits:hits.length,predicted,observed,signed_gap_pp:100*(predicted-observed),
      brier:mean(rows,r=>brier(r,m)),logLoss:mean(rows,r=>log(r,m)),
      event_probability:mean(hits,r=>r.p[m]),non_event_probability:mean(miss,r=>r.p[m]),
      rank_probability:hits.length&&miss.length?mean(hits,h=>mean(miss,n=>h.p[m]===n.p[m]?.5:+(h.p[m]>n.p[m]))):null,
      warnings:signals.length,false_alarms:signals.filter(r=>!r.y).length,
      missed_events:hits.filter(r=>!alert(r,m)).length,late_warnings:signals.filter(r=>r.already_through_10).length,
      round_trips:exits.length,lead_sessions:leads.map(r=>r.lead_sessions),mean_lead:mean(leads,r=>r.lead_sessions),
      missed_rebound:sum(exits,r=>r.missed_rebound),cost:sum(exits,r=>r.round_trip_cost),net_vs_hold:sum(exits,r=>r.net_vs_hold)};
  }
  function paired(groups,challenger,control,draws){
    if(!groups.length)return null;
    const comparisons=groups.map(g=>[g.length,sum(g,r=>brier(r,challenger)),sum(g,r=>brier(r,control))]);
    const relative=pairs=>{
      const n=sum(pairs,a=>a[0]),denominator=sum(pairs,a=>a[2])/n,numerator=denominator-sum(pairs,a=>a[1])/n;
      return {denominator,numerator,reduction:denominator>0?numerator/denominator:null};
    };
    const rows=groups.flat(),interval=[];
    let seed=protocol.bootstrap.seed;
    if(groups.length>1)for(let j=0;j<draws;j++){
      const r=relative(groups.map(()=>{
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        return comparisons[Math.floor(seed/4294967296*groups.length)];
      })).reduction;
      if(r!==null)interval.push(r);
    }
    interval.sort((a,b)=>a-b);
    const warning=rows.filter(r=>alert(r,challenger)!==alert(r,control));
    const only=name=>warning.filter(r=>alert(r,name));
    return {challenger,control,...relative(comparisons),warning_disagreements:warning.length,
      brier_wins:rows.filter(r=>brier(r,challenger)<brier(r,control)).length,
      both_warned:rows.filter(r=>alert(r,challenger)&&alert(r,control)).length,
      neither_warned:rows.filter(r=>!alert(r,challenger)&&!alert(r,control)).length,
      challenger_only:stats(only(challenger),challenger),control_only:stats(only(control),control),
      grouped_draws:interval.length,descriptive_95:interval.length?[interval[Math.floor(.025*interval.length)],interval[Math.ceil(.975*interval.length)-1]]:null,
      omit_one_group:groups.length>1?groups.map((g,j)=>({first:g[0].day,...relative(comparisons.filter((_,i)=>i!==j))})):[]};
  }
  function evaluate(rows,k,offline=false,draws=offline?protocol.bootstrap.offline:protocol.bootstrap.forward){
    const names=[...Object.keys(columns),...(offline?['without_spot']:[])];
    const matched=rows.filter(r=>[0,1].includes(r.y)&&names.every(m=>prob(r.p[m]))).sort((a,b)=>a.i-b.i);
    requireValue(new Set(matched.map(r=>r.i)).size===matched.length&&
      matched.every(r=>r.share===matched[0].share),'MIXED_SAMPLE');
    const groups=horizonBlocks(matched,horizonsEW[k][1]),positive=groups.filter(g=>g.some(r=>r.y)).length;
    const pairs=[['candidate','trend_distance'],['candidate','smoothed_rate'],['candidate','continuous'],
      ['continuous','trend_distance'],['trend_distance','smoothed_rate'],['candidate','benchmark']];
    if(offline)pairs.push(['benchmark','without_spot']);
    return {tested:matched.length,positives:matched.filter(r=>r.y).length,unique_events:new Set(matched.filter(r=>r.y).map(r=>r.event)).size,
      groups:groups.length,positive_groups:positive,support:positive<5||matched.every(r=>r.y)?'INSUFFICIENT_SUPPORT':'EXPLORATORY',
      already_through_10:matched.filter(r=>r.already_through_10).length,
      scores:Object.fromEntries(names.map(m=>[m,stats(matched,m)])),
      paired:pairs.map(([a,b])=>paired(groups,a,b,draws)).filter(Boolean)};
  }
  return {protocol,key,review,inspect,fit,predict,outcome,losses,evaluate};
}
