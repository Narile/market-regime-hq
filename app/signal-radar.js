// Quant Home only. Read the edition for this exact verified close.
const signalView730=(()=>{
  const ui=hqParts, note="Observational context only · 0% allocation weight.";
  const evidence="Historical rates supplied with the study. They have not been independently replicated here.";
  const paused="Signal Radar paused. No verified edition for this close.";
  const catalogue=/*signal-catalogue*/[];
  const waiting=()=>'<details data-sr-list data-sr-tone="amber"><summary><b>Signal Radar</b><span>Awaiting a verified close</span></summary>'+
    ui.soft(paused)+ui.soft("The radar runs after the final evening check when both price sources agree. "+note)+
    ui.points(catalogue.map(([name,days,pending])=>[name,pending?"Definition pending":days+" sessions · Awaiting data"]))+"</details>";
  const slot=verified=>'<section data-sr data-eligible="'+String(verified)+'" aria-label="Signal Radar">'+
    (verified?ui.soft("Checking Signal Radar…"):waiting())+'</section>';
  const tone=f=>f.status==="ready"?f.tone:"amber";
  const state=f=>f.status==="stale"?"Data stale — paused":f.status==="definition"?"Definition pending":
    f.status!=="ready"?"Data missing — paused":f.fired?"Active · New alert":f.active?"Active · Cooldown":"Off";
  const clock=f=>f.remaining>0?f.remaining+" sessions left":"Ready for a new episode";
  const alertText=f=>esc(f.message.replaceAll(">=","≥").replaceAll("<=","≤").replace(/(^|[\s(])-(?=\d)/g,"$1−"));
  const badge=f=>f.stats.lift_multiplier.toFixed(1)+"×";
  function plot(f,large=false){
    const h=large?110:68;
    let lines="",points=[];
    function flush(){
      if(!points.length)return;
      const start=points[0][0], end=points.at(-1)[0], path=points.map(p=>p.join(",")).join(" ");
      if(points.length>1)lines+='<polygon points="'+start+','+h+' '+path+' '+end+','+h+'" fill="currentColor" opacity=".14"/>'+
        '<polyline points="'+path+'" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2" vector-effect="non-scaling-stroke"/>';
      lines+='<circle cx="'+end+'" cy="'+points.at(-1)[1]+'" r="3" fill="currentColor"/>';
      points=[];
    }
    f.levels.forEach((v,i)=>{
      if(!Number.isFinite(v)){flush();return;}
      points.push([4+i*4,Math.round((h-4-v/100*(h-8))*10)/10]);
    });
    flush();
    return '<svg viewBox="0 0 256 '+h+'" aria-hidden="true">'+
      '<path d="M4 '+h/2+'H252" stroke="currentColor" stroke-dasharray="5 4" opacity=".75"/>'+lines+'</svg>';
  }
  function inspect(f,day){
    const s=f.stats;
    const bar=(label,n)=>'<div data-sr-bar><span>'+label+'</span><b>'+n+'%</b><i style="width:'+n+'%"></i></div>';
    const title=f.fired?"Alert at this close":f.active?"Active during cooldown":"Study alert if triggered";
    dialog(f.name,'<div class="hm-sheet" data-sr-tone="'+tone(f)+'">'+ui.soft(ui.day(day)+" · "+state(f)+" · "+f.horizon+" sessions")+
      plot(f,true)+ui.soft("63 sessions · 0 to 100. The dashed line marks the threshold at 50. Gaps are unavailable readings. This scale shows distance from the rule threshold.")+
      ui.facts([["Last alert",f.fired_date?ui.day(f.fired_date,{year:"numeric",month:"short",day:"numeric"}):"None in window"],
        ["Cooldown",clock(f)]])+
      ui.section(title,"<p>"+alertText(f)+"</p>",ui.soft(note))+
      ui.section("Historical comparison",ui.soft(f.outcome),bar("After the signal",s.hit_rate_pct),bar("Base rate",s.base_rate_pct),
        ui.facts([["Study period",s.window],["Relative rate",badge(f)],["Episodes",s.n_episodes],["Holm-adjusted p",s.p_holm]]),ui.soft(evidence))+
      ui.section("Rule",'<code data-sr-formula></code>')+'</div>');
    document.querySelector("#dialogBody [data-sr-formula]").textContent=f.formula;
  }
  function render(report){
    const fs=report.families, fresh=fs.filter(f=>f.fired), active=fs.filter(f=>f.active), gaps=fs.filter(f=>f.status!=="ready");
    const quiet=!active.length&&!gaps.length;
    const title=quiet?"0 / 14 Firing — All Clear":(fresh.length?fresh.length+" firing":"No new alerts")+
      (active.length>fresh.length?" · "+(active.length-fresh.length)+" in cooldown":"")+(gaps.length?" · "+gaps.length+" paused":"");
    const button=(f,type,html)=>'<button type="button" data-sr-id="'+esc(f.id)+'" data-sr-type="'+type+'" data-sr-tone="'+tone(f)+'">'+html+'</button>';
    const banners=fresh.map(f=>button(f,"alert",'<b>'+esc(f.name)+'</b><strong>'+badge(f)+'</strong><span>'+alertText(f)+'</span>'+
      '<small>'+f.horizon+' sessions · Inspect</small>')).join("");
    const tiles=fs.map(f=>button(f,"tile",'<b>'+esc(f.name)+'</b>'+plot(f)+'<strong>'+state(f)+'</strong><small>'+
      (f.remaining?clock(f):f.horizon+" sessions")+'</small>')).join("");
    return banners+(fresh.length?ui.soft(evidence):"")+'<details data-sr-list data-sr-tone="'+(quiet?"green":gaps.length?"amber":"sky")+'">'+
      '<summary><b>Signal Radar</b><span>'+title+'</span></summary>'+ui.soft(ui.day(report.day)+" close · "+active.length+" active · "+(fs.length-active.length-gaps.length)+" off. "+note)+
      '<div data-sr-grid>'+tiles+'</div></details>';
  }
  function valid(report,day){
    if(report?.day!==day||report.status!=="available"||report.changes_the_share!==false||report.weight!==0||
      !Array.isArray(report.families)||report.families.length!==14)return false;
    const ids=new Set();
    return report.families.every(f=>{
      if(!f||!f.id||ids.has(f.id))return false;
      ids.add(f.id);
      return ["green","red","amber","sky"].includes(f.tone)&&["ready","definition","stale","missing"].includes(f.status)&&
        (f.status==="ready"?typeof f.active==="boolean"&&Number.isFinite(f.level):f.active===null&&f.level===null)&&
        typeof f.fired==="boolean"&&(!f.fired||f.active)&&Number.isInteger(f.remaining)&&f.remaining>=0&&f.remaining<=f.horizon&&
        [21,63,126].includes(f.horizon)&&Array.isArray(f.levels)&&f.levels.length===63&&f.levels.at(-1)===f.level&&
        f.levels.every(x=>x===null||Number.isFinite(x)&&x>=0&&x<=100)&&
        [f.stats?.hit_rate_pct,f.stats?.base_rate_pct].every(n=>Number.isFinite(n)&&n>=0&&n<=100)&&Number.isFinite(f.stats?.lift_multiplier);
    });
  }
  function closeValid(r,day){
    if(!day||r?.status!=="close"||r.day!==day||r.alerts!==false||r.changes_the_share!==false||r.weight!==0||
       !["matched","delayed"].includes(r.secondary)||!Array.isArray(r.families)||r.families.length!==14||
       !Array.isArray(r.sources)||!r.sources.every(s=>s&&typeof s.symbol==="string"&&typeof s.source==="string"&&
       (s.day===null||/^\d{4}-\d\d-\d\d$/.test(s.day)&&s.day<=day)))return false;
    const ids=new Set();
    return r.families.every(f=>{
      const expected=catalogue.find(x=>x[3]===f?.id);
      if(!expected||ids.has(f.id)||f.name!==expected[0]||f.horizon!==expected[1]||!Array.isArray(f.missing)||
         !f.missing.every(x=>typeof x==="string")||expected[2]!== (f.status==="definition"))return false;
      ids.add(f.id);
      return f.status==="ready"?typeof f.active==="boolean"&&!f.missing.length:
        ["stale","missing","definition"].includes(f.status)&&f.active===null;
    });
  }
  function closeView(r){
    const families=r.families, on=families.filter(f=>f.active===true), off=families.filter(f=>f.active===false);
    const count=on.length+" active · "+off.length+" off · "+(families.length-on.length-off.length)+" paused";
    const row=f=>{
      const pending=f.status==="definition";
      return ui.row({name:f.name,value:pending?"Pending":f.status==="stale"?"Stale":
        f.status==="missing"?"Unavailable":f.active?"Active":"Off",
        basis:pending?"Definition needed":f.missing.length?f.missing.join(", "):f.horizon+" sessions",
        tone:f.active===null?"amber":f.active?"sky":""});
    };
    const feed=r.secondary==="delayed"?"Yahoo cross-check delayed.":"Price checks matched.";
    const sources=r.sources.filter(s=>s.day).map(s=>[s.symbol,s.source+" · "+ui.day(s.day)]);
    return '<details data-sr-list data-sr-tone="sky"><summary><b>Signal Radar · '+ui.day(r.day)+'</b><span>'+count+'</span></summary>'+
      ui.soft("Tiingo confirmed the close. "+feed+" These readings do not issue alerts or change cooldowns.")+
      ui.soft("Active means the rule was met at the close. Off means it was evaluated and was not met. "+note)+
      [...on,...off,...families.filter(f=>f.active===null)].map(row).join("")+
      '<details><summary class="hm-row"><b>Sources and dates</b><span>View</span></summary>'+
      ui.soft("Economic data use the prior trading day and can lag by up to two sessions.")+
      ui.facts(sources)+'</details></details>';
  }
  async function loadReport(){
    const get=async path=>{
      const r=await fetch(path,{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});
      return r.ok?r.json():null;
    };
    const report=await get("/api/research/signal-radar");
    if(report?.status!=="unavailable"||report.weight!==0||report.changes_the_share!==false)return report;
    return get("/api/research/signal-close");
  }
  const pending=new Map();
  let last=null,openDay=null;
  async function mount(root,b){
    const el=root.querySelector("[data-sr]");
    if(!el||!homeChosen()||el.dataset.eligible!=="true")return;
    const day=b.s.day;
    const show=report=>{
      if(!el.isConnected||!homeChosen()||el.dataset.eligible!=="true")return;
      if(!valid(report,day)&&!closeValid(report,day)){last=null;if(el.srContent!=="waiting"){el.innerHTML=waiting();el.srContent="waiting";}el.onclick=null;return;}
      last={day,id:b.s.id,report,at:performance.now()};
      display(el,report);
    };
    if(last?.day===day&&last.id===b.s.id&&performance.now()-last.at<15000)return display(el,last.report);
    if(!pending.has(day))pending.set(day,loadReport().catch(()=>null).finally(()=>pending.delete(day)));
    show(await pending.get(day));
  }
  function display(el,report){
    const day=report.day;
    const html=report.status==="close"?closeView(report):render(report);
    if(el.dataset.srDay===day&&el.querySelector("[data-sr-list]")&&el.srContent===html)return;
    el.dataset.srDay=day;
    el.srContent=html;
    el.innerHTML=html;
    const list=el.querySelector("[data-sr-list]");
    list.open=openDay===day;
    list.ontoggle=()=>{if(list.isConnected)openDay=list.open?day:null;};
    el.onclick=e=>{
      const id=e.target.closest("[data-sr-id]")?.dataset.srId;
      const f=report.families.find(x=>x.id===id);
      if(f&&report.status==="available"&&homeChosen())inspect(f,day);
    };
  }
  return {slot,mount};
})();
