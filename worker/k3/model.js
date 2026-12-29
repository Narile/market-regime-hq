// Same unpenalized intercept, standardized slopes and C=.1 as the registered
// estimator. The build copies the pinned pure linear algebra from six-1.
const arms = ["long_vix","base7","long_frequency","frequency","core4","raw_vix","log_vix","long_raw"];
const models = [21,63].flatMap(h=>arms.map(name=>[h,name])).concat(
  [[21,"rv_trailing"],[21,"rv_ols"],[21,"rv_log_vix"]]);
const finite = Number.isFinite;
const present = n=>finite(n)&&n>0;
const encode = bits=>bits?.length===7&&bits.every(v=>v===0||v===1)
  ? bits.reduce((s,v,i)=>s+(v<<i),0):null;
function rv(tape,i){
  if(i<21)return null;
  let mean=0, sum=0;
  for(let j=1;j<=21;j++){
    const a=tape[i-22+j]?.[1],b=tape[i-21+j]?.[1];
    if(!present(a)||!present(b))return null;
    const r=Math.log(b/a),delta=r-mean;
    mean+=delta/j;sum+=delta*(r-mean);
  }
  return 100*Math.sqrt(252*sum/20);
}
function outcome(tape,i,h){
  if(i<0||i+h>=tape.length)return null;
  let peak=0,worst=0;
  for(let j=i;j<=i+h;j++){
    const p=tape[j][1];
    if(!present(p))return null;
    peak=Math.max(peak,p);
    worst=Math.min(worst,p/peak-1);
  }
  const units=-100*worst*1e6, floor=Math.floor(units);
  const dd=(units-floor===.5?floor+floor%2:Math.round(units))/1e6;
  return {drawdown_pct:-dd,event:+(dd>=(h===21?5:10)),...(h===21?{rv21:rv(tape,i+h)}:{})};
}
function q90(y){
  y.sort((a,b)=>a-b);
  const k=(y.length-1)*.9, i=Math.floor(k);
  return y[i]+(y[Math.ceil(k)]-y[i])*(k-i);
}
function ols(rows,both){
  const n=rows.length;
  let x=0,l=0,y=0;
  for(const [a,b,c] of rows){x+=a;l+=both?b:0;y+=c;}
  x/=n;l/=n;y/=n;
  let xx=0,xl=0,ll=0,xy=0,ly=0;
  for(const [a,b,c] of rows){
    const dx=a-x,dl=both?b-l:0;
    xx+=dx*dx;xl+=dx*dl;ll+=dl*dl;xy+=dx*(c-y);ly+=dl*(c-y);
  }
  const d=both?(xx*ly-xl*xy)/(xx*ll-xl*xl):0;
  const m=(xy-d*xl)/xx;
  return {n,train_high_p90:q90(rows.map(r=>r[2])),coef:[y-m*x-d*l,m,...(both?[d]:[])]};
}
function cutFor(day){
  const m=Number(day.slice(5,7)),base=day.slice(0,5)+String(1+3*Math.floor((m-1)/3)).padStart(2,'0');
  return sessions.find(s=>s[0]>=base);
}
function fitQuarter(tape,cut){
  const index=tape.findIndex(r=>r[0]>=cut);
  const stop=index<0?tape.length:index;
  const result={cut,models:{}};
  for(const h of [21,63]){
    const long=[],short=[],vol=[],plus=[];
    for(let i=0;i+h<stop;i++){
      const [day,spy,v,code]=tape[i],z=outcome(tape,i,h);
      if(!z)continue;
      // The transitory 2026-12-28 observation can complete lagged price
      // windows but has no eligible forecast origin of its own.
      if(day==="2026-12-28")continue;
      const log=present(v)?Math.log(v):null;
      if(h===21){
        const x=rv(tape,i);
        if(finite(x)){
          vol.push([x,log,z.rv21,day,tape[i+h][0]]);
          if(finite(log))plus.push(vol.at(-1));
        }
      }
      if(!finite(log))continue;
      const f=[...Array.from({length:7},(_,j)=>(code>>j)&1),0,0,0,0,v,log];
      const row=[f,z.event,day,tape[i+h][0]];
      long.push(row);
      if(day>="2016"&&Number.isInteger(code))short.push(row);
    }
    const eventRate=rows=>rows.reduce((s,r)=>s+r[1],0)/rows.length;
    for(const [rows,names] of [[long,{long_vix:[12],long_raw:[11],long_frequency:[]}],
      [short,{base7:[0,1,2,3,4,5,6],core4:[0,1,2,3],raw_vix:[11],log_vix:[12],frequency:[]}]]){
      const rate=eventRate(rows);
      for(const [name,cols] of Object.entries(names)){
        const meta={n:rows.length,first:rows[0]?.[2],last:rows.at(-1)?.[2],last_maturity:rows.at(-1)?.[3],rate};
        try{
          if(!rows.length||!(rate>0&&rate<1))throw Error();
          const [p90,...coef]=cols.length?fit(rows,cols,rate):[null,rate];
          result.models[h+name]={...meta,p90,coef};
        }catch{result.models[h+name]={...meta,error:'FIT_FAILED'};}
      }
    }
    if(h===21)for(const [name,rows] of [['rv_trailing',vol],['rv_ols',vol],['rv_log_vix',plus]]){
      const f=ols(rows,rows===plus);
      result.models[h+name]={...f,first:rows[0][3],last:rows.at(-1)[3],last_maturity:rows.at(-1)[4],
        coef:name==='rv_trailing'?[0,1]:f.coef};
    }
  }
  return result;
}
function score(state,params,failure){
  const {bits,vix,rv21,spot,term}=state;
  return models.map(([h,name])=>{
    const f=params?.models[h+name], label={name,h,version:'k3-1/'+name+'/1'};
    const skip=reason=>({...label,status:"ABSTAIN",reason,value:null});
    if(failure)return skip(failure);
    if(!f||f.error||!f.coef.every(finite))return skip('FIT_UNAVAILABLE');
    const raw=name.endsWith('raw')||name==='raw_vix',log=name.endsWith('vix');
    const vol=name.startsWith('rv_');
    if(vol&&!finite(rv21))return skip('SPY_WINDOW_GAP');
    if((raw||log||name==='base7'||name==='core4')&&!present(vix))return skip('VIX_'+spot);
    let x=[];
    if(vol)x=[rv21];
    if(raw||log)x.push(raw?vix:Math.log(vix));
    if(name==='base7'||name==='core4'){
      if(term!=='OK')return skip('VIX3M_'+term);
      x=bits.slice(0,name==='base7'?7:4);
      const k=x.findIndex(v=>![0,1].includes(v));
      if(k>=0)return skip('UNAVAILABLE_'+domains[k]);
    }
    let z=x.reduce((s,a,i)=>s+a*f.coef[i+1],f.coef[0]);
    if(!vol&&x.length)z=sigmoid(z);
    if(!finite(z)||f.coef.length!==x.length+1)return skip('INVALID_ESTIMATE');
    return {...label,status:'ISSUED',value:z,unit:vol?'annualized_volatility_pct':'probability',
      training_p90:f.p90??null,high_vol_p90:f.train_high_p90??null,training_n:f.n};
  });
}
