// This feed consumes the existing closed-session radar. Never observe the
// indicative tape, replay, comparisons, simulations or a suspended decision.
const attentionFeed = (() => {
  const ui = hqParts, storageKey = "hq_crossings_v1";
  const keys = Object.keys(attentionLines), stages = ["Calm","Near","Active"];
  const path = "signals/crossings";
  let memory = {}, persistent = true, fresh = [];
  const read = () => {
    try {
      if (persistent) {
        const raw = JSON.parse(localStorage.getItem(storageKey) || "{}");
        memory = raw && indexByDay.has(raw.day) && Array.isArray(raw.seen) &&
          raw.seen.every(v=>typeof v==="string") && raw.records ? raw : {};
      }
    } catch { persistent = false; }
    return memory;
  };
  const write = data => {
    if (JSON.stringify(data) === JSON.stringify(memory)) return;
    memory = data;
    try { if (persistent) localStorage.setItem(storageKey, JSON.stringify(data)); }
    catch { persistent = false; }
  };
  function inspect(b, rows) {
    const s = b.s, day = s.day, idx = indexByDay.get(day);
    const valid = !s.blocked && s.settled && s.agree && !s.shadow && !s.replay &&
      !sim && bundle?.day===day && !bundle.offline && !bundle?.suspended && !quarantineReason && idx > 0;
    const all = rows || thresholdRadar.snapshot(b);
    const cached = read(), priorDay = dates[idx - 1];
    const live = valid && !(cached.day > day);
    const state = {day, records:{}, seen:[]};
    const events = [], items = [];
    for (const key of keys) {
      const row = all.find(r=>r.key===key), r = row?.reading;
      const value = live && row?.m && !row.provisional && !row.historical &&
        (!row.proof || row.proof.eligible === true) ? row.values[0] : null;
      const level = attentionLevel(key, value);
      items.push({key, value, level});
      if (!live) continue;
      const then = r?.previousDate === priorDay ? r.then : null;
      const record = advanceAttention(key,day,priorDay,value,then,cached.records?.[key]);
      if (!record) continue;
      state.records[key] = record;
      const e = record.last?.event;
      if (!e || level === null || e.level !== level || !Number.isFinite(e.value) ||
          e.id !== [key,e.day,level].join(".") || !indexByDay.has(e.day) || e.day>day) continue;
      if (!cached.seen?.includes?.(e.id)) events.push({...e,key,age:idx-indexByDay.get(e.day)});
    }
    if (live) {
      // Keep acknowledgements through intermediate, incomplete redraws.
      state.seen = (Array.isArray(cached.seen) ? cached.seen : []).filter(id=>
        id.split(".")[1] === day || keys.some(k=>state.records[k]?.last?.event?.id === id));
      write(state);
    }
    const q = all.find(z=>z.key==="privateMoney");
    const equity = live && q && !q.historical && !q.provisional ? q.cycleElevated : null;
    // The latest available macro releases can support a dated checklist even
    // when they are ineligible for alerts. Never enter them in the event store.
    const cycleKeys=["TOTCI","DRTSCILM","privateMoney"];
    const checklist=cycleKeys.map(k=>{
      const item=items.find(r=>r.key===k);
      const flag=k==="privateMoney"?equity:item?.level==null?null:item.level===2;
      if (flag!=null) return {flag};
      if (!live || ["DISPUTED","STALE_HALTED","QUARANTINED"].includes(all.find(z=>z.key===k)?.proof?.state))return {};
      const obs=homeView.observation(s,k);
      if(!obs?.displayOnly || !Number.isFinite(obs.n))return {};
      if(k==="privateMoney" && !obs.source?.includes("NCBEILQ027S"))return {};
      return {flag:k==="privateMoney"?obs.n>=8.5:attentionLevel(k,obs.n)===2,date:obs.date};
    });
    const count = n=>items.filter(x=>x.level===n).length;
    const available = items.filter(x=>x.level!=null).length;
    return {day, live, events, items, checklist, available,
      counter: !live ? "Awaiting verified close" : !available ? "Thresholds unavailable" :
        count(2)+" Active · "+count(1)+" Near"+(available<keys.length?" · "+available+" of "+keys.length:"")};
  }

  const pill = data => ui.choices("Threshold counter",[[data.counter, path]]);
  const line = (key,value) => {
    const [,,trigger,unit] = attentionLines[key];
    const amount = key==="TOTCI" ? -value : value;
    const mark = n=>String(+n.toFixed(4)).replace(/^-/,"−")+unit;
    return mark(amount)+" vs "+(trigger===0?"< ":"≥ ")+mark(trigger);
  };
  function row(e) {
    const [name] = attentionLines[e.key];
    const age = e.age===0 ? "This close" : e.age===1 ? "1 close ago" : e.age+" closes ago";
    return ui.row({name, value:line(e.key,e.value), basis:age+" · "+stages[e.from]+" → "+stages[e.level],
      note:(e.key==="trend"||e.key==="credit"?"50":"0")+"% weight",tone:"watch",to:path+"/"+e.key}) +
      '<button class="hm-link" type="button" data-ack="'+esc(e.id)+'" aria-label="Acknowledge '+esc(name)+'">Acknowledge</button>';
  }
  function body(d) {
    if (!d.live) return ui.soft("Crossings resume after close verification.");
    return (d.available<keys.length?ui.soft("Partial coverage · "+d.available+" of "+keys.length+" thresholds available."):"")+groupAttention(d.events).map(group=>group.length===1?row(group[0]):
      ui.fold({key:"shock-"+group[0].day,name:"Shared Shock: "+group.length+" readings crossed",value:ui.day(group[0].day)},
        ui.soft("Related market moves on the same close can reflect a single shock."),group.map(row))).join("") +
      (!persistent ? ui.soft("Storage unavailable. Acknowledgements last only on this page.") : "");
  }
  const label = d => !d.live || !d.available ? "Attention feed paused" : d.events.length ?
    d.events.length+" fresh crossing"+(d.events.length===1?"":"s") :
    "All clear — 0 fresh crossings";
  function drawer(d) {
    return ui.fold({key:"attention-feed",name:d.events.length?"Attention feed":label(d),value:d.events.length?label(d):" "},
      body(d),ui.soft("Only new crossings appear here. A reading can stay active after acknowledgement."),pill(d));
  }
  function cycle(d) {
    const checks=d.checklist, known=checks.filter(c=>typeof c.flag==="boolean").length;
    return ui.section("Capital cycle · 0% weight",
      ui.soft(checks.filter(c=>c.flag).length+" of 3 active"+(known<3?" · "+(3-known)+" unavailable":"")),
      ui.facts(["Business loan growth · 5 pp off peak","Banks tightening · 20% net","Corporate equity liabilities · annual growth ≥ 8.5%"]
        .map((n,i)=>[n, checks[i].flag==null?"Unavailable":(checks[i].flag?"Yes":"No")+
          (checks[i].date?" · "+ui.day(checks[i].date):"")])),
      checks.some(c=>c.date)?ui.soft("Dated releases are for reference only. They cannot trigger a crossing."):"");
  }
  function page(b, key) {
    const rows = thresholdRadar.snapshot(b), d = inspect(b,rows);
    const list = d.items.filter(r=>!key||key===r.key).map(r=>{
      const [name,near,trigger,unit] = attentionLines[r.key], z = rows.find(x=>x.key===r.key);
      const weight = trigger===0?"50%":"0%";
      return ui.section(name,ui.facts([["Reading",r.level===null?"Unavailable":line(r.key,r.value)],
        ["Near", trigger===0?"0 to "+near+unit:(r.key==="DRTSCILM"?"> ":"≥ ")+near+unit+" to < "+trigger+unit],
        ["Threshold state",stages[r.level]||"Unavailable"],["Model weight",weight]]),
        r.key==="credit"?ui.soft("Exactly zero is near the line. Credit passes the model test only above zero."):
        r.key==="TOTCI"?ui.soft("Percentage points below the prior one-year peak in annual growth."):"",
        z?.reading?ui.link("See "+name.toLowerCase()+" evidence","signals/reading/"+r.key):
        ui.link("See release dates","signals/capital"));
    });
    return ui.page({view:"crossings",title:key?"Factor detail":"Attention feed",intro:ui.day(d.day)+" close · "+d.counter},
      key?ui.link("Attention feed",path):ui.section(label(d),body(d)),
      ui.columns(list),key?"":cycle(d),
      ui.soft("Three consecutive calm closes reset a crossing. These observations have no extra allocation weight."),
      ui.more(ui.link("Market stress radar","signals/regime"),ui.link("Factors","signals"),ui.link("Threshold Radar","signals/thresholds")));
  }
  function update(b) {
    const data = b && !b.s.replay && !b.s.shadow && !sim ? inspect(b) : null;
    fresh = data?.events || [];
    const root = document.documentElement, count = String(fresh.length);
    if (root.dataset.crossings !== count) root.dataset.crossings=count;
  }
  function acknowledge(id) {
    if (!fresh.some(e=>e.id===id)) return;
    const data=read();
    if (data.records?.[id.split(".")[0]]?.last?.event?.id!==id) return;
    write({...data,seen:[...new Set([...(data.seen||[]),id])]});
  }
  return {inspect,pill,drawer,page,cycle,update,acknowledge,storageKey};
})();
