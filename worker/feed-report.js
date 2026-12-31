// Fixed, read-only operational summary. No raw data, upstream text or URLs.
function providerReport(report) {
  const ui=feedParts;
  const good=report.etfs.filter(item=>item.current).length;
  const primary=report.etfs.filter(item=>item.current&&item.source==="Tiingo EOD").length;
  const day=d=>d?ui.day(d,{month:"short",day:"numeric",year:"numeric"}):"No data";
  const price=r=>ui.row({name:r.symbol,value:r.source,basis:day(r.through),
    note:r.current?(r.symbol==="BTC-USD"?"Completed UTC day":"Matched date"):"Waiting",noteTone:r.current?"":"watch"});
  const rates=report.economy.map(r=>ui.row({name:r.symbol,value:day(r.through),
    basis:r.symbol==="VIXCLS"?"VIX backup":"Observation date",note:r.received?(r.check==="cache"?"Saved ":"Fetched ")+day(r.received.slice(0,10)):"Waiting"}));
  const checked=report.checked?new Date(report.checked).toLocaleString("en-US",{timeZone:"America/New_York",
    month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})+" ET":"Waiting for the first check";
  const view=ui.page({title:"Data feeds",view:"feeds",intro:(report.checked?"Last checked "+checked:checked)+". The dashboard keeps its own verified close."},
    ui.big({label:"ETF coverage for "+day(report.day),value:good+" of "+report.etfs.length,
      text:primary+" from Tiingo and "+(good-primary)+" from Yahoo Finance. Settlement still requires independent checks."}),
    ui.columns(ui.section("Funds",report.etfs.map(price)),
      "<div>"+ui.section("Volatility and Bitcoin",report.indices.map(price),price(report.btc))+
      ui.section("Economic data",ui.soft("FRED publishes these series on different schedules. A quarterly date marks the start of the quarter."),rates)+"</div>"),
    ui.soft("Feed checks have no allocation authority."),
    ui.more('<a class="hm-link" href="/?mode=quant&amp;today=home">Market Regime HQ</a>',
      '<a class="hm-link" href="/api/provider-health">View status as JSON</a>'));
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Data feeds · Market Regime HQ</title>'+
    '<style>'+feedStyles+' *{box-sizing:border-box}body{background:var(--bg-page);color:var(--text-primary);font:1rem/1.5 system-ui;margin:0 auto;max-width:68rem;padding:1.5rem clamp(1rem,4vw,3rem)}#reader{display:block} #reader .hm-row b{overflow-wrap:anywhere} </style></head>'+
    '<body><main id="reader"><a class="hm-link" href="/?mode=quant&amp;today=home">Market Regime HQ</a>'+view+'</main></body></html>';
}
