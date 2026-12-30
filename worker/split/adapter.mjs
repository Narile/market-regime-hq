// Provider boundary. The public screen never supplies prices, holidays or clocks.
export function acceptedPrice(raw) {
  if (typeof raw === 'string') return /^(0|[1-9]\d*)(\.\d+)?$/.test(raw)&&+raw>0&&Number.isFinite(+raw)?raw:null;
  if(!Number.isFinite(raw)||raw<=0)return null;
  // Recover a quoted cent only when its exact IEEE-754 binary32 encoding is
  // the source value. Preserve genuine sub-cent decimals. Do not round a loss.
  const cents=raw.toFixed(2);
  return Math.fround(Number(cents))===raw ? cents : String(raw);
}
export function rawClose(day,record,q) {
  const p=q?.tiingoPrints?.SPY, a=record?.prints?.spy, bars=q?.yahoo_observations?.SPY;
  const yahoo=bars?.filter(b=>b.day===day && b.status==='complete');
  const bar=yahoo?.[0];
  if(record?.day!==day || record.asOf?.spy!==day || q?.day!==day || q.state!=='verified' ||
     q.yahoo_provenance_unknown || q.yahoo_reuse?.symbols?.includes('SPY') ||
     yahoo?.length!==1 || bar.provider!=='Yahoo Finance'||bar.symbol!=='SPY' ||
     !Number.isFinite(Date.parse(bar.bar_at)) || Date.parse(bar.bar_at)>Date.parse(q.checked_at) ||
     !Number.isFinite(Date.parse(p?.bar_at)) || Date.parse(p.bar_at)>Date.parse(q.checked_at) ||
     bar.bar_at?.slice(0,10)!==day || bar.observed_at!==q.checked_at || bar.close!==a ||
     bar.split_checked!==true || p?.source!=='Tiingo EOD'||p.symbol!=='SPY'||p.day!==day||
     p.observed_at!==q.checked_at || p.bar_at?.slice(0,10)!==day ||
     !(p.close>0) || !Number.isFinite(a) || !Number.isFinite(p.close) ||
     !(a===p.close || a===Math.fround(p.close)))return null;
  return acceptedPrice(a);
}
// U.S. Treasury/H.15 nonpublication dates, independent of equity trading.
// Federal holidays, including Columbus Day and Veterans Day. Unknown special
// closures cause a gap. Never infer a holiday merely from a blank print.
export function treasuryClosed(d) {
  const y=Number(d.slice(0,4)), date=new Date(d+'T00:00:00Z'),w=date.getUTCDay(),n=date.getUTCDate(),m=date.getUTCMonth()+1;
  if(w===0||w===6)return false;
  // Observation dates, not the Board's publication holidays. All three
  // Treasury series printed on Juneteenth observances through 2021 and
  // on the Friday before Saturday Veterans Day (2006, 2017 and 2023).
  // Subsequent release timing is a separate eligibility test.
  if(w===1&&(((m===1||m===2)&&n>=15&&n<=21)||(m===5&&n>=25)||(m===9&&n<=7)||(m===10&&n>=8&&n<=14)))return true;
  if(m===11&&w===4&&n>=22&&n<=28)return true;
  return [[1,1],[6,19],[7,4],[11,11],[12,25]].some(([month,num])=>{
    if(month===6&&y<2022)return false;
    const actual=Date.UTC(y,month-1,num), dow=new Date(actual).getUTCDay();
    if(month===11&&dow===6)return false;
    return +date===actual+(dow===0?1:dow===6&&month!==1?-1:0)*86400000;
  });
}
export function prints81(series,raw,receivedAt,vintage,from,through) {
  const [header,...lines]=typeof raw==='string'?raw.trim().split(/\r?\n/):[];
  if(!['observation_date,'+series,'DATE,'+series].includes(header))return [];
  const out=new Map();
  for(const line of lines){
    const [day,value,...tail]=line.split(',');
    if(day<from||day>through||!/^\d{4}-\d\d-\d\d$/.test(day))continue;
    if(!value||value==='.')continue;
    const prior=out.get(day);
    if(prior?.accepted&&prior.value===value&&!tail.length)continue;
    const accepted=!prior&&!tail.length&&/^[+-]?\d+(?:\.\d{1,8})?$/.test(value);
    out.set(day,{day,series,value,receivedAt,vintage,accepted});
  }
  return [...out.values()];
}
export function rateTable(calendar,feeds) {
  const table=new Map();
  const first=calendar.at(-66);
  if(!first)return [];
  for(let i=Date.parse(first);i<=Date.parse(calendar.at(-2));i+=86400000){
    const day=new Date(i).toISOString().slice(0,10);
    table.set(day,{day,noPublication:treasuryClosed(day)?['DGS10','DFII10','T10YIE']:[]});
  }
  for(const [series,values] of Object.entries(feeds))for(const print of values){
    const r=table.get(print.day);
    if(r?.[series]?.accepted&&print.accepted&&r[series].vintage===print.vintage&&r[series].value===print.value&&r[series].receivedAt===print.receivedAt)continue;
    if(r)r[series]=r[series]?{accepted:false}:print;
  }
  return [...table.values()];
}
export function eligibleClock(day,utc,sessions,job) {
  if(!Number.isFinite(utc))return false;
  const t=sessions.findIndex(s=>s[0]===day);
  if(t<0 || utc<sessions[t][2])return false;
  const opening=sessions[t][1], offset=job==='eod_verification'?495:job==='correction_verification'?645:null;
  return offset!==null && utc>=opening+60*offset && utc<opening+60*(offset+75);
}
