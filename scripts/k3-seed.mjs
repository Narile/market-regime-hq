import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const sha=s=>createHash('sha256').update(s).digest('hex');
const read=p=>readFileSync(p,'utf8');
export function k3Asset(){
  const prices=read('evidence/six/prices.csv'), base=read('evidence/six/base.csv');
  if (sha(prices)!=='7b5f8a08d154b90ba32b24cf4a90848e0acfdd3b6c32f55bae38fa194fc857c0'||
    sha(base)!=='89c3dc668c4282d5ca301c60fb31e601312c6746a05ce80236678ce284053b18') throw Error('Unregistered historical vintage');
  const columns=s=>s.trim().split(/\r?\n/).slice(1).map(r=>r.split(','));
  const warnings=new Map(columns(base).map(([day,...r])=>[day,r.slice(0,7)]));
  const exclusions=JSON.parse(read('evidence/k3/inputs.json'));
  const tape=columns(prices).map(([day,spy,,vix])=>{
    const bits=warnings.get(day);
    if(day==='2026-02-06'){
      if(Number(vix).toFixed(2)!=='20.37'||Number(bits[3])!==1) throw Error('First print changed');
      vix='17.76'; bits[3]='0'; // derived copy only, auditor's corrected vintage
    }
    const code=day>='2016'&&bits?.every(x=>x!==''&&[0,1].includes(+x))?
      bits.reduce((s,x,i)=>s+(Number(x)<<i),0):null;
    return [day,+spy,exclusions.exclude_spot.includes(day)?null:+vix,
      exclusions.exclude_short.includes(day)?null:code];
  });
  if(tape.length!==5952||tape.filter(t=>t[3]!=null).length!==2652) throw Error('K3 sample drift');
  const protocol=JSON.parse(read('evidence/k3/protocol.json'));
  const src=read('worker/six/forecast.js');
  if(sha(src)!=='525f8a50dca7cbf48d910f4f8e9cbf323321f2c1986cb7ac6d29a6406eb5ec54')throw Error('Estimator changed');
  const algebra='const sigmoid=x=>1/(1+Math.exp(-x));\n'+src.slice(src.indexOf('  function solve('),src.indexOf('  // Censor'));
  const code=algebra+['model','inputs','journal'].map(k=>read('worker/k3/'+k+'.js')).join('\n');
  const revisions={code:sha(code+read('scripts/k3-seed.mjs')+read('worker/six/evidence.js')+read('worker/intelligence.js')),
    policy:sha(JSON.stringify(protocol)),prices:sha(prices),warnings:sha(base),adjusted:sha(JSON.stringify(tape))};
  const train=Function(algebra+read('worker/k3/model.js')+'\nreturn fitQuarter')();
  const initial=train(tape,'2026-10-01');
  return {code,asset:{initial,protocol,revisions,tape:gzipSync(JSON.stringify(tape)).toString('base64')}};
}
export function compileK3(){
  const {code,asset}=k3Asset();
  return '\nconst k3=(()=>{\n'+read('worker/six/evidence.js').replace(/^export /gm,'')+'\n'+code+'\nreturn k3Service('+JSON.stringify(asset)+');})();\n';
}
