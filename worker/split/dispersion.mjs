// Input is one date-aligned daily sample standard deviation per session from
// the existing nine-ETF function, in fractional returns. The upstream adapter
// validates all 9 names, adjacent adjusted closes and vintage eligibility.
export function sectorReading(sessions,observations,lag=0){
 const missing=reason=>({state:'unavailable',reason,bit:null})
 if(![0,1].includes(lag)||!Array.isArray(sessions)||!Array.isArray(observations)||
    sessions.length<273+lag)return missing('required_window')
 const end=sessions.length-lag
 const dates=sessions.slice(end-273,end)
 const byDay=new Map()
 for(const row of observations){
   if(!row?.day)continue
   byDay.set(row.day,byDay.has(row.day)?null:row)
 }
 const x=[]
 for(const [i,d] of dates.entries()){
   const r=byDay.get(d)
   if(!d||i>0&&d<=dates[i-1]||r?.accepted!==true||!Number.isFinite(r.value)||r.value<0)
     return missing('ineligible_or_misaligned_date')
   x.push(r.value)
 }
 const avg=Array.from({length:253},(_,i)=>x.slice(i,i+21).reduce((a,b)=>a+b,0)/21)
 const mean21=avg.pop()
 avg.sort((a,b)=>a-b)
 const p90=avg[225]+.9*(avg[226]-avg[225])
 const bit=+(mean21>p90)
 return {state:bit?'high':'clear',bit,mean21,p90,day:dates.at(-1)}
}
