// Each input slot is one NYSE session, including missing sessions. No
// imputation, future price rewrites or substitution of production RV20.
export function sixMath() {
  const valid = x => Number.isFinite(x) && x > 0;
  function raw(tape, t) {
    const now = tape[t], anchor = tape[t-63];
    const at = i => tape[i] || {};
    const avg = t < 199 ? [] : tape.slice(t-199,t+1).map(x => x?.raw);
    const trend_gap = avg.length===200 && avg.every(valid)
      ? now.raw / (avg.reduce((a,b)=>a+b,0)/200)-1 : null;
    let rv_adj=null;
    if (t>=20) {
      const ret=[];
      for(let j=t-19;j<=t;j++) {
        if(!valid(at(j).adj)||!valid(at(j-1).adj)) break;
        ret.push(at(j).adj/at(j-1).adj-1);
      }
      if(ret.length===20) {
        const mean=ret.reduce((a,b)=>a+b,0)/20;
        rv_adj=Math.sqrt(ret.reduce((a,r)=>a+(r-mean)**2,0)/19)*Math.sqrt(252)*100;
      }
    }
    const spread=valid(now?.vix)&&rv_adj!=null ? now.vix-rv_adj : null;
    const spy63_adj=valid(now?.adj)&&valid(anchor?.adj)?100*(now.adj/anchor.adj-1):null;
    const relative63=spy63_adj!=null&&valid(now.rsp)&&valid(anchor.rsp)
      ?100*((now.rsp/now.adj)/(anchor.rsp/anchor.adj)-1):null;
    return {trend_gap,rv_adj,spread,spy63_adj,relative63};
  }
  // History consists of prior, frozen [x,y,gap] observations, with an
  // explicit empty slot for each exchange close without a valid pair.
  function fit(history, x, y) {
    const z={n:null,alpha:null,beta:null,fitted:null,gap:null,pct:null,ranks:0};
    if(!Number.isFinite(x)||!Number.isFinite(y))return z;
    const pairs=history.slice(-251).filter(p=>Number.isFinite(p?.[0])&&Number.isFinite(p?.[1]));
    pairs.push([x,y]);
    z.n=pairs.length;
    if(z.n<126)return z;
    const mx=pairs.reduce((s,p)=>s+p[0],0)/z.n, my=pairs.reduce((s,p)=>s+p[1],0)/z.n;
    let cross=0,ss=0;
    for (const [a,b] of pairs) {cross+=(a-mx)*(b-my); ss+=(a-mx)**2;}
    if(ss/z.n<=1e-14)return z;
    z.beta=cross/ss;
    z.alpha=my-z.beta*mx;
    z.fitted=z.alpha+z.beta*x;
    z.gap=y-z.fitted;
    let less=0,equal=1;
    z.ranks=1;
    for(const p of history){
      const g=p?.[2];
      if(!Number.isFinite(g))continue;
      z.ranks++; if(g<z.gap)less++;else if(g===z.gap)equal++;
    }
    if(z.ranks>=252)z.pct=100*(less+(equal+1)/2)/z.ranks;
    return z;
  }
  function flags(spread, v, b){
    const low=Number.isFinite(v)?+(v<20):null;
    const inverted=Number.isFinite(spread)?+(spread<0):null;
    return {low,inverted,union:low==null||inverted==null?null:low||inverted,
      narrow:Number.isFinite(b)?+(b<20):null};
  }
  function point(history, inputs) {
    const v=fit(history.v,inputs.trend_gap,inputs.spread);
    const b=fit(history.b,inputs.spy63_adj,inputs.relative63);
    return {...inputs,v,b,...flags(inputs.spread,v.pct,b.pct)};
  }
  function append(history,p) {
    history.v.push(p?[p.trend_gap,p.spread,p.v.gap]:null);
    history.b.push(p?[p.spy63_adj,p.relative63,p.b.gap]:null);
  }
  function replay(tape) {
    const h={v:[],b:[]};
    const records=tape.map((row,t)=>{
      const p=point(h,raw(tape,t));
      append(h,p);return p;
    });
    return {records,h};
  }
  function target(path,h){
    if(![21,63].includes(h)||path.length!==h+1||!path.every(valid))return null;
    let peak=0,dd=0;
    for(const price of path){peak=Math.max(peak,price);dd=Math.min(dd,price/peak-1);}
    const scaled=-100*dd*1e6,floor=Math.floor(scaled);
    const drawdown=-(scaled-floor===.5?floor+(floor%2):Math.round(scaled))/1e6;
    return {drawdown,event:+(drawdown<=-(h===21?5:10))};
  }
  return {raw,fit,point,flags,append,replay,target};
}
