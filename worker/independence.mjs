// Research only. Neither the engine nor the attention classifier calls this module.
// Fixed constituents across all regimes. Drop a row, never a column or a missing value.
export const dimensions7 = ["trend_diff","credit_spread","vix_gap","rv20","move_gap","t10y3m","xli_xlu","spy_ief"];
export function scatter7(size=dimensions7.length) {
  return {n:0, skipped:0, mean:Array(size).fill(0), sum:Array.from({length:size},()=>Array(size).fill(0))};
}
export function add7(s,x) {
  if(!x || x.length!==s.mean.length || !x.every(Number.isFinite)){s.skipped++;return;}
  s.n++;
  const delta=x.map((v,i)=>v-s.mean[i]);
  for(let i=0;i<x.length;i++) {
    s.mean[i]+=delta[i]/s.n;
    for(let j=0;j<=i;j++) s.sum[i][j]+=delta[j]*(x[i]-s.mean[i]);
  }
}
export function rank7({n,skipped,sum}) {
  const k=sum.length;
  if(n<=k||sum.some((r,i)=>!(r[i]>0)))return {n,skipped,effective:null,entropy:null};
  const a=sum.map((r,i)=>r.map((_,j)=>sum[Math.max(i,j)][Math.min(i,j)]/Math.sqrt(r[i]*sum[j][j])));
  const norm=a.flat().reduce((v,x)=>v+x*x,0);
  // Symmetric Jacobi rotations. Trace = k for the correlation matrix.
  for(let sweep=0;sweep<40;sweep++){
    let changed=false;
    for(let i=0;i<k;i++)for(let j=0;j<i;j++){
      const b=a[i][j];
      if(Math.abs(b)<1e-12)continue;
      changed=true;
      const theta=Math.atan2(2*b,a[j][j]-a[i][i])/2,c=Math.cos(theta),s=Math.sin(theta);
      const u=a[i][i],v=a[j][j];
      a[i][i]=c*c*u+s*s*v-2*c*s*b;
      a[j][j]=s*s*u+c*c*v+2*c*s*b;
      a[i][j]=a[j][i]=0;
      for(let l=0;l<k;l++)if(l!==i&&l!==j){
        const p=a[i][l],q=a[j][l];
        a[l][i]=a[i][l]=p*c-q*s;
        a[l][j]=a[j][l]=p*s+q*c;
      }
    }
    if(!changed)break;
  }
  const eigen=a.map((r,i)=>Math.max(0,r[i]/k));
  return {n,skipped,effective:k*k/norm,entropy:Math.exp(-eigen.reduce((v,p)=>p?v+p*Math.log(p):v,0))};
}
export function panel7(){
  return {all:scatter7(),calm:scatter7(),stress:scatter7(),high:0,last:null,tail:[],tailDates:[],gaps:0};
}
export function observe7(p,day,spy,inputs,prior){
  if(p.last && day<=p.last)throw Error("Duplicate session");
  if(p.last && prior!==p.last){p.tail=[];p.tailDates=[];p.gaps++;}
  const x=dimensions7.map(k=>inputs?.[k]);
  const ok=Number.isFinite(spy)&&spy>0;
  if(ok)p.high=Math.max(p.high,spy);
  add7(p.all,ok?x:null);
  if(ok)add7(spy<=p.high*.90?p.stress:p.calm,x);
  p.last=day;
  p.current=ok&&x.every(Number.isFinite);
  if(p.current){p.tail.push(x);p.tailDates.push(day);}
  if(p.tail.length>63){p.tail.shift();p.tailDates.shift();}
}
export function metrics7(p){
  const recent=scatter7();
  for(const x of p.tail)add7(recent,x);
  const window=rank7(recent);
  if(window.n!==63||!p.current)window.effective=window.entropy=null;
  return {through:p.last,full:rank7(p.all),calm:rank7(p.calm),drawdown:rank7(p.stress),window,gaps:p.gaps};
}
// Only the original immutable journal qualifies. No revised intelligence_daily,
// replay, reconstructed dates, or late historical inserts count toward the gate.
export function prospective7(calendar,rows,now,gate){
  const start=gate.start_year+"-01-01",end=(gate.start_year+gate.min_horizon_years)+"-01-01";
  const map=new Map();
  for(const r of rows)map.set(r.day,map.has(r.day)?null:r);
  let first=null,last=null,accepted=0,gaps=0,high=0,armed=false,bears=0,completed=false;
  for(let i=0;i<calendar.length-1;i++){
    const [day,,close]=calendar[i], deadline=calendar[i+1][1];
    if(day<start||close>now)continue;
    const r=map.get(day),t=Date.parse(r?.at)/1000;
    if(!(t>=close&&t<=now&&t<deadline&&Number.isFinite(r.spy)&&r.spy>0&&r.day===r.origin&&r.engine==='v4.6.5'&&r.weight===0)){
      if(deadline<=now)gaps++;
      continue;
    }
    first??=day;last=day;accepted++;
    if(r.spy>=high){high=r.spy;armed=true;}
    if(armed&&r.spy<=high*(1+gate.bear_market_drawdown_pct/100)){bears++;armed=false;}
    if(calendar[i+1][0]>=end)completed=true;
  }
  const eligible=completed&&!gaps&&bears>=gate.min_independent_bear_markets;
  return {first,last,accepted,gaps,bears,eligible,status:eligible?"Independent review required":"Pending 2027+ Ledger"};
}
// Three-valued scenario predicates, including partial evidence. Missingness
// always leads. A confirmed subcondition may still be reported separately.
export function conflicts7(i,prior,context,rank,limit,missing=[]) {
  const good=Number.isFinite, holes=new Set(missing);
  const test=(v,name,f)=>{if(good(v))return f(v);holes.add(name);return null;};
  const and=(...a)=>a.includes(false)?false:a.includes(null)?null:true;
  const or=(...a)=>a.includes(true)?true:a.includes(null)?null:false;
  const neg=b=>b===null?null:!b;
  const down=test(i.trend_diff,"Stock trend",n=>n<0);
  const credit=test(i.credit_spread,"Credit",n=>n<=0);
  const vol=test(i.vix_gap,"Stock volatility",n=>n>5);
  const rv=test(i.rv20,"Realized volatility",n=>n>=22);
  const narrow=test(i.iwm_spy,"IWM/SPY",n=>n<0);
  const thin=test(i.c06_cnt,"Sector breadth",n=>n<=1);
  const bounce=test(prior?.c06_cnt,"Prior sector breadth",n=>good(i.c06_cnt)?i.c06_cnt>n:null);
  const hedge=test(i.spy_ief,"Stock and bond correlation",n=>n>=.15);
  const curve=test(i.vix_ratio,"Volatility curve",n=>n>=1);
  const loans=test(context?.loans,"Bank lending",n=>n<=-1.5);
  const joint=typeof context?.joint==="boolean"?context.joint:null;
  if(joint===null)holes.add("Joint volatility");
  const compressed=test(rank,"63 matched closes",n=>n<=limit);
  const twins=[down,credit,vol,rv],stress=twins.filter(Boolean).length;
  const votes=stress>=2?true:stress+twins.filter(v=>v===null).length<2?false:null;
  const states=[votes,and(or(thin,narrow),neg(credit),neg(down)),and(or(credit,loans),neg(down)),
    and(joint,hedge),and(thin,down,curve),and(bounce,credit),compressed,holes.size>0];
  const families=[or(...twins),or(thin,narrow),loans,joint,hedge];
  const primary=[7,2,3,4,5,1,6,0].find(j=>states[j])??null;
  return {states,primary,missing:[...holes],stress,twins,families,down,credit,bounce,thin,narrow,hedge,joint,loans,curve};
}
