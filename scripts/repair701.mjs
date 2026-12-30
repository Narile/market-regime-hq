// Offline review utility. Supply a private directory of the raw provider responses.
// Output only derived, dated display evidence and a short public FRED fallback.
import {readFileSync as read,statSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {macroFred} from "../worker/macro.js";
const [dir,day,revision]=process.argv.slice(2);
assert.ok(Number.isSafeInteger(+revision)&&+revision>0);
const calendar=JSON.parse(read("seed/sessions.json")).map(r=>r[0]);
const sessions=calendar.slice(0,calendar.indexOf(day)+1);
assert.ok(sessions.length>=275);
const hashes={};
let latest=0;
function source(name){
  const f=dir+"/"+name, bytes=read(f);
  latest=Math.max(latest,statSync(f).mtimeMs);
  hashes[name]=createHash("sha256").update(bytes).digest("hex");
  return bytes.toString();
}
function chart(symbol){
  const o=JSON.parse(source(symbol+".json")).chart.result[0];
  assert.equal(o.meta.symbol,symbol);
  const a=o.indicators.adjclose[0].adjclose;
  const map=new Map(o.timestamp.map((v,i)=>[new Date(v*1000).toISOString().slice(0,10),a[i]]));
  assert.equal(map.size,a.length);
  return map;
}
const readMap=(m,d)=>{const n=m.get(d);assert.ok(Number.isFinite(n)&&n>0,d);return n;};
const pick=(m,n)=>sessions.slice(-n).map(d=>readMap(m,d));
const spy=pick(chart("SPY"),64),iwm=pick(chart("IWM"),64),gold=pick(chart("GLD"),126);
const tiingo=s=>new Map(JSON.parse(source("tiingo-"+s+".json")).map(v=>[v.date.slice(0,10),v.adjClose]));
const bonds=pick(tiingo("IEF"),65),stocks=pick(tiingo("SPY"),65);
const tiingoIWM=readMap(tiingo("IWM"),day);
assert.ok(Math.abs(iwm.at(-1)/tiingoIWM-1)<=.0025);
assert.ok(Math.abs(spy.at(-1)/stocks.at(-1)-1)<.001);
const order=Array.from({length:64},(_,i)=>({d:sessions.at(i-64),x:stocks[i+1]/stocks[i]-1,y:100*(bonds[i+1]/bonds[i]-1)})).sort((a,b)=>a.x-b.x);
const worst=order.find(x=>x.d>sessions.at(-64));
const tape=JSON.parse(read('seed/context610.json')).daily;
const before=calendar[calendar.indexOf(tape[0][0])-1],earlier=calendar[calendar.indexOf(before)-1];
const sectorPairs=Object.fromEntries("XLB XLE XLF XLI XLK XLP XLU XLV XLY".split(" ").map(k=>{
  const m=chart(k);
  return [k,[readMap(m,earlier),readMap(m,before)]];
}));
const fred=(name,n)=>[...macroFred(source(name+".csv"),name)].filter(([d])=>d<=day).slice(-n);
const term=fred("THREEFYTP10",180);
const equity=fred("NCBEILQ027S",6);
assert.equal(term.length,180);assert.equal(equity.length,6);
const repair={day,revision:+revision,received:new Date(latest).toISOString(),hashes,allocation_authority_pct:0,
  spy:spy.at(-1),iwm_spy:100*(iwm.at(-1)/iwm[0]/(spy.at(-1)/spy[0])-1),
  iwm_close:iwm.at(-1),iwm_crosscheck:tiingoIWM,
  gold:100*(gold.at(-1)*126/gold.reduce((a,b)=>a+b)-1),
  ief_mean:order.slice(0,7).reduce((a,b)=>a+b.y,0)/7,
  ief_single_worst_day:worst.y,ief_worst_date:worst.d,
  prior:{day:before,previous:earlier,sectorPairs},term,equity};
console.log(JSON.stringify(repair));
