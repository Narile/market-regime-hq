// Read-only paired strategy paths. An allocation earns its first return after
// the execution close. Forward windows roll through later model decisions.
function disagreementReport(book, inputs, live) {
  const observed=book.decisions.filter(d=>d.signal_date<="2026-11-30" && d.signal_date>=stressFloor);
  const pos=new Map(book.dates.map((day,i)=>[day,i]));
  const rows=[];
  let episode=0,previous=-2;
  for(const [index,d] of observed.entries()){
    if(d.base===d.shadow)continue;
    const at=pos.get(d.exec_date), signal=inputs[d.signal_date];
    ensure(signal && at===pos.get(d.signal_date)+1 && book.base[at]===d.base && book.shadow[at]===d.shadow,"Disagreement alignment");
    ensure((signal.trend>=0)===d.trend && (signal.count>=26)===d.patient && (signal.credit>0)===d.credit,"Trigger alignment");
    if(index!==previous+1)episode++;
    previous=index;
    const outcomes={};
    for(const k of [1,3,6]){
      const end=book.decisions[index+k]?.exec_date;
      const to=pos.get(end);
      if(to==null || to<=at){outcomes[k]=null;continue;}
      const paths={};
      for(const name of stressModes){
        let equity=1,peak=1,dd=0;
        for(let t=at+1;t<=to;t++){
          const ret=book[name+"Return"][t];
          ensure(Number.isFinite(ret)&&ret>-1,"Incomplete paired returns");
          equity*=1+ret;
          peak=Math.max(peak,equity);
          dd=Math.min(dd,equity/peak-1);
        }
        paths[name]={ret:equity-1,dd};
      }
      outcomes[k]={...paths,end,spread:(paths.shadow.ret-paths.base.ret)*10000};
    }
    rows.push({day:d.signal_date,execution:d.exec_date,episode,base:d.base,shadow:d.shadow,...signal,outcomes});
  }
  return {start:observed[0]?.signal_date,through:observed.at(-1)?.signal_date,total:observed.length,
    returnsThrough:book.dates.at(-1),rows,live};
}
// Require the latest paired, sealed, verified decisions. A revised entry
// supersedes its original. Do not count daily forecasts or disputed closes.
async function liveStudy(db,through,now) {
  if(through<"2027-01-01")return {through,count:0,observed:0,examined:0};
  const seal=await verifyLedger(db);
  if(!seal.verified || !seal.chain_valid || seal.rows!==seal.rows_verified)return null;
  // Join only the latest sealed verification of each unsuperseded
  // month-end decision. A corrected but unverified replacement stays out.
  const q=await db.prepare(`
    SELECT a.*, b.reading_date_et AS day, b.mode AS model,
           b.projected_share_pct AS target,
           json_extract(b.snapshot,'$.diagnostics.cross_check.comparison_status') AS comparison_status
    FROM book45 b INNER JOIN journal465 a ON a.core_id=b.row_id
    WHERE b.decision=1 AND b.reading_date_et BETWEEN '2027-01-01' AND ?
      AND b.reading_date_et<'2028-01-01'
      AND NOT EXISTS(SELECT 1 FROM discrepancies46 d WHERE d.day=b.reading_date_et AND d.reviewed IS NULL)
      AND NOT EXISTS(SELECT 1 FROM book45 c WHERE c.correction_of_row_id=b.row_id)
      AND a.audit_id=(SELECT MAX(j.audit_id) FROM journal465 j WHERE j.core_id=b.row_id)
    ORDER BY a.audit_id
  `).bind(through).all();
  const {accepted}=await officialBook(db,now,through);
  const pairs=new Map();
  for (const row of q.results){
    if(row.audit_id>=seal.rows)return null;
    const r=recordOf(row), day=r.reading_date_et;
    if(!isME(day)||day!==row.day||r.mode!==row.model||r.projected_share_pct!==row.target||r.coreRowId!==row.core_id)return null;
    if (["unavailable","discrepancy"].includes(row.comparison_status)) continue;
    if (r.near_tie_quotes) {
      const proof = JSON.parse(r.near_tie_quotes);
      if (["unavailable", "discrepancy"].includes(proof.comparison_status) ||
          comparisonCheck(proof.yahoo?.SPY, proof.tiingo?.SPY) !== "verified") continue;
    }
    const entry=pairs.get(day)||{};
    entry[r.mode]=r;
    pairs.set(day,entry);
  }
  let count=0,observed=0;
  for(const [day,pair] of pairs){
    const a=pair.base_me,b=pair.extra_patient_me;
    if(![a,b].every(x=>x?.crossCheckStatus==="verified" && x.coreRowId!=null && x.source==="locked_core" && [0,50,100].includes(x.projected_share_pct)))continue;
    observed++;
    if(a.projected_share_pct!==b.projected_share_pct)count++;
  }
  return {through,count,observed,examined:monthEnds.filter(x=>x.startsWith("2027-")&&x<=through).length};
}
