// Worker-only assets. No contemporary quotes or research enter publicFiles.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { fitQuarter } from '../worker/split/forecast.mjs';
import { acceptedPrice } from '../worker/split/adapter.mjs';
import { spyEpisode } from '../worker/split/episode.mjs';
const raw=p=>readFileSync(p,'utf8'), hash=s=>createHash('sha256').update(s).digest('hex');
const load=p=>JSON.parse(raw(p));
const source=name=>raw('worker/split/'+name+'.mjs').replace(/^export /gm,'');
const isolate=(names,keys)=>'(()=>{\n'+names.map(source).join('\n')+'\nreturn {'+keys+'};})()';
export const rulesSource=()=>isolate(['adapter','rates','episode','dispersion'],'rates,spyEpisode,sectorReading,rateTable,prints81,treasuryClosed,acceptedPrice,rawClose,eligibleClock');
// The existing issuance code and SD-2 authority fingerprint are immutable.
// Bind one detached observer to afterReceipt, just like the ETF provider adapter.
// The expanded assembly must be reversible byte-for-byte and must see the
// original publish promise. There is no wrapper on authorization or settlement.
export function observeReceipts(original) {
  assert.equal(hash(original),load('evidence/eligibility74.json').proof);
  const needle='    if (publish && typeof researchSix';
  const hook='    context81.schedule(env,ctx,clock,receipt,publish);\n';
  assert.equal(original.split(needle).length,2);
  const output=original.replace(needle,hook+needle);
  assert.equal(output.replace(hook,''),original);
  return output;
}
export function splitAssets(sessions){
  const dir='evidence/split/', through=load(dir+'transition.json');
  const dates=sessions.map(s=>s[0]), ix=new Map(dates.map((d,i)=>[d,i]));
  const csv=raw(dir+'seed.csv'), prices=raw('evidence/six/prices.csv');
  const fields='trend credit breadth vol rates liquidity hedge tight disp'.split(' ');
  assert.equal(hash(csv),'a527b448a1c5d67aa6cd92ca723b7d2f6a7504624548f671a1d4a657845118c0');
  assert.equal(hash(prices),'7b5f8a08d154b90ba32b24cf4a90848e0acfdd3b6c32f55bae38fa194fc857c0');
  assert.equal(hash(raw(dir+'transition.json')),'444e98df422ec07425bae3d4cbf2bcba878bfbd637a3e568343938b96b16d487');
  const [header,...lines]=csv.trim().split('\n');
  assert.equal(header,['date',...fields,'valid','y63','due'].join(','));
  const seed=[],packed=[];
  for(const line of lines){
    const [date,...bits]=line.split(',');
    const [valid,y,due]=bits.splice(9);
    if(valid!=='1'||!due||!['0','1'].includes(y))continue;
    assert.equal(dates[ix.get(date)+63],due);
    assert.equal(bits.length,9); assert(bits.every(x=>x==='1'||x==='0'));
    seed.push({date,valid:1,y63:+y,due,known:due,...Object.fromEntries(fields.map((f,i)=>[f,+bits[i]]))});
    packed.push([ix.get(date),parseInt(bits.join('')+y,2)]);
  }
  const first='2027-01-04', fit=fitQuarter(seed,first);
  assert.equal(fit.n,2597);assert.equal(fit.positives,517);
  const provided=load(dir+'initial-2027Q1.json');
  for(const [k,v] of Object.entries(fit.models))
    [v.intercept,...v.beta].forEach((b,i)=>assert(Math.abs(b-[provided.models[k].intercept,...provided.models[k].beta][i])<1e-7));
  const tape=prices.trim().split('\n').slice(1).map(x=>x.split(',').slice(0,2)).filter(r=>ix.has(r[0])).concat(through.prices);
  const rows=tape.map(([day,x],i)=>{
    assert.equal(day,dates[i]);const close=acceptedPrice(+x);assert(close);
    return {day,symbol:'SPY',basis:'raw',accepted:true,close};
  });
  const result=spyEpisode({sessions:dates.slice(0,rows.length),rows,asOf:through.through});
  assert(result.anchorDay && result.spentOn!==through.through);
  // A new qualifying high after this warm-up proves the same state even
  // without older prices. Store only that bounded checkpoint server-side.
  const start=ix.get(result.anchorDay)-251;
  assert(start>=0);
  assert.deepEqual(spyEpisode({sessions:dates.slice(start,rows.length),rows:rows.slice(start),asOf:through.through}),result);
  const checkpoint={start,closes:rows.slice(start).map(r=>r.close),result};
  const provenance={protocol:hash(raw(dir+'protocol.md')),calendar:hash(raw('seed/sessions.json')),seed:hash(csv),
    coefficients:hash(JSON.stringify(fit)),method:hash(source('forecast')),priceSeed:hash(prices),
    contextSeed:hash(raw('seed/context610.json')),checkpoint:hash(JSON.stringify(checkpoint)),fields};
  let revision;
  try {revision=execFileSync('git',['rev-parse','--verify','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}
  catch {revision='offline-source';}
  return {provenance,revision,first,through,checkpoint,packed,fit};
}
export function compileSplit(sessions){
  const asset=splitAssets(sessions);
  const six=['calculation','evidence'].map(x=>raw('worker/six/'+x+'.js').replace(/^export /gm,'')).join('\n');
  const files=['journal','study','capture'].map(x=>raw('worker/split/'+x+'.js')).join('\n');
  return '\nconst contextRules='+rulesSource()+';\nconst context81=(()=>{\n'+six+
    '\nconst model='+isolate(['forecast'],'quarter,fitQuarter,scoreShadow')+
    ';\nconst registration='+JSON.stringify(asset)+';\n'+files+'\nreturn {schedule,read,remember,reconstruct711};})();\n';
}
