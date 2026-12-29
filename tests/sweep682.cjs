// Independent column oracle: no UI formatting, replay, threshold, scoring,
// date selection or domain function is imported by the reference calculations.
const load=require("./archive682.cjs"),fs=require("node:fs");
const h=require("../seed/history_daily_v465.json"),t=require("../seed/time-machine.json"),
 intel=require("../seed/intelligence-65.json").rows,m=require("../seed/macro-66.json").rows,
 cryptoData=require("../seed/context67.json");
const definitions=[
 ["trend","Equity trend","%","trend",n=>+(n<0)],
 ["score","Context score"," / 100","audit"],["cycle","Election cycle"," / 15","calendar"],
 ["credit","Credit health"," bps","credit",n=>+(n<=0)],["sectors","Sector participation"," / 9","breadth",n=>n<=1?2:+(n<=2)],
 ["small","Small-cap breadth","%","smallcap",n=>+(n<0)],["cyclicals","Cyclical leadership","%","growth",n=>+(n<=0)],
 ["equityVol","Volatility stress"," pts","move"],["bondVol","Bond volatility"," pts","move",n=>+(n>=15)],
 ["volatilityCurve","Volatility curve","×","curve",n=>+(n>=1)],["rv","Realized volatility","%","intelEvidence"],
 ["percentile","Volatility percentile","","intelEvidence",n=>n>=90?2:+(n>=80)],["yieldRange","10-year yield range","%","gate",n=>+(n>80)],
 ["slope","Yield curve"," bps","slope",n=>+(n<0)],["real","Real yield change"," bps","macro10",n=>n>25?2:+(n>10)],
 ["premium","Term premium change"," bps","macro10",n=>+(n>=35)],
 ["physical","Physical inflation · gold","%","macro11"],["commodities","Broad commodities","%","macro11"],
 ["dollar","Dollar trend","%","macro12"],["gold","Gold trend","%","macro12"],["btc","Global liquidity","%","macro13",n=>+(n<0)],
 ["spy_ief","Stocks / bonds","","triangle"],["spy_gld","Stocks / gold","","triangle"],["ief_gld","Bonds / gold","","triangle"],["weak","Bond return on weak days","%","triangle"]
];
const finite=Number.isFinite,equal=(a,b)=>a===b||(finite(a)&&finite(b)&&Math.abs(a-b)<1e-8);
const times=cryptoData.points;
function expected(i,shadow){
 const day=h.days[i],j=t.dates.length-h.days.length+i,source=intel[i].inputs,
 [diff,lag,anchor,stamp]=m[j],obs=t.growth[j],tri=t.triangle[j],cv=t.curve[j],g=cryptoData.gold[j];
 if(t.dates[j]!==day||intel[i].day!==day)throw Error(day);
 const capture=h.captured.find(x=>x.day===day),q=capture?.inputs;
 const trend=q?100*(q.spy/q.sma-1):100*(h.spy[i]/h.sma[i]-1);
 const tr=k=>100*((k==="hyg_adj" && h.creditAnchors[day]?.hyg_close || h[k][i+63])/(h.creditAnchors[day]?.[k]??h[k][i])-1);
 const credit=100*(q?q.hyg-.42*q.lqd:tr("hyg_adj")-.42*tr("lqd_adj"));
 const passed=q?.epPassCount??h.passes[i],lights=+(shadow?passed>=26:trend>=0)+(credit>0);
 const region=h.tnx.slice(i,i+63),low=Math.min(...region);
 const rate=q?.t65??(region.every(x=>x>0)?Math.round(1e12*(region.at(-1)-low)/(Math.max(...region)-low))/1e10:null);
 const month=+day.slice(5,7),cal=month===9?0:+day.slice(0,4)%4===3&&month<=6?15:10;
 const score=rate==null?null:[0,35,67][lights]+Math.round((month===9?0:cal+(rate<60?15:rate<=80?8:0))*[34,29,33][lights]/30);
 const macro=diff.map((n,k)=>finite(n)&&stamp[k]&&[lag[k],anchor[k]].every(x=>Number.isInteger(x)&&x>=0&&x<=(k===1?7:2))&&(k!==1||(Date.parse(day)-Date.parse(stamp[k]))/86400000<=10)?100*n:null);
 const bar=times.findLast(x=>x[0]<=day && Date.parse(x[3])+86400000<=Date.parse(day));
 const gap=k=>{const a=q?q[k]:h[k][i],b=q?q[k+"MA"]:h[k+"MA"][i];return a>0&&b>0?a-b:null};
 return {bar,stamp,values:[shadow?passed:trend,score,cal,credit,capture?capture.breadth:h.breadth[i],source.iwm_spy,obs?obs[1]/1e4:null,gap("vix"),gap("move"),cv?cv[0]/cv[1]:null,
 source.rv20,source.rv20_pct,rate,finite(source.t10y3m)?100*source.t10y3m:null,...macro,
 obs&&finite(g)?obs[2]/1e4:null,obs?g:null,bar?100*(bar[1]/bar[2]-1):null,...tri.slice(0,3).map(x=>x/1e4),source.ief_worst]};
}
// Independent headline oracle. The UI may never select its own expected
// series. Rank the source columns within each group, then check the whole
// string (including unit and sign), field ID, session and observation date.
const groups={trend:[0,1,2],credit:[3],breadth:[4,5,6],vol:[7,9,10,11],rates:[8,12,13,14,15,16,17],liquidity:[18,19,20],hedge:[21,22,23,24]};
const digits=[2,0,0,2,0,2,2,2,2,3,2,1,1,1,1,1,2,2,2,2,2,3,3,3,2];
const names={4:"Sectors",6:"Cyclicals",8:"Bond volatility",9:"Volatility curve",11:"Volatility rank",12:"10Y range",13:"Yield curve",14:"Real yield",15:"Term premium",20:"Bitcoin"};
const marks={7:[5],8:[15],9:[1],11:[80,90],12:[80],14:[10,25],15:[35],21:[.15],22:[.15]};
function printed(j,v,shadow){
 if(v==null)return "—";
 const thresholds=marks[j]??[0];
 const dp=j===0&&shadow?0:digits[j];
 const rounded=v.toFixed(dp);
 if(thresholds.every(k=>Number(rounded)!==k||k===v))return rounded.replace("-","−");
 const printable=Array.from({length:6-dp},(_,i)=>v.toFixed(dp+i+1))
  .find(n=>thresholds.every(k=>Math.sign(+n-k)===Math.sign(v-k)));
 return (printable??String(v)).replace("-","−");
}
function headline(group,values,prior,day,bar,stamp,shadow,plain) {
 const candidates=groups[group].filter(i=>finite(values[i]));
 const rank=i=>{
  const rule=definitions[i][4];
  if(!rule||i===0||i===3)return 3;
  const current=rule(values[i]),before=prior&&finite(prior[i])?rule(prior[i]):null;
  return before!=null&&current!==before?(current>before?0:1):current?2:3;
 };
 const j=candidates.sort((i,k)=>rank(i)-rank(k))[0];
 if(j==null)return [];
 const [key,name,unit]=j===0&&shadow?["count","Qualifying closes"," / 126"]:definitions[j];
 const label=j===0||j===3?"":(j===5?plain?"Small stocks over 63 sessions":"Small caps · 63 sessions":names[j]??name)+" ";
 const date=j===20?bar?.[3]:j>=14&&j<=17?stamp[j-14]:day;
 return [key,label+printed(j,values[j],shadow)+unit,date];
}
const sameHeadline=(group,ref)=>group.primaryMetric===ref[0] && group.readout===ref[1] && group.primaryDate===ref[2];
(async()=>{
 const checks={headlines:0,mutated:0,mixed:[],clearances:[],boundaries:[]};
 const w=await load(),out={},mismatches={},stats={dates:0,views:0,observations:0,unavailable:0,btc:0},fail=(d,k,a,b)=>{const e=mismatches[k]??={n:0,first:[d,a,b]};e.n++};
 const {dates}=w.archive();
 for(const shadow of [false,true]){
 let previous=null,prior=null,old=null;
 const model=shadow?"extra_patient_me":"base_me";
 for(const [i,d] of dates.entries()){
 const {values,bar,stamp}=expected(i,shadow);
 const modes=process.argv.includes("--quick")?[false]:[false,true];
 for(const plain of modes){
  const {item,rows,facts:f,format}=w.inspectDay(d,model,previous,plain);
  stats.views++;
  if(rows.length!==25||f.domains.length!==7)throw Error(d);
  for(let j=0;j<25;j++){
   const [key,name,unit,id,rule]=!j&&shadow?["count","Qualifying closes"," / 126","trend",n=>+(n<26)]:definitions[j];
   const r=rows[j],v=values[j],b=prior?.[j]??null,av=v!=null,has=av&&b!=null;
   const now=rule&&av?rule(v):null,was=rule&&b!=null?rule(b):null;
   const dir=!has?"Unknown":v>b?"Up":v<b?"Down":"Flat";
   const date=key==="btc"?bar?.[3]??null:j>=14&&j<=17?stamp[j-14]??d:d;
   const condition=!av?"Unavailable":key==="sectors"&&now===2?"Washout":!rule?"Observation":j===0||j===3?now?"Fail":"Pass":now?"Pressure":"Clear";
   const expectedFields={key,name,unit,id,asOf:d,observationDate:date,model,authority:!shadow&&[0,3].includes(j)?50:0,
      current:v,then:b,delta:has?v-b:null,direction:dir,severity:now,condition,state:av?"Historical":"Unavailable",
      flip:!!(rule&&has&&now!==was),worse:!!(has&&now>was)};
   if(key==="btc") Object.assign(expectedFields,{availableAt:bar?new Date(Date.parse(bar[3])+86400000).toISOString().replace(".000Z","Z"):null,previousDate:old?.[3]??null});
   for(const [k,value] of Object.entries(expectedFields))if(!equal(r[k],value))fail(d,key+"."+k,r[k],value);
   if(!r.source||!r.period||!r.reference||(!av&&!r.reason))fail(d,key+".metadata",r.name,r.reason);
   if(av) {
    const rendered=format(r,r.current);
    const expectedText=printed(j,v,shadow)+unit;
    if(rendered!==expectedText)fail(d,key+".formatted",rendered,expectedText);
    if(!plain&&!shadow&&rule && rule(v)!==rule(Number(v.toFixed(digits[j])))){
     checks.boundaries.push([d,key,rendered]);
     if(rule(Number(rendered.slice(0,rendered.length-unit.length).replace("−","-")))!==rule(v))
      fail(d,key+".threshold",rendered,v);
    }
   }
   stats.observations++;if(!av)stats.unavailable++;
  }
  const all=[...f.risks,...f.more];
  for(const group of f.domains) {
    const moves=group.readings.filter(x=>x.flip&&!x.auth);
    if(moves.some(x=>x.worse)&&moves.some(x=>!x.worse)&&group.change!=="Mixed")fail(d,group.id+".mixed",group.change,"Mixed");
    const ref=headline(group.id,values,prior,d,bar,stamp,shadow,plain);
    if(!sameHeadline(group,ref))fail(d,group.id+".headline",[group.primaryMetric,group.readout,group.primaryDate],ref);
    checks.headlines++;
    if(ref[0]==="premium"){
      const altered={...group,readout:group.readout.replace("Term premium","Real yield")};
      if(sameHeadline(altered,ref))fail(d,"wrong label accepted",altered.readout,ref);
      checks.mutated++;
    }
  }
  const joint=row=>row&&finite(row[18])&&finite(row[19])?row[18]>0&&row[19]>0:null;
  const before=joint(prior),now=joint(values);
  if(before!=null && now!=null && before!==now){
   const events=all.filter(x=>x.domain==="liquidity"), txt=events[0]?.text??"";
   if(events.length!==1 || !txt.includes(now?"stress began":"stress cleared"))
    fail(d,"liquidity.transition",events,now);
   const pair=finite(values[20])&&finite(prior[20]);
   if(pair && (values[20]<0)!==(prior[20]<0) && (values[20]<0)!==now){
    if(f.domains[5].change!=="Mixed" || events[0]?.change!=="Mixed" || (txt.match(/Bitcoin/g)||[]).length!==1)
     fail(d,"liquidity.mixed",events,"Mixed");
    if(!plain&&!shadow)checks.mixed.push(d);
   }
   if(!plain&&!shadow && !now && pair && prior[20]>=0 && values[20]>=0)checks.clearances.push(d);
  }
  if(!shadow&&!plain){
   stats.dates++;if(bar)stats.btc++;
   const pick=j=>[rows[j].current,rows[j].then,rows[j].change,rows[j].observationDate,rows[j].availableAt];
   out[d]={sector:pick(4),small:pick(5),cyc:pick(6),real:pick(14),premium:pick(15),btc:pick(20),bond:pick(8),
    breadth:f.domains[2].change,rates:f.domains[4].change,headline:f.domains[4].readout,metric:f.domains[4].primaryMetric,headlineDate:f.domains[4].primaryDate,headlineOracle:headline("rates",values,prior,d,bar,stamp,shadow,plain),attention:item.attention.level,
    developments:all.map(x=>x.change+" / "+x.text),expected:[4,14,20,8,15].map(k=>values[k]),bar:bar?.[3]};
  }
  if(plain===modes.at(-1))previous=item;
 }
 prior=values;old=bar;
 }
 if(process.argv.includes("--quick"))break;
 }
 w.close();
 if(!checks.mutated||checks.mixed.length!==2)throw Error("Expected genuine label mutations and mixed cases");
 fs.writeFileSync(".tmp/headlines.json",JSON.stringify(checks,null,2));
 fs.writeFileSync(".tmp/after.json",JSON.stringify(out));
 fs.writeFileSync(".tmp/sweep.json",JSON.stringify({stats,mismatches},null,2));
 console.log(stats,Object.keys(mismatches).length);
 if(Object.keys(mismatches).length)process.exitCode=1;
})()
