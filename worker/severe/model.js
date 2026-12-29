// SD-1. No imported market states, decision setters, order or notification functions.
const limits=[5,10,15,20], horizons=[126,63], hurdle=h=>h===126?20:15;
const present=v=>Number.isFinite(v)&&v>0, finite=Number.isFinite;
const named=['raw','full','adjusted'];
function advance(day,value,prior,window,all=false){
  if(!present(value))return null;
  // Equal highs reset. A high that simply ages out is NOT a reset.
  const high=all ? prior&&value>=prior.high :
    window.length===251 && window.every(v=>present(v)&&v<=value);
  if(!prior&&!high)return null;
  const highPrice=high?value:prior.high, first=high?{}:{...prior.first};
  const depth=100*(1-value/highPrice);
  for(const q of limits)if(value*100<=highPrice*(100-q))first[q]??=day;
  return {anchor:high?day:prior.anchor,high:highPrice,depth,underwater:high?0:prior.underwater+1,first,
    replaced:high&&prior?{anchor:prior.anchor,ended:day,regained:value>=prior.high}:null,
    remaining_loss_pct:Object.fromEntries([15,20].map(q=>[q,first[q]?null:100*(1-highPrice*(1-q/100)/value)]))};
}
function point(day,spy,tr,previous,tape) {
  const prev=previous?.anchors;
  // A break invalidates the whole adjusted risk set. A new arbitrary index
  // level is only a base for FUTURE ratios. No return bridges the gap.
  const adjusted=present(tr)&&present(previous?.adjusted)?previous.adjusted*tr:
    present(spy)?100:null;
  const chain=present(tr)&&present(previous?.adjusted);
  const segment=chain?(previous.segment??'archive'):day;
  return {day,spy,adjusted,segment,anchors:{
    raw:advance(day,spy,prev?.raw,tape.map(x=>x.spy)),
    full:advance(day,spy,prev?.full,[],true),
    adjusted:advance(day,adjusted,chain?prev?.adjusted:null,tape.map(x=>(x.segment??'archive')===segment?x.adjusted:null))
  }};
}
function label(points,h){
  if(points.length!==h+1||!points.every((p,j)=>p&&p.day===dates[indexByDay.get(points[0].day)+j]&&present(p.spy)))
    return {status:'PATH_GAP',y:null};
  const origin=points[0],future=points.slice(1),threshold=hurdle(h);
  const resolve=k=>{
    const anchor=origin.anchors[k];
    if(!anchor||future.some(r=>!r.anchors[k]))return {state:'UNAVAILABLE',y:null};
    if(anchor.first[threshold])return {state:'ALREADY_BREACHED',y:null};
    for(const r of future){
      const s=r.anchors[k];
      if(s.anchor!==anchor.anchor)return {state:'COMPETING_RESET',date:r.day,y:0};
      if(s.first[threshold])return {state:'FIRST_BREACH',date:r.day,y:1};
    }
    return {state:'NO_BREACH',y:0};
  };
  let peak=origin.spy,worst=0;
  for(const {spy} of future){peak=Math.max(peak,spy);worst=Math.max(worst,100*(1-spy/peak));}
  const answers=Object.fromEntries(named.map(k=>[k,resolve(k)]));
  return {status:'MATURE',y:answers.raw.y,answers,rolling_depth_pct:worst,
    additional_loss_pct:Math.max(0,100*(1-Math.min(...future.map(p=>p.spy))/origin.spy))};
}
function consecutive(fail,prev){
  return fail===0?0:fail===1&&Number.isInteger(prev)?prev+1:null;
}
function vector(state,anchor,prior,lag,holding) {
  const [t,c]=state.bits, base=holding?.pct==null?null:holding.pct/100;
  const runs=[consecutive(t,prior?.runs?.[0]),consecutive(c,prior?.runs?.[1])];
  const known=runs.every(finite);
  const order=known?(!t||!c?0:Math.sign(runs[0]-runs[1])):null;
  const diff=(x,y)=>finite(x)&&finite(y)?x-y:null;
  const joint=Number.isInteger(state.sectors)&&present(state.ratio);
  const rapid=joint?+(state.sectors<=2&&state.ratio>=1):null;
  const both=t==null||c==null?null:+(t&&c);
  const gradual=known?+(Math.min(...runs)>=2):both===0?0:
    both===1&&prior?.both!=null?prior.both:null;
  const repaired=t===0&&c===0;
  const recovery=t==null||c==null?null:+repaired;
  const confirmed=joint&&recovery!=null?+(repaired&&state.sectors>2&&state.ratio<1):null;
  const depth=anchor?.depth??null;
  const x=[...state.bits,rapid,order,state.attention,null,depth,base,...runs.map(v=>v==null?null:Math.log1p(v)),
    diff(state.trend,lag?.trend),diff(state.credit,lag?.credit),null,state.move,
    depth==null?null:limits.filter(q=>depth+1e-12>=q).length,[base,t,c].every(finite)?8*base+2*t+c:null];
  return {x,runs,both,trend:state.trend,credit:state.credit,order,rapid,gradual,recovery,confirmed};
}
function refit(rows,models,cells){
  const result={};
  for(const [k,h] of horizons.entries()){
    const set=result[h]={};
    for(const [name,col] of Object.entries(cells)){
      const counts={};let n=0,y=0;
      for(const [,x,...ys] of rows){
        if(!finite(ys[k])||col!=null&&!finite(x[col]))continue;
        n++;y+=ys[k];const a=counts[x[col]??'all']??=[0,0];a[0]++;a[1]+=ys[k];
      }
      set[name]={n,rate:n?y/n:null,counts};
    }
    for(const [name,cols] of Object.entries(models)){
      const pairs=rows.filter(r=>finite(r[2+k])&&cols.every(j=>finite(r[1][j]))).map(r=>[r[1],r[2+k]]);
      const n=pairs.length,rate=n?pairs.reduce((s,r)=>s+r[1],0)/n:null;
      set[name]={n,rate,coef:rate>0&&rate<1?fit(pairs,cols,rate).slice(1):null};
    }
  }
  return result;
}
function score(asset,params,x,anchor,failure) {
  return horizons.flatMap(h=>[...Object.keys(asset.cells),...Object.keys(asset.models)].map(name=>{
    const f=params?.[h]?.[name],cols=asset.models[name],cell=asset.cells[name];
    const keys=cols??(cell==null?[]:[cell]);
    let reason=failure||(!anchor?'NO_CONTIGUOUS_ANCHOR':anchor.first[hurdle(h)]?'ALREADY_BREACHED':
      !f?.n?'NO_MATURE_FIT':keys.some(j=>!finite(x[j]))?'MISSING_'+keys.filter(j=>!finite(x[j])).map(j=>asset.columns[j]).join('_'):null);
    let probability=null,pooled=false;
    if(!reason){
      if(cols){
        if(f.coef)probability=sigmoid(cols.reduce((s,j,i)=>s+f.coef[i+1]*x[j],f.coef[0]));
      }else{
        const count=cell==null?null:f.counts[String(x[cell])];
        pooled=cell!=null&&!(count?.[0]>=63);
        probability=cell==null||pooled?f.rate:count[1]/count[0];
      }
      if(!finite(probability)||probability<0||probability>1){probability=null;reason='INVALID_FIT';}
    }
    return {name,h,probability,pooled,reason};
  }));
}
function track(day,p,f,s,holding,prev,allowed){
  const a=p.anchors.raw;
  const eligible=allowed&&a&&!a.first[10];
  const old=prev?.tracks,history=old?.warning||{},warning={};
  const warningBits={rapid:f.rapid,gradual:f.gradual,attention:s.attention==null?null:+(s.attention>=2),
    price:a?+(a.depth+1e-12>=5):null};
  for(const [name,value] of Object.entries(warningBits)){
    const r=history[name],active=allowed?value:null,fresh=!!eligible&&active===1&&r?.active===0;
    const note={active,first:a&&old?.anchor===a.anchor?r?.first??null:null};
    if(fresh&&!note.first)note.first=day;
    for(const h of [63,126]){
      const prior=r?.['last'+h]??null;
      note['last'+h]=fresh&&(!prior||indexByDay.get(day)-indexByDay.get(prior)>h)?day:prior;
    }
    warning[name]=note;
  }
  const cycle=holding?.day,step={};
  for(const k of ['recovery','confirmed']){
    const last=cycle&&old?.cycle===cycle?old.step[k]:null;
    const partial=cycle&&day!==dates[indexByDay.get(cycle)+1]&&!last&&old?.cycle!==cycle;
    step[k]=last??(partial||(!allowed&&cycle)?'UNOBSERVED':
      allowed&&holding.pct<100&&f[k]===1&&!isME(day)?day:null);
  }
  return {anchor:a?.anchor??null,eligible:!!eligible,warning,cycle:cycle??null,step};
}
