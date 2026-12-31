import {transport,recorder} from './runner-health.mjs';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const calendar=JSON.parse(readFileSync(new URL('../seed/sessions.json',import.meta.url)));
const fmt=(opt,at)=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hourCycle:'h23',...opt}).format(at);
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const origin='https://market-regime-hq-beta.fearlessverbena256.chatgpt.site';
// One short invocation per slot. Keep the original three Yahoo-only probes,
// but never use their results as a settlement receipt or a secondary print.
export async function run(key,now=Date.now(),post=fetch,log=()=>{}){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now);
 if(!calendar.some(row=>row[0]===day))return [];
 const clock=fmt({hour:'2-digit',minute:'2-digit'},now);
 const slot=['16:45','17:00','17:15','17:30','18:00','19:30'].find(t=>clock>=t&&minutes(clock)-minutes(t)<14);
 if(!slot)return [];
 if(!key)throw Error('Missing display capability');
 const out=[];
 for(const type of ['prices','display']){
   if(type==='display'?!['16:45','17:00','17:30'].includes(slot):['17:00','17:30'].includes(slot))continue;
   const pass=type==='prices';
   const sig=createHmac('sha256',key).update(type+'|'+day+'|'+slot).digest('hex');
   const headers=pass?{Authorization:'Bearer '+sig}:{'X-HQ-Run':sig};
   const record=(result,http=null)=>{try{log({at:Date.now(),day,job:type,scheduled_et:slot,result,http});}catch{}};
   record('started');
   try{
     const r=await post(origin+(pass?'/api/admin/refresh':'/api/scheduled/display-probe'),
       {method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),headers:{Origin:origin,...headers}});
     record('post',r.status);
     const result=await r.json();
     if(!r.ok||result.day!==day||result.slot!==slot||!['waiting','matched','duplicate','already_current','waiting_yahoo','waiting_dual_feed','waiting_receipts'].includes(result.status))throw Error();
     record(result.status);
     out.push({type,day,slot,status:result.status});
   }catch{record('failed');out.push({type,day,slot,status:'failed'});}
 }
 return out;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){transport();console.log(JSON.stringify(await run(process.env.HQ_DISPLAY_PROBE_SECRET,Date.now(),fetch,recorder(import.meta.url))));}
