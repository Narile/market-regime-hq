import {severeAsset as sd1} from './severe-seed.mjs';
import {severeAsset as sd2Asset} from './sd2-seed.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {cohortEW,compileFitsEW} from '../worker/ew/models.mjs';
const read=p=>readFileSync(p,'utf8');
export function compileEW(history,rows,stress){
  const prices=read('evidence/six/prices.csv').trim().split(/\r?\n/).slice(1).map(s=>{
    const [day,spy,,vix]=s.split(',');return [day,+spy,+vix];
  });
  const tape=prices.slice(-rows.length);
  if(tape.some(([day,p,v],i)=>day!==history.days[i]||day!==rows[i].day||day!==stress.dates[i]||
    Math.abs(p-history.spy[i])>1e-10||v.toFixed(2)!==history.vix[i].toFixed(2))||
    tape.find(r=>r[0]==='2026-02-06')?.[2].toFixed(2)!=='20.37')throw Error('EW-1 historical benchmark mismatch');
  const training=cohortEW(prices,rows,stress.base);
  const core=JSON.stringify(training);
  // Fixed, pre-launch empirical reference, with no forecast weights.
  const percentiles=[tape.map(x=>x[2]),rows.map(r=>r.inputs.rv20),rows.map(r=>r.inputs.vix_ratio)].map(xs=>{
    const sorted=xs.filter(Number.isFinite).sort((a,b)=>a-b);
    return Array.from({length:101},(_,i)=>sorted[Math.floor((sorted.length-1)*i/100)]);
  });
  // Store little-endian coefficients without rounding or repeating keys.
  function pack(records){
    const a=records.flatMap(r=>r?[1,...r.benchmark,...r.candidate,...r.boot.flat()]:[0]);
    const bytes=Buffer.alloc(a.length*8);
    a.forEach((v,i)=>bytes.writeDoubleLE(v,i*8));
    return bytes;
  }
  const fits=Object.fromEntries([50,100].map(p=>[p,gzipSync(pack(compileFitsEW(training,p)),{level:9}).toString('base64')]));
  const studyFiles=['statistics.mjs','comparison.js'];
  const trial_code=createHash('sha256').update(studyFiles.map(p=>read('worker/ew/'+p)).join('\n')).digest('hex');
  const seed={training,fits,percentiles,trial_code,through:tape.at(-1)[0],digest:createHash('sha256').update(core).digest('hex')};
  return '\nconst earlyWarning=(()=>{\nconst seed='+JSON.stringify(seed)+';\n'+
    ['models.mjs','lineage.js','journal.js','receipts.js',...studyFiles,'capture.js'].map(p=>read('worker/ew/'+p).replace(/^export /gm,'')).join('\n')+'\n})();\n';
}

// Capture the registered closures, never edit their revision inputs. Auth,
// the two separate kill switches, and clock checks remain on the signed path.
export function bindEW(one,two){
  const frozen=read('evidence/severe/registered-intelligence.js');
  const pinned=['569f2df6ab88a8e741223c71eace2fc8f3a7edfab5eb4e8b8312419eca1dab7b',
                'd1078f962cc56d7e51d26f671667a3cdab4d9aacc2ab04660ee1f1d79e2cb8a6'];
  const tape=one.match(/"rows":"([A-Za-z0-9+/=]+)"/)?.[1];
  if(!tape||!two.includes(JSON.stringify(tape)))throw Error('SD tape mismatch');
  function bind(src,sd2){
    const {code,asset}=(sd2?sd2Asset:sd1)();
    const expected=createHash('sha256').update(code+read(sd2?'scripts/sd2-seed.mjs':'scripts/severe-seed.mjs')+frozen).digest('hex');
    if(expected!==pinned[+sd2]||!src.includes(code)||!src.includes(asset.revisions.code))throw Error('Unregistered study revision');
    // Execute the actual pinned intelligence reader in both closures. Validate
    // every revision against the original protocol again at issuance.
    src=src.replace(asset.revisions.code,expected).replace(code,()=> 'const intelligenceSnapshot=registeredIntelligence;\n'+code);
    const call='try{return send(await run(env.DB,clock));}';
    if(src.split(call).length!==2||src.split('  return {handle};').length!==2)throw Error('SD adapter changed');
    return src.replace(JSON.stringify(tape),'ewRegisteredTape')
      .replace(call,'try{return send(await earlyWarning.dispatch(env,clock,id,run));}')
      .replace('  return {handle};','  ewPorts[id]={asset,register,read,add,params,proofAt,official,observe,adjustedPair,point,vector,track,score,mature,refit,training,cutFor,'+
        (sd2?'priceAt,blend,prices,':'')+'};\n  return {handle};');
  }
  const reader=frozen.replace(/^import .*macro\.js.*$/gm,'').replace(/^export /gm,'');
  return 'const registeredIntelligence=(()=>{'+reader+';return intelligenceSnapshot;})();\nconst ewPorts={},ewRegisteredTape='+JSON.stringify(tape)+';\n'+bind(one,false)+bind(two,true);
}
