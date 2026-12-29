// Invoke the shipped replay bundle. Only skip painting; collect the same adapter inputs.
const fs=require("node:fs"),{pathToFileURL}=require("node:url"),{JSDOM}=require("jsdom"),assert=require("node:assert/strict");
async function load(dir=process.cwd()){
 const base=pathToFileURL(dir).href;
 const {setup}=await import(base+"/tests/helpers.mjs"),{env,ctx,req}=setup();
 const {default:handler}=await import(base+"/dist/server/index.js");
 const read=p=>handler.fetch(req(p),env,ctx);
 const html=(await(await read("/history")).text()).replace("function show(request) {",`
 window.inspectDay=(day,model,previous,plain=false)=>{
 mode=model;
 view=replay.snapshot(day,mode);
 window.fast=true;
 renderHistoricalPanels(day);
 historical67(day,false);
 const raw=machine.intelligence.get(day);
 const item=raw?intelligenceSnapshot(raw,intelEvidence):null;
 const s=snapshotBrief(view);
 const rows=signalRows(s,view,item,previous,{});
 const facts=ovFacts(s,view,item,previous,plain,{rows});
 return {s,item,raw,rows,facts,format:boardValue,panels:selectedPanels,view,context:contextReadings};
 };
 window.archive=()=>({dates:dates.filter(x=>x>=replay.first && x<="2026-12-24"),machine});
 function show(request) {`).replace('for (const [key, [render, , reading]] of Object.entries(historicalCards))','if(window.fast)return;for (const [key, [render, , reading]] of Object.entries(historicalCards))');
 const data=await(await read("/data/history_daily_v465.json.gz")).arrayBuffer();
 const dom=new JSDOM(html,{runScripts:"dangerously",url:"https://hq.local/history?mode=quant&date=2026-12-24",pretendToBeVisual:true,beforeParse(w){Object.assign(w,{Response,DecompressionStream,fetch:async()=>new Response(data)})}});
 const w=dom.window;
 for(let i=0;i<300&&w.document.getElementById("workspace").hidden;i++)await new Promise(r=>setTimeout(r,25));
 assert.equal(w.archive().dates.length,4897);
 return w;
}
module.exports=load;
if(require.main===module) (async()=>{
 const w=await load(process.argv[2]),{dates,machine}=w.archive();
 const out={};let prev=null;
 for(const day of dates){
 const {item,rows,facts:f,raw,context,view,panels}=w.inspectDay(day,"base_me",prev);
 prev=item;
 const by=id=>rows.find(x=>x.id===id);
 out[day]=[by("macro13").current,f.domains.find(x=>x.id==="rates").readout,[...f.risks,...f.more].filter(x=>["breadth","gate","move","macro10","smallcap"].includes(x.id)).map(x=>x.change+" / "+x.text),f.domains.find(x=>x.id==="breadth").change];
 if(day==="2026-12-24")fs.writeFileSync(".tmp/sample.json",JSON.stringify({raw,context,view,panels,rows,coins:machine.coins.slice(-3),macro:item.macro},null,1));
 }
 fs.writeFileSync(".tmp/before.json",JSON.stringify(out));w.close();
 if(process.argv.includes("--baseline")){console.log("Original bundle recorded",dates.length);return}
 assert.notEqual(out["2026-12-24"][0],null,"Missing eligible completed candle");
})()
