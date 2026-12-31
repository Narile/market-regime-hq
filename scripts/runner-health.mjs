// Read-only runner preflight. No signing material, provider calls or delivery paths.
import {setGlobalProxyFromEnv} from 'node:http';
import {lookup} from 'node:dns/promises';
import {createHash} from 'node:crypto';
import {mkdirSync,appendFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const host='market-regime-hq-beta.fearlessverbena256.chatgpt.site';
const root='/workspace/hq-releases/review/runner-health';
export function transport(){
  // Node fetch ignores the Cloud runtime's outbound proxy by default.
  if(process.env.HTTPS_PROXY||process.env.https_proxy)setGlobalProxyFromEnv();
}
const stamp=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z| ET)$/.test(v)?v:null;
export function observation(x){
  return {claim:stamp(x?.claimed),receipt:stamp(x?.receipt_at),row:x?.core_saved===true,
    coverage:Number.isInteger(x?.count)?x.count:null,verified:x?.verified===true,
    escalate:!!x?.escalate||x?.status==='claimed'&&!stamp(x?.receipt_at)};
}
export function recorder(url){
  let hash;
  try{hash=createHash('sha256').update(readFileSync(new URL(url))).digest('hex')}catch{}
  return event=>{
    // Fixed schema only. Never save URLs, headers, errors, prices, or response bodies.
    const line=JSON.stringify({...event,runner_sha256:hash})+'\n';
    try{process.stderr.write(line)}catch{}
    try{
      mkdirSync(root,{mode:0o700,recursive:true});
      appendFileSync(root+'/'+new Date().toISOString().slice(0,10)+'.jsonl',line,{mode:0o600});
    }catch{ /* stderr is the runner's independent fallback */ }
  };
}
export async function probe(watch=false){
  const log=recorder(import.meta.url);
  const report=(phase,result,http=null)=>log({at:Date.now(),watch,job:'read_only_probe',phase,result,http});
  try{await lookup(host);report('dns','ok')}catch{report('dns','unavailable')}
  try{
    const r=await fetch('https://'+host+'/api/delivery-status',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    const v=await r.json();
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(Date.now());
    if(!r.ok||v.day!==day||v.allocation_authority_pct!==0||!Array.isArray(v.events))throw Error();
    report('preflight','ok',r.status);
  }catch{report('preflight','unavailable');process.exitCode=1}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  transport();await probe(process.argv[2]==='watch');
}
