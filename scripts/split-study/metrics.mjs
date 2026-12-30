// Private, retrospective HQ-SPLIT-1 analysis only. Uses complete dates shared by all
// models, with unavailable and immature dates retained in the exchange timeline.
import assert from "node:assert/strict";

export const columns = "trend credit breadth vol rates liquidity hedge tight disp".split(" ");
export const models = "base conditional frequency sectorSwitch rateSwitch pair sector rate".split(" ");
const controls = models.filter(k => k !== "conditional");
export const bit = x => x === 0 || x === 1;
export const probability = x => Number.isFinite(x) && x >= 0 && x <= 1;
export const isoDay = d => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
const named = (names, get) => Object.fromEntries(names.map(k => [k, get(k)]));
export const mean = a => a.length ? a.reduce((s,x) => s+x,0) / a.length : null;
export const quantile = (sorted,q) => {
  if (!sorted.length) return null;
  const z = (sorted.length-1)*q, a = sorted[Math.floor(z)], b = sorted[Math.ceil(z)];
  return a + (b-a)*(z-Math.floor(z));
};
const median = a => quantile([...a].sort((a,b)=>a-b), .5);
const gain = (loss,base) => Number.isFinite(base) && base>0 && Number.isFinite(loss) ? 100*(1-loss/base) : null;
const sq = (r,k) => (r[k]-r.y)**2;
const split = r => bit(r.trend) && bit(r.credit) && r.trend !== r.credit;
const state = r => !bit(r.trend) || !bit(r.credit) ? "unknown" :
  r.trend ? r.credit ? "bothFail" : "trendFails" : r.credit ? "creditFails" : "bothPass";
const states = ["bothPass","trendFails","creditFails","bothFail","unknown"];
const group = (rows,f) => ({all:f(rows),disagreement:f(rows.filter(split)),
  ...named(states,k => f(rows.filter(r=>state(r)===k)))});
const quarter = day => day.slice(0,4)+"Q"+Math.ceil(+day.slice(5,7)/3);
const count = (rows,f) => rows.filter(f).length;
const scored = r => r.status==="eligible" && bit(r.y);
const coverage = rows => {
  const matured = count(rows,scored), eligible=count(rows,r=>r.status==="eligible");
  return {expected:rows.length,partial:count(rows,r=>r.status==="partial"),
    invalid:count(rows,r=>r.status==="invalid"),eligible,matured,unscored:rows.length-matured,
    immature:count(rows,r=>r.status==="eligible"&&!r.elapsed),
    missingAfterDue:count(rows,r=>r.status==="eligible"&&r.elapsed&&!bit(r.y))};
};
function losses(rows) {
  const brier=named(models,k=>mean(rows.map(r=>sq(r,k))));
  return {n:rows.length, positives:count(rows,r=>r.y), brier,
    gainVsBasePct:named(models,k=>gain(brier[k],brier.base)),
    conditionalGainPct:named(controls,k=>gain(brier.conditional,brier[k]))};
}

// Unpenalized diagnostic: logit(event rate) = intercept + slope * logit(forecast).
// Infinite, unidentified and separated fits are unavailable, never wins.
export function calibration(rows,k) {
  const fail = reason => ({intercept:null,slope:null,reason});
  if (!rows.length || rows.every(r=>r.y===rows[0].y)) return fail("single_class_or_empty");
  if (rows.some(r=>!(r[k]>0 && r[k]<1))) return fail("infinite_logit");
  const x=rows.map(r=>Math.log(r[k])-Math.log1p(-r[k]));
  const a=x.filter((v,i)=>rows[i].y), b=x.filter((v,i)=>!rows[i].y);
  if (Math.min(...a)>=Math.max(...b) || Math.min(...b)>=Math.max(...a))
    return fail("separation_or_constant");
  let intercept=0,slope=0;
  for(let it=0;it<80;it++){
    let g0=0,g1=0,h00=0,h01=0,h11=0;
    for(let i=0;i<x.length;i++){
      const p=1/(1+Math.exp(-intercept-slope*x[i])), w=p*(1-p), err=rows[i].y-p;
      g0+=err; g1+=err*x[i]; h00+=w; h01+=w*x[i]; h11+=w*x[i]**2;
    }
    const determinant=h00*h11-h01*h01;
    if (!(determinant>0)) return fail("singular_information");
    const d0=(h11*g0-h01*g1)/determinant, d1=(h00*g1-h01*g0)/determinant;
    intercept+=d0; slope+=d1;
    if (Math.max(Math.abs(d0),Math.abs(d1))<1e-8) return {intercept,slope};
  }
  return fail("did_not_converge");
}
function descriptive(rows) {
  const basic=losses(rows);
  return {...basic, observed:mean(rows.map(r=>r.y)), models:named(models,k=>{
    const logLoss=mean(rows.map(r=>r.y ? -Math.log(r[k]) : -Math.log1p(-r[k])));
    return {meanProbability:mean(rows.map(r=>r[k])),
      logLoss:Number.isFinite(logLoss)?logLoss:null, infiniteLogLoss:logLoss===Infinity,
      calibration:calibration(rows,k)};
  })};
}

// Deterministic Mulberry32 sequence. Draw block starts once per resample, not per
// comparator. Prefix sums accelerate the identical circular block selections.
function generator(seed) {
  let n=seed;
  return () => {
    let z=n=(n+0x6D2B79F5)>>>0;
    z=Math.imul(z^(z>>>15),z|1);
    z^=z+Math.imul(z^(z>>>7),z|61);
    return ((z^(z>>>14))>>>0)/4294967296;
  };
}
export function bootstrap(tape,length,draws=5000) {
  const rng=generator(7912), n=tape.length;
  const meta={length,draws,seed:7912,method:"Paired circular blocks, Mulberry32, linear percentile 95% interval",sessions:n};
  if (!n || !tape.some(scored)) return {...meta,reason:"no_matured_common_dates",completed:0};
  const size=models.length+3, sums=[new Float64Array(size)];
  for (let i=0;i<2*n;i++) {
    const r=tape[i%n], next=sums[i].slice();
    if(scored(r)){
      next[0]++;next[1]+=r.y;next[2]+=+split(r);
      for(let j=0;j<models.length;j++)next[3+j]+=sq(r,models[j]);
    }
    sums.push(next);
  }
  const samples=named(controls,()=>[]);
  let empty=0, singleClass=0, noDisagreement=0;
  for(let sim=0;sim<draws;sim++){
    const sum=new Float64Array(size);
    for(let i=0;i<n;i+=length){
      const start=Math.floor(n*rng()), end=start+Math.min(length,n-i);
      for(let k=0;k<size;k++) sum[k]+=sums[end][k]-sums[start][k];
    }
    if (!sum[0]) {empty++;continue;}
    if (!sum[1] || sum[1]===sum[0]) singleClass++;
    if (!sum[2]) noDisagreement++;
    for (const k of controls) {
      const value=gain(sum[3+models.indexOf("conditional")],sum[3+models.indexOf(k)]);
      if(Number.isFinite(value))samples[k].push(value);
    }
  }
  return {...meta,completed:draws,empty,singleClass,noDisagreement,conditionalGainPct:named(controls,k=>{
    const s=samples[k].sort((a,b)=>a-b);
    const low=quantile(s,.025),high=quantile(s,.975);
    return {low,median:quantile(s,.5),high,usable:s.length,undefinedDraws:draws-s.length,
      degenerate:!s.length||s[0]===s.at(-1), signUncertain:low==null||low<=0&&high>=0,
      shorterThanBlock:n<=length};
  })};
}

export function clusters(sample) {
  const out=[];
  for(const r of sample)if(r.y===1){
    const c=out.at(-1);
    if(!c || r.i-c.at(-1).i>63)out.push([r]);else c.push(r);
  }
  return out;
}
function warnings(rows,episodes,k) {
  const budget=Math.floor(rows.length/10);
  const ordered=[...rows].sort((a,b)=>b[k]-a[k]||a.i-b.i).slice(0,budget).sort((a,b)=>a.i-b.i);
  const selected=new Set(ordered.map(r=>r.i));
  const events=episodes.map(ep=>{
    const first=ep.find(r=>selected.has(r.i));
    const loss=ep.every(r=>Number.isInteger(r.hitIndex)) ? Math.min(...ep.map(r=>r.hitIndex)) : null;
    return {start:ep[0].date, end:ep.at(-1).date,
      firstLoss:ep.find(r=>r.hitIndex===loss)?.hitDate??null,
      firstWarning:first?.date??null,
      leadSessions:first && loss!=null?loss-first.i:null,
      ownHorizonLeadSessions:first && Number.isInteger(first.hitIndex)?first.hitIndex-first.i:null};
  });
  const warned=events.filter(c=>c.firstWarning), leads=warned.map(c=>c.leadSessions).filter(Number.isFinite);
  const falseWarnings=ordered.filter(r=>!r.y).map(r=>r.date);
  return {budget,detected:warned.length,missed:events.length-warned.length,falseWarnings:falseWarnings.length,
    falseDates:falseWarnings,clusters:events,knownLead:leads.length,medianLead:median(leads),
    meanLead:mean(leads),lateOrCoincident:count(leads,x=>x<=0)};
}

export function assess(tape,tag) {
  for(let i=0;i<tape.length;i++){
    const r=tape[i];
    assert(isoDay(r.date)&&(!i||r.date>tape[i-1].date)&&i===r.i,"ordered exchange calendar required");
    assert(["eligible","partial","invalid"].includes(r.status));
    if(r.status==='eligible'){
      assert(models.every(k=>probability(r[k])) && columns.every(k=>bit(r[k])));
      assert.equal(r.conditional,split(r)?r.pair:r.base);
      assert.equal(r.rateSwitch,split(r)?r.rate:r.base);
      assert.equal(r.sectorSwitch,split(r)?r.sector:r.base);
    }
    if(bit(r.y)){
      assert(r.elapsed&&isoDay(r.known)&&r.known>=r.due&&tape[i+63]?.date===r.due,"invalid maturity");
      if(r.hitIndex!=null)assert(r.y===1&&r.hitIndex>i&&r.hitIndex<=i+63&&tape[r.hitIndex]?.date===r.hitDate);
    }
  }
  const sample=tape.filter(scored), episodes=clusters(sample);
  const review=group(sample,descriptive), comparison=review.all.conditionalGainPct;
  const blocks=[63,21,126].map(n=>bootstrap(tape,n));
  const robust=k=>blocks.every(x=>{
    const interval=x.conditionalGainPct?.[k];
    return interval && interval.low>0 && !interval.undefinedDraws && !interval.degenerate && !interval.shorterThanBlock;
  });
  const flags={baseGainAtLeast5:comparison.base!=null&&comparison.base>=5,
    beatsFrequency:comparison.frequency>0,beatsSectorSwitch:comparison.sectorSwitch>0,
    lowerBoundVsBaseAllBlockSizes:robust('base'),lowerBoundVsSectorSwitchAllBlockSizes:robust('sectorSwitch')};
  const quarters=Object.groupBy(tape,r=>quarter(r.date));
  const offsets=Array.from({length:63},(_,j)=>({offset:j,...losses(sample.filter(r=>r.i%63===j))}));
  const deletions=episodes.map(ep=>({
    start:ep[0].date,end:ep.at(-1).date,positives:ep.length,splitPositives:count(ep,split),
    retained:losses(sample.filter(r=>r.i<ep[0].i||r.i>ep.at(-1).i))
  }));
  return {protocol:"hq-split-1",evidence:tag,allocation_authority_pct:0,alert_authority_pct:0,
    confidence_change:0,changes_the_share:false,
    interpretation:"Exploratory. Overlapping horizons, repeated reviews and cluster concentration limit inference. This study does not test portfolio protection.",
    methods:{bootstrap:"All exchange dates including gaps and pending outcomes retain their masks. Every forecast uses the same draw.",
      alerts:"Retrospective top decile, ties earlier. Lead runs from first selected positive origin to first qualifying loss of the cluster. Negative means late. A missing first-loss date makes lead unavailable.",
      clusters:"Positive common origins, at most 63 exchange sessions apart. Deletions exclude the entire cluster span from scoring only.",
      offsets:"Anchor on the first expected session, retaining missing session slots.",
      coverage:"Eligible means a complete issue. Matured requires a valid common outcome. Unscored includes all gaps and pending outcomes."},
    span:{from:tape[0]?.date??null,through:tape.at(-1)?.date??null,
      firstScored:sample[0]?.date??null,lastScored:sample.at(-1)?.date??null},
    coverage:group(tape,coverage),
    daily:tape.map(r=>({date:r.date,state:state(r),status:r.status,due:r.due,known:r.known??null,
      scored:scored(r),reason:r.reason??(scored(r)?null:r.elapsed?'missing_outcome':'pending')})),
    quarters:named(Object.keys(quarters),k=>({coverage:group(quarters[k],coverage),...descriptive(quarters[k].filter(scored))})),
    results:review,bootstrap:blocks,requirements:flags,warningAudit:named(models,k=>warnings(sample,episodes,k)),
    offsets,clusterDeletion:deletions,
    sensitivity:{positiveClusters:episodes.length,negativeQuarters:Object.keys(quarters).filter(k=>losses(quarters[k].filter(scored)).conditionalGainPct.base<0),
      negativeOffsets:count(offsets,x=>x.conditionalGainPct.base<0),unavailableOffsets:count(offsets,x=>x.conditionalGainPct.base==null),
      negativeAfterDeletion:count(deletions,x=>x.retained.conditionalGainPct.base<0),
      positiveSplits:review.disagreement.positives,largestClusterSplitPositiveCount:Math.max(0,...deletions.map(x=>x.splitPositives))}};
}
