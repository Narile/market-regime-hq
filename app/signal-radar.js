// Signal Radar data. Read the edition for this exact verified close.
// app/signal-board.js draws it.
const signalView730=(()=>{
  const catalogue=/*signal-catalogue*/[];
  function plot(f){
    const h=110;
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
  function valid(report,day){
    if(report?.day!==day||report.status!=="available"||report.changes_the_share!==false||report.weight!==0||
      !Array.isArray(report.families)||![14,catalogue.length].includes(report.families.length))return false;
    const ids=new Set();
    return report.families.every(f=>{
      if(!f||!catalogue.slice(0,report.families.length).some(c=>c.id===f.id&&c.horizon===f.horizon)||ids.has(f.id))return false;
      ids.add(f.id);
      return ["green","red","amber","sky"].includes(f.tone)&&["ready","definition","stale","missing","pending"].includes(f.status)&&
        (f.status==="ready"?typeof f.active==="boolean"&&Number.isFinite(f.level):f.active===null&&f.level===null)&&
        typeof f.fired==="boolean"&&(!f.fired||f.active)&&Number.isInteger(f.remaining)&&f.remaining>=0&&f.remaining<=f.horizon&&
        [21,63,84,126].includes(f.horizon)&&Array.isArray(f.levels)&&f.levels.length===63&&f.levels.at(-1)===f.level&&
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
      const expected=catalogue.slice(0,14).find(x=>x.id===f?.id);
      if(!expected||ids.has(f.id)||f.name!==expected.name||f.horizon!==expected.horizon||!Array.isArray(f.missing)||
         !f.missing.every(x=>typeof x==="string")||/z756_composite|yc_uninvert_active/.test(expected.formula)!== (f.status==="definition"))return false;
      ids.add(f.id);
      return f.status==="ready"?typeof f.active==="boolean"&&!f.missing.length:
        ["stale","missing","definition"].includes(f.status)&&f.active===null;
    });
  }
  async function loadReport(){
    const get=url=>fetch(url,{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"}).then(res=>res.ok?res.json():null);
    const report=await get("/api/research/signal-radar");
    if(report?.status!=="unavailable"||report.weight!==0||report.changes_the_share!==false)return report;
    return get("/api/research/signal-close");
  }
  const pending=new Map();
  let last=null;
  // The edition for this exact close, or null. One request at a time.
  async function load(day){
    if(last?.day===day&&performance.now()-last.at<15000)return last.report;
    if(!pending.has(day))pending.set(day,loadReport().catch(()=>null).finally(()=>pending.delete(day)));
    const report=await pending.get(day);
    if(!valid(report,day)&&!closeValid(report,day)){last=null;return null;}
    last={day,report,at:performance.now()};
    return report;
  }
  return {load,valid,plot,catalogue};
})();
