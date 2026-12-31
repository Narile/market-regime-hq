import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');

// Bind separately registered reader ports AFTER the frozen model builds and
// their original registration checks. Abort on any unreviewed hook change.
export function bindDualEvidence(k3,sd){
  const registration=read('evidence/dual-proof/protocol.json');
  const p=JSON.parse(registration),reader=read('worker/dual-evidence.js');
  for(const [path,digest] of Object.entries(p.sources))
    if(hash(read(path))!==digest)throw Error('Unregistered evidence reader: '+path);
  const module=reader.replace('__DUAL_PROTOCOL__',JSON.stringify({
    id:p.id,digest:hash(registration),effective_session:p.effective_session}));
  let src=k3+sd;
  function hook(count,from,to){
    if(src.split(from).length!==count+1)throw Error('Unexpected dual reader port: '+from);
    src=src.replaceAll(from,to);
  }
  hook(1,'const db=env.DB;','const db=dualEvidence.context(env).DB;');
  hook(2,'earlyWarning.dispatch(env,clock,id,run)','earlyWarning.dispatch(dualEvidence.context(env),clock,id,run)');
  // The snapshot is never changed. Supply a separately authenticated Yahoo
  // print to the original predicate for tagged final records only.
  hook(3,'function rawMatch(snap,q,day,now){','function rawMatch(snap,q,day,now,reader){');
  hook(3,'y=snap?.diagnostics?.yahoo_prints?.SPY, b=','y=reader?reader.yahoo:snap?.diagnostics?.yahoo_prints?.SPY, b=');
  hook(3,'async function finalProof(db,day,now){','async function finalProof(db,day,now,details={}){');
  hook(3,'  if(!q)return null;\n  try{validateComparison(q,day,now);}',`  if(!q)return null;
  const reader=await dualEvidence.read(db,snap,q,proof,row.claimed_at,day,now,receipts);
  if(reader?.reason){details.reason=reader.reason;return null;}
  try{validateComparison(q,day,now);}`);
  hook(3,'!rawMatch(snap,q,day,now))','!rawMatch(snap,q,day,now,reader))');
  hook(3,'yahoo_spy:snap.diagnostics.yahoo_prints.SPY,','yahoo_spy:reader?reader.yahoo:snap.diagnostics.yahoo_prints.SPY,...reader?.source,');
  hook(2,`const proof=await finalProof(db,day,now);
  if(!proof)return failure('FINAL_VERIFICATION_MISSING_OR_DISPUTED');`,`const details={},proof=await finalProof(db,day,now,details);
  if(!proof)return failure(details.reason||'FINAL_VERIFICATION_MISSING_OR_DISPUTED');`);
  hook(1,`proof=await finalProof(db,day,clock());
      if(!proof)failure='FINAL_VERIFICATION_MISSING_OR_DISPUTED';`,`const details={};
      proof=await finalProof(db,day,clock(),details);
      if(!proof)failure=details.reason||'FINAL_VERIFICATION_MISSING_OR_DISPUTED';`);
  hook(1,'  const source={date:day,vintage:row.revision,',`  const reader=await dualEvidence.read(db,lock,q,done,row.claimed_at,day,now,receipts,true);
  if(reader?.reason)return reject('PRICE_DISPUTED',{reason:reader.reason});
  const source={...reader?.source,date:day,vintage:row.revision,`);
  hook(1,'yahoo:lock.diagnostics?.yahoo_prints?.SPY,','yahoo:reader?reader.yahoo:lock.diagnostics?.yahoo_prints?.SPY,');
  return module+'\n'+src;
}
