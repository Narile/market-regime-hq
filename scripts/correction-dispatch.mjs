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
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
 const origin="https://market-regime-hq-beta.fearlessverbena256.chatgpt.site";
 const result=await deliver(process.env.HQ_CORRECTION_SECRET,new Date(),(url,init)=>fetch(origin+url,{...init,headers:{...init.headers,Origin:origin}}));
 console.log(JSON.stringify(result));
 if(!["verified","skipped"].includes(result.receipt.status))process.exitCode=1;
}
