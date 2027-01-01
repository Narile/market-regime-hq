// Signal Radar • restricted, typed expression language. Config is data, never code.
const signalRules730 = (() => {
  const numbers = new Set(("vix dfii10_63d_chg_bp rv20_pctile dxy_63d_ret spx_21d_ret dgs2_21d_chg_bp "+
    "gold_spx_63d_rel_ret spx spx_sma200 spy spy_sma200 baa10y baa10y_sma252 move_pctile "+
    "spx_sma50 t10y2y baa10y_21d_chg_bp spy_63d_ret spdrs_gt_sma50 xly_xlp_63d iwm_spy_63d").split(" "));
  const flags = new Set(["core_2of2_green","baa10y_gt_sma252","yc_uninvert_active"]);
  const requireRule = ok => { if(!ok) throw Error("Invalid Signal Radar definition"); };
  const finite = Number.isFinite;
  const unknown = reason => ({reason});
  const missing = xs => xs.find(x=>x.reason==="stale") || xs.find(x=>x.reason);
  const truth = (value,margin) => ({value,margin});
  const unit = (key,n) => key.endsWith("_bp")?25:key.endsWith("_pctile")?20:
    key==="vix"?5:(key.startsWith("baa10y")||key==="t10y2y") ? 0.3 :
    /^(spy|spx)$/.test(key)?Math.max(1,Math.abs(n)*.05):
    /_ret$|_63d$/.test(key) ? 0.05 : 1;
  const numeric = (value,key="")=>({type:"number",key,read:()=>({value})});
  function compile(input) {
    requireRule(typeof input==="string" && input.length>0 && input.length<=640);
    const s=input.trim(), pattern=/\s*(>=|<=|>|<|[+*,()]|-?\d+(?:\.\d+)?|[A-Za-z_][a-zA-Z_0-9]*)/y;
    const tokens=[];
    for(let i=0;i<s.length;){
      pattern.lastIndex=i;
      const m=pattern.exec(s);
      requireRule(m && tokens.length<150);
      tokens.push(m[1]); i=pattern.lastIndex;
    }
    let pos=0,depth=0;
    const accept=x=>tokens[pos]===x && !!++pos;
    const need=x=>requireRule(accept(x));
    const typed=(node,type)=>{requireRule(node.type===type);return node;};
    function field(key,type){
      return {type,key,read:(series,i)=>{
        const row=series[i], value=row && Object.hasOwn(row,key)?row[key]:null;
        if(type==="number"?finite(value):typeof value==="boolean"){
          return type==="flag"?truth(value,value?1:-1):{value};
        }
        return unknown(row?.errors?.[key] || "missing");
      }};
    }
    function atom(){
      const name=tokens[pos++];
      requireRule(name!==undefined);
      if(name==="("){const inner=or(); need(")"); return inner;}
      if(/^-?\d/.test(name)){ requireRule(finite(+name)); return numeric(+name); }
      if(numbers.has(name))return field(name,"number");
      if(flags.has(name))return field(name,"flag");
      if(name==="z756_composite"){
        for(const x of ["(","spx_dd",",","baa10y",",","tnx_chg",",","iwm_spy_rel",")"])need(x);
        // The source study must define the sign, horizon and scaling before use.
        return field("four_pillar_z756","number");
      }
      requireRule(name==="streak_days"||name==="count_true");
      need("(");
      const args=[typed(or(),"flag")];
      while(accept(","))args.push(typed(or(),"flag"));
      need(")");
      if(name==="streak_days"){
        const cap=Number(tokens[pos+1]);
        requireRule(args.length===1&&tokens[pos]===">="&&Number.isInteger(cap)&&cap>=1&&cap<=63);
        return {type:"number",key:name,read:(series,i)=>{
          let n=0;
          for(;n<cap;n++){
            const r=args[0].read(series,i-n);
            if(r.reason)return r;
            if(!r.value)break;
          }
          return {value:n};
        }};
      }
      requireRule(args.length>1&&args.length<=10);
      return {type:"number",key:name,read:(series,i)=>{
        const xs=args.map(a=>a.read(series,i));
        return missing(xs)||{value:xs.filter(x=>x.value).length};
      }};
    }
    function product(){
      let a=atom();
      if(tokens[pos]==="+"||tokens[pos]==="*"){
        const op=tokens[pos++], b=typed(atom(),"number");
        typed(a,"number");
        return {type:"number",key:a.key,read:(s,i)=>{
          const x=a.read(s,i),y=b.read(s,i);
          return missing([x,y])||{value:op==="+"?x.value+y.value:x.value*y.value};
        }};
      }
      return a;
    }
    function comparison(){
      const a=product(), op=tokens[pos];
      if(![">","<",">=","<="].includes(op))return a;
      pos++;typed(a,"number");
      const b=typed(product(),"number");
      return {type:"flag",read:(s,i)=>{
        const x=a.read(s,i),y=b.read(s,i), gap=missing([x,y]);
        if(gap)return gap;
        if(!finite(x.value)||!finite(y.value))return unknown("missing");
        const d=(x.value-y.value)*(op[0]===">"?1:-1);
        const delta=Math.abs(d)<=1e-12*Math.max(1,Math.abs(x.value),Math.abs(y.value))?0:d;
        const pass=op.length===2?delta>=0:delta>0;
        return truth(pass,delta/unit(a.key,y.value));
      }};
    }
    function join(read,op){
      const xs=[read()];
      while(accept(op))xs.push(read());
      if(xs.length===1)return xs[0];
      xs.forEach(n=>typed(n,"flag"));
      return {type:"flag",read:(s,i)=>{
        const values=xs.map(n=>n.read(s,i)), gap=missing(values);
        if(gap)return gap;
        return op==="AND"?truth(values.every(v=>v.value),Math.min(...values.map(v=>v.margin))):
          truth(values.some(v=>v.value),Math.max(...values.map(v=>v.margin)));
      }};
    }
    function or(){
      requireRule(++depth<=9);
      const expr=join(()=>join(comparison,"AND"),"OR");
      depth--;return expr;
    }
    const root=typed(or(),"flag");
    requireRule(pos===tokens.length);
    return series=>{
      const r=root.read(series,series.length-1);
      if(r.reason)return {status:r.reason,active:null,level:null};
      // Distance is visual only. Inclusive comparisons at equality sit on the line.
      return {status:"ready",active:r.value,level:Math.round((50+Math.atan(r.margin)*100/Math.PI)*10)/10};
    };
  }
  function parse(config) {
    const g=config?.governance, fs=config?.signal_families;
    requireRule(config?.schema_version==="7.3.0"&&config.module==="market_regime_hq_signal_radar"&&
      g?.core_engine_version==="v4.6.5"&&g.observational_allocation_weight===0&&g.pii_allowed===false&&
      Array.isArray(fs)&&fs.length===14);
    const ids=new Set(),rules=new Set();
    return fs.map(f=>{
      const s=f.stats;
      requireRule(/^[a-z][a-z0-9_]{1,80}$/.test(f.id)&&!ids.has(f.id)&&
        ["green","sky","red","amber"].includes(f.tone)&&[21,63,126].includes(f.horizon_days)&&
        f.horizon_days===f.cooldown_days&&Array.isArray(f.rule_ids)&&f.rule_ids.length>0);
      ids.add(f.id);
      for(const id of f.rule_ids){
        requireRule(/^[A-Z0-9-]{2,16}$/.test(id)&&!rules.has(id));rules.add(id);
      }
      for(const v of [f.name,f.alert_message,f.target_outcome,s?.window])
        requireRule(typeof v==="string"&&v.length>0&&v.length<=600&&!/[<>]\s*\/?[a-z]+\s*>/i.test(v));
      requireRule(Number.isSafeInteger(s.n_episodes)&&s.n_episodes>0&&finite(s.p_holm)&&s.p_holm>=0&&s.p_holm<=1&&
        finite(s.base_rate_pct)&&s.base_rate_pct>0&&s.base_rate_pct<=100&&finite(s.hit_rate_pct)&&s.hit_rate_pct>=0&&s.hit_rate_pct<=100&&finite(s.lift_multiplier)&&s.lift_multiplier>=0);
      return {config:f,read:compile(f.trigger_expression)};
    });
  }
  function evaluate(config,series,day,calendar,history=[]){
    const t=calendar.indexOf(day);
    requireRule(t>=0 && series.length>0 && series.at(-1).day===day);
    const ordered=new Map();
    for(const h of history){
      const i=calendar.indexOf(h.day);
      requireRule(i>=0&&i<t&&!ordered.has(i));
      ordered.set(i,h.families);
    }
    const families=parse(config).map(({config:f,read})=>{
      const now=read(series);
      const prior=i=>ordered.get(i)?.find(x=>x.id===f.id);
      let last=-1;
      for(let i=t-1;i>=Math.max(0,t-f.cooldown_days);i--)if(prior(i)?.fired_date===calendar[i]){last=i;break;}
      const fired=now.active===true&&(last<0||t-last>=f.cooldown_days);
      if(fired)last=t;
      const levels=Array.from({length:63},(_,k)=>{
        if(k===62)return now.level;
        const a=prior(t-62+k);
        return a?.formula===f.trigger_expression&&finite(a.level)?a.level:null;
      });
      return {id:f.id,name:f.name,tone:f.tone,horizon:f.horizon_days,message:f.alert_message,
        formula:f.trigger_expression,outcome:f.target_outcome,stats:{window:f.stats.window,hit_rate_pct:f.stats.hit_rate_pct,
          base_rate_pct:f.stats.base_rate_pct,lift_multiplier:f.stats.lift_multiplier,p_holm:f.stats.p_holm,n_episodes:f.stats.n_episodes},
        ...now,levels,fired,fired_date:last<0?null:calendar[last],remaining:last<0?0:Math.max(0,f.cooldown_days-(t-last))};
    });
    return {day,weight:0,changes_the_share:false,families};
  }
  return {compile,parse,evaluate};
})();
