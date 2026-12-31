// External dispatcher. A second reader never supplies a price, date or outcome.
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const calendar=JSON.parse(readFileSync(new URL('../seed/sessions.json',import.meta.url)));
const windows={early_close:795,eod_close:975,eod_verification:1065};
const origin='https://market-regime-hq-beta.fearlessverbena256.chatgpt.site';
const minute=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t).split(':').reduce((v,n)=>v*60+Number(n),0);
const dayAt=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(t);
export async function dispatch({job,key,watch=false,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),request=fetch}){
  const date=dayAt(clock()),s=calendar.find(r=>r[0]===date);
  if(!Object.hasOwn(windows,job)||!key)throw Error('Invalid scheduled identity');
  if(!s||(job!=='eod_verification'&&((s[2]-s[1]===12600)!==(job==='early_close'))))return 'skipped';
  const start=windows[job],due=start+(watch?5:0);
  const read=async()=>{
    const r=await request(origin+'/api/delivery-status',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw Error('Monitor unavailable');
    const data=await r.json(),item=data.events.find(row=>row.day===date&&row.job===job);
    if(data.day!==date||!item)throw Error('Wrong market date');
    return item;
  };
  const valid=()=>dayAt(clock())===date&&minute(clock())<start+75;
  while(valid()&&minute(clock())<due)
    await sleep(Math.max(1000,(due-minute(clock()))*60000-clock()%60000+250));
  if(!valid())throw Error('Window expired');
  const entry=await read();
  if(entry.receipt_at||entry.claimed)return entry;
  if(!valid()||minute(clock())<due)throw Error('Clock changed');
  const sig=createHmac('sha256',key).update(job+'|'+date).digest('hex');
  try{
    const r=await request(origin+'/api/scheduled/'+job,{method:'POST',redirect:'error',signal:AbortSignal.timeout(75000),headers:{Origin:origin,'X-HQ-Run':sig}});
    if(!r.ok)throw Error('Delivery incomplete');
    await r.json();
  } catch { /* No blind resend, even on timeout. */ }
  const outcome=await read();
  return {...outcome,recovered_dispatch:watch};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const r=await dispatch({job:process.argv[2],watch:process.argv[3]==='watch',key:process.env.HQ_JOB_SECRET});
 console.log(JSON.stringify(r));
 if(r!=='skipped'&&(!r.verified||r.rejected||r.recovered_dispatch))process.exitCode=1;
}
