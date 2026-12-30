// Slow public data. No interaction with close status, warning votes or studies.
const DAY82=86400000;
export function parseFed82(series,csv,html,asOf) {
  const latest=html.match(/"dateModified"\s*:\s*"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[-+]\d\d:\d\d)"/)?.[1];
  const period=html.match(/end:(\d{4}-\d\d-\d\d);/i)?.[1];
  const displayed=html.match(/class="series-meta-observation-value">\s*([-+,\d.]+)/)?.[1];
  if(!['TOTCI','DRTSCILM'].includes(series)||!latest||!period||!displayed||
     !Number.isFinite(asOf)||!Number.isFinite(Date.parse(latest))||Date.parse(latest)>asOf||
     period>latest.slice(0,10)||!html.includes('/series/'+series))throw Error('unverified release');
  const [header,...rows]=csv.trim().split(/\r?\n/);
  if(header!=='observation_date,'+series)throw Error('series mismatch');
  const bank=series==='TOTCI';
  const sample=rows.slice(bank?-105:-1).map((line,j,a)=>{
    const [date,n,...extra]=line.split(',');
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||extra.length||
       !/^-?\d+(?:\.\d+)?$/.test(n)||!Number.isFinite(+n)||
       (bank?(+n<=0||new Date(date).getUTCDay()!==3||
         Date.parse(period)-Date.parse(date)!==(a.length-1-j)*7*DAY82):
       (!/^\d{4}-(01|04|07|10)-01$/.test(date)||Math.abs(+n)>100)))throw Error('incomplete release');
    return {date,value:+n};
  });
  if(sample.length!==(bank?105:1)||sample.at(-1).date!==period||
      sample.at(-1).value!==Number(displayed.replaceAll(',','')))throw Error('unmatched release');
  const base={series,period,released:latest.slice(0,10),published_at:new Date(latest).toISOString(),allocation_authority_pct:0};
  if(!bank){
    const value=sample[0].value;
    return {...base,value,state:value>=40?'Severe':value>10?'Tightening':'Clear'};
  }
  const changes=sample.slice(52).map((x,i)=>100*(x.value/sample[i].value-1));
  const yoy=changes.pop(),peak=Math.max(...changes),value=+(yoy-peak).toFixed(10);
  return {...base,peak,yoy,value,state:yoy<=0?'Contraction':value<=-1.5?'Rollover':'Clear'};
}
export function fedStatus82(entry,day,now){
  const absent={state:'Unavailable',allocation_authority_pct:0};
  if(!entry||!['TOTCI','DRTSCILM'].includes(entry.series)||entry.allocation_authority_pct!==0||
     !Number.isFinite(entry.value)||!Number.isFinite(Date.parse(entry.published_at))||
     !Number.isFinite(now)||Date.parse(entry.published_at)>now||entry.released>day||
     entry.period>entry.released)return absent;
  const age=(Date.parse(day)-Date.parse(entry.period))/DAY82;
  if(!Number.isInteger(age)||age<0)return absent;
  return {...entry,age,...(age>(entry.series==='TOTCI'?21:105)?{state:'Stale — Halted',value:null}:{})};
}
// An expanding rank requires an authorized definition of growth and an
// eligible prior sample. Equity liabilities cannot stand in for credit.
export function priorRank82(x,past){
  if(!Number.isFinite(x)||!past.length||!past.every(Number.isFinite))return null;
  return 100*past.filter(y=>y<=x).length/past.length;
}

// NCBEILQ027S is equity liabilities, not lending. The FRED observation
// date denotes the *start* of the quarter. Apply the embargo after its end.
export function equityGrowth701(series,day,now){
  const name="NCBEILQ027S";
  const missing={state:"Unavailable",series:name,allocation_authority_pct:0};
  const cutoff=Math.min(Date.parse(day),now);
  if(!Number.isFinite(cutoff))return missing;
  for(const [period,value] of [...series].reverse()){
    if(!/^\d{4}-(01|04|07|10)-01$/.test(period))continue;
    const end=Date.UTC(Number(period.slice(0,4)),Number(period.slice(5,7))+2,0);
    const release=end+75*DAY82;
    if(release>cutoff)continue;
    const previous=(Number(period.slice(0,4))-1)+period.slice(4);
    const base=series.get(previous);
    if(![base,value].every(v=>Number.isFinite(v)&&v>0))return missing;
    const age=(Date.parse(day)-release)/DAY82;
    const yoy=100*(value/base-1);
    if(!Number.isFinite(yoy)||!Number.isInteger(age)||age<0)return missing;
    const details={...missing,period,released:new Date(release).toISOString().slice(0,10),
      age,definition:"Nonfinancial business corporate equity liabilities · annual growth"};
    if(age>105)return {...details,state:"Stale — Halted",value:null,yoy:null};
    return {...details,yoy,value:yoy,state:value*200>=base*217?"Elevated":"Clear"};
  }
  return missing;
}
