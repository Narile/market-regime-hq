// Loopback only. No email, credentials, settlement, POST or live queries.
// The study worksheet opens the real release documents on three isolated origins.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const listen=(port,fn)=>http.createServer((req,res)=>{
 if(req.method!=="GET"||req.headers.host!=="127.0.0.1:"+port){res.writeHead(403);return res.end()}
 const u=new URL(req.url,"http://127.0.0.1:"+port);
 Promise.resolve(fn(u,res,req)).catch(e=>{res.writeHead(500);res.end("Study fixture failed");console.error(e.message)});
}).listen(port,"127.0.0.1");
(async()=>{
 const roots=[process.env.B671,process.env.E,process.cwd()];
 const demo=process.argv.includes("--demo");
 for(const i of demo?[2]:[0,1,2]){
  const {get}=await require(path.resolve(roots[i],"tests/ui-fixture.cjs"))();
  const when=Date.now();
  listen(4711+i,async(u,res,req)=>{
   const mode=u.searchParams.get("mode")==="client"?"client":"quant";
   const fault=u.searchParams.get("fault")||(/fault=(\w+)/.exec(req.headers.cookie||"")||[])[1]||"none";
   const page=["/","/history","/stress-test"].includes(u.pathname);
   if(!page&&!/^\/(api|files|data|assets)\//.test(u.pathname)){res.writeHead(404);res.end();return}
   const x=u.pathname==="/api/eod-cross-check"?Response.json(require("../tests/verified-close.cjs")()):await get(u.pathname+u.search,mode);
   if(fault==="hold" && u.pathname==="/api/regime-snapshot"){
    const q=await x.json();q.projections.base_me=150;q.activeEquityPct=150;
    res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(q));return;
   }
   const headers={"Content-Type":x.headers.get("content-type")||"application/octet-stream","Cache-Control":"no-store"};
   if(page)headers["Set-Cookie"]="fault="+fault+"; Path=/; SameSite=Strict";
   res.writeHead(x.status,headers);
   if(page){
    const script='<script>Date.now=()=>'+when+';try{localStorage.clear()}catch{};window.addEventListener("click",event=>{if(event.target.closest("a[href^=http]"))event.preventDefault()},true)</script>';
    res.end((await x.text()).replace("<head>","<head>"+script))
   }else res.end(Buffer.from(await x.arrayBuffer()));
  });
 }
 if(!demo)listen(4710,(_,res)=>{res.writeHead(200,{"Content-Type":"text/html;charset=utf-8"});res.end(fs.readFileSync("scripts/reader682.html"))});
 console.log(demo?"Archived test data only. http://127.0.0.1:4713/history?mode=quant&date=2026-03-17":"Moderator station http://127.0.0.1:4710/");
})()
