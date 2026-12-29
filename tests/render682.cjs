const fs=require("node:fs"),assert=require("node:assert/strict"),path=require("node:path");
const base=process.argv[2]||"after",webkit=process.argv.includes("webkit");
const dir=base==="before"?process.env.E:process.cwd(),out=".tmp/captures/",host="https://dashboard.test";
const cases=["2026-03-17","2026-03-20","2015-07-01","2026-10-23","2023-12-04","2015-06-29","2026-12-24","2026-09-09","2025-04-03","2026-11-30","2026-12-01","2025-09-23","2020-03-23"];
const results=[],issues=[];
(async()=>{
const {get,db}=await require(dir+"/tests/ui-fixture.cjs")();
const browser=await require("playwright")[webkit?"webkit":"chromium"].launch(webkit?{}:{executablePath:process.env.HQ_TEST_CHROMIUM});
try{
for(const width of webkit?[390,320]:[1280,390])for(const mode of ["quant","client"]){
const label=(webkit?"wk-":"")+base+"-"+width+"-"+mode;
const p=await browser.newPage({viewport:{width,height:width<500?844:800},offline:!webkit,hasTouch:width<500,isMobile:width<500,reducedMotion:"reduce",serviceWorkers:"block"});
p.setDefaultTimeout(5500);
let fault="",clip="";
await p.clock.setFixedTime(new Date(Date.now()));
await p.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.clip=t}}));
p.on("pageerror",e=>issues.push([label,fault,e.message]));
await p.route("**/*",async r=>{
const u=new URL(r.request().url()),z=u.pathname;
if(u.origin!==host||r.request().method()!=="GET")return r.abort();
let response=z==="/api/eod-cross-check"?Response.json(require("./verified-close.cjs")()):await get(z+u.search,mode);
if(fault==="saved"&&z.startsWith("/api/")){
const f={"/api/regime-snapshot":"regime-snapshot","/api/eod-cross-check":"recovered","/api/receipts":"receipts","/api/ledger/verify":"verify"}[z];
response=f?Response.json(JSON.parse(fs.readFileSync(".tmp/saved/"+f+".json"))):Response.json({error:"unavailable"},{status:503});
}
if(fault==="cold"&&["/api/regime-snapshot","/api/eod-cross-check"].includes(z))return r.fulfill({status:503,json:{}});
if(fault==="hold"&&z==="/api/regime-snapshot"){const x=await response.json();x.activeEquityPct=150;x.projections.base_me=150;response=Response.json(x)}
if(fault==="local"&&z==="/api/intelligence-snapshot"){const x=await response.json();x.missing_inputs=["THREEFYTP10"];x.evidence_status="INCOMPLETE_EVIDENCE";x.macro.tile10.d_tp126=null;x.macro.tile10.halted=true;x.macro.sources.THREEFYTP10.usable=false;x.macro.sources.THREEFYTP10.value=null;response=Response.json(x)}
await r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
});
const snap=async id=>{
const info=await p.evaluate(()=>({overview:document.querySelector("#overview")?.innerText,gap:document.querySelector("#continuity")?.innerText,authority:document.querySelector("#domainWeight")?.innerText,
 width:document.documentElement.scrollWidth,scroll:scrollY,domains:document.querySelectorAll(".ov-domain").length,top:document.querySelector("#overview")?.getBoundingClientRect().bottom}));
results.push({label,id,...info});
if(info.width>width+1)issues.push([label,id,"overflow",info.width]);
if(!webkit||width===390)await p.screenshot({path:out+label+"-"+id+".jpg",quality:84});
return info;
};
const select=async sel=>width<500?p.tap(sel):p.click(sel);
for(const day of webkit?["2026-03-17","2026-12-24","2026-11-30"]:cases){
await p.goto(host+"/history?mode="+mode+"&date="+day);await p.waitForSelector("#overview .ov-amount");
await p.evaluate(()=>window.scrollTo(0,0));
const info=await snap(day);
if(base==="before")continue;
try{
assert.equal(info.domains,7);assert(!info.authority.includes("Background only"));
const text=info.overview;
const patterns={"2026-03-17":/Mixed.*Sectors 3 → 2.*−0.50% → \+0.33%/s,"2026-03-20":/Sectors 2 → 1.*washout.*Cyclicals/s,"2015-07-01":/Small (stocks|caps).*Sectors 1 → 3/s,
"2023-12-04":/Bond volatility \+12.83 pts → \+19.47 pts.*Term premium.*Rates warning intensified/s,"2015-06-29":/Bond volatility.*Rates warning intensified/s,
"2026-10-23":/Term premium.*27.6 bps/s,"2026-09-09":/\+0.08% → −1.44%/,"2026-11-30":/50%.*0%.*Dec 1/s,"2026-12-01":/0%.*None.*50%/s};
if(patterns[day])assert.match(text,patterns[day]);
if(day==="2025-04-03"){await select(".ov-more summary");assert.match(await p.innerText(".ov-more"),/Volatility rank/)}
if(mode==="quant"&&["2026-03-17","2026-12-24","2026-10-23","2023-12-04"].includes(day)){
 await select("#boardToggle");
 assert.equal(await p.locator(".sb-row").count(),25);
 const picks={"2026-03-17":["sectors","small"],"2026-12-24":["btc"],"2026-10-23":["real","premium"],"2023-12-04":["bondVol","premium"]};
 for (const key of picks[day]){
 const sel='.sb-row[data-metric="'+key+'"]';const row=await p.locator(sel).innerText();
 await select(sel);await p.waitForSelector("#sheet[open] .sb-observation");
 const evidence=await p.innerText("#sheet .sb-observation");
 const val=await p.locator(sel+' [data-col="Reading"]').innerText();
 assert(evidence.includes(val)&&evidence.includes(day),key+" "+evidence);
 if(key==="btc")assert.match(await p.innerText("#dialogContext"),/Dec 24, 2026/);
 if(key==="btc")assert.match(evidence,/−32.99%.*2026-12-23.*2026-12-24T00:00:00Z/s);
 results.push({label,day,key,row,evidence});
 await p.screenshot({path:out+label+"-"+day+"-"+key+".jpg",quality:84});
 await p.keyboard.press("Escape");await p.waitForSelector("#sheet[open]",{state:"hidden"});
 }
 await select("#boardToggle");
}
}catch(e){issues.push([label,day,e.message.slice(0,225)])}
}
if(!webkit){
await p.goto(host+"/?mode="+mode,{waitUntil:"networkidle"});await snap("healthy");
for(fault of ["local","hold","cold","saved"]){
 if(fault==="cold")await p.evaluate(()=>localStorage.clear());
 if(fault==="saved")await p.clock.setFixedTime(new Date("2026-12-29T01:16:41Z"));
 await p.goto(host+"/?mode="+mode+"&case="+fault,{waitUntil:"networkidle"});
 const info=await snap(fault);
 if(base==="after")try{
 if(fault==="cold")assert(!await p.isVisible(".ov-amount"));
 if(fault==="hold")assert.match(info.overview,/Unavailable|Withheld/i);
 if(fault==="local"){assert.match(await p.innerText("body"),/Term premium/i);assert.match(info.overview,/50%/)}
 if(fault==="saved"){assert.match(info.overview,/0%.*None.*50%/s);assert.match(info.gap,/Yahoo correction incomplete/);assert.doesNotMatch(await p.innerText("body"),/Yahoo only/i)}
 }catch(e){issues.push([label,fault,e.message.slice(0,215)])}
}
}
console.log(label,issues.length);
await p.close();
}
}finally{await browser.close();db.close();fs.writeFileSync(out+(webkit?"wk-":"")+base+".json",JSON.stringify({results,issues},null,2))}
if(issues.length){console.log(issues.slice(0,3));process.exitCode=1}
})().catch(e=>{console.error(e);process.exitCode=1})
