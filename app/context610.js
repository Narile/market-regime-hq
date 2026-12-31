// An isolated daily supplement. No archive, simulation, model, score or
// attention votes. Never carry a previous day's values into a new close.
const dailyContext = (() => {
  // key, group, name, active state, basis, fields, short reading, facts, meaning.
  // One name and one wording for every page that shows a study.
  const sign = (n, d = 0) => (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n).toFixed(d);
  const pct = (n) => (100 * n).toFixed(2) + "%";
  const briefDay = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const cards = [
    ["joint", "vol", "Stock and bond volatility", "Stress", "VIX and MOVE both high",
      ["vix","move","vix_p80","move_p80"],
      x => "VIX " + x.vix.toFixed(1) + ", MOVE " + x.move.toFixed(1),
      x => [["VIX", x.vix.toFixed(2)], ["VIX counts as high above", x.vix_p80.toFixed(2)], ["MOVE", x.move.toFixed(2)], ["MOVE counts as high above", x.move_p80.toFixed(2)]],
      "Shows whether fear is high in stocks and bonds on the same day. Each index counts as high above the 80th percentile of its previous 756 closes, about three years. Both must be high. It uses the same two inputs as Stock volatility and Bond volatility, so it is not separate evidence."],
    ["dispersion", "vol", "Sector dispersion", "High Dispersion", "Gap between sectors",
      ["disp21","disp_p90"],
      x => pct(x.disp21) + ", limit " + pct(x.disp_p90),
      x => [["21-session average", pct(x.disp21)], ["Counts as high above", pct(x.disp_p90)]],
      "Shows how far apart the nine sectors are moving each day. It counts as high when the 21-session average is above the 90th percentile of the 252 averages before it."],
    ["tightening", "rates", "Real yield tightening", "Tightening", "Real yields, then inflation",
      ["real_bps","breakeven_bps"],
      x => sign(x.real_bps) + ", " + sign(x.breakeven_bps) + " bps",
      x => [["Real yields, 63 sessions", sign(x.real_bps) + " bps"], ["Counts above", "+15 bps"], ["Expected inflation, 63 sessions", sign(x.breakeven_bps) + " bps"], ["Counts below", "−10 bps"],
        ...(x.real_date && x.real_base ? [["Both compare", briefDate(x.real_base) + " and " + briefDate(x.real_date)]] : [])],
      "Shows whether yields after inflation are rising while expected inflation falls. Both changes must be large enough. The data arrives one session late."],
  ];
  let report = null, pending = null;
  const applicable = s => !!s && !s.replay && !sim && s.day > spec.baseline_snapshot_date;
  const read = s => applicable(s) && !s.blocked && s.settled && s.agree &&
    report?.day === s.day ? report : null;
  // Today's studies, or the last completed close until today's exist. Callers
  // must show report.day whenever it is not the session on screen.
  const latest = s => read(s) || (applicable(s) && !s.blocked && !s.shadow && report && report.day < s.day &&
    indexByDay.get(s.day) - indexByDay.get(report.day) === 1 && (!s.settled || !s.agree) ? report : null);
  const dated = () => typeof homeChosen === "function" && homeChosen();
  async function refresh(day,id) {
    // During the session the studies still describe the last completed close.
    // Only New Home and Guide use them, always with that date. See latest().
    if (!bundle?.locked) day=bundle?.lastLocked;
    if (!day || day<=spec.baseline_snapshot_date) { report=pending=null; return; }
    pending=day;
    let next=null;
    try {
      const res=await fetch(closeURL704("/api/market-context"),{cache:"no-store",signal:hqDeadline(15000)});
      const x=res.ok && await res.json();
      if(x?.day===day && x.allocation_authority_pct===0 && x.changes_the_share===false) {
        next={day,gold_pct:Number.isFinite(x.gold_pct)?x.gold_pct:null};
        for(const [key,,,active,,fields] of cards) {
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
    if(id!==intelRequest || (bundle?.locked?bundle.day:bundle?.lastLocked)!==day)return;
    report=next;pending=null;paintLiveIntel();
  }
  const missing=s=>applicable(s) && pending!==s.day ?
    cards.filter(([k])=>!read(s)?.[k] || read(s)[k].state==="Unavailable").map(c=>c[2]) : [];
  // The one description of a study. Null means it does not apply to this close.
  function study(s, key) {
    const card = cards.find(([k]) => k === key);
    if (!card || !applicable(s)) return null;
    const [, group, name, active, basis,, brief, facts, meaning] = card;
    const from = dated() ? latest(s) : read(s), old = from && from.day !== s.day ? from.day : "";
    const r = from?.[key], known = r?.state === "Clear" || r?.state === active, waiting = pending === s.day;
    return { key, group, name, basis, meaning, known, day: old, active: known && r.state === active,
      state: known ? (r.state === "High Dispersion" ? "High" : r.state) : waiting ? "Checking…" : "No data",
      brief: known ? (old ? briefDay(old) + " close" : brief(r)) : waiting ? "" : r?.reason || "Needs a verified close",
      facts: known ? facts(r) : [] };
  }
  function tiles(s,group) {
    if(!applicable(s))return "";
    return cards.filter(([,g])=>g===group).map(([key])=>{
      const x=study(s,key);
      return '<details class="context-tile" data-study="'+key+'"><summary><strong>'+x.name+'</strong><b data-active="'+x.active+'">'+esc(x.state)+
        '</b><small>'+x.basis+'</small><small>'+esc(x.brief)+'</small></summary><p>'+x.meaning+'</p>'+
        (x.facts.length?'<dl>'+x.facts.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join("")+'</dl>':"")+
        '<p>It has no say in the target.</p></details>';
    }).join("");
  }
  function radar(s,plain=clientView()){
    return thresholdRadar.watch(s,plain);
  }
  return {datedOnly:s=>applicable(s)&&report?.day===s.day?report:null,refresh,read,latest,missing,study,tiles,radar,applicable,checking:s=>pending===s?.day};
})();
