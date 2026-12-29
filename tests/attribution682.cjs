const assert=require("node:assert/strict");
const fs=require("node:fs");
const input=fs.readFileSync("app/continuity.js","utf8").split("function continuityPanel")[0];
const x=require("./verified-close.cjs")();
const describe=(raw,accepted)=>Function("closingSession","twelve","eastern","result","checked",input+
  ';recordAvailability({status:"fulfilled"},result,{},checked,null); return {availability:availability.join(" "),lastMatch}')( ()=>x.day,x.checks.map(r=>r.symbol),t=>t,
  raw?{status:"fulfilled",value:raw}:{status:"rejected"},accepted);
for(const vendor of ["Yahoo","Tiingo"]){
 const bad=structuredClone(x);
 bad.checks[1][vendor.toLowerCase()+'Date']=null;
 const rejected=describe(bad,null);
 assert.match(rejected.availability,new RegExp(vendor+" prices missing or misdated for HYG"));
 assert.equal(rejected.lastMatch,null);
 console.log(vendor,"rejected date correctly attributed",rejected.availability);
}
for(const [cfg,pattern] of [
 [null,/Vendor status unknown/],
 [{state:"checking"},/in progress/],
 [{state:"warning",divergent:["LQD"]},/unresolved/],
 [{...x,yahoo_provenance_unknown:true},/time unavailable/],
 [{...x,yahoo_reuse:{observed_at:"2026-12-24T19:00:00Z",symbols:["SPY"]}},/19:00:00Z.*22:31:00.*SPY/]
]){
 const y=describe(cfg,cfg);
 assert.match(y.availability,pattern);
 if(!cfg?.yahoo_reuse)assert.equal(y.lastMatch,null);
 console.log(y.availability);
}
