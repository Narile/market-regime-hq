// A separate owner view. Never merge quotes into bundle, chart history,
// scenario inputs, persisted state or close evidence.
const ownerTape = (() => {
  const ui=hqParts,allowed=typeof document!=="undefined"&&document.documentElement.hasAttribute("data-quote-viewer");
  const prices=["SPY","HYG","LQD","XLB","XLE","XLF","XLI","XLK","XLP","XLU","XLV","XLY","IWM","GLD","IEF","UUP","DBC","RSP"];
  const indices=["^TNX","^VIX","^MOVE"];
  const etTime=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit",second:"2-digit"});
  const short=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"});
  const at=t=>etTime.format(t)+" ET";
  const show=(p,k)=>(k==="^TNX"||k==="DGS10")?p.toFixed(3)+"%":(k.startsWith("^")||k==="VIXCLS"?"":"$")+p.toFixed(2);
  let state={},pending=false,refreshAt=0,timer,expires,generation=0,phase="",revoked=false;
  let detached=false,recheck,remaining=0,sequence=0,skipped=false;
  const root=()=>document.getElementById("ownerQuotes");
  const door=(cells)=>'<a class="hm-row" target="_top" href="/signin-with-chatgpt?return_to=%2F%3Fmode%3Dquant%26today%3Dhome">'+cells+"</a>";
  const signIn=()=>door("<b>Live prices</b><span>"+ovIcon("right",18)+"</span><small>Sign in as the owner to see them</small><small></small>");
  // Signed out, this is one more place to go, so it waits with the others.
  const entry=()=>allowed||sim||clientView()?"":signIn();
  function panel(blocked){
    if(sim||!allowed)return "";
    return '<section aria-label="Market preview" id="ownerQuotes" data-hold="'+!!blocked+'"><div id="quoteBoard"></div></section>';
  }
  const period=t=>{
    const s=sessions.findLast(r=>r[1]*1000<=t);
    const trading=!!s&&t<s[2]*1000;
    const done=sessions.findLast(r=>(r[2]+900)*1000<=t)?.[0];
    return {s,trading,done,key:trading?"open"+s[0]:"closed"+done};
  };
  // A projection is usable only for exactly the three quotes still on screen.
  function estimate(valid,session){
    if(root().dataset.hold==="true")return {why:"Estimate on hold while the close is checked"};
    const v=state.projection,x=v?.estimate;
    const same=prices.slice(0,3).every(k=>{
      const q=valid.get(k),all=Array.isArray(v?.quotes)?v.quotes.filter(r=>r?.symbol===k):[];
      return q&&all.length===1&&["source","price","kind","intraday_as_of"].every(f=>all[0][f]===q[f]);
    });
    if(!same||v?.day!==session[0]||v.feed_mode!=="intraday_preview"||v.official_close!==false||
       v.through!==sessions[indexByDay.get(session[0])-1]?.[0]||v.quotes.length!==3||
       !Number.isFinite(x?.trend_pct)||!Number.isFinite(x.credit_bps)||x.trend!==(x.trend_pct>=0)||
       x.credit!==(x.credit_bps>0)||x.if_held_pct!==50*(Number(x.trend)+Number(x.credit))){
      return {why:pending?"Checking…":({
        history:"No estimate. Earlier closing prices are incomplete",
        distributions:"No estimate. Distribution checks are incomplete"
      })[v?.reason]||"No estimate. It needs three fresh prices"};
    }
    return {share:x.if_held_pct+"% equity",at:Math.min(...prices.slice(0,3).map(k=>Date.parse(valid.get(k).intraday_as_of))),
      facts:ui.facts([["Trend",ui.number(x.trend_pct)+"%",x.trend?"good":"bad"],["Credit",ui.number(x.credit_bps,1)+" bps",x.credit?"good":"bad"]])};
  }
  function deliveryLine(data,session,waiting){
    if(!session)return "";
    const [day,start,close]=session,first=close-start===12600?"13:15":"16:15";
    const names={early_close:"Initial check",eod_close:"Initial check",eod_verification:"Verification",correction_verification:"Correction"};
    const events=data?.delivery;
    const valid=Array.isArray(events)&&events.length===3&&events.every((e,i)=>e.day===day&&
      e.job===[first==="13:15"?"early_close":"eod_close","eod_verification","correction_verification"][i]&&
      e.due===[first,"17:45","20:15"][i]);
    const current=valid&&events.findLast(e=>e.expected);
    const planned=valid&&events.find(e=>!e.expected);
    const fmt=h=>String(Number(h.slice(0,2))-12)+h.slice(2)+" PM ET";
    const schedule=waiting?"Next check "+fmt(first):!valid?"Check schedule unavailable":
      planned?"Next check "+fmt(planned.due):"Last scheduled check "+fmt("20:15");
    if(!current)return ui.soft((valid?"Awaiting the initial check":"Delivery status unavailable")+" · "+schedule+".");
    const record=current.receipt_at?
      (current.verified?"Verified receipt":current.status==="pending"?"Pending receipt":"Receipt under review")+
        (Number.isInteger(current.count)?" · "+current.count+" of "+(current.job.endsWith("verification")?12:6)+" verified":""):
      (current.claimed?"Claimed · awaiting receipt":"No receipt")+(current.escalate?" · Escalated":"");
    const issues=prices.filter(k=>data.review_symbols?.includes(k)||data.over_15_bps?.includes(k));
    const reason=issues.length?"Review "+issues.join(", "):data.rejected?.length?"Incomplete daily history":
      !current.core_saved?"No saved Core row":!current.verified?"Verification incomplete":"Final decision subject to ledger checks";
    return ui.soft(names[current.job]+" · "+record+". "+schedule+".")+
      ui.soft((root().dataset.hold==="true"?"Decision held. ":"")+reason+".");
  }
  function draw(){
    const box=document.getElementById("quoteBoard");
    if(!box||!allowed)return;
    const t=Date.now(),{s:session,trading,done}=period(t),current=new Map();
    if(revoked){box.innerHTML=signIn();return;}
    const open=ui.keepOpen(box);
    let coreExpiry=Infinity;
    // A redraw every few minutes must not drop the reader's place.
    const held=box.contains(document.activeElement)?document.activeElement:null;
    const place=held&&(held.id==="refreshQuotes"?"#refreshQuotes":'[data-fold="'+held.closest(".hm-fold")?.dataset.fold+'"] > summary');
    let next=trading?session[2]*1000:Infinity;
    function intraday(data,k){
      const matches=Array.isArray(data?.quotes)?data.quotes.filter(q=>q?.symbol===k):[];
      const q=matches.length===1?matches[0]:null,ms=Date.parse(q?.intraday_as_of);
      const valid=trading&&(data?.feed_mode==="intraday_live"||indices.includes(k)&&data?.feed_mode==="intraday_delayed")&&
        data?.day===session[0]&&data?.allocation_authority_pct===0&&
        data?.changes_the_share===false&&Number.isFinite(q?.price)&&q.price>0&&
        (indices.includes(k)&&q.source==="Yahoo Finance"&&q.kind==="quote"||q.source==="Tiingo IEX"&&
          prices.includes(k)&&["indicative","trade"].includes(q.kind))&&ms>=session[1]*1000&&ms<=t;
      const delayed=valid&&t-ms>=300000;
      if(!valid||delayed&&!indices.includes(k))return ui.row({name:k,value:"Unavailable",basis:"No current quote"});
      if(!delayed&&prices.slice(0,3).includes(k))coreExpiry=Math.min(coreExpiry,ms+300000);
      if(!delayed){next=Math.min(next,ms+300000);current.set(k,q);}
      return ui.row({name:k,value:show(q.price,k),basis:q.source+(q.kind==="indicative"?" · indicative":""),
        note:(delayed?"Delayed · ":"")+at(ms),noteTone:delayed?"watch":""});
    }
    const closing=state.close;
    const comparison=closing?.day===done&&closing?.feed_mode==="eod_comparison"&&closing.allocation_authority_pct===0;
    function eod(k,source=closing,day=done){
      const x=source?.prices?.[k];
      const ok=comparison&&source?.day===day&&x?.day===day&&x.symbol===k&&x.source==="Tiingo EOD"&&
        Number.isFinite(x.close)&&x.close>0;
      if(source!==closing&&!ok)return "";
      const flag=source!==closing?"":closing?.over_15_bps?.includes(k)?"Difference above 15 bps":
        closing?.review_symbols?.includes(k)?(closing.review_reasons?.[k]?.includes("distribution review")?"Distribution review":"Price review"):"";
      return ui.row(ok?{name:k,value:show(x.close,k),basis:"Tiingo close",note:ui.day(day)+(flag?" · "+flag:""),noteTone:flag?"watch":""}:
        {name:k,value:"Unavailable",basis:"No complete Tiingo history"+(flag?" · "+flag:"")});
    }
    const drawPrice=k=>trading?intraday(state.funds,k):eod(k);
    const group=prices.slice(3).map(drawPrice);
    const ix=indices.map(k=>{
      if(trading)return intraday(state.indices,k);
      const x=state.indices?.readings?.find(a=>a.requested===k)?.observation;
      return x?.day===done&&Number.isFinite(x.value)&&x.value>0?ui.row({name:x.symbol,value:show(x.value,x.symbol),
        basis:x.source+(x.symbol==="DGS10"?" · daily yield":""),note:ui.day(done)}):ui.row({name:k,value:"Unavailable"});
    });
    const waiting=!trading&&session&&session[0]!==done;
    const coverage=comparison?prices.filter(k=>closing.prices?.[k]?.day===done).length:0;
    const status=trading?"Updates every 3 minutes. Indicative prices may differ from trades.":
      waiting?"Closing prices pending for "+ui.day(session[0])+". Previous session · "+ui.day(done)+". Historical prices only.":
      (coverage<18?"Closing prices pending for ":"Closing prices for ")+ui.day(done)+
      (comparison?" · "+coverage+" of 18 funds.":" · Coverage unavailable.")+
      " Separate from the verified decision.";
    let history="";
    const prior=!trading&&sessions[indexByDay.get(done)-1]?.[0];
    if(!trading&&!waiting&&comparison&&prior&&closing.previous?.day===prior){
      const rows=prices.map(k=>eod(k,closing.previous,prior));
      const other=rows.slice(3).filter(Boolean);
      if(rows.some(Boolean))history=ui.soft("Previous session · "+ui.day(prior)+". Historical prices only.")+
        rows.slice(0,3).join("")+(other.length?ui.fold({key:"previousFunds",name:"Other prior closes",
          value:String(other.length)},other.join("")):"");
    }
    const caution=!trading&&!waiting&&closing?.day===done?({
      conflict:"The two price sources are more than 15 bps apart",
      incomplete:"Some prices are missing. The last verified decision stands",
      secondary_delayed:"The second price source is late"
    })[closing.price_status]:null;
    const preview=prices.slice(0,3).map(drawPrice).join("")+
      ui.fold({key:"fundQuotes",name:"Other funds",value:"15"},group.join(""))+
      ui.fold({key:"indexQuotes",name:"Rates and volatility",value:"3"},ix.join(""));
    // One line on Home. Everything behind it opens in place.
    const x=trading?estimate(current,session):{};
    const line=trading?{name:x.share?"If prices hold":"Live prices",value:x.share||"See prices",basis:x.share?"An estimate, not the decision":x.why,note:x.share?short.format(x.at):""}
      :{name:"Closing prices",value:done?ui.day(done):"No data",basis:caution||(waiting?ui.day(session[0])+" prices are on the way":"Separate from the verified decision")};
    box.innerHTML=ui.fold({key:"tape",...line,noteTone:""},x.facts||"",ui.soft(status+" No effect on the target."),trading?"":deliveryLine(comparison?closing:null,session,waiting),preview,history,
      '<div class="hm-more"><button class="hm-link" type="button" id="refreshQuotes"'+(pending?" disabled":"")+">"+(pending?"Checking…":"Refresh prices")+"</button></div>");
    open?.();
    if(place)box.querySelector(place)?.focus({preventScroll:true});
    clearTimeout(expires);
    if(Number.isFinite(next))expires=setTimeout(()=>{
      draw();
      if(next===coreExpiry)queueCheck(500);
    },Math.max(20,next-t+5));
  }
  // A renewal in a different tab may still be in flight. These reads are
  // cache-only, including if a sleeping tab wakes after the reservation.
  function cancelCheck(){
    clearTimeout(recheck);recheck=undefined;remaining=0;sequence++;
  }
  function queueCheck(delay){
    if(recheck!==undefined||!remaining||!enabled()||!root()||
       !period(Date.now()).trading||Date.now()+delay>=refreshAt)return;
    const id=generation;
    recheck=setTimeout(async()=>{
      recheck=undefined;
      if(id!==generation||!enabled()||!root()||Date.now()>=refreshAt||!period(Date.now()).trading)return;
      remaining--;
      const seq=++sequence;
      const current=()=>seq===sequence&&id===generation&&enabled()&&root()&&period(Date.now()).trading;
      const get=async suffix=>{
        const res=await fetch("/api/market-tape"+suffix,{cache:"no-store",
          headers:{"X-HQ-Cache-Only":"1"},signal:hqDeadline(4000)});
        if(!current())return;
        if(res.status===403||res.status===401){reset();revoked=true;draw();return;}
        if(!res.ok)throw Error();
        const data=await res.json();
        if(data?.allocation_authority_pct!==0||data.changes_the_share!==false)throw Error();
        return data;
      };
      try{
        const data=await get("");
        if(!current())return;
        if(data?.feed_mode==="intraday_live"&&Array.isArray(data.quotes)){
          state.funds=data;state.projection=null;draw();
          const fresh=prices.slice(0,3).every(k=>data.quotes.filter(q=>q?.symbol===k&&
            Date.now()-Date.parse(q.intraday_as_of)<300000).length===1);
          if(fresh){
            if(root()?.dataset.hold!=="true"){
              const projection=await get("?projection");
              if(current()){state.projection=projection;draw();}
            }
            return;
          }
        }
      }catch{/* next bounded read or the normal three-minute refresh */}
      if(current())queueCheck(5000);
    },delay);
  }
  const enabled=()=>allowed&&!revoked&&!detached&&(typeof navigator==="undefined"||navigator.onLine!==false)&&!document.hidden&&document.documentElement.dataset.layout==="home"&&!sim;
  function reset(){
    cancelCheck();generation++;pending=false;skipped=false;state={};refreshAt=0;phase="";
    clearTimeout(expires);
  }
  async function update(force=false){
    if(!enabled())return;
    const t=Date.now(),{trading,key}=period(t);
    if(phase!==key){reset();phase=key;draw();}
    if(pending)return;
    // A verification hold may clear while the same quotes are still fresh.
    // Only fetch their missing estimate. Keep the original renewal deadline.
    const resumeEstimate=!force&&t<refreshAt&&trading&&skipped&&root()&&
      root().dataset.hold!=="true"&&state.funds?.feed_mode==="intraday_live";
    if(!resumeEstimate&&!force&&t<refreshAt)return;
    cancelCheck();remaining=trading?3:0;pending=true;skipped=false;
    const id=++generation;
    if(!resumeEstimate)refreshAt=t+180000;
    draw();
    async function load(name,suffix){
      try{
        const res=await fetch("/api/market-tape"+suffix,{cache:"no-store",signal:hqDeadline(24000)});
        if(id!==generation)return;
        if(res.status===403||res.status===401){reset();revoked=true;draw();return;}
        if(!res.ok)throw Error();
        const data=await res.json();
        if(id!==generation||key!==period(Date.now()).key)return;
        if(data?.allocation_authority_pct!==0||data.changes_the_share!==false)throw Error();
        state[name]=data;
        if(trading&&name!=="projection"){
          const expiresAt=Date.parse(data.refresh_after_utc);
          // Joining another tab's cache halfway through a lease must not
          // postpone its renewal for another full three minutes.
          if(Number.isFinite(expiresAt))refreshAt=Math.min(refreshAt,Math.max(t+5000,expiresAt));
          if(name==="funds"&&!data.quotes?.length)refreshAt=Math.min(refreshAt,t+15000);
        }
      }catch{
        if(id!==generation)return;
        state[name]=null;
        if(trading&&name!=="projection")refreshAt=Math.min(refreshAt,t+15000);
      }
      if(name==="funds"&&!state.funds)state.projection=null;
      draw();
      if(name==="funds"&&state.funds?.feed_mode==="intraday_live"&&enabled()){
        skipped=root()?.dataset.hold==="true";
        if(!skipped)await load("projection","?projection");
      }
    }
    if(resumeEstimate)await load("projection","?projection");
    else await Promise.all(trading?[load("funds",""),load("indices","?indices")]:
      [load("close","?close"),load("indices","?index-close")]);
    // The page can open on hold and clear a moment later. Ask then.
    if(id===generation&&trading&&!state.projection&&state.funds?.feed_mode==="intraday_live"&&enabled()&&root()&&root().dataset.hold!=="true"&&skipped){
      skipped=false;
      await load("projection","?projection");
    }
    if(id===generation){pending=false;draw();}
  }
  function mount(){
    if(!allowed)return;
    if(root()){
      root().onclick=e=>{if(e.target.closest("#refreshQuotes"))void update(true);};
      draw();
    }
    // Keep the private tape fresh across Quant navigation independently of
    // panel lifetime. Neither routing nor re-rendering restarts the clock.
    if(!timer)timer=setInterval(()=>void update(),5000);
    void update();
  }
  if(allowed){
    const resume=()=>{if(!detached){draw();void update(true);}};
    const suspend=()=>{cancelCheck();generation++;pending=false;refreshAt=0;};
    document.addEventListener("visibilitychange",()=>{
      if(!document.hidden)resume();
      else suspend();
    });
    window.addEventListener("online",resume);
    window.addEventListener("offline",suspend);
    window.addEventListener("pagehide",()=>{detached=true;reset();draw();});
    window.addEventListener("pageshow",e=>{if(e.persisted){detached=false;resume();}});
  }
  return {allowed,mount,panel,entry};
})();
