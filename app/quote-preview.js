// A separate owner view. Never merge quotes into bundle, chart history,
// scenario inputs, persisted state or close evidence.
const ownerTape = (() => {
  const ui=hqParts,allowed=typeof document!=="undefined"&&document.documentElement.hasAttribute("data-quote-viewer");
  const prices=["SPY","HYG","LQD","XLB","XLE","XLF","XLI","XLK","XLP","XLU","XLV","XLY","IWM","GLD","IEF","UUP","DBC","RSP"];
  const indices=["^TNX","^VIX","^MOVE"];
  const etTime=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit",second:"2-digit"});
  const at=t=>etTime.format(t)+" ET";
  const show=(p,k)=>(k==="^TNX"||k==="DGS10")?p.toFixed(3)+"%":(k.startsWith("^")||k==="VIXCLS"?"":"$")+p.toFixed(2);
  let state={},pending=false,refreshAt=0,timer,expires,generation=0;
  const root=()=>document.getElementById("ownerQuotes");
  function panel(){
    if(!allowed||sim)return "";
    return '<section class="hm-group" aria-label="Market preview" id="ownerQuotes">'+
      '<div class="hm-head"><h3>Market preview</h3><button class="hm-link" type="button" id="refreshQuotes">Refresh</button></div>'+
      '<div id="quoteBoard"></div></section>';
  }
  function draw(){
    const box=document.getElementById("quoteBoard");
    if(!box||!allowed)return;
    const t=Date.now(),session=sessions.findLast(r=>r[1]*1000<=t);
    const trading=session&&t<session[2]*1000;
    const open=ui.keepOpen(box);
    let next=trading?session[2]*1000:Infinity;
    function intraday(data,k){
      const matches=Array.isArray(data?.quotes)?data.quotes.filter(q=>q?.symbol===k):[];
      const q=matches.length===1?matches[0]:null,ms=Date.parse(q?.intraday_as_of);
      const valid=trading&&data?.day===session[0]&&data?.allocation_authority_pct===0&&
        data?.changes_the_share===false&&Number.isFinite(q?.price)&&q.price>0&&
        ["Tiingo IEX","Yahoo Finance"].includes(q.source)&&ms>=session[1]*1000&&ms<=t;
      const delayed=valid&&t-ms>=300000;
      if(!valid||delayed&&!indices.includes(k))return ui.row({name:k,value:"Unavailable",basis:"No current quote"});
      if(!delayed)next=Math.min(next,ms+300000);
      return ui.row({name:k,value:show(q.price,k),basis:q.source+(q.kind==="indicative"?" · indicative":""),
        note:(delayed?"Delayed · ":"")+at(ms),noteTone:delayed?"watch":""});
    }
    const closing=state.close;
    const done=sessions.findLast(r=>(r[2]+900)*1000<=t)?.[0];
    function eod(k){
      const x=closing?.prices?.[k];
      const ok=closing?.day===done&&closing.feed_mode==="eod_comparison"&&closing.allocation_authority_pct===0&&
        x?.day===done&&x?.symbol===k&&x?.source==="Tiingo EOD"&&Number.isFinite(x.close)&&x.close>0;
      return ui.row(ok?{name:k,value:show(x.close,k),basis:"Tiingo close",note:ui.day(done)}:
        {name:k,value:"Unavailable",basis:"No complete Tiingo history"});
    }
    const drawPrice=k=>trading?intraday(state.funds,k):eod(k);
    const group=prices.slice(3).map(drawPrice);
    const ix=indices.map(k=>{
      if(trading)return intraday(state.indices,k);
      const x=state.indices?.readings?.find(a=>a.requested===k)?.observation;
      return x?.day===done&&Number.isFinite(x.value)&&x.value>0?ui.row({name:x.symbol,value:show(x.value,x.symbol),
        basis:x.source+(x.symbol==="DGS10"?" · daily yield":""),note:ui.day(done)}):ui.row({name:k,value:"Unavailable"});
    });
    const status=trading?"Intraday only. Indicative prices can differ from executed trades.":
      "Closing prices for "+ui.day(done)+". Separate from the verified decision.";
    const caution=!trading&&closing?.day===done?({
      conflict:"The two providers differ by more than 15 bps. Check the close evidence.",
      incomplete:"Some Core prices are missing. The last verified decision still applies.",
      secondary_delayed:"The independent comparison is incomplete."
    })[closing.price_status]:null;
    const preview=prices.slice(0,3).map(drawPrice).join("")+
      ui.fold({key:"fundQuotes",name:"Other funds",value:"15"},group.join(""))+
      ui.fold({key:"indexQuotes",name:"Rates and volatility",value:"3"},ix.join(""));
    box.innerHTML=ui.soft(status+" No effect on the target.")+(caution?ui.soft(caution):"")+preview;
    open?.();
    const button=document.getElementById("refreshQuotes");
    button.disabled=pending;
    button.textContent=pending?"Checking…":"Refresh";
    clearTimeout(expires);
    if(Number.isFinite(next))expires=setTimeout(()=>draw(),Math.max(20,next-t+5));
  }
  async function update(force=false){
    if(!root()||!allowed||document.hidden||sim)return;
    if(pending||(!force&&Date.now()<refreshAt))return;
    pending=true;
    const id=++generation;
    const t=Date.now(),s=sessions.findLast(r=>r[1]*1000<=t),live=s&&t<s[2]*1000;
    const requests=live?[["funds",""],["indices","?indices"]]:[["close","?close"],["indices","?index-close"]];
    refreshAt=t+180000;draw();
    await Promise.all(requests.map(async([key,suffix])=>{
      try{
        const response=await fetch("/api/market-tape"+suffix,{cache:"no-store",signal:AbortSignal.timeout(24000)});
        if(!response.ok)throw Error();
        const result=await response.json();
        if(result?.allocation_authority_pct!==0||result.changes_the_share!==false)throw Error();
        if(id!==generation)return;
        state[key]=result;
      }catch{if(id!==generation)return;state[key]=null;}
      draw();
    }));
    if(id===generation){pending=false;draw();}
  }
  function mount(){
    if(!allowed)return;
    clearInterval(timer);
    if(!root())return;
    document.getElementById("refreshQuotes").onclick=()=>update(true);
    draw();void update();
    timer=setInterval(()=>{if(!root())clearInterval(timer);else void update();},15000);
  }
  if(allowed){
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)void update(true)});
    window.addEventListener("pagehide",()=>{generation++;pending=false;state={};refreshAt=0;draw()});
    window.addEventListener("pageshow",e=>{if(e.persisted)void update(true)});
  }
  return {mount,panel};
})();
