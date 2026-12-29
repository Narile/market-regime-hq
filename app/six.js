// This supplement never participates in the signal list or attention count.
// It reads only the selected session. No data requests on the dashboard.
function sixRow(id,s) {
  if (!s || clientView() || !["vol","breadth"].includes(id) ||
      !/^\d{4}-\d\d-\d\d$/.test(s.day)) return "";
  const title=id==="vol"?"VIX minus realized volatility":"Equal-weight narrowing";
  return '<details class="six-research" data-gauge="'+id+'" data-close="'+s.day+'">'+
    '<summary><strong>'+title+'</strong><span>Research, 0% weight</span></summary>'+
    '<div role="status" aria-live="polite"></div></details>';
}
// A late independent quote can repaint its group. Keep a disclosure open
// only when both the selected date and its authorization still agree.
function sixPreserve(node) {
  const open=Array.from(node.querySelectorAll(".six-research[open]"),r=>[r.dataset.close,r.dataset.gauge]);
  return ()=>{for(const r of node.querySelectorAll(".six-research")){
    if(open.some(([day,id])=>day===r.dataset.close && id===r.dataset.gauge)) r.open=true;
  }};
}
function sixBody(data,vol) {
  const r=vol?data.v:data.b;
  const review=data.subsequent_review && data.reviewed?.[vol?"v":"b"]!==false;
  if (!["MATCH","REPLAY"].includes(r.state) || review) {
    const msg=review?"A later review is on file. The original record is preserved.":
      r.why||"No verified reading for this date.";
    const previous=data.previous_verified;
    return '<p><b>'+esc(review?"REVIEW":r.state)+' · '+esc(data.day)+'</b><br>'+esc(msg)+'</p>'+
      (r.state==="DISABLED"?"":'<a href="'+datedEvidence("",false,previous||"2026-12-24")+
      '#signals/group/'+(vol?"vol":"breadth")+'">View '+(previous?"previous verified close":"replay")+' · '+esc(previous||"2026-12-24")+'</a>');
  }
  const flag=vol?+(r.pct<20||r.actual<0):+(r.pct<20);
  if(![r.actual,r.pct,r.fitted,r.gap,r.n,r.ranks].every(Number.isFinite)||
     r.pct<=0||r.pct>100||r.n<126||r.n>252||r.ranks<252||r.flag!==flag||
     (vol&&(r.low!==+(r.pct<20)||r.inverted!==+(r.actual<0)))) throw Error("Missing evidence");
  const signed=x=>(x<0?"−":x>0?"+":"")+Math.abs(x).toFixed(2);
  const stat=(name,value)=>'<div><dt>'+name+'</dt><dd>'+value+'</dd></div>';
  const units=vol?" pts":"%";
  const label=flag?(vol?"Spread flagged":"Narrowing flagged"):"No flag";
  const interpretation=vol?(
    (r.low?"Below":"At or above")+" the 20th percentile · "+(r.inverted?"Inverted":"Not inverted")+
    ". Either condition (rank below 20 or spread below zero) gives one flag. Options and the last 20 sessions measure different horizons. A positive spread alone cannot establish protection."
  ):(
    "The 63-session RSP/SPY return is compared with its estimate for the same S&P 500 move. A gap below the 20th percentile flags narrowing. It can overlap with sector weakness."
  );
  return '<p class="six-date">'+esc(data.day)+' · '+(data.kind==="REPLAY"?"Historical replay":"Prospective observation")+
    (r.state==="MATCH"?" · Two feeds matched":" · Archived inputs")+'</p>'+
    '<b>'+label+'</b><dl>'+stat(vol?"Spread":"Relative return",signed(r.actual)+units)+
    stat("Estimated",signed(r.fitted)+units)+stat("Gap",signed(r.gap)+(vol?" pts":" pp"))+
    stat("Gap percentile",r.pct.toFixed(2))+'</dl><p>'+interpretation+'</p>'+
    '<p>Fit · '+r.n+' pairs over 252 sessions　/　Rank · '+r.ranks.toLocaleString("en-US")+' observations</p>'+
    '<p class="six-proof">Adding both research readings increased 21-session forecast error (Brier score) by 4.06% in the replay through Dec 24, 2026. Confidence stays unchanged.</p>';
}
document.addEventListener("toggle",async event=>{
  const el=event.target;
  if(!el?.matches?.(".six-research")||!el.open||clientView())return;
  const box=el.querySelector('[role="status"]'), day=el.dataset.close;
  const current=()=>!clientView()&&el.open&&el.isConnected&&lastBoard?.s.day===day;
  if(!current()||lastBoard.s.blocked) {
    box.textContent="Unavailable · "+day+" · Verification on hold.";
    return;
  }
  box.textContent="Checking the "+day+" record…";
  try {
    const res=await fetch("/data/six-1/"+day+".json",{cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error("Unavailable");
    const data=await res.json();
    if(!current())return;
    if(data.day!==day||data.allocation_authority_pct!==0||data.confidence_change!==0||
        data.spec!=="six-1"||lastBoard.s.blocked)throw Error("Mismatched record");
    box.innerHTML=sixBody(data,el.dataset.gauge==="vol");
  }catch{
    if(current())box.textContent="Research unavailable · "+day+". No value substituted. Reopen to retry.";
  }
},true);
