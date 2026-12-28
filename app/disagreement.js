// Full decision sample. Filters change the event set, never the study clock.
let analysisBook, cluster=false, filter="all", horizon=1;
const reportFmt=(n,p=1)=>Number.isFinite(n)?n.toFixed(p).replace("-","−"):"—";
const rPct=n=>reportFmt(100*n,2)+"%";
const rBp=n=>Math.abs(n)<0.05?"0.0 bps":(n>0?"+":"")+reportFmt(n,1)+" bps";
const mean=a=>a.reduce((sum,n)=>sum+n,0)/a.length;
function summariseEvents(group){
  const pairs=group.map(d=>d.outcomes[horizon]).filter(Boolean);
  if(!pairs.length)return '<div class="model-empty">No complete windows</div>';
  const data=pairs.map(p=>p.spread).sort((a,b)=>a-b);
  const middle=(data.length-1)/2;
  const loss=pairs.map(p=>(p.shadow.dd-p.base.dd)*10000);
  const tail=Math.max(0,...loss),miss=Math.max(0,...pairs.map(p=>(Math.max(0,p.base.ret)-Math.max(0,p.shadow.ret))*10000));
  const wins=data.filter(x=>x>0).length,ties=data.filter(x=>x===0).length;
  const stats=[
    ["Low-Turnover wins",reportFmt(100*wins/data.length)+"% · "+wins+"/"+data.length],
    ["Median Δ",rBp((data[Math.floor(middle)]+data[Math.ceil(middle)])/2)],
    ["Mean Δ",rBp(mean(data))],
    ["Best drawdown reduction",rBp(tail)],
    ["Largest upside missed",rBp(miss)]
  ];
  return '<dl>'+stats.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")+'</dl>'+
    `<small>${pairs.length} complete · ${group.length-pairs.length} pending · ${ties} tied</small>`;
}
function eventLink(d){
  return `<a class="event-link" href="/history?date=${d.day}&amp;mode=quant&amp;theme=${root.dataset.theme}">${date(d.day)}</a><small class="event-era">${decisionEra(d.day)}</small>`;
}
function eventCells(d){
  const one=d.outcomes[1],three=d.outcomes[3];
  return `<th scope="row">${eventLink(d)}<small>Effective ${date(d.execution)}</small></th>
    <td>${d.base*100}% / ${d.shadow*100}%<small>${d.shadow>d.base?"Low-Turnover higher":"Month-End higher"}</small></td>
    <td>${reportFmt(d.trend,2)}% · ${d.count}/126<small>Credit ${rBp(d.credit)}</small></td>
    <td>${one?rPct(one.base.ret)+" / "+rPct(one.shadow.ret)+"<small>Δ "+rBp(one.spread)+"</small>":"Pending"}</td>
    <td>${three?rPct(three.base.ret)+" / "+rPct(three.shadow.ret)+"<small>Δ "+rBp(three.spread)+"</small>":"Pending"}</td>
    <td>${three?rPct(three.base.dd)+" / "+rPct(three.shadow.dd):"Pending"}</td>`;
}
function drawStudy(){
  const a=analysisBook;
  if(!a)return;
  const groups=[];
  for(const row of a.rows){
    if(!cluster||groups.at(-1)?.[0].episode!==row.episode)groups.push([]);
    groups.at(-1).push(row);
  }
  const selected=groups.filter(([d])=>{
    const spread=d.outcomes[horizon]?.spread;
    return filter==="all"||filter==="shadow"&&d.shadow>d.base||filter==="base"&&d.base>d.shadow||
      filter==="sw"&&spread>0||filter==="bw"&&spread<0;
  });
  const observations=selected.map(g=>g[0]);
  $("eventCards").innerHTML=[["All selected",observations],["Low-Turnover more invested",observations.filter(x=>x.shadow>x.base)],["Month-End more invested",observations.filter(x=>x.base>x.shadow)]].map(([title,rows])=>
      `<section><h4>${title}<b>${rows.length}</b></h4>${summariseEvents(rows)}</section>`).join("");
  $("eventTotal").textContent=`${selected.length} of ${groups.length} ${cluster?"episodes":"month-ends"} · ${horizon}M summary · winners based on ${horizon}M returns`;
  $("eventTable").innerHTML=selected.map(g=>`<tr>${eventCells(g[0])}</tr>`+(cluster&&g.length>1?
    `<tr class="members"><td colspan="6"><details><summary>${g.length} consecutive month-ends · through ${date(g.at(-1).day)}</summary><div>${g.slice(1).map(d=>eventLink(d)+" · "+(d.base*100)+"% / "+(d.shadow*100)+"%").join(" &nbsp; ")}</div></details></td></tr>`:"")).join("")||'<tr><td colspan="6">No decisions match this filter.</td></tr>';
  for(const b of $("disagreements").querySelectorAll("button[data-set]")){
    b.setAttribute("aria-pressed",String(b.dataset.value===String(({horizon,filter,cluster})[b.dataset.set])));
  }
}
function showDisagreements(a){
  const host=$("disagreements");
  analysisBook=null;
  if(!a?.total||!Array.isArray(a.rows)){
    host.innerHTML="<h3>Model disagreement analysis</h3><p>Paired evidence unavailable. Refresh to retry.</p>";return;
  }
  analysisBook=a;
  const options=(name,label,list)=>`<div class="study-choice" role="group" aria-label="${label}">${list.map(([id,title])=>`<button type="button" data-set="${name}" data-value="${id}">${title}</button>`).join("")}</div>`;
  const n=a.rows.length, episodes=new Set(a.rows.map(d=>d.episode)).size;
  const live=a.live;
  host.innerHTML=`<div class="lab-row"><div><h3 id="eventTitle">Model disagreement analysis</h3>
    <p>Fixed decision sample · ${date(a.start)} – ${date(a.through)} · Independent of the test window</p></div>
    <span class="research-scope">Reconstructed Backtest</span></div>
    <div class="study-stat"><strong>${n} of ${a.total}</strong><span>${reportFmt(n/a.total*100)}% of month-ends · ${episodes} episodes</span></div>
    <div class="lab-row">${options("cluster","Grouping",[[false,"All "+n+" month-ends"],[true,"Grouped by market episode"]])}
      ${options("horizon","Forward horizon",[[1,"1M"],[3,"3M"],[6,"6M"]])}</div>
    ${options("filter","Decisions",[['all','All'],['shadow','Low-Turnover higher'],['base','Month-End higher'],['bw','Month-End won'],['sw','Low-Turnover won']])}
    <p id="eventTotal" aria-live="polite"></p><div id="eventCards"></div>
    <p>Δ = Low-Turnover − Month-End. Positive means Low-Turnover led. Drawdown reduction is Low-Turnover’s best improvement in maximum drawdown. Upside missed measures the largest gap in positive returns, counting a loss as zero upside. Both are measured in basis points.</p>
    <div class="event-scroll" tabindex="0" role="region" aria-label="Model disagreement ledger"><table><thead><tr><th scope="col">Decision date</th><th scope="col">Month-End / Low-Turnover</th><th scope="col">SPY vs. 200-day avg · EP</th><th scope="col">1M · Month-End / Low-Turnover</th><th scope="col">3M · Month-End / Low-Turnover</th><th scope="col">3M max drawdown<br>Month-End / Low-Turnover</th></tr></thead><tbody id="eventTable"></tbody></table></div>
    <p>Each window runs from the next trading close to the corresponding execution close 1, 3 or 6 decisions later. Both models follow their own subsequent signals. Returns through ${date(a.returnsThrough)}. Pending windows are excluded. Ties remain in the denominator.</p>
    <p>Consecutive disagreements form one episode. The first decision sets its direction, filter and forward results. Open the group to inspect later dates. Windows can overlap. These comparisons are descriptive and do not establish a predictive advantage.</p>
    <section class="oos"><span class="research-scope">Prospective Model-Only Ledger (Jan 2027+)</span><div class="lab-row"><h4>2027 evaluation · Pre-registered Dec 27, 2026</h4><strong>2027 live disagreements observed &nbsp; ${live?live.count:"Unavailable"}</strong></div>
      <p><b>Month-End remains the sole governing model through 2027.</b> Low-Turnover is a research comparison only. No result automatically changes policy.</p>
      <ol><li>Require the full 2027 out-of-sample year and all 12 paired, verified month-end decisions before judging. Missing or unresolved records defer evaluation.</li>
      <li>First compare maximum drawdown and losses during declines. A higher compound annual growth rate cannot offset worse downside protection.</li>
      <li>Then compare compound growth, turnover and sensitivity to trading costs and taxes. Report uncertainty and episode count. No personal tax assumptions enter the archive.</li></ol>
      <small>Day zero · Dec 31, 2026 · 0 disagreements. ${live?live.observed+" / 12 verified decision pairs through "+date(live.through)+(live.observed<live.examined?" · Incomplete coverage":""):"Verification unavailable. No live inference."}</small></section>`;
  host.onclick=e=>{
    const b=e.target.closest("button[data-set]");
    if(!b)return;
    const {set,value}=b.dataset;
    if(set==="cluster")cluster=value==="true";
    if(set==="horizon")horizon=Number(value);
    if(set==="filter")filter=value;
    drawStudy();
  };
  drawStudy();
}
document.addEventListener("hq-theme-change",drawStudy);
