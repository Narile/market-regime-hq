// Independent display job. Schedule weekdays 16:45, 17:00 and 17:30 America/New_York.
// Never call a settlement route from here. NYSE holidays are excluded on both sides.
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
const key=process.env.HQ_DISPLAY_PROBE_SECRET;
if(!key)throw Error('Missing display job secret');
const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts().map(p=>[p.type,p.value]));
const day=[parts.year,parts.month,parts.day].join('-'),time=parts.hour+':'+parts.minute;
const slot=['16:45','17:00','17:30'].findLast(x=>x<=time);
if(slot&&time<'17:45'&&JSON.parse(readFileSync(new URL('../seed/sessions.json',import.meta.url))).some(r=>r[0]===day)){
  const signature=createHmac('sha256',key).update('display|'+day+'|'+slot).digest('hex');
  const origin='https://market-regime-hq-beta.fearlessverbena256.chatgpt.site';
  const response=await fetch(origin+'/api/scheduled/display-probe',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(45000),headers:{Origin:origin,'X-HQ-Run':signature}});
  if(!response.ok)throw Error('Display probe failed '+response.status);
  const result=await response.json();
  if(result.day!==day||result.slot!==slot)throw Error('Wrong staging receipt');
  console.log(JSON.stringify({day,slot,status:result.status}));
}
