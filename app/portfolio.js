// Intentionally ephemeral. Only percentages enter this calculator.
function wholeImpact(weight,share){
  const stocks=weight*share/100;
  return [stocks,weight-stocks,100-weight];
}
const impactUI=(()=>{
  let weight=20,state;
  const host=document.getElementById("translator");
  const percent=x=>x.toFixed(1)+"%";
  function paint(){
    const {share,preview,plain,pending,paused}=state;
    const output=$("impactNumbers");
    const enabled=Number.isFinite(share);
    const show=enabled&&!paused&&Number.isFinite(preview);
    const delta=show?(preview-share)*weight/100:null;
    $("sleeveAmount").textContent=weight+"%";
    $("sleeve").value=weight;
    host.querySelectorAll("[data-weight]").forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset.weight)===weight)));
    if(plain){
      if(!enabled){output.textContent="The official target is unavailable. The example will return when the target is known.";return;}
      const sizes=wholeImpact(weight,share);
      const labels=["Stocks in this part","Treasury bills in this part","Rest unchanged"];
      output.innerHTML=`<div class="impact-caption">${paused?"Prior":"Official"} stock target · ${share}%</div>
       <div class="impact-bar" aria-hidden="true">${sizes.map(n=>`<span style="width:${n}%"></span>`).join("")}</div>
       <div class="impact-key">${sizes.map((n,i)=>`<span><i></i>${labels[i]} <b>${percent(n)}</b></span>`).join("")}</div>
       <p>${weight===100?"The whole example portfolio follows the model.":"Only this "+weight+"% part follows the model. The other "+(100-weight)+"% can contain its own stocks or bonds."}</p>`;
      return;
    }
    output.innerHTML=`<table><thead><tr><th>Equity target</th><th>Stocks</th><th>T-bills</th><th>Unchanged</th></tr></thead><tbody>${[100,50,0].map(t=>
      `<tr class="${share===t?'current-row':''}"><th scope="row">${t}% ${t===share?(paused?"· Prior":"· Active"):""} ${show&&preview===t?(pending?"· Pending":"· Preview"):""}</th>${wholeImpact(weight,t).map(n=>`<td>${percent(n)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <p>One model step = ±${(weight/2).toFixed(1)} pp of portfolio equity. ${show?`Active → ${pending?"pending":"month-end preview"} <b>${delta>0?"+":""}${delta.toFixed(1)} pp</b>`:"Delta withheld pending reliable inputs."}</p>`;
  }
  return (s,plain,paused)=>{
    host.hidden=false;
    state={share:s.share,preview:s.pending?.share??s.r.projected_share_pct,plain,paused,pending:!!s.pending};
    if(!host.firstChild){
      host.innerHTML=`<div class="impact-form"><h2 id="impactTitle"></h2><label for="sleeve"><span id="sleeveLabel"></span><output id="sleeveAmount" for="sleeve"></output></label>
      <input type="range" id="sleeve" min="5" max="100" step="5" value="20">
      <div class="study-choice" role="group" aria-label="Portfolio portion">${[10,20,50,100].map(n=>`<button type="button" data-weight="${n}">${n}%</button>`).join("")}</div></div><div id="impactNumbers" aria-live="polite"></div>`;
      $("sleeve").oninput=e=>{weight=Number(e.target.value);paint()};
      host.onclick=e=>{
        const b=e.target.closest("[data-weight]");
        if(b){weight=Number(b.dataset.weight);paint()}
      };
    }
    $("impactTitle").textContent=plain?"How much of the whole portfolio?":"Whole-portfolio impact · Month-End";
    $("sleeveLabel").textContent=plain?"Example share following the model":"Illustrative sleeve weight";
    paint();
  };
})();

// A mark contains exactly one public market reading. No sleeve data is saved.
const reviewMark=(()=>{
  const store="hq_reviewed_close_63";
  let mark=null,undo,disabled=false;
  try{
    const item=JSON.parse(localStorage.getItem(store));
    if(item&&indexByDay.has(item.day)&&[0,50,100].includes(item.share)&&
        Number.isFinite(item.trend)&&Number.isFinite(item.credit))mark=item;
  }catch{disabled=true}
  const area=document.createElement("div");
  area.id="reviewChange";
  document.getElementById("living").append(area);
  function update(s,plain){
    area.hidden=!plain;
    if(!plain)return;
    const risk=inDoubt(s);
    const can=s.settled&&s.agree&&!risk&&s.share!=null;
    const marked=mark&&mark.day===s.day&&mark.serial===s.serial;
    area.replaceChildren();
    const text=document.createElement("span");
    if(marked)text.textContent="Reviewed on this device · "+briefDate(mark.day);
    else if(mark&&mark.day<=s.day&&!risk){
      text.textContent="Since your "+briefDate(mark.day,false)+" review, "+plainChange(s,mark)+".";
    }else text.textContent=can?"Review saved only on this device when you choose.":"Marking is available after both sources confirm the close.";
    area.append(text);
    const button=(title,action)=>{
      const b=document.createElement("button");b.type="button";b.textContent=title;
      b.onclick=()=>{
        try{
          const next=action();
          if(next)localStorage.setItem(store,JSON.stringify(next));else localStorage.removeItem(store);
          mark=next;
        }catch{disabled=true}
        update(s,plain);area.querySelector('button')?.focus({preventScroll:true});
      };
      area.append(b);
    };
    if(disabled){text.textContent="Review memory unavailable on this device.";return}
    if(can&&!marked)button("Mark reviewed",()=>{
      undo=mark;return {day:s.day,serial:s.serial,share:s.share,trend:s.r.trend_diff,credit:s.r.credit_bps};
    });
    if(undo!==undefined)button("Undo",()=>{const previous=undo;undo=undefined;return previous});
  }
  return update;
})();
function applyExperience(s,plain){
  sharedLabels(plain);
  if(plain)plainSurface(s,breadth?.count??null);
  else for(const id of ["trend","credit","gate","audit","move","calendar","breadth"]){
    if($(id).title.endsWith("How this works"))$(id).removeAttribute("title");
  }
  reviewMark(s,plain);
  // A shadow comparison is never the basis of a portfolio illustration.
  const base=s.shadow?snapshotBrief(viewOf(bundle,"base_me",now()),bundle,eod,now()):s;
  impactUI(base,plain,inDoubt(base));
}
