import {bit,columns,mean,quantile} from "./metrics.mjs";

const regular=columns.slice(0,7);
const panels={
  regular,
  substitution:["trend","credit","narrow","union","rates","liquidity","hedge"],
  expanded:columns,
  withJoint:[...columns,"joint756"]
};
const sorted = x => x.filter(Number.isFinite).sort((a,b)=>a-b);
function summary(values) {
  const ok=sorted(values), hit=ok.filter(v=>v>=6).length;
  return {windows:values.length,eligible:ok.length,coverage:values.length?ok.length/values.length:null,
    latest:values.at(-1)??null,median:quantile(ok,.5),sixOrMore:hit,
    fractionAtLeastSix:ok.length?hit/ok.length:null};
}

// Binary means and cross products on complete rows only. Constant columns
// invalidate the window, with no dropped columns or synthetic confirmations.
export function participation(rows,fields) {
  if (!rows.length) return null;
  const p=fields.length,n=rows.length, data=fields.map(k=>rows.map(r=>r[k]));
  const means=data.map(mean);
  if (means.some(v=>!(v>0 && v<1))) return null;
  let sum=p;
  for(let j=0;j<p;j++)for(let k=0;k<j;k++){
    let xy=0;
    for(let i=0;i<n;i++)xy+=data[j][i]*data[k][i];
    sum+=2*(xy/n-means[j]*means[k])**2/
      (means[j]*(1-means[j])*means[k]*(1-means[k]));
  }
  return p*p/sum;
}

export function dimensions(tape) {
  const out={};
  for(const [key,fields] of Object.entries(panels)){
    const valid=tape.map(r=>r.dimValid && fields.every(k=>bit(r[k])));
    const series=[],stressSeries=[];
    let latestN=0,latestStress=0;
    for(let end=756;end<=tape.length;end++){
      const rows=tape.slice(end-756,end).filter((_,i)=>valid[i+end-756]);
      const stress=rows.filter(r=>r.stress===true);
      latestN=rows.length;latestStress=stress.length;
      series.push(rows.length>=719?participation(rows,fields):null);
      stressSeries.push(rows.length>=719?participation(stress,fields):null);
    }
    const stress=tape.filter((r,i)=>valid[i]&&r.stress===true);
    const base=summary(series);
    out[key]={fields,...base,latestCompleteDates:latestN,
      latestAndMedianAtLeastSix:base.latest==null||base.median==null ? null : base.latest>=6 && base.median>=6,
      stressSubsetDescriptive:{allDates:stress.length,pooled:participation(stress,fields),
        latestCompleteDates:latestStress,...summary(stressSeries)}};
  }
  const joint=tape.slice(-756).filter(r=>r.dimValid&&bit(r.danger)&&bit(r.joint756));
  return {window:756,minimum:719,headline:"regular",through:tape.at(-1)?.date??null,
    interpretation:"Only the seven original columns govern this diagnostic. Substitutions and expanded panels are separate. Joint volatility shares its underlying inputs with divergence.",
    stress:"At least 10% below the trailing 252-session SPY close high. Stress slices inside coverage-qualified windows and pooled stress are descriptive only. Slices need not meet the window minimum.",
    stressDates:tape.filter(r=>r.stress===true).length,unknownStress:tape.filter(r=>r.stress==null).length,
    comparison:{n:joint.length,same:joint.filter(r=>r.joint756===r.danger).length,
      both:joint.filter(r=>r.joint756&&r.danger).length},
    panels:out};
}
