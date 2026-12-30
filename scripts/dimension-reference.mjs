// Only historical aggregates go to the public bundle. No study journal or targets.
import {readFileSync} from "node:fs";
import {strict as assert} from "node:assert";
import {participation} from "./split-study/dimensions.mjs";
import {columns} from "./split-study/metrics.mjs";
import {dimensions7,scatter7,add7,rank7,overlapWindow7} from "../worker/independence.mjs";
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2:null};
const fields=columns.slice(0,7);
export function reference86(tape,prices){
  const binary=readFileSync("evidence/split/seed.csv","utf8").trim().split(/\r?\n/);
  const names=binary.shift().split(",");
  assert.deepEqual(names.slice(1,8),fields);
  const rows=binary.map(line=>{
    const a=line.split(","),r={day:a[0],valid:a[names.indexOf("valid")]==="1"};
    for(const [i,k] of fields.entries()){
      if(r.valid)assert(/^[01]$/.test(a[i+1]));
      r[k]=Number(a[i+1]);
    }
    return r;
  });
  // Dates must be the exact same exchange sessions, including empty slots.
  assert.deepEqual(rows.map(r=>r.day),tape.slice(-rows.length).map(r=>r.day));
  const ranks=[], end=rows.at(-1).day;
  for(let i=756;i<=rows.length;i++){
    const sample=rows.slice(i-756,i).filter(r=>r.valid);
    ranks.push(sample.length>=719?participation(sample,fields):null);
  }
  const tail=rows.slice(-756), good=tail.filter(r=>r.valid);
  const dates=new Set(good.map(z=>z.day)),paired=[],all=[];
  const history=[],common=scatter7(),continuous=[];
  // Only the trailing 63 complete closes enter each continuous print.
  for(const [i,r] of tape.entries()){
    const v=dimensions7.map(k=>r.inputs?.[k]);
    if(!v.every(Number.isFinite)||!(prices[i]>0))continue;
    all.push(r.day);
    continuous.push(v);
    if(dates.has(r.day)){paired.push(r.day);add7(common,v);}
    if(continuous.length>63)continuous.shift();
    if(continuous.length===63){
      const s=scatter7();for(const z of continuous)add7(s,z);
      const rank=rank7(s).effective;
      if(Number.isFinite(rank))history.push(rank);
    }
  }
  const valid=ranks.filter(Number.isFinite);
  const commonDates=new Set(paired),intersection=good.filter(r=>commonDates.has(r.day));
  return {through:end,from:tail[0].day,matched:good.length,rank:ranks.at(-1),
    strongest:overlapWindow7(good.map(r=>fields.map(k=>r[k])),fields).largest,
    archivedEight:history.at(-1),
    median:median(valid),atSix:valid.filter(v=>v>=6).length,windows:valid.length,
    paired:paired.length,pairedSeven:paired.length>=719?participation(intersection,fields):null,
    pairedEight:rank7(common).effective,medianEight:median(history),referenceEnd:all.at(-1),
    // Rounded, sorted distribution for retrospective context, not used as a threshold.
    distribution:history.map(x=>Math.round(x*1e5)).sort((a,b)=>a-b)
  };
}
