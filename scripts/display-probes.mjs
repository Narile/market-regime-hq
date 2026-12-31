import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const calendar=JSON.parse(readFileSync(new URL('../seed/sessions.json',import.meta.url)));
const date=n=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(n);
const time=n=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(n);
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
export async function probes(key,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),post=fetch){
 const day=date(clock()),out=[];
 if(!calendar.some(r=>r[0]===day))return out;
 if(!key)throw Error('Missing display job secret');
 for(const slot of ['16:45','17:00','17:30']){
  const left=minutes(slot)-minutes(time(clock()));
  if(left<0)continue;
  if(left>0)await sleep(left*60000-clock()%60000+250);
  if(day!==date(clock())||time(clock())>='17:45')break;
  if(time(clock())!==slot)continue;
  const signature=createHmac('sha256',key).update('display|'+day+'|'+slot).digest('hex');
  const origin='https://market-regime-hq-beta.fearlessverbena256.chatgpt.site';
  try{
    const response=await post(origin+'/api/scheduled/display-probe',{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),headers:{Origin:origin,'X-HQ-Run':signature}});
    const result=await response.json();
    if(!response.ok||result.day!==day||result.slot!==slot)throw Error('Wrong staging receipt');
    out.push({day,slot,status:result.status});
  }catch{out.push({day,slot,status:'failed'});}
 }
 return out;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(await probes(process.env.HQ_DISPLAY_PROBE_SECRET)));
