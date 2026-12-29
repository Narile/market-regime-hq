export function sixEvidence(math,feeds){
  const status=(state,why)=>({state,why});
  function derive(quotes,window,record,history,close,now){
    const day=window.at(-1);
    const spy=feeds.compare(quotes,"SPY",window,close,now);
    const rsp=feeds.compare(quotes,"RSP",window.slice(-64),close,now);
    const printed=record.prints||{};
    const vix=record.asOf?.vix===day&&printed.vix>0&&Number.isFinite(printed.vix)?printed.vix:null;
    if(spy.state==="MATCH" && (!(printed.spy>0)||record.asOf?.spy!==day||
      !feeds.within([printed.spy],[spy.tiingo.at(-1).raw])))Object.assign(spy,status(record.asOf?.spy < window.at(-2) ? "STALE" : record.asOf?.spy!==day ? "UNAVAILABLE" : "REVIEW","Verified SPY close differs or is undated"));
    const vendors={};
    for(const v of ["yahoo","tiingo"]){
      const series=window.map((date,i)=>({
        ...spy[v]?.[i],rsp:rsp[v]?.[i-window.length+64]?.adj,vix,
      }));
      const point=math.point(history[v],math.raw(series,series.length-1));
      vendors[v]=point;
    }
    const {yahoo:y,tiingo:t}=vendors;
    function gate(name,fields){
      const bad=spy.state!=="MATCH"?spy:name==="b"&&rsp.state!=="MATCH"?rsp:null;
      if(bad)return status(bad.state,bad.why);
      if(name==="v" && !vix)return status(record.asOf?.vix < window.at(-2) ? "STALE" : "UNAVAILABLE","No verified VIX close for "+day);
      if(fields.some(k=>y[k]==null||t[k]==null))return status("UNAVAILABLE","Incomplete fit or rank");
      if(fields.some(k=>y[k]!==t[k]))return status("REVIEW","Provider threshold states differ");
      return status("MATCH",null);
    }
    const gates={v:gate("v",["low","inverted","union"]),b:gate("b",["narrow"])};
    // Matching raw pairs may rebuild the rolling fit even while there are
    // too few prior observations to publish a flag. Never fill a missing
    // exchange slot, credit a failed source check, or synthesize a rank.
    const usable = (key,fields) => gates[key].state==="MATCH" ||
      (gates[key].why==="Incomplete fit or rank" &&
        fields.every(f=>Number.isFinite(y[f]) && Number.isFinite(t[f])) &&
        (key!=="v" || y.inverted===t.inverted));
    const volOK=usable("v",["trend_gap","spread"]);
    const breadthOK=usable("b",["spy63_adj","relative63"]);
    const pairs={};
    for(const [k,p] of Object.entries(vendors))pairs[k]={
      v:volOK?[p.trend_gap,p.spread,p.v.gap]:null,
      b:breadthOK?[p.spy63_adj,p.relative63,p.b.gap]:null
    };
    return {vendors,gates,pairs,max_bps:{SPY:spy.max_bps??null,RSP:rsp.max_bps??null}};
  }
  // Use the original domain predicates and input masks, not the new gauges.
  function warnings(record,snap){
    const s=record.inputs,c=record.context67,coin=c?.coin;
    const flags=new Set(snap.active_flags);
    const absent=[...snap.missing_inputs,...snap.stale_sources.map(r=>r.id)];
    const test=(pattern,...keys)=>absent.some(k=>pattern.test(k))?null:+keys.some(k=>flags.has(k));
    // Match eligibleCoin in the original seven-domain dated board. A BTC
    // session label is not the exchange date. Never admit an incomplete bar.
    const available=Date.parse(coin?.available_at_utc);
    const btc=coin?.as_of_live&&!coin.halted&&!coin.stale&&
      available<=Date.parse(record.day+"T00:00:00Z")&&
      Date.parse(coin.bar_date_utc+"T00:00:00Z")+86400000<=available&&
      Number.isFinite(coin.metrics?.btc_dist_ma200_pct)&&typeof coin.metrics.liq_on==="boolean"?
        !coin.metrics.liq_on:null;
    const metal=typeof c?.usd==="boolean"&&Number.isFinite(c.gold)?c.usd&&c.gold>0:null;
    return {
      trend:[0,1].includes(s.core_trend)?1-s.core_trend:null,
      credit:[0,1].includes(s.core_credit)?1-s.core_credit:null,
      breadth:Number.isInteger(s.c06_cnt)?test(/breadth|^c06/i,"breadth_washout","breadth_narrow"):null,
      vol:[s.rv20_pct,s.vix_ratio].every(Number.isFinite)?test(/^rv20|options\.vix3m|^vix/i,"options_inversion","rv20_80","rv20_90"):null,
      rates:[s.t65,s.move_gap,s.t10y3m].every(Number.isFinite)?test(/move|^t65|^tnx|t10y3m|^rates|yield_range/i,"high_yield_range","curve_inversion","bond_volatility"):null,
      liquidity:btc||metal?1:btc==null||metal==null?null:0,
      hedge:snap.clusters.D_hedge_efficacy.stressed==null?null:test(/spy_ief|spy_gld|ief_gld|correl|hedge/i,"weak_diversification")
    };
  }
  function features(warnings,p,r) {
    const keys="low inverted union narrow spread rv_adj relative63 spy63_adj trend_gap".split(" ");
    const ok=p.gates.v.state==="MATCH"&&p.gates.b.state==="MATCH";
    return {...warnings,rv20_pct:r.inputs.rv20_pct,...Object.fromEntries(keys.map(k=>[k,ok?p.vendors.tiingo[k]:null]))};
  }
  return {derive,warnings,features};
}
