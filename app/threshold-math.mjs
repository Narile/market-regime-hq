// Display distances, never a second set of allocation or attention rules.
export function meter82(spec,value){
  if(!Number.isFinite(value))return null;
  const {calm,trigger,severe}=spec;
  if(spec.scale_only&&spec.fred_series==="NCBEILQ027S"&&trigger===8.5&&spec.weight===0)
    return Math.max(0,Math.min(1.5,value/trigger));
  if(![calm,trigger,severe].every(Number.isFinite)||
     (trigger-calm)*(severe-trigger)<=0)return null;
  const ratio=(value-calm)/(trigger-calm);
  return ratio<=1?Math.max(0,ratio):1+Math.min(.5,(value-trigger)/(severe-trigger));
}
export function threshold82(spec,values){
  const two=spec.direction.startsWith('dual_and_');
  const rules=two?[spec.leg1||spec,spec.leg2||spec]:[spec];
  if(!Array.isArray(values)||values.length!==rules.length)return null;
  const scores=rules.map((r,i)=>meter82(r,values[i]));
  if(!scores.every(Number.isFinite))return null;
  const score=Math.min(...scores);
  return {score,tick:two?Math.max(...scores):null,distance:Math.abs(1-score)};
}
export function watch82(x,calendar){
  const none={state:"HIDDEN"};
  const day=x?.day,e=x?.escalation;
  if(!day||e?.asOf!==day||e.allocation_authority_pct!==0||!calendar.has(day))return none;
  const lock=e.crossing?e:x.locked_watch;
  if(lock?.result==='flagged'&&lock.state==='Active'&&lock.allocation_authority_pct===0&&lock.crossing&&
    lock.spentOn===lock.asOf&&e.spentOn===lock.asOf&&lock.anchorDay===e.anchorDay&&
    lock.prior_dispersion?.state==='High Dispersion'&&Number.isFinite(lock.curve_bps)&&lock.curve_bps<=0){
    const age=calendar.get(day)-calendar.get(lock.asOf);
    if(age>=0&&age<21)return {state:'TRIGGERED',lock,remaining:21-age};
  }
  if(e.result==='abstained'&&e.crossing)return {...none,incomplete:true,lock:e};
  if(!e.armed||e.spentOn||e.crossing||e.result!=='outside'||!(e.high>0&&e.spy>0)||
    ![e.spy,e.high].every(Number.isFinite)||e.spy>e.high*.93||e.spy<=e.high*.9)return none;
  const dispersion=x.dispersion?.day===day?x.dispersion.state:null;
  const d=x.dispersion;
  const high=!dispersion||!Number.isFinite(d.disp21)||!Number.isFinite(d.disp_p90)?null:
    dispersion==='High Dispersion'&&d.disp21>d.disp_p90?true:dispersion==='Clear'&&d.disp21<=d.disp_p90?false:null;
  const flat=Number.isFinite(e.preview_bps)?e.preview_bps<=0:null;
  const gap=100*(e.spy/e.high)-90;
  return {state:high&&flat?'PRE_ALERT':'APPROACHING',gap,high,flat};
}
