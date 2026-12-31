// External dispatcher. A second reader never supplies a price, date or outcome.
import {transport,recorder,observation} from './runner-health.mjs';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const calendar=JSON.parse(readFileSync(new URL('../seed/sessions.json',import.meta.url)));
const windows={early_close:795,eod_close:975,eod_verification:1065};
const origin='https://market-regime-hq-beta.fearlessverbena256.chatgpt.site';
const minute=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t).split(':').reduce((v,n)=>v*60+Number(n),0);
const dayAt=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(t);
function classify(error,fallback){
  const code=error?.cause?.code??error?.code;
  if(['ENOTFOUND','EAI_AGAIN'].includes(code))return 'dns';
  if(error?.name==='TimeoutError'||['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code))return 'timeout';
  return fallback;
}
export async function dispatch({job,key,watch=false,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),request=fetch,diagnostic=()=>{}}){
  const date=dayAt(clock()),s=calendar.find(r=>r[0]===date);
  if(!Object.hasOwn(windows,job)||!key)throw Error('Invalid scheduled identity');
  const report=(phase,result,status=null,item=null)=>{
    // Only allowlisted metadata. Logging must never prevent reconciliation.
    try{diagnostic({at:clock(),day:date,job,watch:!!watch,phase,result,scheduled_et:Object.hasOwn(windows,job)?String(Math.floor(windows[job]/60)).padStart(2,'0')+':'+String(windows[job]%60).padStart(2,'0'):null,...(item?observation(item):{}),http:Number.isInteger(status)?status:null});}catch{}
  };
  report('dispatch','started');
  if(!s||(job!=='eod_verification'&&((s[2]-s[1]===12600)!==(job==='early_close'))))return 'skipped';
  const start=windows[job],due=start+(watch?5:0);
  const exchange=async(phase,sig)=>{
    let status=null,failure='transport';
    try{
      const r=sig
        ?await request(origin+'/api/scheduled/'+job,{method:'POST',redirect:'error',signal:AbortSignal.timeout(75000),headers:{Origin:origin,'X-HQ-Run':sig}})
        :await request(origin+'/api/delivery-status',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
      status=r.status;
      if(!r.ok){failure='http';throw Error();}
      failure='invalid_json';
      const data=await r.json();
      if(sig){report(phase,'ok',status);return;}
      failure='invalid_status';
      const item=data.events.find(row=>row.day===date&&row.job===job);
      if(data.day!==date||!item){failure='wrong_day_or_job';throw Error();}
      report(phase,'ok',status,item);
      return item;
    }catch(error){
      report(phase,classify(error,failure),status);
      if(sig)return; // No blind resend, even on timeout. Always read back.
      throw Error(failure==='wrong_day_or_job'?'Wrong market date':'Monitor unavailable');
    }
  };
  const valid=()=>dayAt(clock())===date&&minute(clock())<start+75;
  while(valid()&&minute(clock())<due)
    await sleep(Math.max(1000,(due-minute(clock()))*60000-clock()%60000+250));
  if(!valid())throw Error('Window expired');
  const entry=await exchange('preflight');
  if(entry.receipt_at||entry.claimed||entry.verified||entry.status && !['missing','scheduled'].includes(entry.status))return entry;
  // A real response must explicitly say that the slot is unclaimed.
  if(request===fetch&&(entry.status!=='missing'||entry.claimed!==null||entry.receipt_at!==null||entry.expected!==true))throw Error('Reconcile only');
  if(!valid()||minute(clock())<due)throw Error('Clock changed');
  const sig=createHmac('sha256',key).update(job+'|'+date).digest('hex');
  await exchange('post',sig);
  const outcome=await exchange('readback');
  return {...outcome,recovered_dispatch:watch};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 transport();
 const r=await dispatch({job:process.argv[2],watch:process.argv[3]==='watch',key:process.env.HQ_JOB_SECRET,diagnostic:recorder(import.meta.url)});
 console.log(JSON.stringify(r));
 if(r!=='skipped'&&(!r.verified||r.rejected||r.recovered_dispatch))process.exitCode=1;
}
