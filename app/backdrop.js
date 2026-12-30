// Display-only summary. No weights, votes, or state flow back to either model.
function marketBackdrop(result, feeds, ratesAvailable = true) {
  const current = x => x && !x.halted && x.eligible!==false ? x : null;
  const small = current(feeds.small), metal = current(feeds.metal), coin = current(feeds.coin);
  const danger = result?.move_status === "DANGER" || result?.t65_gate === true;
  const volatility = danger ? "Headwind" :
    !ratesAvailable || !result?.move_status || /MISSING|UNAVAILABLE/.test(result.move_status) ? null :
    result.t11_tailwind ? "Supportive" : "Neutral";
  const breadth = small ? (small.metrics.broad_on ? "Broad" : "Narrow") : null;
  const dollar = {Q1:"Reflation", Q2:"Calm", Q3:"Global Stress", Q4:"Tightening"}[metal?.live_quad];
  const liquidity = coin ? (coin.metrics.liq_on ? "Supportive" : "Tightening") : null;
  // Q4 signals tighter conditions. Only Q3 is a dollar-and-gold stress event.
  const stressed = [danger, breadth==="Narrow", dollar==="Global Stress", liquidity==="Tightening"];
  const headwind = danger || stressed[2] || stressed.filter(Boolean).length >= 3;
  const tailwind = volatility==="Supportive" && breadth==="Broad" && liquidity==="Supportive" && dollar && !stressed[2];
  return {
    allocation_authority_pct:0,
    state:headwind ? "Headwind" : tailwind ? "Tailwind" : "Mixed",
    pillars:[
      ["Volatility & Rates",volatility], ["Small-Cap Breadth",breadth],
      ["Dollar & Gold",dollar], ["Global Liquidity",liquidity]
    ]
  };
}
function paintBackdrop(result, ratesAvailable, eligible) {
  const root=$("marketBackdrop");
  if(!root)return;
  root.hidden=!eligible || !result;
  if(root.hidden)return;
  const {state,pillars}=marketBackdrop(result,contextReadings,ratesAvailable);
  const paths={Tailwind:"M5 18 18 5M6 5h12v12",Mixed:"M3 12h18m-6-6 6 6-6 6",Headwind:"M5 5l13 13M6 18h12V6"};
  root.dataset.state=state;
  root.dataset.allocationAuthorityPct="0";
  if($("backdropState").textContent!==state)
    $("backdropState").innerHTML=glyph(paths[state],21)+state;
  $("backdropPillars").innerHTML=pillars.map(([name,value])=>{
    const tone=!value?"off":/^(Broad|Supportive|Calm)$/.test(value)?"good":
      /^(Tightening|Narrow)$/.test(value)?"watch":/^(Headwind|Global Stress)$/.test(value)?"bad":"steady";
    return '<div><dt>'+esc(name)+'</dt><dd class="'+tone+'">'+(value||"Unavailable")+'</dd></div>';
  }).join("");
}
// Use actual rendered titles so view changes, replay and feeds share the same map.
function contextLinks(){
  const menu=$("contextMap");
  if (!menu) return;
  const rows=[
    ["Overview",["marketBackdrop","audit","calendar"]],
    ["Volatility & rates",["move","gate","curve","slope"]],
    ["Participation & diversification",["breadth","smallcap","growth","triangle"]],
    ["Economic conditions",["macro10","macro11","macro12","macro13"]]
  ];
  menu.querySelectorAll("div").forEach(n=>n.remove());
  for(const [name,ids] of rows){
    const block=document.createElement("div");
    const caption=document.createElement("b");
    caption.textContent=name;block.append(caption);
    for(const id of ids){
      const node=$(id);
      const title=node?.querySelector("h2,.signal-title,.macro-top strong")?.textContent;
      if(!title||node.hidden)continue;
      const link=document.createElement("a");
      link.href="#"+id;link.textContent=title;block.append(link);
    }
    if(block.childElementCount>1)menu.append(block);
  }
}
document.getElementById("contextMap")?.addEventListener("toggle",contextLinks);
