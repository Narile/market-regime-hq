// Provider-specific hooks for the operational build. The archived dual-feed
// implementation remains the exact registration input for SD-2. Every edit
// must match once. Both the adapter and resulting launcher are release-pinned.
import assert from "node:assert/strict";
export function closingPolicy(source){
  function bind(from,to){
    assert.equal(source.split(from).length,2,"Closing hook moved: "+from);
    source=source.replace(from,()=>to);
  }
  function before(body,line){bind(body,body+"\n  "+line)}
  before("function verifyTie(snap, evidence, now) {",
    "if(primary717.tagged(snap))return primary717.verify(snap,evidence,now);");
  before("function reviewDecision(snap, q, now) {",
    "if(primary717.tagged(snap))return primary717.review(snap,q,now);");
  before("async function recordTie(db, snap, q, now) {",
    "if(primary717.tagged(snap))return primary717.record(db,snap,q,now);");
  before("async function verifyObservation(env, snap, now, review = false) {",
    "if(snap.locked&&await primary717.enabled(env.DB,snap.day))check(primary717.snapshotValid(snap),'Tiingo close required');");
  // Do not relax any of the original seal, clock, pairing, revision, receipt,
  // target or activation checks. Only an explicitly marked new proof can use
  // a missing independent price. Never omit a collected disagreement.
  bind('["missing","pending","divergent","yahoo_unresolved"].some(k=>done[k]?.length||q[k]?.length)',
    '["missing","pending","divergent"].some(k=>done[k]?.length||q[k]?.length)||!primary717.receiptMatches(done,q)');
  before("const proof=JSON.parse(mark.near_tie_quotes),review=proof.decision_review;",
    "  if(primary717.active(q)!==primary717.tagged(snap)||primary717.active(q)&&JSON.stringify(proof)!==JSON.stringify(primary717.proof(snap,q,instant(review.recorded_at))))return false;");
  bind("for(const p of [q.yahooPrints,q.tiingoPrints]){",
    "for(const p of (primary717.active(q)&&!review.yahoo?[q.tiingoPrints]:[q.yahooPrints,q.tiingoPrints])){");
  bind("    yahoo_unresolved: check.yahoo_unresolved ?? [],",
    "    yahoo_unresolved: check.yahoo_unresolved ?? [],\n    ...(primary717.active(check)?primary717.evidence(check):{}),");
  bind("sameSession(x, day) && !x.divergent", "(primary717.active(check)?primaryRow717(x,day):sameSession(x, day)) && !x.divergent");
  bind("sameSession(x, local) &&","(primary717.active(q)?primaryRow717(x,local):sameSession(x, local)) &&");
  bind("    twelve.every(k=>proof.coverage.includes(k)) && !proof.yahoo_unresolved?.length",
    "    twelve.every(k=>proof.coverage.includes(k)) && (primary717.active(proof)||!proof.yahoo_unresolved?.length)");
  before("      yahoo_unresolved: meta.yahoo_unresolved ?? [],",
    "    ...(primary717.active(meta)?primary717.evidence(meta):{}),");
  before("function correctionDescription(x) {",
    'if(primary717.active(x)&&x.resolution==="verified")return x.market_date+" · Tiingo close confirmed · "+(x.yahoo_missing.length?"Yahoo cross-check delayed for "+x.yahoo_missing.join(", "):"Yahoo cross-check within 15 bps");');
  return source;
}
