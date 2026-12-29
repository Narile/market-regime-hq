// Unattended transport only. The application chooses session, evidence and cutoff.
// Use the linked research task's own ID, never an operating job credential.
import {createHmac} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export const url="https://market-regime-hq-beta.fearlessverbena256.chatgpt.site/api/research/severe";
export async function deliver(id,now,post=fetch) {
  if(!id)throw Error("Missing job identity");
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now);
  const sig=createHmac("sha256",id).update("sd-1|"+date).digest("hex");
  const r=await post(url,{method:'POST',headers:{'X-HQ-Run':sig,Origin:new URL(url).origin},
    signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!r.ok)throw Error("SD delivery failed "+r.status);
  const receipt=await r.json();
  if(receipt.study!=='sd-1'||receipt.allocation_authority_pct!==0||!receipt.registration)
    throw Error("Unconfirmed registration");
  return receipt;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
 console.log(JSON.stringify(await deliver(process.env.HQ_SD_JOB,new Date())));
