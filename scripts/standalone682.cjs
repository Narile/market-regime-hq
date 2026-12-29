// Standalone, read-only copy of Time Machine. Does not contact any provider.
const fs=require('node:fs');
(async()=>{
const {get,db}=await require('../tests/ui-fixture.cjs')();
let html=await(await get('/history','quant')).text();
const gz=Buffer.from(await(await get('/data/history_daily_v465.json.gz','quant')).arrayBuffer()).toString('base64');
const setup='<meta http-equiv="Content-Security-Policy" content="connect-src \'none\'; object-src \'none\'; form-action \'none\'"><script>window.fetch=async p=>String(p).includes("history_daily_v465")?new Response(Uint8Array.from(atob("'+gz+'"),x=>x.charCodeAt(0))):new Response("",{status:503});history.replaceState=()=>{};document.addEventListener("click",e=>{const a=e.target.closest("a");if(a&&!a.getAttribute("href")?.startsWith("#")){e.preventDefault();alert("Offline replay only. Use the full candidate for connected features.")}},true)</script>';
html=html.replaceAll("new URL(link.href)",'new URL(link.href,"https://offline.invalid/")').replace("<head>",()=>"<head>"+setup).replaceAll('new URL(location.href)','new URL("https://offline.invalid/history?mode=quant&date=2026-03-17")');
fs.writeFileSync('.tmp/HQ-Offline-Replay.html',html);db.close();
})()
