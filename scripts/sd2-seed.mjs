import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const read=p=>readFileSync(p,'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
export function severeAsset(){
  const data=read('evidence/severe/seed.json'),seed=JSON.parse(data);
  if(hash(data)!=='88e58ab6de603f37891230f9eb696455b3ed9ae64d91206e9c9ff0f3ac1d13b8')throw Error('Research seed mismatch');
  for(const [path,digest] of Object.entries(seed.hashes))if(hash(read(path))!==digest)throw Error(path+' changed');
  const {columns,models,cells,rows,fits}=seed;
  const linear=read('worker/six/forecast.js');
  const algebra='const sigmoid=x=>1/(1+Math.exp(-x));\n'+linear.slice(linear.indexOf('  function solve('),linear.indexOf('  // Censor'));
  const journal=read('worker/k3/journal.js'),k3=read('worker/k3/model.js');
  // Inline pure code in an isolated scope. No calls into either registered recorder.
  const code=[algebra,read('worker/six/evidence.js').replace(/^export /gm,''),
    k3.slice(k3.indexOf('function cutFor'),k3.indexOf('function fitQuarter')),
    journal.slice(journal.indexOf('async function k3Hash'),journal.indexOf('function k3Service')),
    read('worker/k3/inputs.js'),...['model','proof','journal'].map(x=>read('worker/sd2/'+x+'.js'))].join('\n');
  const protocol=JSON.parse(read('evidence/sd2/protocol.json'));
  const advance=Function(read('worker/sd2/model.js')+';return advance;')();
  const levels=[],adjusted=[],tape=[];
  let raw=null,full=null,tr=null;
  for(const line of read('evidence/six/prices.csv').trim().split(/\r?\n/).slice(1)){
    const [day,s,a]=line.split(','),spy=Number(s);
    full=advance(day,spy,full??{high:0},[],true);
    raw=advance(day,spy,raw,levels.slice(-251));
    tr=advance(day,+a,tr,adjusted.slice(-251));
    levels.push(spy);adjusted.push(+a);
    tape.push({day,spy,adjusted:+a});
  }
  const firstTape=tape.slice(-251);
  firstTape.at(-1).anchors={raw,full,adjusted:tr};
  const session=JSON.parse(read('seed/sessions.json')).map(x=>x[0]);
  if(firstTape.some((d,i)=>session[session.indexOf(protocol.first)-252+i]!==d.day)||
      Math.abs(raw.depth-rows.at(-1)[1][11])>1e-10)throw Error('Calendar/anchor mismatch');
  const revisions={code:hash(code+read('scripts/sd2-seed.mjs')+read('worker/intelligence.js')),
    policy:hash(JSON.stringify(protocol)),challenger:hash(read('evidence/sd2/sd-half-1.json')),
    persistence:hash(read('drizzle/0028_sd2.sql')),authority:hash(read('worker/launch.js')+read('worker/ledger.js')),methods:hash(['analysis','notices','recovery'].map(n=>read('evidence/severe/'+n+'.md')).join('\n')),
    seed:hash(data),inputs:seed.hashes};
  if(revisions.challenger!=='f26211a370d4c0fc4eea0eac2cfc177f6ccb809d1bc0c2ab600f5638fdcc7878')throw Error('Challenger registration changed');
  return {code,asset:{protocol,revisions,firstTape,columns,models,cells,fits,
    rows:gzipSync(JSON.stringify(rows)).toString('base64')}};
}
export function compileSD2(){
  const {code,asset}=severeAsset();
  return '\nconst sd2Study=(()=>{\n'+code+'\nreturn sd2Service('+JSON.stringify(asset)+');})();\n';
}
