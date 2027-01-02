// Same observation on both layouts. Only this browser's dated observations
// establish a transition. Never promote a gap, initial load or correction.
const regimeView720 = (() => {
  const ui=hqParts, key="hq_regime_720";
  const names={shock:"Core-green shock radar",stress:"Washout or macro shock",hedge:"Treasury hedge"};
  const normal=new Set(["Calm","Neutral","Muted","Quiet","Incomplete"]);
  const copy={
    Muted:"Core takes precedence when fewer than two tests pass.",
    "Air pocket":"High volatility, wider credit spreads and lagging stocks point to three-week pullback risk.",
    "Chop watch":"Volatility is elevated while the average stock trails the index.",
    Calm:"Neither short-term shock pattern is active.",
    "Macro shock":"Real yields rose sharply, with confirmation from the dollar, bond volatility or credit.",
    "Defensive sequence":"Utilities led industrials before stocks broke below their 200-day average.",
    "Washout bounce":"Most sectors and small caps are weak without a real-yield or bond volatility shock.",
    Neutral:"No macro shock, defensive sequence or equity washout is active.",
    "Bond hedge risk":"Long Treasuries may offer less protection if stocks fall.",
    Quiet:"Neither Treasury hedge risk pattern is active.",
    Incomplete:"The necessary observations are incomplete."
  };
  const detail={
    "Air pocket":"The supplied historical study reports a 64% rate of losses of at least 5% within 21 sessions, 5.4 times usual.",
    "Chop watch":"The study reports volatility spikes in 33% of 30 observations over 21 sessions, 3.7 times usual.",
    "Macro shock":"The study reports average 63-session stock returns of −4% to −7%, with 3.8 to 4.1 times the drawdown rate.",
    "Defensive sequence":"The study reports a 58% drawdown rate over 63 sessions, versus 13% in reverse order.",
    "Washout bounce":"The study reports an 82% rebound rate over 63 sessions and an average return of +7.1%.",
    "Bond hedge risk":"The study reports a 73% chance of a 5% long Treasury loss over 63 sessions and 5.7 times the usual joint loss rate."
  };
  const checks={
    shock:[["core_green","Both Core tests pass"],["baa_wide","Baa spread above its 252-session average"],["vix_elev","VIX above 20"],["rsp_lag","Equal weight trails the index"],["xly_lag","Discretionary trails staples"],["iwm_lag","Small caps trail the index"]],
    stress:[["dfii10_shock","Real yield up at least 50 bps"],["dxy_surge","Dollar index up at least 5%"],["move_spike","Bond volatility above its 80th percentile"],["credit_red","Core credit failing"],["def_seq_lead","Defensive rotation before a trend break"],["eq_washout","Broad sector and small-cap washout"]],
    hedge:[["dxy_six","Dollar index up at least 6%"],["gold_above","Gold above its 200-day average"],["bond_gold","Treasury and gold correlation above 0.25"],["dfii10_shock","Real yield up at least 50 bps"]]
  };
  let memory={}, persistent=true, cache, active;
  function advance(old,data){
    const day=data.day, i=indexByDay.get(day), previous=indexByDay.get(old?.day);
    if(!data.transition||data.status!=="Ready"||i==null||previous>i)return old;
    const prior=previous===i?old.before:old;
    const before={day:prior?.day,records:prior?.records,last:prior?.last};
    const out={day,before,records:{},last:{...old?.last}};
    for(const [k,state] of Object.entries(data.states)){
      if(!Object.hasOwn(names,k)||!Object.hasOwn(copy,state)||state==="Incomplete")continue;
      const p=before.records?.[k], consecutive=indexByDay.get(before.day)===i-1;
      const same=consecutive&&p?.state===state&&indexByDay.has(p.onset);
      const id=k+"."+state, last=indexByDay.get(out.last[id]);
      const changed=p&&consecutive&&!same&&!normal.has(state);
      const event=!!changed&&(previous===i?old.records?.[k]?.state===state&&old.records[k].event===true:
        last==null||i-last>=21);
      if(event)out.last[id]=day;
      out.records[k]={state,onset:same?p.onset:day,exact:same?p.exact:!!(p&&consecutive),event};
    }
    return out;
  }
  function observe(data){
    try{if(persistent)memory=JSON.parse(localStorage.getItem(key)||"{}")||{};}catch{persistent=false;}
    memory=advance(memory,data);
    try{if(persistent)localStorage.setItem(key,JSON.stringify(memory));}catch{persistent=false;}
    return memory.day===data.day&&data.transition?memory.records||{}:{};
  }
  function render(data,records={}){
    const ready=data.status==="Ready";
    const tile=k=>{
      const state=data.states?.[k]||data.status;
      const r=records[k], days=r?indexByDay.get(data.day)-indexByDay.get(r.onset)+1:0;
      const note=days>0?(r.exact?"Since ":"Observed from ")+ui.day(r.onset)+" · "+days+" session"+(days===1?"":"s"):"";
      const basis=copy[state]||"Waiting for a complete, dated reading.";
      const row={name:names[k],value:state,basis,note,tone:ready&&!normal.has(state)?"watch":""};
      if(!data.legs)return ui.row(row);
      return ui.fold({...row,key:"regime-"+k},ui.facts(checks[k].map(([id,label])=>
        [label,data.legs[id]===true?"Yes":data.legs[id]===false?"No":"Unknown"])),
        detail[state]?ui.soft(detail[state]+" Historical context only. HQ has not independently replicated this estimate."):"");
    };
    const fresh=Object.values(records).filter(r=>r.event);
    const summary=ready?ui.soft("Open a reading to see which conditions are present."):
      ui.soft(data.status==="Data stale"?"An input is too old. Changes are paused.":"Changes pause until the required close and inputs are available.");
    const when=data.day?ui.day(data.day)+" close · ":"";
    return ui.page({view:"regime",title:"Market stress radar",intro:when+"0% allocation weight · Context only"},
      summary,ui.columns(ui.section("Short-term risk",tile("shock")),ui.section("Market stress",tile("stress"),tile("hedge"))),
      fresh.length?ui.section("New at this close",ui.list(fresh.map(r=>r.state))):"",
      ready?ui.soft("Each new state appears in the feed at most once every 21 sessions. Timing starts with consecutive closes observed on this device."):"",
      data.as_of?ui.section("Evidence",ui.fold({key:"regime-evidence",name:"Dates and method",value:" ",basis:"Sources, lookbacks and thresholds"},
        ui.facts(Object.entries(data.as_of).map(([k,d])=>[k+" · "+data.sources[k],ui.day(d)])),
        data.missing?.length?ui.soft("Check required for "+data.missing.join(", ")+"."):"",
        data.measures?ui.facts([["Sectors above average",data.measures.sectors==null?"Unknown":data.measures.sectors+" of 9"],["Real yield change",data.measures.real_bps==null?"Unknown":ui.number(data.measures.real_bps,0)+" bps"],["Dollar change",data.measures.dollar_pct==null?"Unknown":ui.number(data.measures.dollar_pct)+"%"],["Bond and gold correlation",ui.number(data.measures.bond_gold_corr)]]):"",
        ui.list(["Core uses the two sealed month-end model tests at this close. The first radar is muted unless both pass.",
          "Fund returns include distributions. Leadership and correlation use 63 sessions. A washout requires at most one sector above its 50-session average and a drop of more than 8% in the small-cap to S&P 500 ratio.",
          "Real yields and the dollar use 126 sessions. Bond volatility compares with the preceding 756 sessions.",
          "A fresh 5% relative drop in industrials versus utilities must precede a new 200-day break by 5 to 30 sessions. The break stays in view for 21 sessions.",
          "Treasury risk needs a strong dollar and firm gold, or rising real yields and positive bond–gold correlation above the threshold."]))):"",
      ui.more(ui.link("Signal board","signals/matrix"),ui.link("Attention feed","signals/crossings"),ui.link("Home","today")));
  }
  function eligible(b){
    const s=b?.s;
    return s&&s.settled&&s.agree&&!s.blocked&&!s.shadow&&!s.replay&&!sim&&
      bundle?.day===s.day&&!bundle.offline&&!bundle.suspended&&!quarantineReason;
  }
  function page(b){
    if(!eligible(b))return render({status:"On hold"});
    return ui.page({view:"regime",title:"Market stress radar",intro:"Checking the verified close…"});
  }
  // Shared by this page and the signal board. Anything that does not match the
  // close on screen is on hold.
  async function load(b){
    const day=b.s.day;
    let data;
    try{
      if(cache?.day===day&&cache.until>Date.now())data=cache.data;
      else{
        if(!active)active=fetch("/api/research/regime-radar",{cache:"no-store",signal:AbortSignal.timeout(28000)})
          .then(r=>r.ok?r.json():null).finally(()=>{active=null;});
        data=await active;
        if(data?.day===day)cache={day,data,until:Date.now()+300000};
      }
    }catch{}
    const x=b.today?.crossing;
    return !data||data.day!==day||data.weight!==0||data.changes_the_share!==false||
      !data.core||x&&(data.core.trend!==x.trend?.pass||data.core.credit!==x.credit?.pass)?{status:"On hold"}:data;
  }
  const about=state=>({copy:copy[state],detail:detail[state]});
  const condition=id=>Object.values(checks).flat().find(([k])=>k===id)[1];
  async function mount(shell,b){
    const node=shell.querySelector('[data-view="regime"],[data-view="crossings"]');
    if(!node||!eligible(b))return;
    const day=b.s.day, data=await load(b);
    if(!node.isConnected||!eligible(b)||lastBoard?.s.day!==day)return;
    const records=data.status==="Ready"?observe(data):{};
    if(node.dataset.view==="crossings"){
      const fresh=Object.values(records).filter(r=>r.event);
      const link=node.querySelector('a[href="#signals/regime"]');
      if(link)link.textContent="Market stress radar"+(fresh.length?" · "+fresh.map(r=>r.state).join(", "):"");
    }else{
      const temp=document.createElement("div");
      temp.innerHTML=render(data,records);
      const html=temp.firstElementChild.innerHTML;
      if(node.innerHTML!==html){
        const restore=ui.keepOpen(node);
        node.innerHTML=html;
        restore();
      }
    }
  }
  return {page,mount,render,advance,load,observe,eligible,about,condition};
})();
