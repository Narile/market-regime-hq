// Build once. Production readers only advance the bounded 63-pair tail.
import {pairTape7,observePair7,pairedResult7,pairedMatrix7} from "../worker/independence.mjs";
function median(rows) {
  const a=rows.sort((x,y)=>x-y);
  return (a[(a.length-1)>>1]+a[a.length>>1])/2;
}
function summarize(rows,k){
  const items=rows.map(x=>x[k]);
  return {
    effective:median(items.map(x=>x.effective)),meanAbs:median(items.map(x=>x.meanAbs)),
    largest:items[0].all.map(({a,b},i)=>{
      const rho=items.map(x=>x.all[i].rho);
      return {a,b,rho:median(rho),medianAbs:median(rho.map(Math.abs))};
    }).sort((a,b)=>b.medianAbs-a.medianAbs).slice(0,3)
  };
}
function group(rows){
  return {windows:rows.length,levels:summarize(rows,"levels"),changes:summarize(rows,"changes")};
}
export function pairedArchive7(rows,{days,spy}){
  const tape=pairTape7(),calm=[],stress=[];
  let high=0;
  for(const [i,day] of days.entries()){
    if(rows[i]?.day!==day||!(Number.isFinite(spy[i])&&spy[i]>0)||i&&days[i-1]>=day)
      throw Error("Invalid session in paired panel");
    high=Math.max(high,spy[i]);
    if(!observePair7(tape,day,days[i-1],rows[i].inputs,true)||tape.tail.length!==63)continue;
    const levels=pairedMatrix7(tape.tail,"level"),changes=pairedMatrix7(tape.tail,"change");
    if(levels&&changes)(spy[i]<=high*.9?stress:calm).push({levels,changes});
  }
  const last=pairedResult7(tape,days.at(-1),days,"archive");
  const archive={from:days[0],through:days.at(-1),windows:calm.length+stress.length,
    normal:group(calm),stress:group(stress),last};
  return {archive,tape};
}

// Offline reproduction. Check the complete grid, including the early period
// before the modern session calendar, using the independent daily price tape.
if(import.meta.main){
  const {readFileSync}=await import("node:fs");
  const {default:assert}=await import("node:assert/strict");
  const load=k=>JSON.parse(readFileSync("seed/"+k+".json","utf8"));
  const prices=load("history_daily_v465"),rows=load("intelligence-65").rows;
  const {days}=prices;
  const grid=load("sessions").map(r=>r[0]).filter(d=>d<=days.at(-1));
  assert.deepEqual(days.slice(days.indexOf(grid[0])),grid);
  const raw=readFileSync("evidence/six/prices.csv","utf8").trim().split(/\r?\n/);
  assert.deepEqual(raw.slice(-days.length).map(line=>line.split(",")[0]),days);
  assert.deepEqual(rows.map(r=>r.day),days);
  const {archive}=pairedArchive7(rows,prices);
  assert.deepEqual([archive.windows,archive.normal.windows,archive.stress.windows],[4630,3020,1610]);
  console.log(JSON.stringify(archive,null,2));
}
