// A rejected response may raise a data warning but cannot publish any value.
export function coreAge7(data,expected,calendar){
  const at=calendar.get(expected);
  if(!Number.isInteger(at)||!data)return null;
  let worst=0;
  const symbols=[];
  for(const k of ["SPY","HYG","LQD"]){
    const stale=Array.isArray(data.staleSeries)?data.staleSeries.find(x=>x?.ticker===k):null;
    const last=stale?.lastDate??data.diagnostics?.price_dates?.[k]??data.lastLocked;
    const lag=at-calendar.get(last);
    if(lag>0){symbols.push(k);worst=Math.max(worst,lag);}
  }
  const lock=at-calendar.get(data.lastLocked);
  if(lock>worst) return {lag:lock,symbols:["Core close"]};
  return worst?{lag:worst,symbols}:null;
}
export function coreDelay7(data,expected,feed,calendar,rejected){
  const age=coreAge7(data,expected,calendar);
  const prior=feed?.state==="verified"&&feed.day===expected&&!age&&!data?.offline&&!data?.suspended?null:rejected;
  const x=prior&&(!age||prior.lag>=age.lag)?prior:age;
  if(!x)return null;
  const hard=x.lag>=2;
  return {hard,text:(hard?"Stale — Halted · Fail-Closed Halt":"Awaiting the close check")+" · "+x.symbols.join(", ")+" behind by "+x.lag+
    (x.lag===1?" session":" sessions")+". New decisions are on hold until the required close checks pass."};
}
