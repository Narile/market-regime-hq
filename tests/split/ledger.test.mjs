import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
const schema=readFileSync(new URL('../../drizzle/0029_context.sql',import.meta.url),'utf8')
const study='hq-split-1',day='2027-01-04'
function setup(){
  const db=new DatabaseSync(':memory:');db.exec(schema)
  function insert(event,{revision='first',id=event,parent=null,cutoff='2099-01-01T00:00:00.000Z',patch={},replace=false}={}){
    const data={study,day,event,allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false,...patch}
    return db.prepare('INSERT '+(replace?'OR REPLACE ':'')+'INTO hq_context_log(study,day,event,revision,parent,cutoff,record_id,body) VALUES(?,?,?,?,?,?,?,?)').run(study,day,event,revision,parent,cutoff,id,JSON.stringify(data))
  }
  return {db,insert}
}
test('first issuance survives duplicate, replace, update and delete',()=>{
 const {db,insert}=setup();insert('ISSUE')
 assert.throws(()=>insert('ISSUE'));assert.throws(()=>insert('ISSUE',{id:'x',replace:true}))
 assert.throws(()=>db.exec("UPDATE hq_context_log SET record_id='other'"))
 assert.throws(()=>db.exec("DELETE FROM hq_context_log"))
 assert.equal(db.prepare('SELECT record_id FROM hq_context_log').get().record_id,'ISSUE')
 db.close()
})
test('a recorded gap cannot become a forecast',()=>{
 const {db,insert}=setup();insert('GAP');assert.throws(()=>insert('ISSUE',{replace:true}))
 insert('RECONSTRUCTION',{revision:'r1',parent:'GAP'});db.close()
})
test('revisions need a real parent and never replace the first print',()=>{
 const {db,insert}=setup()
 assert.throws(()=>insert('REVISION',{parent:'unknown'}))
 insert('ISSUE');insert('REVISION',{parent:'ISSUE',revision:'v2'})
 assert.equal(db.prepare('SELECT count(*) n FROM hq_context_log').get().n,2);db.close()
})
test('late writes and any added decision authority are rejected',()=>{
 const {db,insert}=setup()
 assert.throws(()=>insert('ISSUE',{cutoff:'2001-01-01T00:00:00.000Z'}))
 for(const patch of [{changes_the_share:true},{allocation_authority_pct:1},{alert_authority_pct:1},{confidence_change:1},{day:'2028-01-01'}])
   assert.throws(()=>insert('ISSUE',{patch}))
 db.close()
})
