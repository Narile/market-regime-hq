// EW-1. Conditional research at a single first crossing. The S&P and
// recent cohort priors are supplied study references, not fitted intercepts.
export const horizonsEW=[[18,126],[17,126],[20,126],[15,63],[20,252]];
export const targetEW=([loss,n])=>'SPY_DD_'+loss+'PCT_'+n+'S_FROM_5PCT_PRE_10PCT';
// Use the full JSON decimal price as in SD-2. Never round to cents.
function fractionEW(value){
  const [mantissa,exp='0']=String(value).toLowerCase().split('e');
  const [whole,fraction='']=mantissa.split('.');
  const n=BigInt(whole+fraction),scale=fraction.length-Number(exp);
  return scale<0?[n*10n**BigInt(-scale),1n]:[n,10n**BigInt(scale)];
}
function hitEW(close,peak,percent){
  const [c,cd]=fractionEW(close),[p,pd]=fractionEW(peak);
  return c*pd*100n<=p*cd*BigInt(100-percent);
}
export function anchorEW(rows,previous=null) {
  let peak=previous?.peak??null, high=previous?.high??null, start=previous?.start??null;
  // With prior state, the other 251 prices only test whether today sets
  // a new high. They must never consume today's first-crossing trigger.
  const incremental=!!previous?.peak;
  if(incremental){
    const day=rows.at(-1)?.[0];
    if(rows.length!==252||!day||!high||high>=day||!(Number.isFinite(peak)&&peak>0)||
       (start!=null&&(start<=high||start>=day))||
       !rows.every(([d,p],i)=>d&&(!i||d>rows[i-1][0])&&Number.isFinite(p)&&p>0))
      return {peak:null,high:null,start:null,depth:null,trigger:false};
  }
  for(let i=incremental?rows.length-1:0;i<rows.length;i++){
    const [d,p]=rows[i];
    if(!(Number.isFinite(p)&&p>0)){peak=high=start=null;continue;}
    if(i>=251&&rows.slice(i-251,i).every(([,q])=>q>0&&p>=q)){
      peak=p; high=d; start=null;
    }
    if(peak&&hitEW(p,peak,5))start??=d;
  }
  const [day,close]=rows.at(-1)||[];
  return {peak,high,start,depth:peak?100*(peak-close)/peak:null,
    trigger:!!peak&&start===day&&!hitEW(close,peak,10)};
}
export function cohortEW(prices,rows,shares) {
  const intel=new Map(rows.map((r,i)=>[r.day,[r.inputs,shares[i]*100]]));
  const out=[];
  let a=null;
  for(let i=251;i<prices.length;i++){
    const [day,p,vix]=prices[i], pair=intel.get(day);
    // Advance one close. A lower rolling maximum is not a fresh peak.
    if(prices.slice(i-251,i).every(([,q])=>p>=q))a={peak:p,used:false};
    if(!a||a.used||!hitEW(p,a.peak,5))continue;
    a.used=true;
    if(!pair||hitEW(p,a.peak,10)||![50,100].includes(pair[1]))continue;
    const [x,share]=pair;
    const inputs=[x.core_trend,x.core_credit,x.trend_diff,+vix.toFixed(2),100*(a.peak-p)/a.peak,x.credit_spread];
    if(!inputs.every(Number.isFinite)||vix<=0)throw Error('Incomplete historical origin '+day);
    const y=horizonsEW.map(([loss,n])=>{
      if(i+n>=prices.length)return null;
      for(let k=i+1;k<=i+n;k++){
        const close=prices[k][1];
        if(prices.slice(k-251,k).every(([,q])=>close>=q))return 0;
        if(hitEW(close,a.peak,loss))return 1;
      }
      return 0;
    });
    out.push({i,day,share,inputs,y});
  }
  return out;
}
// Fixed ridge-logistic link. Fit all scalers on each resample only.
// A half-event continuity prior keeps one-class bootstrap draws finite.
function train(rows,columns) {
  const n=rows.length,mean=columns.map(j=>rows.reduce((s,r)=>s+r.inputs[j],0)/n);
  const scale=columns.map((j,k)=>Math.sqrt(rows.reduce((s,r)=>s+(r.inputs[j]-mean[k])**2,0)/n)||1);
  const z=v=>[1,...columns.map((j,k)=>(v[j]-mean[k])/scale[k])];
  const X=rows.map(r=>z(r.inputs)),b=[0,...columns.map(()=>0)],pr=v=>1/(1+Math.exp(-v.reduce((s,q,j)=>s+q*b[j],0)));
  const step=1/(1+(n*b.length+1)/4);
  for(let t=0;t<100;t++){
    const grad=b.map((v,j)=>j?v:1/(1+Math.exp(-v))-.5);
    X.forEach((u,i)=>{const e=pr(u)-rows[i].label;for(let j=0;j<b.length;j++)grad[j]+=u[j]*e;});
    b.forEach((v,j)=>b[j]=v-step*grad[j]);
  }
  const beta=b.slice(1).map((v,j)=>v/scale[j]);
  return [b[0]-beta.reduce((s,v,j)=>s+v*mean[j],0),...beta];
}
function scoreEW(coef,x,cols){
  const dot=cols.reduce((s,k,j)=>s+x[k]*coef[j+1],coef[0]);
  return 1/(1+Math.exp(-dot));
}
export function compileFitsEW(history,share,draws=500) {
  return horizonsEW.map((pair,k)=>{
    const rows=history.filter(r=>r.share===share&&[0,1].includes(r.y[k])).map(r=>({...r,label:r.y[k]}));
    const blocks=horizonBlocks(rows,pair[1]);
    if(!blocks.some(g=>g.some(r=>r.label))||blocks.length<2||!rows.some(r=>!r.label))return null;
    const cols=[0,1,2,4,5];
    let seed=7123301+share+100*k;
    const boot=Array.from({length:draws},()=>train(blocks.flatMap(()=>{
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      return blocks[Math.floor(seed/4294967296*blocks.length)];
    }),cols));
    return {benchmark:train(rows,[0,1,2,3,4]),candidate:train(rows,cols),boot};
  });
}
function horizonBlocks(rows,h){
  const blocks=[];
  for(const row of rows){
    if(!blocks.length||row.i-blocks.at(-1).at(-1).i>h)blocks.push([]);
    blocks.at(-1).push(row);
  }
  return blocks;
}
export function escalationEW(history,share,x,trigger,draws=500,fits=null){
  return horizonsEW.map((pair,k)=>{
    const rows=history.filter(r=>r.share===share&&[0,1].includes(r.y[k])).map(r=>({...r,label:r.y[k]}));
    // Adjacent origins with overlapping outcome windows travel together.
    const blocks=horizonBlocks(rows,pair[1]);
    const positives=blocks.filter(g=>g.some(r=>r.label)).length;
    const eligible=trigger&&positives>0&&blocks.length>1&&rows.some(r=>!r.label)&&
      x?.length===6&&x.every(Number.isFinite);
    let benchmark=null,candidate=null,ci=[null,null];
    if(eligible){
      const cols=[0,1,2,4,5];
      fits??=compileFitsEW(history,share,draws);
      benchmark=scoreEW(fits[k].benchmark,x,[0,1,2,3,4]);
      candidate=scoreEW(fits[k].candidate,x,cols);
      const boot=fits[k].boot.map(c=>scoreEW(c,x,cols)).sort((a,b)=>a-b);
      draws=boot.length;
      ci=[boot[Math.floor(.025*draws)],boot[Math.ceil(.975*draws)-1]];
    }
    const low=positives<5||!eligible||ci[1]-ci[0]>.35;
    return {target:targetEW(pair),stratum_pct:share,benchmark_prob_lights_sma200_vix:benchmark,
      candidate_prob:candidate,ci_95:ci,n_effective_positive_episodes:positives,n_mature:rows.length,
      confidence_tier:low?'LOW_POWER_EXPLORATORY':'EXPLORATORY'};
  });
}
