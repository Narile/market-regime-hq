// Share just the zero-shock spread. Full scenario captures and research
// history remain behind their existing Quant-only access check.
async function flatRadarSpread(db,day,row){
  const left=indexByDay.get(isME(day)?day:nextME(day))-indexByDay.get(day);
  if(!(left>=0&&left<5)||row?.reading_date_et!==day)return null;
  const {through,archive}=await archivedFile(db);
  if(through<day)return null;
  const stream=new Response(archive).body.pipeThrough(new DecompressionStream("gzip"));
  const data=await new Response(stream).json();
  if(data.version!==spec.engineVersion||data.captured.at(-1)?.day!==through)return null;
  const captures=[];
  for(const entry of data.captured){
    if(entry.day>day)break;
    if(entry.inputs?.day!==entry.day)return null;
    if(entry.day>forwardSeed.day)captures.push(entry.inputs);
  }
  const i=day===forwardSeed.day?initial.inputs:captures.at(-1);
  if(i?.day!==day||i.spy!==row.spy_close||i.sma!==row.sma200||
     i.hyg!==row.hyg_63d_tr||i.lqd!==row.lqd_63d_tr)return null;
  const window=forwardWindow(forwardSeed,captures,i);
  const r={credit_bps:adjustedSpread(i.hyg,i.lqd)*100,trend_diff:percentChange(i.spy,i.sma)};
  if(!Number.isFinite(row.credit_spread)||Math.abs(row.credit_spread*100-r.credit_bps)>=1e-7)return null;
  return forwardRows({day,i,r},window,{spy:0,credit:0}).at(-1).spread;
}
