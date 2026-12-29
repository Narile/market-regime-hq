// All inputs are local fixtures, all external requests are prohibited.
const {chromium}=require("playwright"),assert=require("node:assert/strict"), fs=require("node:fs");
(async()=>{
 const {get,faults}=await require("./ui-fixture.cjs")(),host="https://dashboard.test";
 const browser=await chromium.launch({executablePath:process.env.HQ_TEST_CHROMIUM});
 fs.mkdirSync(".tmp/six",{recursive:true});
 try{
 for(const [width,height] of [[390,844],[1440,960]])for(const theme of ["original","daylight","ft-paper","obsidian-gold"]){
 const page=await browser.newPage({viewport:{width,height},offline:true,serviceWorkers:"block",hasTouch:width===390,reducedMotion:"reduce"});
 let mode="quant",requests=0;
 await page.clock.setFixedTime(new Date(Date.now()));
 page.setDefaultTimeout(14000);
 page.on("pageerror",e=>faults.push(e.message));
 await page.route("**/*",async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==host||r.request().method()!=="GET"){faults.push(u.pathname);return r.abort()}
  if(u.pathname.startsWith("/data/six-1/"))requests++;
  const res=await get(u.pathname+u.search,mode);
  await r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
 });
 const show=async (route)=>{await page.goto(host+route); await page.locator("#reader h2").waitFor()};
 const check=async (parent,id,ref,photo)=>{
  const row=page.locator(parent+' .six-research[data-gauge="'+id+'"]').first();
  await row.locator('summary').click();
  try{await row.getByText("Confidence stays unchanged.",{exact:false}).waitFor({timeout:5500})}
  catch(e){console.error(await row.innerText(),page.url(),faults);throw e}
  const body=await row.innerText();
  assert.ok(body.includes(ref)&&body.includes("Research, 0% weight"),body);
  assert(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
  if(photo){
   await row.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
   await page.screenshot({path:".tmp/six/"+[width,theme,photo].join("-")+".png"});
  }
 };
 try{
  await show('/?mode=quant&theme='+theme+'#signals/group/vol');
  assert.equal(requests,0);
  await check("#reader","vol","3.25","vol");
  await page.evaluate(()=>location.hash="signals/group/breadth");
  await check("#reader","breadth","94.21","breadth");
  await page.evaluate(()=>location.hash="signals/board/detail");
  await check(".sb-section","vol","3.25");
  await check(".sb-section","breadth","94.21");
  assert.equal(await page.locator(".sb-row").count(),25);
  if(theme==="original"){
   await show('/history?date=2020-02-05&mode=quant#signals/group/breadth');
   await check("#reader","breadth","10.36","archive");
  }
  mode="client";const before=requests;
  await show('/?mode=client&theme='+theme+'#signals/group/vol');
  assert.equal(await page.locator(".six-research").count(),0);
  assert.equal(requests,before);
  assert.deepEqual(faults,[]);
  console.log(width,theme,requests,"PASS");
 }catch(err){
  console.error((await page.locator('#reader').innerText()).slice(0,400),faults);
  await page.screenshot({path:".tmp/six/failure.png"});throw err;
 }finally{await page.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
