// Personal research, never an input to HQ exposure, alerts, confidence or execution.
// The adapter proves close, source eligibility, provenance and date alignment first.
const bit = x => x === 0 || x === 1;
const keys = 'trend credit breadth vol rates liquidity hedge tight disp'.split(' ');
const sets = {base:[0,1,2,3,4,5,6],rate:[0,1,2,3,4,5,6,7],sector:[0,1,2,3,4,5,6,8],pair:[0,1,2,3,4,5,6,7,8]};
const sigmoid = z => 1/(1+Math.exp(-z));
const day = s => typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
export const quarter = s => day(s) ? s.slice(0,4)+'Q'+(1+Math.floor((Number(s.slice(5,7))-1)/3)) : null;
const stamp = t => typeof t==='string' && day(t.slice(0,10)) && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(t) && Number.isFinite(Date.parse(t));
const version='hq-split-1';
function solve(A,b){
  // Cholesky on the penalized logistic Hessian.
  const p=b.length;
  for(let i=0;i<p;i++){
    for(let j=0;j<=i;j++){
      let v=A[i][j];
      for(let k=0;k<j;k++) v-=A[i][k]*A[j][k];
      if(i===j && !(v>0))throw Error('Singular fit');
      A[i][j]=i===j?Math.sqrt(v):v/A[j][j];
    }
    for(let k=0;k<i;k++)b[i]-=A[i][k]*b[k];
    b[i]/=A[i][i];
  }
  for(let i=p-1;i>=0;i--){
    for(let k=i+1;k<p;k++)b[i]-=A[k][i]*b[k];
    b[i]/=A[i][i];
  }
  return b;
}
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0);
function fitOne(data,cols,rate){
  const n=data.length,p=cols.length+1;
  const mean=cols.map(c=>data.reduce((a,r)=>a+r.x[c],0)/n);
  const sd=mean.map(m=>Math.sqrt(m*(1-m))||1);
  const counts=new Map();
  for(const {x,y} of data){
    const row=cols.map(c=>x[c]), k=row.join('');
    const g=counts.get(k)||{n:0,s:0,z:[1,...row.map((v,i)=>(v-mean[i])/sd[i])]};
    g.n++;g.s+=y;counts.set(k,g);
  }
  const groups=[...counts.values()], penalty=10;
  // Sum of negative log likelihoods, plus ||slopes||² / (2 C). C=0.1.
  function loss(w){
    let s=0.5*penalty*dot(w.slice(1),w.slice(1));
    for(const g of groups){
      const u=dot(g.z,w);
      s+=g.n*(Math.max(0,u)+Math.log1p(Math.exp(-Math.abs(u))))-g.s*u;
    }
    return s;
  }
  let w=[Math.log(rate/(1-rate)),...cols.map(()=>0)];
  for(let iter=0;iter<60;iter++){
    const grad=w.map((v,i)=>i?v*penalty:0);
    const H=Array.from({length:p},(_,i)=>Array.from({length:p},(_,j)=>i&&i===j?penalty:0));
    for(const g of groups){
      const pr=sigmoid(dot(g.z,w)), curv=pr*(1-pr)*g.n;
      for(let i=0;i<p;i++){
        grad[i]+=g.z[i]*(pr*g.n-g.s);
        for(let j=0;j<=i;j++) H[i][j]+=g.z[i]*g.z[j]*curv;
      }
    }
    const d=solve(H,grad);
    if(Math.max(...d.map(Math.abs))<1e-8){
      const beta=w.slice(1).map((v,i)=>v/sd[i]);
      return {intercept:w[0]-dot(mean,beta),beta};
    }
    const L=loss(w);let step=1;
    while(step>1e-7&&loss(w.map((v,i)=>v-step*d[i]))>L+1e-10)step/=2;
    w=w.map((v,i)=>v-step*d[i]);
  }
  throw Error('Nonconvergence');
}
// Training observations are first-print records with separately proven outcome dates.
// The calendar adapter guarantees due=origin+63 sessions, and known is the first
// date the complete outcome could be scored. Historical seed uses known=due.
export function fitQuarter(rows,firstSession){
  if(!day(firstSession))throw Error('Invalid cutoff');
  const data=[],seen=new Set();
  for(const r of rows){
    if(!day(r.date)||r.valid!==1||r.date>=firstSession) continue;
    if(seen.has(r.date))throw Error('Repeated eligible date');
    seen.add(r.date);
    if(!bit(r.y63)||!day(r.due)||!day(r.known)||r.due<=r.date||r.known<r.due||r.known>=firstSession) continue;
    const x=keys.map(k=>r[k]);
    if(x.every(bit))data.push({x,y:r.y63});
  }
  const n=data.length, positives=data.reduce((s,r)=>s+r.y,0);
  if(n<756||!positives||positives===n)throw Error('Insufficient mature history');
  const models={};
  for(const [name,cols] of Object.entries(sets))models[name]=fitOne(data,cols,positives/n);
  return {version,quarter:quarter(firstSession),firstSession,n,positives,frequency:positives/n,models};
}
export function scoreShadow(fit,row){
  const common={version,allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
  const gap=reason=>({...common,status:'unavailable',reason});
  if(!day(row?.date)||row?.verified!==true||row?.receiptDay!==row.date||row?.asOfDay!==row.date||
     !stamp(row?.availableAt)||!stamp(row?.cutoff)||Date.parse(row.availableAt)>Date.parse(row.cutoff))return gap('receipt_or_cutoff');
  if(!fit || fit.version!==version || !day(fit.firstSession)||fit.firstSession>row.date||
     quarter(row.date)!==fit.quarter || quarter(fit.firstSession)!==fit.quarter)return gap('fit_vintage');
  const x=keys.map(k=>row[k]);
  if(!x.slice(0,7).every(bit))return gap('base_incomplete');
  const split=x[0]!==x[1], complete=x.every(bit);
  const preds={};
  for(const [k,cols] of Object.entries(sets)){
    const model=fit.models?.[k];
    if(!model || !Number.isFinite(model.intercept)||!Array.isArray(model.beta)||model.beta.length!==cols.length||
       !model.beta.every(Number.isFinite))return gap('invalid_coefficients');
    const values=cols.map(c=>x[c]);
    preds[k]=values.every(bit)?sigmoid(model.intercept+dot(values,model.beta)):null;
  }
  // Missing evidence on split dates must never become a baseline "success".
  return {...common,date:row.date,split,complete,status:complete?'eligible':'partial',...preds,
    conditional:split?preds.pair:preds.base,reason:complete?null:'context_incomplete'};
}
