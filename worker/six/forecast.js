// Offline replay fits and daily, research-only forecasts. No network, DB or
// allocation dependencies. Caller freezes the returned probabilities, never a
// pointer to a fit. Features and model specifications use the frozen seed order.
function makeSixForecast(seed, dates = [], options = {}) {
  if (seed.id !== "six-ridge-1" || seed.columns.length !== 18 ||
      seed.rows.length !== 2761 || seed.rows[0][0] !== "2016-01-04" ||
      seed.rows.at(-1)[0] !== "2026-12-24") throw Error("Forecast tape mismatch");
  const tape = seed.rows, end = tape.at(-1)[0], first = dates.indexOf(tape[0][0]);
  if (dates.length && tape.some((r,i) => dates[first+i] !== r[0]))
    throw Error("Forecast calendar mismatch");
  const calendar = dates.length ? dates : tape.map(r => r[0]);
  const index = new Map(calendar.map((day,i) => [day,i]));
  const bit = x => x === 0 || x === 1;
  const valid = x => x.every(Number.isFinite) && x.slice(0,11).every(bit)
    && x[7] === Math.max(x[9], x[10]) && x[9] === +(x[11]<0) && x[12]>=0;
  const calm = x => x[0]===0 && x[1]===0 && Number.isFinite(x[16]) && x[16]>=0 && x[16]<80;
  const sigmoid = x => 1 / (1 + Math.exp(-x));
  const raw = tape.map(r => r[1] == null ? null : [
    ...Array.from({length:11},(_,k)=>(r[1]>>k)&1),
    ...r.slice(2,8), (r[1]>>7 & 1)*(r[1]>>8 & 1),
  ]);
  function vector(f) {
    if (!f) return null;
    const x = seed.columns.slice(0,16).map((k,i) =>
      i<11 && typeof f[k] === "boolean" ? +f[k] : f[k]);
    if (!valid(x)) return null;
    const rv=f.rv20_pct;
    x.push(Number.isFinite(rv) && rv>=0 && rv<=100 ? rv : null, x[7]*x[8]);
    return x;
  }

  // Same objective as standardized sklearn LogisticRegression(C=0.1).
  // An unpenalized intercept plus a 10-unit diagonal penalty on slopes.
  // Newton steps solve a strictly positive-definite system by Cholesky.
  function solve(a, b) {
    for (let j=0; j<b.length; j++) {
      for (let k=0; k<=j; k++) {
        let v=a[j][k];
        for (let i=0; i<k; i++) v-=a[j][i]*a[k][i];
        a[j][k]=k===j ? Math.sqrt(v) : v/a[k][k];
      }
      for (let i=0; i<j; i++) b[j]-=a[j][i]*b[i];
      b[j]/=a[j][j];
    }
    for (let j=b.length-1; j>=0; j--) {
      for (let i=j+1; i<b.length; i++) b[j]-=a[i][j]*b[i];
      b[j]/=a[j][j];
    }
    return b;
  }

  function fit(rows, columns, prior) {
    const n=rows.length, p=columns.length+1;
    const mean=new Float64Array(p), scale=new Float64Array(p);
    for (const [x] of rows)
      for (let j=1;j<p;j++) mean[j]+=x[columns[j-1]];
    for (let j=1;j<p;j++) mean[j]/=n;
    for (const [x] of rows)
      for (let j=1;j<p;j++) scale[j]+=(x[columns[j-1]]-mean[j])**2;
    for(let j=1;j<p;j++) scale[j]=Math.sqrt(scale[j]/n)||1;
    // Exact aggregation over repeated binary predictor patterns only.
    const binary=columns.every(k=>k<11 || k===17), map=new Map(), groups=[];
    for (const [x,y] of rows) {
      let code=0;
      if (binary) for(const k of columns) code=2*code+x[k];
      let group=binary && map.get(code);
      if (!group) {
        const z=new Float64Array(p);
        z[0]=1;
        for(let j=1;j<p;j++) z[j]=(x[columns[j-1]]-mean[j])/scale[j];
        group={z,n:0,y:0};
        if (binary) map.set(code,group);
        groups.push(group);
      }
      group.n++;
      group.y+=y;
    }
    const w=new Float64Array(p);
    w[0]=Math.log(prior/(1-prior));
    const predictRow=(z,theta)=>{
      let a=theta[0];
      for(let j=1;j<p;j++) a+=theta[j]*z[j];
      return a;
    };
    function loss(theta) {
      let l=0;
      for(let j=1;j<p;j++) l+=5*theta[j]*theta[j];
      for(const g of groups) {
        const a=predictRow(g.z,theta);
        l+=g.n*(Math.max(0,a)+Math.log1p(Math.exp(-Math.abs(a))))-g.y*a;
      }
      return l;
    }
    const grad=new Float64Array(p), hess=Array.from({length:p},()=>new Float64Array(p));
    for(let pass=0;pass<50;pass++) {
      grad.fill(0);
      for(let j=0;j<p;j++) {
        hess[j].fill(0);
        if (j) { grad[j]=10*w[j]; hess[j][j]=10; }
      }
      for(const g of groups) {
        const z=g.z, pr=sigmoid(predictRow(z,w)), err=g.n*pr-g.y, weight=g.n*pr*(1-pr);
        for(let j=0;j<p;j++) {
          grad[j]+=err*z[j];
          const row=hess[j], k=weight*z[j];
          for(let i=0;i<=j;i++) row[i]+=k*z[i];
        }
      }
      if(grad.every(a=>Math.abs(a)<=n*1e-10)) break;
      if(pass===49) throw Error("No fit convergence");
      const change=solve(hess,grad);
      let step=1;
      if (change.some(d=>Math.abs(d)>0.5)) {
        const priorLoss=loss(w);
        while (step>1e-6 && loss(w.map((b,i)=>b-step*change[i]))>priorLoss) step/=2;
      }
      for(let j=0;j<p;j++) w[j]-=step*change[j];
    }
    const model=[0,w[0]];
    for(let j=1;j<p;j++){
      const b=w[j]/scale[j];
      model[1]-=mean[j]*b;
      model.push(b);
    }
    if(!model.every(Number.isFinite)) throw Error("Invalid ridge fit");
    const values=[];
    for(const g of groups){
      const pr=sigmoid(predictRow(g.z,w));
      for(let i=0;i<g.n;i++) values.push(pr);
    }
    values.sort((a,b)=>a-b);
    const k=(n-1)*.9, lo=Math.floor(k);
    model[0]=values[lo]+(values[lo+1]-values[lo])*(k-lo);
    return model;
  }

  // Censor late observations at the start of the exchange quarter. The raw
  // bridge may finish a censored replay path but never creates a live origin.
  const validDay = d => typeof d==="string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const presentBy=(day,due,cut)=>validDay(day) && day>=due && day<cut;
  function bridge(i,h,extra,cut) {
    let peak=0, worst=0;
    for (let t=i; t<=i+h; t++) {
      let price=tape[t]?.[10];
      if(t>=tape.length) {
        const day=calendar[index.get(end)+t-tape.length+1], row=extra.get(day);
        if(!row || !presentBy(Object.hasOwn(row,"knownClose") ? row.knownClose : day,day,cut)) return null;
        price=row.spy;
      }
      if(!(price>0) || !Number.isFinite(price)) return null;
      peak=Math.max(peak,price);
      worst=Math.min(worst,price/peak-1);
    }
    // Half-to-even to six decimal percentage points, as in the reference.
    const v=-100*worst*1e6, floor=Math.floor(v);
    return +((v-floor===.5 ? floor+(floor%2) : Math.round(v)) >= (h===21?5:10)*1e6);
  }
  const cache=new Map();
  function train(cut,q,h,extra,onlyCalm) {
    const defs=onlyCalm?seed.calm:seed.models;
    const key=q+"/"+h+(onlyCalm?"/calm":"");
    const additions=[];
    for(const row of extra.values()){
      const day=row.day, due=calendar[index.get(day)+h], f=vector(row.features);
      const y=row["y"+h], known=Object.hasOwn(row,"known"+h) ? row["known"+h] : due;
      if(f && (!onlyCalm || calm(f)) && bit(y) && due && row["due"+h]===due
        && presentBy(known,due,cut)) additions.push([f,y,day,due]);
    }
    const continueTape=[];
    for(let i=tape.length-h;i<tape.length;i++){
      const x=raw[i], due=calendar[index.get(tape[i][0])+h];
      if(!x || (onlyCalm && !calm(x)) || !due || due>=cut) continue;
      const y=bridge(i,h,extra,cut);
      if(bit(y)) continueTape.push([x,y,tape[i][0],due]);
    }
    const signature=JSON.stringify([continueTape,additions]);
    if(cache.get(key)?.signature===signature) return cache.get(key).record;
    const rows=[];
    for(let i=0;i+h<tape.length && tape[i+h][0]<cut;i++){
      const x=raw[i],y=tape[i][h===21?8:9];
      if(x && (!onlyCalm || calm(x)) && bit(y)) rows.push([x,y,tape[i][0],tape[i+h][0]]);
    }
    rows.push(...continueTape,...additions);
    const n=rows.length, events=rows.reduce((s,r)=>s+r[1],0);
    const status=n<756?"WARMUP":events===0||events===n?"ONE_CLASS":"OK";
    const meta={status,n,events,quarter:q,cutoff_exclusive:cut,last_maturity:rows.at(-1)?.[3]??null,
      bridge_n:continueTape.length,prospective_n:additions.length};
    const models={};
    if(status==="OK"){
      const locked=seed.fits?.[key];
      if(!options.refit && !continueTape.length && !additions.length && locked &&
        locked[0]===n && locked[1]===events){
        Object.assign(models,locked[2]);
        meta.solver="frozen-lbfgs";
      } else {
        for(const [name,cols] of Object.entries(defs)) models[name]=fit(rows,cols,events/n);
        meta.solver="newton";
      }
    }
    const record={meta,models,defs};
    // Bound retained state to the current quarter per isolate.
    if (cache.size>=3) cache.clear();
    cache.set(key,{signature,record});
    return record;
  }

  return function predict(day, features, maturedRows = []) {
    if(!validDay(day) || !index.has(day)) throw Error("Unknown forecast session");
    const quarter=Math.floor((Number(day.slice(5,7))-1)/3);
    const q=day.slice(0,4)+"Q"+(quarter+1);
    const cut=day.slice(0,4)+"-"+String(quarter*3+1).padStart(2,"0")+"-01";
    const extra=new Map();
    for(const row of maturedRows.filter(r=>r?.day>end && r.day<cut && index.has(r.day))
      .sort((a,b)=>a.day.localeCompare(b.day))) {
      if(extra.has(row.day)) throw Error("Duplicate forecast origin");
      extra.set(row.day,row);
    }
    const x=vector(features);
    function score(h,onlyCalm=false) {
      const blank={quarter:q,cutoff_exclusive:cut,n:null,probabilities:null};
      if(!x) return {...blank,status:"MISSING_INPUT"};
      if(onlyCalm && (x[16]==null || !calm(x))) return {...blank,status:x[16]==null?"MISSING_RANK":"OUTSIDE_CALM"};
      const {meta,models,defs}=train(cut,q,h,extra,onlyCalm);
      if(meta.status!=="OK") return {...meta,probabilities:null};
      const probabilities=onlyCalm?{}:{frequency:meta.events/meta.n}, thresholds={};
      for(const [name,cols] of Object.entries(defs)) {
        const [p90,bias,...weights]=models[name];
        const z=cols.reduce((sum,k,i)=>sum+x[k]*weights[i],bias);
        if(!Number.isFinite(z) || !(p90>=0&&p90<=1)) throw Error("Invalid model output");
        probabilities[name]=sigmoid(z);
        thresholds[name]=p90;
      }
      return {...meta,probabilities,training_p90:thresholds};
    }
    return {model_id:seed.id, origin:day, allocation_authority_pct:0,
      21:score(21),63:{...score(63),calm:score(63,true)}};
  };
}
