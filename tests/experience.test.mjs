import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {api,setup} from "./helpers.mjs";
import server from "../dist/server/index.js";

test("Quant-only complete cohort with every forward return and drawdown tied to Stress Test",async()=>{
  const {env,ctx,req,db}=setup();
  const get=(url,cookie="quant")=>server.fetch(req(url,null,{Cookie:"hq_view_mode="+cookie}),env,ctx);
  const path="/api/stress-test?include_shadow=true&analysis=disagreements";
  const changes=()=>db.prepare("SELECT total_changes() AS n").get().n;
  const before=changes();
  assert.equal((await get(path+"&mode=client")).status,403);
  assert.equal((await get(path,"client")).status,403);
  assert.equal((await get("/stress-test?mode=client")).status,302);
  const {disagreement:study}=await (await get(path)).json();
  const proof=JSON.parse(readFileSync("evidence/parity482.json")).rows;
  assert.equal(study.total,233);
  assert.equal(study.rows.length,38);
  assert.equal(new Set(study.rows.map(d=>d.episode)).size,17);
  assert.deepEqual(study.rows.map(d=>[d.day,d.base*100,d.shadow*100]),
    proof.filter(d=>d.before[0]!==d.before[1]).map(r=>[r.day,...r.before]));
  const {book}=await api.readStressBook(env.DB);
  const {series}=api.stressWindow(book,book.dates[0],book.dates.at(-1),true);
  for(const d of study.rows){
    const j=proof.findIndex(r=>r.day===d.day);
    assert.equal(d.execution,book.decisions[j].exec_date);
    for(const k of [1,3,6]){
      const p=d.outcomes[k],end=book.decisions[j+k]?.exec_date;
      if(!end){assert.equal(p,null);continue}
      assert.equal(p.end,end);
      for(const key of ["base","shadow"]){
        const values=series[key+"_equity"].slice(book.dates.indexOf(d.execution),book.dates.indexOf(end)+1);
        const worst=Math.min(...values.map((v,t)=>v/Math.max(...values.slice(0,t+1))-1));
        assert(Math.abs(p[key].ret-(values.at(-1)/values[0]-1))<1e-10);
        assert(Math.abs(p[key].dd-worst)<1e-10);
      }
      assert.equal(p.spread,(p.shadow.ret-p.base.ret)*10000);
    }
  }
  assert.equal(changes(),before);
});

test("2027 observer counts verified decision pairs only and honors subsequent corrections",async()=>{
  const {DatabaseSync}=await import("node:sqlite");
  const {adapter}=await import("../sqlite.mjs");
  const memory=new DatabaseSync(":memory:"),db=adapter(memory);
  memory.exec(`CREATE TABLE book45(row_id INTEGER PRIMARY KEY,reading_date_et TEXT,mode TEXT,projected_share_pct INTEGER,decision INTEGER,correction_of_row_id INTEGER,snapshot TEXT);
    CREATE TABLE journal465(audit_id INTEGER PRIMARY KEY,core_id INTEGER,payload TEXT);
    CREATE TABLE discrepancies46(day TEXT,reviewed INTEGER);`);
  let ok=true,n=0;
  const dates=["2027-01-29","2027-02-26"];
  const study=Function("verifyLedger","recordOf","monthEnds","isME","officialBook",
    readFileSync("worker/disagreement.js","utf8")+";return liveStudy")(
      async()=>({verified:ok,chain_valid:true,rows_verified:n,rows:n}),
      row=>JSON.parse(row.payload),dates,d=>dates.includes(d),
      // This isolated pairing test mocks both ledger dependencies. The full
      // authorization test below uses the built worker and real migrations.
      async()=>({accepted:new Map(dates.map(day=>[day,memory.prepare(
        "SELECT row_id,audit_id revision FROM book45 JOIN journal465 ON row_id=core_id WHERE reading_date_et=?"
      ).all(day)]))}));
  function put(id,day,mode,target,status="verified",replaces=null,decision=1){
    memory.prepare("INSERT OR IGNORE INTO book45 VALUES(?,?,?,?,?,?,NULL)").run(id,day,mode,target,decision,replaces);
    memory.prepare("INSERT INTO journal465 VALUES(?,?,?)").run(n++,id,JSON.stringify({
      mode,reading_date_et:day,projected_share_pct:target,coreRowId:id,source:"locked_core",crossCheckStatus:status
    }));
  }
  const live=()=>study(db,dates[1]);
  put(1,dates[0],"base_me",50);
  put(2,dates[0],"extra_patient_me",100);
  put(3,dates[1],"base_me",0);
  put(4,dates[1],"extra_patient_me",0,"1-feed-degraded");
  put(5,"2027-02-25","base_me",50,"verified",null,0);
  assert.deepEqual(await live(),{through:dates[1],count:1,observed:1,examined:2});
  put(4,dates[1],"extra_patient_me",0);
  assert.equal((await live()).observed,2);
  memory.prepare("UPDATE book45 SET snapshot=? WHERE row_id=2").run(
    JSON.stringify({diagnostics:{cross_check:{comparison_status:"discrepancy"}}}));
  assert.equal((await live()).observed,1);
  assert.equal((await live()).count,0);
  put(6,dates[0],"extra_patient_me",50,"verified",2);
  assert.equal((await live()).count,0);
  put(4,dates[1],"extra_patient_me",0,"divergence");
  assert.equal((await live()).observed,1);
  memory.exec("INSERT INTO discrepancies46 VALUES('2027-01-29',NULL)");
  assert.equal((await live()).observed,0);
  ok=false;
  assert.equal(await live(),null);
  memory.close();
});
