// Read-only derived tape. Never use revised history on a live screen.
function radarArchive82(data,tape) {
  const {events,payload}=tape;
  const dayIndex=new Map(data.days.map((d,i)=>[d,i]));
  const anchors=[],spent=[];
  let high=null,first=null;
  for(let i=0;i<data.days.length;i++){
    if(i>=251&&data.spy[i]>=Math.max(...data.spy.slice(i-251,i+1))) {
      high=i; first=null;
    }
    if(events[data.days[i]])first=i;
    anchors.push(high);spent.push(first);
  }
  function dispersion(i){
    const r=payload[i];
    return r&&r[1]!=null?{day:data.days[i],allocation_authority_pct:0,
      state:r[1]?'High Dispersion':'Clear',rank:r[0],disp21:r[6],disp_p90:r[7]}:null;
  }
  function crossing(i){
    const e=events[data.days[i]];
    if(!e)return null;
    return {...e,spy:data.spy[i],high:+e.anchorClose,armed:false,crossing:true,
      state:e.result==='flagged'?'Active':e.result==='abstained'?'Unavailable':'Idle',
      prior_dispersion:dispersion(i-1),allocation_authority_pct:0};
  }
  function rank(list,i){
    const series=list.slice(0,i).filter(n=>Number.isFinite(n)&&n>0).slice(-756);
    if(series.length!==756||!(list[i]>0))return null;
    return 100*series.filter(n=>n<=list[i]).length/756;
  }
  // Beyond the static research tape, resolve only the selected date.
  // No requests for model prices, live context, or private forecast data.
  const archive=new Map(),pending=new Set();
  function recent(day) {
    if(!archive.has(day)&&!pending.has(day)&&location.hash.startsWith('#signals/thresholds')&&
       data.captured.some(x=>x.day===day)){
      pending.add(day);
      (async()=>{
        try{
          const res=await fetch('/data/radar/'+day+'.json',{cache:'no-store',signal:AbortSignal.timeout(12000)});
          const x=res.ok&&await res.json();
          if(x?.day===day&&x.as_of&&x.allocation_authority_pct===0&&x.changes_the_share===false&&
            ['escalation','dispersion','tightening','joint'].every(k=>x[k]?.allocation_authority_pct===0)){
            archive.set(day,x);
            if(lastBoard?.s.day===day&&location.hash.startsWith('#signals/thresholds'))
              window.dispatchEvent(new CustomEvent('hq:dated-radar',{detail:day}));
          }
        }catch{/* Keep missing rows hollow. */}finally{pending.delete(day);}
      })();
    }
    return archive.get(day)||null;
  }
  return day=>{
    if(day>tape.through)return recent(day);
    const i=dayIndex.get(day),r=payload[i];
    if(!r||day>tape.through||i==null)return null;
    const left=indexByDay.get(monthEnds.find(d=>d>=day))-indexByDay.get(day);
    let flat=null;
    if(left>=0&&left<5){
      const tr=key=>percentChange(data[key][i+63],data[key][i+left]);
      // Only observations through the selected date enter a flat path.
      if(!left)flat=replay.snapshot(day,'base_me').result.credit_bps;
      else if(!data.creditAnchors[day]) flat=100*adjustedSpread(tr('hyg_adj'),tr('lqd_adj'));
    }
    const a=anchors[i],prev=spent[i],lock=prev==null?null:crossing(prev);
    const e=prev===i?lock:a==null?null:{
      asOf:day,result:lock?'already_seen':'outside',spentOn:lock?.asOf,anchorDay:data.days[a],
      spy:data.spy[i],high:data.spy[a],armed:!lock,crossing:false,allocation_authority_pct:0,
      preview_bps:tape.previews[i],curve_bps:r[4]
    };
    return {day,flat,rv_rank:r[5],dispersion:dispersion(i),escalation:e,locked_watch:lock,
      joint:{vix_rank:rank(data.vix,i),move_rank:rank(data.move,i)},
      tightening:{real_bps:r[2],breakeven_bps:r[3],real_date:r[8]==null?null:data.days[i+r[8]]},
      capital:Object.fromEntries(Object.entries(tape.slow).filter(([,x])=>x.released<=day&&x.published_at<=day+'T23:59:59.999Z'))};
  };
}
