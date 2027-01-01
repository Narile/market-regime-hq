import {transport,recorder,observation} from './runner-health.mjs';
// External owner job. No prices or user inputs are accepted. One scheduled
// fallback delivery, independent of an early dispatcher losing its response.
import {createHmac} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const job="correction_verification";
export async function deliver(key,now,post){
  if(!key) throw Error("Missing scheduler signing secret");
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",
    hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).formatToParts(now).map(p=>[p.type,p.value]));
  const date=[parts.year,parts.month,parts.day].join("-"),time=parts.hour+parts.minute;
  if(time<"2015"||time>="2130")throw Error("Outside correction window");
  const signature=createHmac("sha256",key).update(job+"|"+date).digest("hex");
  const response=await post("/api/scheduled/"+job,{method:"POST",redirect:"error",headers:{"X-HQ-Run":signature,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(75000)});
  if(!response.ok)throw Error("Delivery failed, HTTP "+response.status);
  const {receipt,checked_at,duplicate,resolution}=await response.json();
  if(receipt?.market_date!==date||receipt.job_name!==job)throw Error("Incorrect receipt date or job");
  return {receipt,checked_at,duplicate:!!duplicate,resolution};
}
// A scheduler can fire a few minutes early. The app refuses an early job and
// nothing sends it again, so wait here until the window opens.
export async function ready(clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))){
  const [h,m]=new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).format(clock()).split(":").map(Number);
  const early=20*60+15-(h*60+m);
  if(early>0&&early<=15)await sleep(early*60000-clock()%60000+250);
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
 await ready();
 const origin="https://market-regime-hq-beta.fearlessverbena256.chatgpt.site";
 transport();
 const log=recorder(import.meta.url),start=new Date(),day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(start);
 const record=(phase,result,http=null,row=null)=>log({day,job,scheduled_et:'20:15',at:Date.now(),phase,result,http,...(row?observation(row):{})});
 record('dispatch','started');
 async function read(phase){
   try{
     const r=await fetch(origin+'/api/delivery-status',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
     if(!r.ok)throw Error();
     const data=await r.json(), row=data.events.find(e=>e.day===day&&e.job===job);
     if(data.day!==day||!row)throw Error();
     record(phase,'ok',r.status,row);return row;
   }catch{record(phase,'unavailable');throw Error('Reconcile only')}
 }
 const prior=await read('preflight');
 if(prior.status==='missing'&&prior.expected===true&&prior.claimed===null&&prior.receipt_at===null&&!prior.verified){
   try{
     const result=await deliver(process.env.HQ_CORRECTION_SECRET,new Date(),async(url,init)=>{
       const r=await fetch(origin+url,{...init,headers:{...init.headers,Origin:origin}});
       record('post',r.ok?'ok':'http',r.status);return r;
     });
     console.log(JSON.stringify(result));
   }catch{record('delivery','uncertain');process.exitCode=1}
   if(!(await read('readback')).verified)process.exitCode=1;
 }else if(!prior.verified)process.exitCode=1;
}
