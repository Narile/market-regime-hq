import {isoDay} from "./metrics.mjs";
import assert from "node:assert/strict";

export function sessions(raw) {
  const days=raw.map(row=>Array.isArray(row)?row[0]:row);
  assert(days.length && days.every((v,i)=>isoDay(v)&&(!i||v>days[i-1])),"invalid exchange calendar");
  return days;
}
export function prices(csv) {
  const [header,...rows]=csv.trim().split(/\r?\n/);
  assert.equal(header.split(",").slice(0,2).join(","),"date,SPY");
  const out=new Map();
  for(const line of rows){
    const [date,p]=line.split(",");
    assert(isoDay(date)&&!out.has(date)&&Number.isFinite(+p)&&+p>0,"invalid raw close");
    out.set(date,+p);
  }
  return out;
}
export function drawdown(path) {
  if(path.length!==64||path.some(v=>!Number.isFinite(v)||v<=0))return null;
  let peak=0,dd=0,first=null,drawdown=0;
  for(let i=0;i<64;i++){
    peak=Math.max(peak,path[i]);
    dd=Math.min(dd,path[i]/peak-1);
    const s=-100*dd*1e6, low=Math.floor(s);
    drawdown=-(s-low===.5 ? low+low%2 : Math.round(s))/1e6;
    if(drawdown<=-10 && first==null)first=i;
  }
  return {drawdown,event:+(drawdown<=-10),first};
}
export function pathDetails(calendar,index,raw) {
  assert(index>=0&&index<calendar.length);
  const history=index>=251 ? calendar.slice(index-251,index+1).map(d=>raw.get(d)) : [];
  const stress=history.length===252 && history.every(p=>Number.isFinite(p)&&p>0)
    ? 10*history.at(-1)<=9*Math.max(...history) : null;
  const path=calendar.slice(index,index+64).map(d=>raw.get(d));
  const label=drawdown(path);
  const hitDate=label?.first ? calendar[index+label.first] : null;
  return {stress,label,hitDate};
}
