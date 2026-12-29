// Dry run every assignment. No reader times or responses are generated.
const {chromium}=require("playwright");
const {spawn}=require("node:child_process");
const assert=require("node:assert/strict"),fs=require("node:fs");
(async()=>{
 const svc=spawn(process.execPath,['scripts/reader682.cjs'],{stdio:["ignore","pipe","inherit"]});
 let b;
 try {
  await new Promise((resolve,reject)=>{svc.stdout.once("data",resolve);svc.on("exit",()=>reject(Error("Fixture unavailable")))});
  b=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
  const p=await b.newPage(); p.setDefaultTimeout(9000);
  await p.route("**/*",r=>["127.0.0.1",""].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
  await p.goto("http://127.0.0.1:4710/");
  const plans=await p.evaluate(()=>{
   const assignments=[];
   for(let i=1;i<=48;i++){
    $("number").value=i;$("plan").click();
    for(let j=0;j<9;j++){round=j;prepare();assignments.push(trial)}
   }
   return assignments;
  });
  assert.equal(plans.length,432);
  for(const a of plans){
    const peers=plans.filter(x=>a.mode===x.mode&&a.device===x.device&&a.cohort===x.cohort&&a.build===x.build&&a.day===x.day);
    assert.equal(peers.length,2);
    assert.equal(plans.filter(x=>a.reader===x.reader&&a.day===x.day).length,1);
  }
  console.log("48 assignments × 9 trials, all build × scenario cells balanced. No human results.");
  const keys={};
  for(const trial of plans){
    const {day,mode,build}=trial,port={671:4711,681:4712,682:4713}[build],key=[build,mode,day].join("/");
    if(keys[key])continue;
    await p.goto("http://127.0.0.1:"+port+(day==="hold"?"/?fault=hold&":"/history?fault=none&date="+day+"&")+"mode="+mode+"&theme=original",{waitUntil:"networkidle"});
    const full=await p.innerText("body");
    assert.match(await p.title(),new RegExp("v6\\."+build[1]+"\\."+build[2]));
    if(day==="hold")assert.match(full,/held|invalid|quarantined|withheld|suspended|unavailable/i);
    else assert((await p.title()).includes(day));
    const value=await p.locator("#overview").count()?await p.innerText("#overview"):full.slice(0,1200);
    assert(value.length>40);
    keys[key]=value;
    if(build==="682"&&mode==="quant")console.log(day,value.split("Market State")[0].replaceAll("\n"," ").slice(0,190));
  }
  fs.writeFileSync(".tmp/reader-screens.json",JSON.stringify(keys,null,2));
  console.log(Object.keys(keys).length,"isolated starting states");
 } finally {await b?.close();svc.kill()}
})()
