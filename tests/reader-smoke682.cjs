const {chromium}=require("playwright"), {spawn}=require('node:child_process'),assert=require("node:assert/strict"),path=require("node:path");
(async()=>{
const svc=spawn(process.execPath,['scripts/reader682.cjs'],{stdio:["ignore","pipe","inherit"]});
let b;
try{
 await new Promise((resolve,reject)=>{svc.stdout.once('data',resolve);svc.on("exit",()=>reject(Error("Fixture unavailable")))});
 b=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 const p=await b.newPage();p.setDefaultTimeout(10000);
 await p.route("**/*",r=>["127.0.0.1",""].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 p.on("pageerror",err=>console.log("page error",err.stack?.slice(0,360)));
 await p.setContent(require("node:fs").readFileSync(".tmp/HQ-Offline-Replay.html","utf8"));
 await p.waitForSelector(".ov-position");assert.match(await p.innerText(".ov-developments"),/3 → 2/);await p.click("#boardToggle");assert.equal(await p.locator(".sb-row").count(),25);console.log("Standalone replay and 25-row board OK");
 await p.goto("http://127.0.0.1:4710/");assert.match(await p.innerText("#cue"),/Trial 1/);
 for(let port=4711;port<=4713;port++){
 const base="http://127.0.0.1:"+port;
 await p.goto(base+"/history?mode=quant&date=2026-03-17");await p.waitForSelector("#workspace");assert.match(await p.innerText("body"),/Mar 17|March 17|2026-03-17/i);console.log(port,"history",await p.title());
 await p.goto(base+"/?mode=client&fault=hold",{waitUntil:"networkidle"});const text=await p.innerText('body');assert.match(text,/held|invalid|quarantined|withheld|suspended|unavailable|projection/i);console.log(port,"fault",text.slice(0,120).replaceAll("\n"," "));
 }
}finally{await b?.close();svc.kill()}
})()
