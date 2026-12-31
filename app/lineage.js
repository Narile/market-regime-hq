// The same data dictionary serves the reading sheets and the research register.
const lineage7=(()=>{
  const sectors="XLB XLE XLF XLI XLK XLP XLU XLV XLY";
  // Primitive inputs, calculation and history, mechanism, constrained party,
  // blind spot, and the event that would be harder to recognize without it.
  const definitions={
    trend:["SPY","Price against the 200-session mean, including today","Equity stress","Trend followers","Whipsaw around the average","A prolonged breakdown in stock prices"],
    credit:["HYG LQD","63-session reinvested returns, high yield minus 0.42 times investment grade","Equity stress","Lower-rated borrowers","Interest-rate sensitivity changes","Funding strain before prices break"],
    flat:["HYG LQD","Roll the 63-session spread to month-end at unchanged prices in the last five sessions","Credit","Borrowers","Future prices can change","An old return leaving the credit window"],
    count:["SPY","Count closes at or above their 200-session averages in 126 sessions","Equity stress","Slow trend followers","Late response to a rapid fall","Disagreement with the slower comparison"],
    volatilityCurve:["VIX VIX3M","Same-close short volatility divided by three-month volatility","Equity stress","Option sellers","A brief event premium","An abrupt surge in near-term protection costs"],
    percentile:["SPY","20-session realized volatility against earlier observations. Radar uses 756 prior prints","Equity stress","Risk managers","High ranks in quiet markets","A jump in risk relative to recent history"],
    rv:["SPY","Annualized variation in 20 daily returns","Equity stress","Volatility targets","Slow after abrupt reversals","Large realized equity swings"],
    equityVol:["VIX MOVE","Index gaps from separate 756-session means, with a 63-session divergence window","Equity stress","Option hedgers","Repeated triggers can describe one shock","Equity fear without the same bond stress"],
    joint:["VIX MOVE","Both above their own prior 756-session 80th percentiles","Market liquidity","Dealers","A missing bond close blocks the test","Simultaneous fear in stocks and bonds"],
    dispersion:[sectors,"21-session mean of daily sample spreads across nine returns against 252 prior means","Rotation","Sector investors","High dispersion can accompany rallies","An increase in dispersion under a steady index"],
    sectors:[sectors,"Count above individual 50-session averages","Participation","Sector investors","One missing sector invalidates the count","A market-wide washout"],
    small:["IWM SPY","63-session relative total return","Participation","Small firms","Price checks may disagree","Large companies masking weak domestic participation"],
    cyclicals:["XLI XLU","Industrials relative to utilities over 63 sessions","Rotation","Manufacturers","Utilities also respond to rates","A shift toward defensive industries"],
    score:["SPY HYG LQD VIX MOVE TNX Calendar","Daily context points within the two-signal tier","Equity stress","Risk managers","Reuses allocation inputs","A summary only. Its underlying evidence remains"],
    bondVol:["MOVE","Gap from the 756-session mean","Rate pressure","Bond dealers","Stale observations on bond holidays","Rising uncertainty in interest rates"],
    yieldRange:["TNX","10-year yield within its 63-session range","Rate pressure","Rate-sensitive borrowers","A narrow range amplifies small changes","Relative yield pressure only. No demonstrated loss of warning power"],
    slope:["T10Y3M","10-year minus 3-month yield on the reported date","Rate pressure","Banks","Inversion can persist","Pressure on maturity transformation"],
    real:["DFII10","126-session change in inflation-adjusted yields","Rate pressure","Long-term borrowers","A stale endpoint invalidates the change","A sustained real borrowing cost increase"],
    premium:["THREEFYTP10","126-session change in estimated term premium","Rate pressure","Long-duration investors","Revised estimates and late publication","A change in compensation for long maturities"],
    tightening:["DFII10 T10YIE","63-session matched changes above 15 and below −10 basis points respectively","Rate pressure","Borrowers","Unmatched dates obscure the policy mix","Real yields rising as expected inflation falls"],
    physical:["GLD","126-session return on gold","Inflation","Real-asset buyers","Gold also responds to exchange rates","Gold advancing without broad commodity strength"],
    commodities:["DBC","126-session return on broad commodities","Inflation","Input buyers","Futures roll costs affect returns","Rising costs across physical markets"],
    cycle:["Calendar","Current month and year in the four-year presidential cycle","Seasonality","Seasonal investors","Few independent cycles","Seasonal context only"],
    btc:["BTC-USD","Price against its 200-session mean on the equity calendar","Global liquidity","Speculative borrowers","Crypto-specific shocks","Strain in speculative funding"],
    dollar:["UUP","Adjusted price against its 126-session mean","Global liquidity","Dollar borrowers","Distribution adjustments can differ","A shift in dollar funding pressure"],
    gold:["GLD","Adjusted price against its 126-session mean","Inflation","Real-asset buyers","Shares gold with physical inflation","Gold strength relative to its moving average"],
    spy_ief:["SPY IEF","Stock and Treasury return correlation from 64 closes","Hedge pressure","Bond hedgers","Correlation can change abruptly","Stocks and bonds selling together"],
    spy_gld:["SPY GLD","Stock and gold return correlation from 64 closes","Hedge pressure","Gold hedgers","Positive correlation can reflect a rally","Gold moving with stocks"],
    ief_gld:["IEF GLD","Treasury and gold return correlation from 64 closes","Hedge pressure","Defensive investors","Real rates affect both legs","Common exposure across two diversifiers"],
    weak:["SPY IEF","Bond performance on the seven weakest stock days in the comparison window","Hedge pressure","Bond hedgers","Seven observations are noisy","Bonds failing specifically on bad stock days"],
    TOTCI:["TOTCI","Annual growth against its prior 52-week peak","Credit","Business borrowers","Reporting delay and revisions","Loan growth rolling over"],
    DRTSCILM:["DRTSCILM","Latest published quarterly net share of lenders tightening","Credit","Commercial borrowers","A survey can lag actual lending","Banks restricting new loans"],
    privateMoney:["NCBEILQ027S","Annual change in the value of corporate equity liabilities","Valuation","Nonfinancial companies","Valuation changes can look like issuance","Elevated growth in corporate equity values"],
    decline:["SPY "+sectors+" DGS10 DFF","First 10% loss from the episode high, prior dispersion and five lagged rate gaps","Market liquidity","Leveraged investors","Very few events. A first loss of 20% skips the test","Broad stress at the first deep decline"],
  };
  const keys=Object.keys(definitions), ui=hqParts;
  if(keys.join()!==thresholdRadar.keys.join())throw Error("Reading dictionary mismatch");
  const label=k=>k==="flat"?"Month-end flat credit path":radarConfig.rows[keys.indexOf(k)].label.split(" (")[0].replace(/^-10/,"−10").replace("RV20","Realized volatility");
  const lag=k=>({TOTCI:"Only after release and receipt. Stops after 21 days from the Wednesday reading",DRTSCILM:"Only after release and receipt. Stops after 105 days from the quarter label",privateMoney:"Corporate equity growth only. Private credit remains blocked",decline:"Rate preview lags one session. The crossing uses the previous close’s preview",cycle:"Calendar, no publication lag",btc:"Only candles available at the equity close",premium:"Published estimates subject to the term premium date check",slope:"Prior published observation. An overdue release cannot be scored"})[k]||
    (["real","tightening"].includes(k)?"One session offset, then halt after two missed releases":"Close of the session, subject to source checks");
  function lifecycle(k){
    const x=radarConfig.rows[keys.indexOf(k)];
    if(x.weight)return "Retain · 50% at month-end";
    if(k==="privateMoney")return "Annual growth · 0%";
    return ({introduce:"Introduce",retain:"Retain",consolidate:"Consolidate",quarantine_until_feed_fixed:"Use only after verification"})[x.disposition]+" · 0%";
  }
  function detail(k){
    const [sources,method,force,actor,risk,loss]=definitions[k];
    const source=keys.filter(z=>z!==k&&definitions[z][0].split(" ").some(s=>sources.split(" ").includes(s)));
    const same=keys.filter(z=>z!==k&&definitions[z][2]===force);
    const examples=xs=>xs.length?"Yes · "+xs.slice(0,2).map(label).join(", ")+(xs.length>2?" and "+(xs.length-2)+" more":""):"None mapped";
    return ui.points([["Source",sources.split(" ").join(", ")],["Measurement",method],["Publication lag",lag(k)],["Economic force",force],["Most affected",actor],["How it can mislead",risk],
      ["Shared source",examples(source)],["Shared mechanism",examples(same)],["Shared forecast","Unknown. Errors on unseen data have not been compared."],
      ["Shared decision",k==="trend"||k==="credit"?"Both tests set the same monthly target. Each provides half.":"None. Cannot set the target."],
      ["Status",lifecycle(k)],["What removal could hide",loss],["Exit and recovery impact","No isolated full-cycle estimate for this reading."]]);
  }
  const sheet=k=>!Object.hasOwn(definitions,k)?"":historicalPanels?
    "<details><summary>Sources and overlap</summary>"+detail(k)+"</details>":
    ui.fold({name:"Sources and overlap",key:"source-"+k,value:"Details"},detail(k));
  const register=()=>keys.map(k=>ui.fold({name:label(k),key:"record-"+k,value:" ",basis:lifecycle(k)},detail(k)));
  return {sheet,register};
})();
