// Read-only context. The sealed base record supplies the two tests. No model,
// delivery, alert or allocation routine consumes this module.
const regimeRadar720 = (() => {
  const funds = ["SPY","RSP","IWM","GLD","TLT",...sectorSymbols];
  const indices = ["^VIX","^MOVE","DX-Y.NYB"];
  const feeds = [...funds,...indices,"DFII10","BAA10Y"];
  const valid = n => Number.isFinite(n) && n > 0;
  const mean = a => a.reduce((x,y)=>x+y,0)/a.length;
  const finite = a => a.length && a.every(Number.isFinite);
  const diff = (n,t) => Math.abs(n-t)<1e-12 ? 0 : n-t;
  function percentile(a) {
    const v = [...a].sort((x,y)=>x-y), k = .8*(v.length-1);
    return v[Math.floor(k)] + (k%1)*(v[Math.ceil(k)]-v[Math.floor(k)]);
  }
  function corr(x,y) {
    const changes = a => a.slice(1).map((v,i)=>v/a[i]-1);
    const r=changes(x), s=changes(y), u=mean(r), v=mean(s);
    let xx=0, yy=0, xy=0;
    for(let i=0;i<r.length;i++){
      const a=r[i]-u,b=s[i]-v;
      xx+=a*a; yy+=b*b; xy+=a*b;
    }
    return xx>1e-20 && yy>1e-20 ? xy/Math.sqrt(xx*yy) : null;
  }
  // Crossings are edges, never repeat levels. Day of the break counts as day 1.
  function sequence(raw,xli,xlu) {
    const t=raw.length-1;
    const below=i=>diff(raw[i],mean(raw.slice(i-199,i+1)))<0;
    const lag=k=>diff((xli.at(k)/xlu.at(k))/(xli.at(k-63)/xlu.at(k-63))-1,-.05)<0;
    for(let j=0;j<21;j++){
      if(!below(t-j)||below(t-j-1))continue;
      for(let lead=5;lead<=30;lead++){
        const k=-1-j-lead;
        if(lag(k)&&!lag(k-1))return true;
      }
    }
    return false;
  }
  function states(b) {
    const shock=!b.core_green?"Muted":
      b.baa_wide&&b.vix_elev&&(b.xly_lag||b.iwm_lag)?"Air pocket":
      b.vix_elev&&b.rsp_lag?"Chop watch":"Calm";
    const stress=b.dfii10_shock&&(b.dxy_surge||b.move_spike||b.credit_red)?"Macro shock":
      b.def_seq_lead?"Defensive sequence":
      b.eq_washout&&!b.dfii10_shock&&!b.move_spike?"Washout bounce":"Neutral";
    return {shock,stress,hedge:(b.dxy_six&&b.gold_above)||(b.bond_gold&&b.dfii10_shock)?"Bond hedge risk":"Quiet"};
  }
  function evaluate(day,core,source,expected=day) {
    const t=indexByDay.get(day), today=indexByDay.get(expected);
    const ok=core && typeof core.trend==="boolean" && typeof core.credit==="boolean";
    const green=ok&&core.trend&&core.credit;
    const base={day,weight:0,changes_the_share:false,core:ok?core:null,as_of:{},sources:{}};
    const halt=(status,missing=[])=>({...base,status,missing,transition:false,
      states:{shock:ok&&!green?"Muted":status,stress:status,hedge:status}});
    if(!ok||!Number.isInteger(t)||!Number.isInteger(today)||today<t)return halt("On hold");
    const a={}, gaps=[], stale=[];
    // Windows are whole single-provider series. Only FRED is carried forward.
    for(const name of feeds){
      const data=source[name], rows=data?.rows;
      const fred=name==="DFII10"||name==="BAA10Y";
      const n=({SPY:221,XLI:115,XLU:115,XLY:64,XLP:64,RSP:64,IWM:64,GLD:200,TLT:64,
        "^VIX":1,"^MOVE":757,"DX-Y.NYB":127,BAA10Y:252,DFII10:127})[name]||50;
      if(!rows?.size){gaps.push(name);continue;}
      let end=t;
      while(end>=0&&!rows.has(dates[end]))end--;
      if(end<0){gaps.push(name);continue;}
      base.as_of[name]=dates[end]; base.sources[name]=data.source;
      if(fred?Date.parse(expected)-Date.parse(dates[end])>5*86400000:today-end>2){stale.push(name);continue;}
      if(!fred&&end!==t){gaps.push(name);continue;}
      // MOVE has no observation on certain NYSE sessions. Walk back
      // through known Treasury closures only. Never duplicate the last
      // bond print, hide an unexplained hole, or include t in its baseline.
      if(name==="^MOVE"){
        const history=[];
        for(let i=t-1;i>=0&&history.length<756;i--){
          const v=rows.get(dates[i]);
          if(valid(v))history.push(v);
          else if(v!==undefined||typeof contextRules==="undefined"||!contextRules.treasuryClosed(dates[i]))break;
        }
        if(history.length===756&&valid(rows.get(day)))a[name]=[...history.reverse(),rows.get(day)];
        else gaps.push(name);
        continue;
      }
      const values=[];
      for(let i=t-n+1;i<=t;i++){
        let j=i;
        if(fred)while(j>0&&j>i-5&&!rows.has(dates[j]))j--;
        const value=rows.get(dates[j]);
        values.push(value);
      }
      if(!finite(values)||(!fred&&!values.every(valid))){gaps.push(name);continue;}
      a[name]=values;
      if(name==="SPY"){
        a.raw=dates.slice(t-220,t+1).map(d=>data.raw?.get(d));
        if(a.raw.length!==221||!a.raw.every(valid))gaps.push("SPY raw");
      }
    }
    if(stale.length||today-t>2)return halt("Data stale",[...stale,...gaps]);
    // Evaluate only fully supported legs. An unobserved leg is never a
    // negative reading. A missing hedge history cannot erase the Core gate.
    const last=name=>a[name].at(-1);
    const ret=(name,n=63)=>last(name)/a[name].at(-1-n)-1;
    const above=(name,n)=>diff(last(name),mean(a[name].slice(-n)))>0;
    const real=a.DFII10?last("DFII10")-a.DFII10[0]:null;
    const dollar=a["DX-Y.NYB"]?ret("DX-Y.NYB",126):null;
    const sectors=sectorSymbols.every(k=>a[k])?sectorSymbols.filter(k=>above(k,50)).length:null;
    const rho=a.TLT&&a.GLD?corr(a.TLT,a.GLD.slice(-64)):null;
    const legs={core_green:green,credit_red:!core.credit,
      baa_wide:a.BAA10Y?above("BAA10Y",252):null, vix_elev:a["^VIX"]?last("^VIX")>20:null,
      rsp_lag:a.RSP&&a.SPY?diff(ret("RSP"),ret("SPY"))<0:null,
      xly_lag:a.XLY&&a.XLP?diff(ret("XLY"),ret("XLP"))<0:null,
      iwm_lag:a.IWM&&a.SPY?diff(ret("IWM"),ret("SPY"))<0:null,
      dfii10_shock:real===null?null:diff(real,.5)>=0,dxy_surge:dollar===null?null:diff(dollar,.05)>=0,
      move_spike:a["^MOVE"]?diff(last("^MOVE"),percentile(a["^MOVE"].slice(0,-1)))>0:null,
      def_seq_lead:a.raw&&a.XLI&&a.XLU&&!gaps.includes("SPY raw")?sequence(a.raw,a.XLI,a.XLU):null,
      eq_washout:sectors!==null&&a.SPY&&a.IWM?sectors<=1&&diff((1+ret("IWM"))/(1+ret("SPY"))-1,-.08)<0:null,
      dxy_six:dollar===null?null:diff(dollar,.06)>=0,gold_above:a.GLD?above("GLD",200):null,
      bond_gold:rho===null?null:diff(rho,.25)>0};
    const result=states(legs);
    const unknown=(...keys)=>keys.some(k=>legs[k]===null);
    if(green&&unknown("baa_wide","vix_elev","rsp_lag","xly_lag","iwm_lag"))result.shock="Incomplete";
    if(result.stress!=="Macro shock"&&unknown("dfii10_shock","dxy_surge","move_spike","def_seq_lead","eq_washout"))result.stress="Incomplete";
    if(result.hedge==="Quiet"&&unknown("bond_gold","dxy_six","gold_above","dfii10_shock"))result.hedge="Incomplete";
    const complete=!Object.values(result).includes("Incomplete");
    return {...base,missing:gaps,status:complete?"Ready":"Incomplete",transition:today===t&&complete,states:result,legs,
      measures:{sectors,real_bps:real===null?null:real*100,dollar_pct:dollar===null?null:dollar*100,bond_gold_corr:rho}};
  }
  return {evaluate,states,sequence,feeds,funds,indices};
})();
