// Presentation only. This view reads the same captured values and decisions
// as Quant, without recomputing the two checks or saving a portfolio.
const plainNames={
  slope:"Interest-Rate Weather",curve:"Fast-Crash Radar",triangle:"Stocks, Bonds & Gold",growth:"Growth vs. Dollar",
  trend:"Stock Market Trend",credit:"Corporate Lending Mood",score:"Overall Market Mood",
  move:"Stock vs. Bond Nervousness",gate:"Interest Rate Pressure",breadth:"Market Participation",
  calendar:"Time-of-Year Patterns",share:"Official stock target",review:"Next monthly review"
};
const feel=r=>r.score==null?"Unavailable":({RED:"Stressed",AMBER:"Mixed",GREEN:"Calm"})[r.tier];
const plainNum=(n,d=2,unit="%")=>Number.isFinite(n)?n.toFixed(d).replace("-","−")+unit:"Unavailable";
const plainShare=s=>s.share==null?"Stock target unavailable":s.share+"% stocks";
const inDoubt=s=>!!(s.blocked||s.disputed||(!s.replay&&eod?.state==="warning"));
let publicBreadth;
function plainDetail(s,k){
  if(k==="slope")return slopeClientDetail();
  if(k==="curve")return curveClientDetail();
  if(k==="triangle")return triangleClientDetail();
  if(k==="growth")return growthClientDetail();
  const {i,r}=s;
  const n=x=>plainNum(x,5);
  const info={
    share:["Two checks each account for half of the stock target. The rest goes to short-term U.S. Treasury bills, even when the daily preview differs.",
      plainShare(s)+(s.share==null?"":" · "+(100-s.share)+"% short-term Treasury bills · Decided "+briefDate(s.decided))],
    review:["The model makes a decision at the last market close of each month. A new target begins at the following trading day’s close.",
      "Review on "+briefDate(s.review)+" · Eastern time"],
    trend:["This tracks whether the broad U.S. stock market is above its usual level. A close at or above the average of the last 200 trading days passes.",
      "U.S. stock fund price "+plainNum(i.spy,4,"")+" ÷ 200-day average "+plainNum(i.sma,4,"")+" − 1 = "+n(r.trend_diff)],
    credit:["This compares riskier company bonds with safer ones over about three months. When lenders favor safer borrowers, it can be a sign of strain.",
      "Over 63 trading days, the riskier fund returned "+n(i.hyg)+" and the safer fund returned "+n(i.lqd)+", including income. Subtracting 42% of the safer fund’s return gives "+n(r.credit_bps/100)+". Only a result above zero passes."],
    score:["The two main checks set the range of this background reading. Interest rates and calendar patterns help place it within that range, but the reading cannot change the stock target.",
      r.score==null?"Reading unavailable":scoreAttribution(r,true)],
    gate:["A sudden rise in long-term borrowing costs can put pressure on companies. This compares the 10-year U.S. government interest rate with its recent high and low.",
      "10-year rate "+plainNum(i.y10,3)+" · "+(Number.isFinite(i.t65)?boardNumber("yieldRange",i.t65,1)+"%":"Unavailable")+" of the way from the low to the high over 63 trading days."],
    move:["This compares expected swings in stocks and bonds. A jump in stock market fear while bonds stay relatively calm can suggest the pressure is more isolated.",
      (volatilityPhase(r,true)?volatilityPhase(r,true)+" · ":"")+"Stock nervousness "+plainNum(i.vix,2,"")+" versus average "+plainNum(i.vixMA,2,"")+" · Bond nervousness "+plainNum(i.move,2,"")+" versus average "+plainNum(i.moveMA,2,"")],
    calendar:["Some months and parts of the four-year presidential cycle have behaved differently in the past. These patterns give background information only.",
      r.t18?"September pattern":r.t62?"First half of the third year in the presidential cycle":"No special time-of-year pattern"],
    breadth:["This counts how many of nine large U.S. industry groups are above their own 50-day averages. It shows how widely market strength is shared.",
      publicBreadth==null?"The count is unavailable.":publicBreadth+" out of 9 groups · "+plainNum(publicBreadth/9*100,1)]
  };
  const [text,math]=info[k];
  const hold=inDoubt(s);
  return `<div class="everyday"><h3>How this works</h3><p>${esc(text)}</p>
    ${hold?'<p class="amber">Today’s readings are being checked. The preview is unavailable.</p>':""}
    <details><summary>See the underlying numbers</summary><p>${esc(hold&&k!=="share"&&k!=="review"?"Numbers withheld until the checks are complete.":math)}</p></details>
    <p class="muted">${s.replay?"Historical close":"Reading"} · ${briefDate(s.day)} · ${k==="trend"||k==="credit"?"Half of the stock decision":k==="share"||k==="review"?"Model only":"Background only"}</p></div>`;
}
function plainChange(s,prev=s.prev){
  if(!prev)return "there is no earlier reading to compare";
  if(prev.share!=null&&s.share!=null&&prev.share!==s.share)return "the stock target changed from "+prev.share+"% to "+s.share+"%";
  if(s.old&&prev.day===s.day)return "the same day’s reading was corrected";
  const t=Number.isFinite(prev.trend)&&(prev.trend>=0)!==s.r.trend;
  const c=Number.isFinite(prev.credit)&&(prev.credit>0)!==s.r.credit;
  if(t&&c)return "both checks changed direction";
  if(t)return s.r.trend?"stocks moved back above their average":"stocks fell below their average";
  if(c)return s.r.credit?"lenders became more confident":"lenders became more cautious";
  return "neither check changed its verdict";
}
function plainBrief(s){
  const risk=inDoubt(s);
  const detail=risk?"today’s numbers are under review":plainChange(s);
  const when=!risk&&s.prev?.day&&s.prev.day!==s.day?" since "+(s.prev.archive?"the archived ":"")+briefDate(s.prev.day,false)+" close":"";
  return [
    [s.replay?"Historical target · ":risk?"Prior target · ":"Official target · ","target",plainShare(s)],
    [", "+detail+when+" · Next review ","review",briefDate(s.review)+" (Eastern time)"],
    [". Trend · ","trend",risk?"Checking":s.r.trend?"Healthy":"Weak"],
    [" · Lending · ","credit",risk?"Checking":s.r.credit?"Healthy":"Cautious"],
    [" · Conditions · ","context",risk?"Checking":feel(s.r)]
  ];
}
function sharedLabels(plain){
  const set=(q,v)=>{const el=document.querySelector(q);if(el)el.textContent=v};
  set("#core-title",plain?"What sets the target":"Allocation drivers");
  set("#context-title",plain?"Background Market Conditions":"Observational Context");
  set(".no-authority",plain?"These never change the stock target":"Zero Allocation Authority");
  const stocks=plain?"Stocks":"Equities",bills=plain?"Short-term Treasury bills":"T-Bills";
  document.querySelectorAll("#allocationSplit .asset-label").forEach((el,i)=>el.textContent=i?bills:stocks);
  for(const [id,word] of [["projectedPct",stocks],["projectedCash",bills]]){
    const text=$(id).nextSibling;
    if(text?.nodeType===3)text.data=" "+word;
  }
  const historyButton=document.querySelector("#replayLink, .time-machine a[aria-current=page]");
  if(historyButton?.lastChild?.nodeType===3)historyButton.lastChild.data=plain?"History":"Time Machine";
  if(!plain)return;
  $("modelWeight").textContent="Each check counts for half";
}
function plainSurface(s,count){
  const {i,r,replay}=s, hold=inDoubt(s);
  publicBreadth=count;
  const conflict=s.disputed||(!replay&&(bundle.hold||eod?.state==="warning"));
  $("sifModeLabel").textContent=s.share==null?"Official target unavailable":replay?"Stock target at this close":hold?"Last recorded stock target":"Official target in effect today";
  $("posture").textContent=s.share==null?"Unavailable":hold?"Under review":({0:"Defensive",50:"Half invested",100:"Fully invested"})[s.share];
  $("targetReason").textContent=s.share==null?"No decision is available.":s.pending?"The next target starts at the following market close.":"Only a monthly decision can change the target.";
  $("targetCaveat").textContent=replay&&s.effective?"Effective "+briefDate(s.effective)+" · Model only":"Model only · No account information";
  $("projectionTitle").textContent=hold?"Preview unavailable":s.pending?"Next official target":"Month-end preview";
  $("projSummary").hidden=hold;
  $("signalCount").hidden=hold;
  $("signalCount").textContent=s.pending?"Decided":r.lights+" of 2 checks pass";
  $("projectionNote").textContent=hold?"The data must be checked first.":s.pending?"Decided on "+briefDate(s.pending.day)+". Starts at the next market close.":"This can change until the final market close of the month.";
  $("sifNext").previousElementSibling.textContent=s.pending?"Decided":"Review";
  $("nextLabel").textContent=s.pending?"Starts":"Earliest change";
  $("nextWindow").textContent=s.due&&s.pending?briefDate(s.due)+" close":"After the monthly review";
  $("nextWindow").title="The next trading day’s close, Eastern time";
  if(!replay){
    $("briefEvidence").textContent=plainShare(s)+" · "+briefDate(s.day)+" · Next review "+briefDate(s.review)+" Eastern time · Model only";
    const e=$("eodStatus");
    const phrase=conflict?"Sources disagree":s.agree?"Prices checked":eod?.earlier_check && bundle.locked?"Saved close":"Check incomplete";
    e.title=phrase+" · Yahoo Finance and Tiingo · View data sources";
    e.setAttribute("aria-label",e.title);
    if(e.firstElementChild)e.firstElementChild.textContent=phrase;
    const bar=$("disputeNotice");
    if(conflict){bar.hidden=false;bar.textContent=s.share==null?"Data sources disagree. No reliable target is available.":"Data sources disagree on today's reading — holding the last verified target while data is checked."}
    else if(hold){
      const waiting=typeof pendingEdition704==="function"&&pendingEdition704();
      bar.hidden=!!(waiting&&current.status?.message?.includes("a delayed close"));
      bar.textContent=waiting?"The preview is paused until the new close passes both checks.":"The latest information is unavailable. The preview is paused.";
    }
    else if(s.old){bar.hidden=false;bar.textContent="The prior reading was corrected. Open the official target to see the change."}
    const w=$("warnings");
    if(!w.hidden&&w.textContent.trim()){
      const list=s.warnings.map(x=>{
        if(/NEAR-TIE|threshold/i.test(x))return "A key reading is very close to the dividing line.";
        if(/MOVE|VIX/.test(x))return "A background reading on market nervousness is missing.";
        if(/STALE|Delayed|Cached|missed/i.test(x))return "Some information is delayed. Check the reading date.";
        if(/EX-DIV/i.test(x))return "A fund payment is being checked.";
        if(/intraday|provisional/i.test(x))return "The market has not closed yet. Today’s prices may change.";
        return conflict?"Price checks are still open.":"Some data checks are incomplete. See the source status above.";
      });
      w.textContent=[...new Set(list)].join(" ");
    }
  }
  const card=(key,word,tone,description)=>{
    const el=$(key==="score"?"audit":key),icon=el.querySelector(":scope > svg");
    el.innerHTML=`<span class="signal-head"><span class="signal-title">${plainNames[key]}</span><span class="pill ${tone}">${word}</span></span><span class="signal-data">${esc(description)}</span>`;
    if(icon)el.prepend(icon);
    el.title=plainNames[key]+" · How this works";
  };
  card("score",feel(r),r.score==null?"sky":r.tier.toLowerCase(),r.score==null?"Background reading unavailable.":scoreAttribution(r,true));
  const score=document.createElement("span");score.hidden=true;score.id="scoreVal";score.textContent=r.score??"";$("audit").append(score);
  card("calendar",r.t18?"September":r.t62?"Year three":"Usual",r.t18?"amber":"sky","How the month and the presidential cycle compare with past patterns.");
  const move=r.move_status||"",active=move.startsWith("ACTIVE"),missing=/MISSING/.test(move)||!Number.isFinite(i.move)||!Number.isFinite(i.vix);
  card("move",missing?"Unavailable":active?"Different":"No alert",active?"amber":"sky",missing?"One of the two readings is missing.":active?volatilityPhase(r,true):"Compares how nervous stock and bond investors are.");
  card("gate",!Number.isFinite(i.t65)?"Unavailable":i.t65>80?"High":"In range",i.t65>80?"amber":"sky","Where the 10-year interest rate sits in its recent range.");
  card("breadth",count==null?"Unavailable":count+" of 9",count!=null&&count<=1?"amber":"sky",count==null?"The count is incomplete.":"Industry groups above their 50-day averages.");
  for(const k of ["trend","credit"]){
    $(k).title=plainNames[k]+" · How this works";
    $(k).querySelectorAll(".spark svg").forEach(svg=>{svg.setAttribute("aria-hidden","true");svg.querySelectorAll("title").forEach(t=>t.remove())});
    if(hold){
      $(k).querySelector(".driver-metric b").textContent="Checking";
      $(k).querySelector(".pill").textContent="On hold";
      $(k).querySelector(".boundary span").textContent="Under review";
      $(k).querySelector(".needle").hidden=true;
      $(k).dataset.tone="amber";
    }
  }
}
