// An isolated daily supplement. No archive, simulation, model, score or
// attention votes. Never carry a previous day's values into a new close.
const dailyContext = (() => {
  const cards = [
    ["joint", "vol", "Joint Stock & Bond Volatility", "Stress",
      ["vix","move","vix_p80","move_p80"],
      x => "VIX " + x.vix.toFixed(2) + " vs " + x.vix_p80.toFixed(2) + " · MOVE " + x.move.toFixed(2) + " vs " + x.move_p80.toFixed(2),
      () => "Stress requires both indices above their own 80th percentile on the same close. Each comparison uses the previous 756 observations and excludes today."],
    ["dispersion", "vol", "9-Sector Dispersion", "High Dispersion",
      ["disp21","disp_p90"],
      x => "21-day mean " + (100*x.disp21).toFixed(3) + "% · 90th percentile " + (100*x.disp_p90).toFixed(3) + "%",
      () => "The daily spread is the sample standard deviation of nine sector ETF adjusted returns. High dispersion means its 21-session average exceeds the 90th percentile of the prior 252 averages."],
    ["tightening", "rates", "Real Yield vs. Breakeven Tightening", "Tightening",
      ["real_bps","breakeven_bps"],
      x => "63 sessions · Real " + signed(x.real_bps,0) + " bps · Breakeven " + signed(x.breakeven_bps,0) + " bps",
      x => "Both changes must clear their thresholds. Real yields must rise more than 15 bps and breakevens must fall more than 10 bps. FRED prints enter one exchange session later." +
        (x?.real_date ? " Real yields through " + x.real_date + ", breakevens through " + x.breakeven_date + "." : "")],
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
        const e=x.escalation;
        if(e?.allocation_authority_pct===0 && e.state==="Active" && e.crossing===true && e.skipped===false &&
          Number.isFinite(e.curve_bps) && next.dispersion?.state==="High Dispersion") next.escalation=e;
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
  const radar=s=>read(s)?.escalation ?
    '<details class="context-tile context-crossing" open><summary><strong>10% decline · Escalation</strong><small>Low-N Rare-Event Radar (3 triggers since 2000) · 0% allocation weight</small></summary><p>High sector dispersion coincided with a nonpositive five-session Treasury spread at the first 10% decline. This observation has no allocation authority.</p></details>' : "";
  return {refresh,read,missing,tiles,radar,applicable,checking:s=>pending===s?.day};
})();
