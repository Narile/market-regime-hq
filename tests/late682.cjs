const {chromium}=require("playwright"),assert=require("node:assert/strict");
(async()=>{
 const {get,db}=await require('./ui-fixture.cjs')();
 const host="https://dashboard.test",b=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 try{
 for(const w of [390,1280]){
 const p=await b.newPage({offline:true,viewport:{width:w,height:844}});
 p.setDefaultTimeout(7000);
 let ready,release,complete;
 const started=new Promise(r=>ready=r),wait=new Promise(r=>release=r),finished=new Promise(r=>complete=r);
 let held=false,slow=false;
 const errors=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.clock.setFixedTime(new Date(Date.now()));
 await p.route("**/*",async r=>{
  const u=new URL(r.request().url()),z=u.pathname;
  if(u.origin!==host||r.request().method()!=="GET")return r.abort();
  const rsp=z==="/api/eod-cross-check"?Response.json(require("./verified-close.cjs")()):await get(z+u.search,"quant");
  const late=slow&&!held&&z.startsWith("/api/chart/");
  if(late){held=true;ready(z);await wait}
  await r.fulfill({status:rsp.status,headers:Object.fromEntries(rsp.headers),body:Buffer.from(await rsp.arrayBuffer())});
  if(late)complete()
 });
 await p.goto(host+"/?mode=quant",{waitUntil:"networkidle"});
 await p.click("#boardToggle");
 slow=true;await p.click('.sb-row[data-metric="trend"]');
 const chart=await Promise.race([started,new Promise((_,r)=>setTimeout(()=>r(Error("no chart request")),3000))]);
 await p.keyboard.press("Escape");
 await p.click("#policyToggle");await p.click("#btnEP");
 await p.click('.sb-row[data-metric="credit"]');
 const evidence=p.locator("#sheet[open] .sb-observation"),prior=await evidence.innerText();
 assert.match(prior,/Credit health.*bps/s);
 assert.match(prior,/0% live weight/);
 release();await finished;await p.waitForLoadState("networkidle");
 assert.equal(await evidence.innerText(),prior);assert.doesNotMatch(await p.innerText("#sheet"),/Equity trend ·/);
 assert.deepEqual(errors,[]);
 console.log(w,chart,"held until comparison credit drawer opened. Same evidence and zero live authority.");
 await p.close()
 }
 }finally{await b.close();db.close()}
})()
