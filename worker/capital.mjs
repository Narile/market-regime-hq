// Slow public data. No interaction with close status, warning votes or studies.
const DAY82=86400000;
const slowDate82=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const slowUTC82=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
// An announced date without a release time is a conservative stop date,
// never evidence that the next release was available at midnight.
export function nextFed82(html){
  const label=html.match(/Next Release Date:\s*<span[^>]*>\s*([A-Z][a-z]{2} \d{1,2}, \d{4})\s*<\/span>/)?.[1];
  if(!label)return null;
  const d=Date.parse(label+' 00:00 UTC');
  return Number.isFinite(d)?new Date(d).toISOString().slice(0,10):null;
}

export function parseFed82(series,csv,html,asOf) {
  const latest=html.match(/"dateModified"\s*:\s*"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[-+]\d\d:\d\d)"/)?.[1];
  const period=html.match(/end:(\d{4}-\d\d-\d\d);/i)?.[1];
  const displayed=html.match(/class="series-meta-observation-value">\s*([-+,\d.]+)/)?.[1];
  if(!['TOTCI','DRTSCILM'].includes(series)||!latest||!slowDate82(period)||!displayed||
     !Number.isFinite(asOf)||!Number.isFinite(Date.parse(latest))||Date.parse(latest)>asOf||
     period>latest.slice(0,10)||!html.includes('/series/'+series))throw Error('unverified release');
  const [header,...rows]=csv.trim().split(/\r?\n/);
  if(header!=='observation_date,'+series)throw Error('series mismatch');
  const bank=series==='TOTCI';
  const sample=rows.slice(bank?-105:-1).map((line,j,a)=>{
    const [date,n,...extra]=line.split(',');
    if(!slowDate82(date)||extra.length||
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
export function fedStatus82(entry,day,now,clock=null){
  const absent={state:'Unavailable',allocation_authority_pct:0};
  if(!entry||!['TOTCI','DRTSCILM'].includes(entry.series)||entry.allocation_authority_pct!==0||
     !Number.isFinite(entry.value)||!slowUTC82(entry.published_at)||!slowDate82(day)||!slowDate82(entry.period)||!slowDate82(entry.released)||
     !Number.isFinite(now)||Date.parse(entry.published_at)>now||entry.released>day||
     entry.period>entry.released)return absent;
  const age=(Date.parse(day)-Date.parse(entry.period))/DAY82;
  if(!Number.isInteger(age)||age<0)return absent;
  const bank=entry.series==='TOTCI';
  const stop=(reason,state='Unavailable')=>({...absent,series:entry.series,state,value:null,
    period:entry.period,released:entry.released,published_at:entry.published_at,
    next_due_date:entry.next_due_date??null,eligible:false,age,reason});
  if(age>(bank?21:105))return stop('Observation age exceeds the permitted window','Stale — Halted');
  if(clock){
    if(bank?new Date(entry.period).getUTCDay()!==3:(!/-(01|04|07|10)-01$/.test(entry.period)||Math.abs(entry.value)>100))
      return stop('Invalid period or survey value');
    if(entry.disputed)return stop('Conflicting version');
    if(entry.unit!==(bank?'USD billions':'percent'))return stop('Invalid units');
    if(entry.source!=='FRED' || !slowUTC82(entry.received_at) || !slowUTC82(entry.validated_at) ||
       !/^[a-f0-9]{64}$/.test(entry.digest??'') || !/^[a-f0-9]{64}$/.test(entry.metadata_digest??'') ||
       entry.published_at>entry.received_at||entry.received_at>entry.validated_at||
       Date.parse(entry.validated_at)>=now || entry.evidence!=='matched_release')
      return stop('Release and receipt proof unavailable at this cutoff');
    if(bank&&(!Number.isFinite(entry.yoy)||!Number.isFinite(entry.peak)||entry.yoy<=-100||
       +(entry.yoy-entry.peak).toFixed(10)!==entry.value))return stop('Weekly history incomplete');
    if((bank&&!entry.next_due_date)||(entry.next_due_date&&(!slowDate82(entry.next_due_date)||entry.next_due_date<=entry.released)))
      return stop('Release calendar unavailable');
    if(entry.next_due_date && day>=entry.next_due_date || clock.expected && entry.period!==clock.expected)
      return stop('Awaiting the latest due release');
    return {...entry,age,eligible:true};
  }
  return {...entry,age};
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
