// Same signed-in owner as the existing on-site verification console.
// The public dashboard is never a raw price distribution endpoint.
function quoteViewer(request,env) {
  const email=request.headers.get("oai-authenticated-user-email");
  return !!email&&email.toLowerCase()===env.HQ_FEEDBACK_OWNER?.toLowerCase();
}
const preview716=(()=>{
  const config=clock=>makeMarketTape({sessions,tickers:dailyFeeds.tickers,get:vendors91.measured,clock});
  // One batch per three minutes across pages and Worker instances. The
  // previous result is aged on every read, including concurrent requests.
  async function live(env,group,clock,readOnly=false) {
    const now=Math.floor(clock()),tape=config(clock),session=tape.openAt(now);
    if(!["funds","indices"].includes(group))throw Error("Unknown preview");
    if(!session)return tape.view([],group);
    const db=env.DB,day=session[0];
    const reserve=readOnly?null:await db.prepare(
      "INSERT INTO hq_quote_preview(scope,day,requested,quotes) VALUES(?,?,?,'[]') "+
      "ON CONFLICT(scope) DO UPDATE SET day=excluded.day,requested=excluded.requested,"+
      "quotes=CASE WHEN day=excluded.day THEN quotes ELSE '[]' END "+
      "WHERE excluded.requested>=requested+180 AND excluded.day>=day"
    ).bind(group,day,now).run();
    if(reserve?.meta.changes){
      let rows=[];
      if(group==="indices") rows=await tape.indexQuotes();
      else {
        const usage=await db.prepare("SELECT SUM(requests) n FROM hq_vendor_usage WHERE vendor='Tiingo' AND hour>=?")
          .bind(stamp(now-3600).slice(0,13)).first();
        // Leave room for independently scheduled calls, even near the close.
        const key=(usage?.n??0)<42?env.TIINGO_API_KEY:null;
        rows=await tape.readFunds(key,{primaryOnly:true});
      }
      const seen=tape.view(rows,group);
      if(seen.day===day)await db.prepare("UPDATE hq_quote_preview SET quotes=? WHERE scope=? AND day=? AND requested=?")
        .bind(JSON.stringify(seen.quotes),group,day,now).run();
      return {...seen,refresh_after_utc:stamp(now+180)};
    }
    const cached=await db.prepare("SELECT quotes,requested FROM hq_quote_preview WHERE scope=? AND day=?").bind(group,day).first();
    const stored=cached?.requested<=clock()?JSON.parse(cached.quotes):[];
    return {...tape.view(group==="funds"?stored.filter(q=>q?.source==="Tiingo IEX"):stored,group),
      refresh_after_utc:cached?stamp(cached.requested+180):null};
  }
  // Run separately so issuer latency can never block prices. This route has
  // no market job, order, alert, decision or persistence path. It can read
  // only the current three private quotes and the previous session's windows.
  let calendarMemo;
  async function declarations(day,now){
    if(calendarMemo?.day===day&&now>=calendarMemo.at&&now-calendarMemo.at<1800)return calendarMemo.events;
    const [HYG,LQD]=await Promise.all(["HYG","LQD"].map(issuerDates));
    calendarMemo={day,at:now,events:{HYG,LQD}};
    return calendarMemo.events;
  }
  async function projection(env,clock){
    const now=clock(),tape=config(clock),session=tape.openAt(now);
    const day=session?.[0]??null,i=indexByDay.get(day),prior=dates[i-1];
    const empty={day,feed_mode:"intraday_preview",official_close:false,changes_the_share:false,
      allocation_authority_pct:0,alert_authority_pct:0,estimate:null};
    if(!session||!(i>=325))return {...empty,reason:"outside_session"};
    const cached=await env.DB.prepare("SELECT requested,quotes FROM hq_quote_preview WHERE scope='funds' AND day=?").bind(day).first();
    const rows=cached?.requested<=now?JSON.parse(cached.quotes):[];
    const core=()=>tape.view(rows).quotes.filter(q=>q.source==="Tiingo IEX"&&coreSymbols.includes(q.symbol));
    const quotes=core();
    if(quotes.length!==3)return {...empty,reason:"quotes"};
    const windows=await env.DB.prepare("SELECT symbol,bars,source,received FROM hq_feed_windows "+
      "WHERE through_day=? AND symbol IN ('SPY','HYG','LQD')").bind(prior).all();
    let frames;
    try{
      frames=Object.fromEntries(coreSymbols.map(k=>{
        const x=windows.results.find(r=>r.symbol===k);
        ensure(x?.source==="Tiingo EOD"&&instant(x.received)>=sessions[i-1][2]&&instant(x.received)<=now);
        return [k,primary717.history(k,prior,JSON.parse(x.bars))];
      }));
    }catch{return {...empty,reason:"history"};}
    const price=k=>quotes.find(r=>r.symbol===k).price;
    frames.SPY.set(day,{close:price("SPY")});
    const inputs=trend(frames.SPY,i);
    try{
      const events=await declarations(day,now);
      for(const k of ["HYG","LQD"]){
        const frame=frames[k],prev=frame.get(prior),close=price(k),div=events[k][day]??0;
        // Chain today's issuer cash distribution into the prior adjusted
        // total-return series. Never use a raw 63-day price difference.
        ensure(Number.isFinite(div)&&div>=0);
        frame.set(day,{close,div,adj:prev.adj*((close+div)/prev.close)});
        inputs[k.toLowerCase()]=auditCredit(k,frame,i,events[k]).adjusted_pct;
      }
    }catch{return {...empty,reason:"distributions"};}
    if(core().length!==3)return {...empty,reason:"quotes"};
    const m=model(inputs,"base_me",day,{});
    return {...empty,quotes,through:prior,estimate:{trend_pct:m.trend_diff,credit_bps:m.credit_bps,
      trend:m.trend,credit:m.credit,if_held_pct:m.projected_share_pct}};
  }
  async function endOfDay(env,clock){
    const db=env.DB,now=clock(),day=sectorDay(now);
    const prior=dates[indexByDay.get(day)-1]??null;
    const [rows,locked,receipt,official,history,delivery]=await Promise.all([
      db.prepare("SELECT symbol,through_day,source,bars,received FROM hq_feed_windows WHERE through_day IN (?,?)").bind(day,prior).all(),
      latest(db).catch(()=>null),observations91.attempt(db,day,now).catch(()=>null),
      official704.select(db,now).catch(()=>null),
      Promise.resolve().then(()=>db.prepare("SELECT symbol,through_day,source,bars,received FROM hq_preview_prior WHERE through_day=?").bind(prior).all()).catch(()=>null),
      delivery90.audit(db,now).catch(()=>null)
    ]);
    const snap=locked?.day===day&&locked.locked?locked:null;
    const slot=async n=>{const x=await cachedCheck(db,day,n).catch(()=>null);return primary717.active(x)&&x.day===day&&instant(x.checked_at)<=now?x:null;};
    const q=await slot(2);
    const match=snap?await close710.current(db,snap,now).catch(()=>null):null;
    const review=(date,evidence={})=>inspectPrimaryClose({day:date,now,sessions,provider:dailyFeeds,trend,creditCheck,percentChange,
      windows:Object.fromEntries((date===prior?[...(history?.results??[]),...rows.results]:rows.results).filter(r=>r.through_day===date).map(r=>[r.symbol,r])),...evidence});
    const result=review(day,{
      yahoo:primary717.active(q)?q.yahooPrints:snap?.diagnostics?.yahoo_prints,coreMatch:match,fullReview:receipt,officialDay:receipt?.confirmation_status==="confirmed_tiingo_primary"?day:official?.day});
    // Never let quote counts, a prior record or a lone receipt grant authority.
    const closed=sessions.findLast(r=>r[2]<=now)?.[0];
    result.delivery=delivery?.events.filter(e=>e.day===closed)??null;
    result.review_symbols=dailyFeeds.tickers.filter(k=>q?.divergent?.includes(k)||q?.pending?.includes(k));
    result.review_reasons=Object.fromEntries(result.review_symbols.map(k=>[k,
      [q.divergent?.includes(k)?"price difference":"",q.pending?.includes(k)?"distribution review":""].filter(Boolean)]));
    if(result.rejected.length&&indexByDay.get(prior)>=324){
      const {prices}=review(prior);
      if(Object.keys(prices).length)result.previous={day:prior,prices};
    }
    return result;
  }
  // A FRED observation must be dated to the actual session. An unprinted
  // holiday, previous observation or late revision cannot replace a live quote.
  async function indexClose(env,clock){
    const now=clock(),day=sectorDay(now),db=env.DB;
    const tape=config(clock);
    const snap=await latest(db).catch(()=>null);
    const fields={"^TNX":"y10","^VIX":"vix","^MOVE":"move"};
    const backup={"^VIX":"VIXCLS","^TNX":"DGS10"};
    return {day,feed_mode:"eod_context",allocation_authority_pct:0,changes_the_share:false,
      readings:await Promise.all(Object.keys(fields).map(async k=>{
        const diag=snap?.diagnostics;
        const y=snap?.locked&&snap.day===day&&diag?.price_dates?.[k]===day?
          {day,symbol:k,value:snap.inputs[fields[k]],source:diag.sources[k],
            at:k==="^TNX"?instant(diag.tnx_at):instant(diag.observedAt?.[k])}:null;
        const series=backup[k];
        let b=null;
        if(series)try{
          const r=await db.prepare("SELECT * FROM hq_observation_cache WHERE series=?").bind(series).first();
          if(r?.through_day===day&&publications701.validate(series,r.csv)?.last===day){
            const line=r.csv.split(/\r?\n/).find(l=>l.startsWith(day+","));
            b={series,day,value:Number(line.split(",")[1]),received:r.received};
          }
        }catch{/* Independent context is optional. */}
        return {requested:k,observation:tape.dailyIndex(k,day,y,b)};
      }))};
  }
  async function handle(request,env,clock){
    if(!quoteViewer(request,env))return send({error:"Owner sign-in required."},403);
    const {search}=new URL(request.url);
    if(request.method!=="GET")return send({error:"Read only."},405);
    if(!["","?indices","?close","?index-close","?projection"].includes(search))return send({error:"Unknown view."},400);
    try{
      if(search==="?projection")return send(await projection(env,clock));
      if(search==="?close")return send(await endOfDay(env,clock));
      if(search==="?index-close")return send(await indexClose(env,clock));
      return send(await live(env,search==="?indices"?"indices":"funds",clock,request.headers.get("X-HQ-Cache-Only")==="1"));
    }catch{return send({feed_mode:"unavailable",changes_the_share:false,allocation_authority_pct:0},503);}
  }
  return {live,endOfDay,indexClose,handle};
})();
