// Read-only comparison. A delayed secondary can never authorize a new decision
// here. A complete market-price window is different from a sealed decision.
export function inspectPrimaryClose({day, now, sessions, provider, windows, yahoo,
                                     trend, creditCheck, percentChange, coreMatch, fullReview, officialDay}) {
  const i=sessions.findIndex(s=>s[0]===day),end=sessions[i]?.[2];
  if (i < 324 || !(end<=now)) throw Error("Not a completed exchange session");
  const core=["SPY","HYG","LQD"],funds=provider.tickers;
  const source={}, prices={}, credit={}, rejected=[], inputs={}, checks=[];
  for(const k of funds){
    try {
      const x=windows[k],period=provider.calendar(k,day);
      if(x?.source!=="Tiingo EOD" || x.through_day!==day ||
         !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(x.received) ||
         !(Date.parse(x.received)>=end*1000 && Date.parse(x.received)<=now*1000))
        throw Error("Undated window");
      const bars=typeof x.bars==="string"?JSON.parse(x.bars):x.bars;
      if(!Array.isArray(bars)||bars.length!==period.length||!bars.every((r,n)=>Array.isArray(r)&&
        r[0]===period[n]&&r.slice(1,5).length===4&&r.slice(1,5).every(Number.isFinite)&&
        r[1]>0&&r[2]>0&&r[3]>=0&&r[4]>0)) throw Error("Incomplete prices");
      const [,close,adjClose,divCash,splitFactor]=bars.at(-1);
      if(core.includes(k)){
        if(bars.some(r=>r[4]!==1))throw Error("Split review required");
        const rows=new Map(bars.map(([t,c,a,div])=>[t,{close:c,adj:a,div}]));
        rows.source="Tiingo EOD";
        if(k==="SPY")Object.assign(inputs,trend(rows,i));
        else {
          credit[k]=creditCheck(rows,i);
          inputs[k.toLowerCase()]=credit[k].adjusted_pct;
        }
        const y=yahoo?.[k];
        const usable=y?.source==="Yahoo Finance"&&y.symbol===k&&y.day===day&&
          y.bar_at?.slice(0,10)===day&&Date.parse(y.bar_at)>=sessions[i][1]*1000&&
          Date.parse(y.bar_at)<=end*1000&&Date.parse(y.observed_at)>=end*1000&&
          Date.parse(y.observed_at)<=now*1000&&
          [y.close,y.adjClose].every(n=>Number.isFinite(n)&&n>0);
        const bps=usable?Math.max(Math.abs(percentChange(y.close,close)),Math.abs(percentChange(y.adjClose,adjClose)))*100:null;
        checks.push({symbol:k,bps,secondary:usable?"available":"missing"});
      }
      source[k]="Tiingo EOD";
      prices[k]={symbol:k,day,source:source[k],received:x.received,close,adjClose,divCash,splitFactor};
    } catch { rejected.push(k); }
  }
  const coreGap=core.some(k=>rejected.includes(k));
  const gaps=checks.filter(x=>x.secondary==="missing").map(x=>x.symbol);
  const conflicts=checks.filter(x=>x.bps!==null&&x.bps>15).map(x=>x.symbol);
  const same=fullReview?.day===day;
  const matched=coreMatch?.day===day && coreMatch.status==="matched";
  const closeVerified=same && fullReview.confirmed===true && officialDay===day;
  return {day,allocation_authority_pct:0,changes_the_share:false,official_close:false,
    feed_mode:"eod_comparison",provider:"Tiingo EOD",
    price_status:coreGap?"incomplete":conflicts.length?"conflict":gaps.length?"secondary_delayed":"available",
    inputs:coreGap?null:inputs,diagnostics:{sources:source,credit,checks},prices,rejected,
    missing_secondary:gaps,over_15_bps:conflicts,
    verification:{core:matched?"matched":"unconfirmed",complete:closeVerified,
      official_day:officialDay??null,full_check:same?fullReview.status:"unavailable"}};
}
