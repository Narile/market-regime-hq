// Counter buckets contain no URL, account, request header or user identity.
// Drained by the Worker, including after scheduled background work.
const vendors91=(()=>{
 const totals=new Map();
 async function measured(url,opt){
   const host=new URL(url).hostname;
   const provider=host.endsWith('.yahoo.com')?'Yahoo':host==='api.tiingo.com'?'Tiingo':
     host.endsWith('.stlouisfed.org')?'FRED':host.endsWith('.cboe.com')?'Cboe':'Other';
   const hour=new Date().toISOString().slice(0,13),key=hour+provider;
   const n=totals.get(key)||{hour,provider,count:0,bytes:0,unknown:0};
   totals.set(key,n);n.count++;
   const res=await globalThis.fetch(url,opt);
   const size=res.headers?.get('content-length');
   if(size&&/^\d{1,12}$/.test(size))n.bytes+=Number(size);
   else n.unknown++;
   return res;
 }
 async function flush(db){
   const rows=[...totals.values()];totals.clear();
   // Registered studies may write only their own journals. The operational
   // counters must not change the database during an isolated research run.
   if(!db){
     for(const row of rows)console.info("HQ provider usage",JSON.stringify(row));
     return;
   }
   if(rows.length)await db.batch(rows.map(x=>db.prepare('INSERT INTO hq_vendor_usage VALUES(?,?,?,?,?) ON CONFLICT(hour,vendor) DO UPDATE SET requests=requests+excluded.requests,bytes=bytes+excluded.bytes,unmeasured=unmeasured+excluded.unmeasured')
     .bind(x.hour,x.provider,x.count,x.bytes,x.unknown)));
 }
 const pair=(raw,adj)=>({raw:positive(raw)?raw:null,adjusted:positive(adj)?adj:null,factor:positive(raw)&&positive(adj)?adj/raw:null});
 function tracker(db,day,slot,priorDay,now){
   const began=Date.now(),elapsed=()=>Date.now()-began,at=()=>new Date(now*1000+elapsed()).toISOString();
   const legs=[],blocks=new Map();
   // A prior Retry-After survives isolate restarts. Only the already authorized
   // slot may use this read. No visitor can spend or renew a reservation.
   let priorBlocks;
   async function limits(){
     if(slot!==2)return;
     const rows=await db.prepare("SELECT provider,detail FROM hq_leg_attempts WHERE day=? AND slot=1 AND json_extract(detail,'$.http')=429").bind(day).all();
     for(const row of rows.results){
       const old=JSON.parse(row.detail);
       if(Date.parse(old.received_at)+1000*old.retry_after_seconds>Date.parse(at()))blocks.set(row.provider,'rate_limit');
     }
   }
   const deadline=day+(slot===1?' 19:00':' 21:30')+' ET';
   const allowed=()=>elapsed()<58000 && (et(now).day!==day||eodClock.format(new Date(now*1000+elapsed()))<deadline.slice(11,16));
   function row(provider,symbol,venue){
     const attempt=1+legs.filter(r=>r.symbol===symbol&&r.provider===provider).length;
     const r={provider,symbol,venue,day,slot,attempt,request_at:at(),http:null,last_bar:null,prior_day:priorDay,
       previous:null,current:null,action_vintage:null,received_at:null,validated_at:null,cutoff:deadline,quota_remaining:null,
       proof:'none',reason:'transport',next:'hold'};
     legs.push(r);return r;
   }
   function failed(r,reason,next='hold'){
     r.reason=reason;r.validated_at=at();r.next=next;throw Error('Ineligible close evidence');
   }
   async function retrieve(r,url,opts){
     priorBlocks??=limits();await priorBlocks;
     const blocked=blocks.get(r.provider);
     if(blocked||!allowed())return failed(r,blocked||'deadline');
     const res=await measured(url,opts);
     r.http=res.status;r.received_at=at();
     const quota=res.headers?.get('x-ratelimit-remaining');
     if(quota&&/^\d{1,9}$/.test(quota))r.quota_remaining=Number(quota);
     if(r.http===429){
       const seconds=res.headers?.get('retry-after');
       r.retry_after_seconds=seconds&&/^\d{1,9}$/.test(seconds)?Number(seconds):
         seconds&&Number.isFinite(Date.parse(seconds))?Math.max(0,Math.ceil((Date.parse(seconds)-Date.parse(at()))/1000)):null;
       blocks.set(r.provider,'rate_limit');return failed(r,'rate_limit','defer to next eligible window');
     }
     if(r.quota_remaining===0)blocks.set(r.provider,'quota');
     if([401,403].includes(r.http)){blocks.set(r.provider,'permission');return failed(r,'permission');}
     if(r.http!==200)return failed(r,'transport');
     r.reason='parser';
     const payload=await res.json();
     if(!allowed())return failed(r,'late','dated evidence only');
     return payload;
   }
   function record(r,dates,cur,prev,action){
     r.current=cur;r.previous=prev;r.last_bar=dates.at(-1)||null;
     r.action_vintage=action;r.validated_at=at();
     r.reason=!dates.includes(day)?'date_missing':r.last_bar>day?'late':r.last_bar!==day?'stale_cache':
       !cur.raw&&!cur.adjusted?'blank':!cur.raw||!cur.adjusted?'partial':null;
     r.proof=r.reason?'none':'direct';
     r.next=r.reason?'hold':'compare';
   }
   async function tiingo(url,opts){
     const r=row('Tiingo',new URL(url).pathname.split('/')[3],'daily');
     const data=await retrieve(r,url,opts);
     if(!Array.isArray(data)||!data.every(x=>typeof x?.date==='string'&&/^\d{4}-\d\d-\d\d(?:T|$)/.test(x.date)))return failed(r,'parser');
     const id=data.map(x=>x.date.slice(0,10)),v=data[id.indexOf(day)],p=data[id.indexOf(priorDay)];
     if(new Set(id).size!==id.length)return failed(r,'conflicting_quote');
     record(r,id,pair(v?.close,v?.adjClose),pair(p?.close,p?.adjClose),
       {as_of:at(),dividend:Number.isFinite(v?.divCash)?v.divCash:null,split:positive(v?.splitFactor)?v.splitFactor:null});
     if(r.reason)return failed(r,r.reason,'preserve second-slot quota');
     if(v.splitFactor!=null&&v.splitFactor!==1)return failed(r,'corporate_action');
     return {status:200,json:async()=>data};
   }
   async function yahoo(url,symbol){
     const r=row('Yahoo',symbol,new URL(url).hostname.split('.')[0]);
     const payload=await retrieve(r,url,{headers:{'User-Agent':'Market-Regime-HQ/4.6.5 (market data verification)'},signal:AbortSignal.timeout(7200),redirect:'error'});
     const q=payload?.chart?.result?.[0];
     if(q?.meta?.symbol!==symbol||!Array.isArray(q.timestamp))return failed(r,'parser');
     if(q.meta.currency&&q.meta.currency!=='USD')return failed(r,'unit_mismatch');
     const id=q.timestamp.map(x=>iso(x)),point=k=>pair(q.indicators?.quote?.[0]?.close?.[k],q.indicators?.adjclose?.[0]?.adjclose?.[k]);
     const event=([,v])=>Number.isSafeInteger(v?.date)&&iso(v.date)>=priorDay;
     const splits=Object.entries(q.events?.splits||{}).filter(event);
     const div=Object.entries(q.events?.dividends||{}).filter(event).map(([,x])=>Number.isFinite(x.amount)?x.amount:null);
     record(r,id,point(id.indexOf(day)),point(id.indexOf(priorDay)),{as_of:at(),splits:splits.length,dividends:div});
     if(splits.length)return failed(r,'corporate_action');
     if(new Set(id).size!==id.length)return failed(r,'conflicting_quote');
     if(r.reason==='late')return failed(r,'late');
     return {json:async()=>payload};
   }
   const last=s=>legs.findLast(x=>x.provider==='Yahoo'&&x.symbol===s);
   async function retry(s){
     const r=last(s);
     if(!r||r.attempt>=3||blocks.has('Yahoo')||elapsed()>50000||!allowed())return false;
     if(!['date_missing','blank','partial','transport'].includes(r.reason))return false;
     r.next='bounded same-provider retry';
     await new Promise(done=>setTimeout(done,50+Math.floor(Math.random()*85)));
     return true;
   }
   async function persist(q){
     if(!legs.length)return;
     // If the isolate exits after this atomic batch but before the
     // eod_checks update, the next slot can still replay its disputes.
     if(q.evidence_version===2&&slot===1){
       const {day,slot:pass,checked_at,checks,signal_history,price_conflicts}=q;
       legs[0].settlement_trace={day,slot:pass,checked_at,checks,signal_history,price_conflicts};
     }
     const batch=legs.map(r=>{
       const c=q.checks.find(c=>c.symbol===r.symbol);
       if(c?.divergent||c?.pending?.length){r.comparison_issue=c.divergent?'conflicting_quote':'corporate_action';r.reason||=r.comparison_issue;r.next='quarantine';}
       if(!r.validated_at)r.validated_at=at();
       if(r.provider==='Yahoo'&&r===last(r.symbol)){
         if(q.yahoo_reuse?.symbols.includes(r.symbol)){r.proof='archive';r.original_time=q.yahoo_reuse.observed_at;r.next='compare archive only';}
         else if(q.yahoo_unresolved?.includes(r.symbol)||!c?.yahooDate){r.reason||='conflicting_quote';r.next='hold';}
       }
       return db.prepare('INSERT INTO hq_leg_attempts VALUES(?,?,?,?,?,?)')
         .bind(day,q.slot,r.provider,r.symbol,r.attempt,JSON.stringify(r));
     });
     await db.batch(batch);
   }
   return {tiingo,yahoo,retry,last,persist,attempts:(s,vendor='Yahoo')=>legs.filter(x=>x.provider===vendor&&x.symbol===s)};
 }
 return {tracker,flush,measured};
})();
// Module-local wrapper. Never replace the runtime's global fetch function.
function fetch(...args){return vendors91.measured(...args);}
