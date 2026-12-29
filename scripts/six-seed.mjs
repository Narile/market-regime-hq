import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {sixMath} from '../worker/six/calculation.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=file=>readFileSync(file,'utf8');
export function compileSix(sessions) {
  const path='evidence/six/';
  const prices=read(path+'prices.csv'),training=read(path+'training.json');
  const policy=JSON.parse(read(path+'protocol.json'));
  const tape=prices.trim().split('\n').slice(1).map(line=>{
    const [day,...numbers]=line.split(','),[raw,adj,vix,rsp]=numbers.map(Number);
    if(![raw,adj,vix,rsp].every(v=>Number.isFinite(v)&&v>0))throw Error('Corrupt six-dimensions seed');
    return {day,raw,adj,vix,rsp};
  });
  if(sha(prices)!=='7b5f8a08d154b90ba32b24cf4a90848e0acfdd3b6c32f55bae38fa194fc857c0'||
     sha(training)!=='6f17338152a334998bb7fbbdd7874edd7c920c2425590c9793a159ec5a394967'||
     tape.length!==5952||tape[0].day!==policy.anchor||tape.at(-1).day!==policy.replay_through||
     sessions.filter(r=>r[0]<=policy.replay_through).some(([d],i)=>tape[tape.findIndex(r=>r.day===sessions[0][0])+i]?.day!==d))
    throw Error('New seed or exchange calendar needs independent review');
  const {records}=sixMath().replay(tape);
  // Packed once during build, inflated only in the research handler.
  const compact=records.map((p,i)=>[tape[i].day,p.trend_gap,p.rv_adj,p.spread,p.spy63_adj,p.relative63,
    ...[p.v,p.b].flatMap(f=>[f.n,f.alpha,f.beta,f.gap,f.pct,f.ranks])]);
  const code=['calculation','providers','evidence','forecast','store'].map(name=>
    read('worker/six/'+name+'.js').replace(/^export /gm,'')).join('\n');
  const hashes={code:sha(code+read('scripts/six-seed.mjs')),seed:sha(prices),training:sha(training),policy:sha(JSON.stringify(policy))};
  const pack=data=>gzipSync(data,{level:7}).toString('base64');
  return 'const researchSix=(()=>{\n'+code+'\nreturn sixStore('+JSON.stringify({hashes,policy,tape:pack(JSON.stringify(compact)),training:pack(training)})+');})();\n';
}
