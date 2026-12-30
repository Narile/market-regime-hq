// An isolated daily supplement. No archive, simulation, model, score or
// attention votes. Never carry a previous day's values into a new close.
const dailyContext = (() => {
  const cards = [
    ["joint", "vol", "Joint Stock & Bond Volatility", "Stress",
      ["vix","move","vix_p80","move_p80"],
      x => "VIX " + x.vix.toFixed(2) + " vs " + x.vix_p80.toFixed(2) + " · MOVE " + x.move.toFixed(2) + " vs " + x.move_p80.toFixed(2),
      () => "This shares the same two inputs as Volatility Stress. It adds no independent confirmation. That check compares moving averages and holds a signal. This daily check requires both indices above their own 80th percentile on the same close. Each comparison uses the previous 756 observations and excludes today."],
    ["dispersion", "vol", "9-Sector Dispersion", "High Dispersion",
      ["disp21","disp_p90"],
      x => "21-day mean " + (100*x.disp21).toFixed(3) + "% · 90th percentile " + (100*x.disp_p90).toFixed(3) + "%",
      () => "The daily spread is the sample standard deviation of nine sector ETF adjusted returns. High dispersion means its 21-session average exceeds the 90th percentile of the prior 252 averages."],
    ["tightening", "rates", "Real Yield vs. Breakeven Tightening", "Tightening",
      ["real_bps","breakeven_bps"],
      x => "63 sessions · Real " + signed(x.real_bps,0) + " bps · Breakeven " + signed(x.breakeven_bps,0) + " bps",
      x => "Both changes must clear their thresholds. Real yields must rise more than 15 bps and breakevens must fall more than 10 bps. FRED prints enter one exchange session later." +
        (x?.real_date ? " Both series compare " + x.real_base + " with " + x.real_date + "." : "")],
  ];
  let report = null, pending = null;
  const applicable = s => !!s && !s.replay && !sim && s.day > spec.baseline_snapshot_date;
  const read = s => applicable(s) && !s.blocked && s.settled && s.agree &&
    report?.day === s.day ? report : null;
  async function refresh(day,id) {
    if (!bundle?.locked || day<=spec.baseline_snapshot_date) { report=pending=null; return; }
    pending=day;
    let next=null;
    try {
      const res=await fetch("/api/market-context",{cache:"no-store",signal:hqDeadline(15000)});
      const x=res.ok && await res.json();
      if(x?.day===day && x.allocation_authority_pct===0 && x.changes_the_share===false) {
        next={day,gold_pct:Number.isFinite(x.gold_pct)?x.gold_pct:null};
        for(const [key,,,active,fields] of cards) {
          const r=x[key];
          if(r?.allocation_authority_pct!==0)continue;
          if(r.state==="Unavailable" || (["Clear",active].includes(r.state) && fields.every(k=>Number.isFinite(r[k]))))
            next[key]=r;
        }
        if(x.capital?.allocation_authority_pct===0&&x.capital.changes_the_share===false)next.capital=x.capital;
        if(Number.isFinite(x.flat))next.flat=x.flat;
        if(Number.isFinite(x.rv_rank)&&x.rv_rank>=0&&x.rv_rank<=100)next.rv_rank=x.rv_rank;
        const e=x.escalation;
        const t=indexByDay.get(day),prior=e?.prior_dispersion,pairs=e?.curve_dates;
        if(e?.allocation_authority_pct===0&&e.asOf===day&&!e.crossing&&e.state==='Idle'&&
           e.anchorDay<=day&&e.high>0&&e.spy>0&&Number.isFinite(e.spy)&&Number.isFinite(e.high)){
          const datesOK=Array.isArray(e.preview_dates)&&e.preview_dates.length===5&&
            e.preview_dates.every((d,i)=>/^\d{4}-\d\d-\d\d$/.test(d)&&(!i||e.preview_dates[i-1]<d)&&d<day)&&
            e.preview_dates.at(-1)>=dates[t-2];
          next.escalation=datesOK?e:{...e,preview_bps:null};
          const lock=x.locked_watch, age=t-indexByDay.get(lock?.asOf);
          if(lock&&lock.result==='flagged'&&age>=1&&age<21&&lock.spentOn===e.spentOn&&
             lock.anchorDay===e.anchorDay&&lock.prior_dispersion?.day===dates[t-age-1]&&
             lock.prior_dispersion?.allocation_authority_pct===0&&lock.prior_dispersion.disp21>lock.prior_dispersion.disp_p90&&
             lock.curve_as_of===dates[t-age-2]&&Array.isArray(lock.curve_dates)&&lock.curve_dates.length===5)
            next.locked_watch=lock;
        }
        if(e?.allocation_authority_pct===0 && e.asOf===day && e.crossing===true){
          const known=indexByDay.has(e.anchorDay) && e.anchorDay<day && e.state==="Active" && e.result==="flagged" && e.skipped===false && e.spentOn===day &&
            Number.isFinite(e.curve_bps) && e.curve_bps<=0 && e.curve_as_of===dates[t-2] &&
            Array.isArray(pairs)&&pairs.length===5&&pairs.every((d,i)=>/^\d{4}-\d\d-\d\d$/.test(d)&&
              (!i||pairs[i-1]<d)&&d<=e.curve_as_of && new Date(d+"T00:00:00Z").getUTCDay()%6!==0) &&
            prior?.day===dates[t-1] && prior.state==="High Dispersion" && prior.allocation_authority_pct===0 &&
            Number.isFinite(prior.disp21) && Number.isFinite(prior.disp_p90) && prior.disp21>prior.disp_p90;
          if(known || (["not_flagged","skipped_20"].includes(e.result)&&e.spentOn===day) || e.state==="Unavailable"&&e.result==="abstained")next.escalation=e;
        }
      }
    } catch { /* Independent studies can fail without blocking the close. */ }
    if(id!==intelRequest || bundle?.day!==day)return;
    report=next;pending=null;paintLiveIntel();
  }
  const missing=s=>applicable(s) && pending!==s.day ?
    cards.filter(([k])=>!read(s)?.[k] || read(s)[k].state==="Unavailable").map(c=>c[2]) : [];
  function tiles(s,group) {
    if(!applicable(s))return "";
    return cards.filter(([,g])=>g===group).map(([key,,title,active,,values,detail])=>{
      const r=read(s)?.[key], state=r?.state || (pending===s.day?"Checking…":"Unavailable");
      const body=state==="Clear" || state===active ? values(r) :
        r?.reason || (pending===s.day?"Checking dated inputs":"Requires a verified close and complete inputs");
      return '<details class="context-tile" data-study="'+key+'"><summary><span><strong>'+title+
        '</strong><b data-active="'+(state===active)+'">'+esc(state)+'</b></span><span>'+esc(body)+
        '</span><small>0% weight · Context only</small></summary><p>'+esc(detail(r))+'</p></details>';
    }).join("");
  }
  function radar(s,plain=clientView()){
    return thresholdRadar.watch(s,plain);
  }
  return {refresh,read,missing,tiles,radar,applicable,checking:s=>pending===s?.day};
})();
