// Offline and descriptive. Nothing in this script trains or scores the live engine.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {panel7,observe7,metrics7,scatter7,add7,rank7,dimensions7,conflicts7} from "../worker/independence.mjs";
const json=f=>JSON.parse(readFileSync("seed/"+f+".json","utf8"));
const d=json("history_daily_v465"), history=json("intelligence-65").rows, tape=json("threshold-history"), macro=json("macro-66");
const spec=json("architecture"), rules=spec.canonical_conflict_and_sequence_scenarios;
const n=d.days.length, p=panel7(), noisy=scatter7(9), rows=[], rv=[];
const finite=Number.isFinite;
const test=(x,f)=>finite(x)?f(x):null;
const percentile=(v,a)=>finite(v)&&a.length>=252?a.reduce((t,x)=>t+(x<=v),0)*100/a.length:null;
const high=(x,k)=>{
 const a=x.slice(0,k).filter(v=>finite(v)&&v>0).slice(-756).sort((a,b)=>a-b);
 return a.length===756&&x[k]>0?x[k]>a[604]:null; // 755 * .8 = 604
};
let peak=0;
const sha=s=>createHash("sha256").update(s).digest("hex");
for(let k=0;k<n;k++){
 const {day,inputs:i,state}=history[k],spy=d.spy[k],delta=tape.payload[k];
 if(day!==d.days[k]||day!==tape.through&&k===n-1)throw Error("session mismatch");
 peak=Math.max(peak,spy);
 const rank=percentile(i.rv20,rv);
 if(finite(i.rv20))rv.push(i.rv20);
 observe7(p,day,spy,i,d.days[k-1]);
 const control=parseInt(sha("excluded-noise/"+day).slice(0,8),16)/2**32;
 add7(noisy,[...dimensions7.map(x=>i[x]),control]);
 const a=high(d.move,k),b=high(d.vix,k),joint=a==null||b==null?null:a&&b;
 const prior=history[k-1]?.inputs;
 const m=conflicts7(i,prior,{joint,loans:null},metrics7(p).window.effective,rules[6].n_eff_compression_threshold);
 const raw=macro.rows[k+macro.rows.length-n]?.[0]||[];
 const signs={
  "Stock trend":m.down,"Credit":m.credit,"Volatility curve":m.curve,"Stock volatility":m.twins[2],
  "Realized volatility":m.twins[3],"Joint volatility":joint,"Sector dispersion":delta?.[1]??null,
  "Sector washout":m.thin,"Small caps":m.narrow,"Cyclicals":test(i.xli_xlu,v=>v<0),
  "Bond volatility":test(i.move_gap,v=>v>15),"Yield range":test(i.t65,v=>v>80),"Yield curve":test(i.t10y3m,v=>v<=0),
  "Real yields":test(raw[0],v=>v>.25),"Term premium":test(raw[1],v=>v>.35),
  "Real yield tightening":finite(delta?.[2])&&finite(delta?.[3])?delta[2]>15&&delta[3]<-10:null,
  "Physical inflation":test(raw[2],v=>v>.10),"Commodities":test(raw[3],v=>v>.10),
  "Stocks and bonds":m.hedge,"Stocks and gold":test(i.spy_gld,v=>v>=.15),"Bonds and gold":test(i.ief_gld,v=>v>=.4),
  "Weak stock days":test(i.ief_worst,v=>v<0),"Attention elevated":Number.isInteger(state.level)?state.level>=2:null,
  "First decline":tape.events[day]?.result==="abstained"?null:tape.events[day]?.result==="flagged",
  "20-day control":test(rank,v=>v>=80)
 };
 m.states.slice(0,7).forEach((v,j)=>{signs["scenario"+j]=v;});
 // No look-ahead in any predicate. Outcomes are created in a second pass.
 rows.push({k,control,year:+day.slice(0,4),day,spy,rank,signs,below:spy<=.9*peak,
    bounce:m.bounce,credit:!m.credit&&prior?.core_credit===0&&i.core_credit===1,trend:i.core_trend===1&&prior?.core_trend===0});
}
for(const r of rows){
 const future=rows.slice(r.k+1,r.k+22);
 if(future.length!==21)continue;
 r.loss=future.some(x=>x.spy<=.95*r.spy);
 r.up=future.at(-1).spy>r.spy;
 r.mature=future.at(-1).day;
}
const ratio=(a,b)=>b?a/b:null;
function score(set,fn){
 let tp=0,fp=0,events=0,total=0,last=-Infinity,episodes=0;
 for(const r of set){
   const alarm=fn(r);
   if(typeof alarm!=="boolean"||r.loss==null)continue;
   total++;events+=+r.loss;
   if(alarm){if(r.k-last>=21)episodes++;last=r.k;if(r.loss)tp++;else fp++;}
 }
 return {total,events,tp,fp,episodes,precision:ratio(tp,tp+fp),recall:ratio(tp,events)};
}
const folds=[],out=[];
for(let year=2013;year<=2026;year++){
 const start=year+"-01-01",train=rows.filter(r=>r.mature<start&&finite(r.rank));
 // Inner annual walk-forward comparisons use only labels matured before outer test start.
 const inner=Array.from({length:year-2010},(_,i)=>2010+i).map(y=>{
  const sample=train.filter(r=>r.year===y);
  return [80,90].map(q=>{const s=score(sample,r=>r.rank>=q);return ratio(2*s.tp,s.tp+s.fp+s.events)||0;});
 });
 const chosen=inner.reduce((a,x)=>a+x[1]-x[0],0)>0?90:80;
 const block=rows.filter(r=>r.year===year&&r.mature&&finite(r.rank));
 folds.push({year,trainThrough:train.at(-1)?.mature,inner,chosen,first:block[0].day,last:block.at(-1).day});
 out.push(...block.map(r=>({...r,chosen})));
}
function compare(name,fn){
 const matched=out.filter(r=>typeof fn(r)==="boolean"), actual=score(matched,fn),base=score(matched,r=>r.rank>=80),tuned=score(matched,r=>r.rank>=r.chosen);
 const better=x=>actual.episodes>=15&&[actual,x].every(v=>finite(v.precision)&&finite(v.recall))&&actual.precision>x.precision&&actual.recall>x.recall;
 return {name,actual,base,tuned,both:better(base)&&better(tuned)};
}
const table=Object.keys(rows[0].signs).map(name=>compare(name,r=>r.signs[name]));
const recovery=["bounce","trend","credit"].map(key=>{
 const group=out.filter(r=>r.below&&r[key]);
 return {key,n:group.length,higher:group.filter(r=>r.up).length};
});
const noise={rank:rank7(noisy).effective,original:metrics7(p).full.effective,
 // The null arm is the original control with noise deliberately assigned zero weight.
 equal:out.every(r=>(r.rank>=80)===(r.rank+0*r.control>=80)),credit:0};
if(noise.rank<=noise.original||!noise.equal||folds.some(f=>f.trainThrough>=f.first))throw Error("Negative control or date boundary failed");
const report={first:out[0].day,last:out.at(-1).day,through:d.days.at(-1),matched:out.length,table,recovery,noise,metrics:metrics7(p),folds,
 inputs:Object.fromEntries(["history_daily_v465","intelligence-65","macro-66","threshold-history","architecture"].map(k=>[k,sha(readFileSync("seed/"+k+".json"))]))};
const body=JSON.stringify(report,null,2)+"\n";
if(process.argv.includes("--write"))writeFileSync("evidence/benchmark7.json",body);
else if(readFileSync("evidence/benchmark7.json","utf8")!==body)throw Error("Benchmark differs from frozen evidence");
// Reviewer-only kit. No keys or synthetic features are sent to the app.
if(process.argv[2]==="--packet"){
 const dest=process.argv[3];
 mkdirSync(dest,{recursive:true});
 const arms={},map={};
 for(const name of Object.keys(rows[0].signs))for(const lag of [0,63,126]){
   const key=sha("screen-v1|"+name+"|"+lag).slice(0,10);
   arms[key]=out.map(r=>rows[r.k-lag].signs[name]);
   map[key]={name,lag};
 }
 const data=JSON.stringify({through:d.days.at(-1),dates:out.map(r=>r.day),labels:out.map(r=>r.loss),arms:Object.fromEntries(Object.entries(arms).sort())});
 writeFileSync(dest+"/coded.json",data);
 writeFileSync(dest+"/key-separate.json",JSON.stringify({digest:sha(data),map}));
 writeFileSync(dest+"/review.txt","Independent reviewer unassigned. Reviewer must re-key and add independent placebos before scoring. Keep 2027 onward untouched.\nDecision and dissent pending.\n");
}
console.log(report.first,report.last,report.matched,noise,table.filter(r=>r.both).map(x=>x.name),recovery);
