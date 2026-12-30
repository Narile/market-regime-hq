// Run with Miniflare 4 on NODE_PATH. Disposable worker database only.
const assert=require('node:assert/strict'),fs=require('node:fs'),{Miniflare}=require('miniflare');
(async()=>{
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-01-01',d1Databases:['DB']});
  try{
    const db=await mf.getD1Database('DB');
    const sql=fs.readFileSync('drizzle/0029_context.sql','utf8').split('--> statement-breakpoint');
    for(const stmt of sql)await db.prepare(stmt.trim()).run();
    const put=(id,event='GAP',parent=null,date='2027-01-04',revision='first',cutoff=null,op='INSERT',weight=0)=>{
      const study='hq-split-1',body={day:date,study,event,allocation_authority_pct:weight,confidence_change:0,alert_authority_pct:0,changes_the_share:false};
      return db.prepare(op+' INTO hq_context_log(study,day,event,revision,parent,cutoff,record_id,body) VALUES(?,?,?,?,?,?,?,?)').bind(study,date,event,revision,parent,cutoff,id,JSON.stringify(body)).run();
    };
    const end='2099-01-05T02:29:59.999Z';
    await put('1');await put('2','RECONSTRUCTION','1',undefined,'repair');
    await put('3','CLOSE',null,undefined,'first',end);
    await assert.rejects(put('4','ISSUE',null,undefined,'first',end));
    await assert.rejects(put('5','REVISION','1','2027-01-05','edit'));
    await assert.rejects(put('6','CLOSE',null,'2027-01-05','first','2020-01-01T00:00:00.000Z'));
    await assert.rejects(put('7','GAP',null,undefined,'first',null,'INSERT OR REPLACE'));
    await assert.rejects(put('8','GAP',null,'2027-01-05','first',null,'INSERT',1));
    for(const op of ['UPDATE hq_context_log SET record_id=0','DELETE FROM hq_context_log'])await assert.rejects(db.prepare(op).run());
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM hq_context_log').first()).n,3);
    console.log("PASS · local workerd D1 · "+sql.length+" migration statements · 3 allowed inserts · 7 rejected writes");
  }finally{await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
