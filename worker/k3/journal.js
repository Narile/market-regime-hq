// A separate signed job. No calls from settlement, normal reads or user input.
// Every DML statement targets k3_journal. Health exposes no prediction, label or score.
async function k3Hash(text){
  const bytes=await crypto.subtle.digest('SHA-256',enc.encode(text));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
function k3Service(asset){
  const {protocol,revisions}=asset,study=protocol.id,first=protocol.first_session;
  const header={study,allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0};
  const disabled=env=>['1','true'].includes(String(env.HQ_K3_DISABLED).toLowerCase());
  const seed=async()=>new Response(new Response(Uint8Array.from(atob(asset.tape),c=>c.charCodeAt(0))).body
    .pipeThrough(new DecompressionStream("gzip"))).json();
  async function read(db,day,event){
    const r=await db.prepare("SELECT body,digest FROM k3_journal WHERE study=? AND day=? AND event=?").bind(study,day,event).first();
    if(!r)return null;
    if(r.digest!==await k3Hash(r.body))throw Error('JOURNAL_INTEGRITY');
    return {...JSON.parse(r.body),digest:r.digest};
  }
  async function append(db,day,event,clock,fields){
    const recorded=stamp(clock());
    const body=JSON.stringify({...fields,...header,day,event,recorded});
    const digest=await k3Hash(body);
    try{
      await db.prepare("INSERT INTO k3_journal(study,day,event,recorded,body,digest) VALUES(?,?,?,?,?,?)")
        .bind(study,day,event,recorded,body,digest).run();
    }catch(e){
      const prior=await read(db,day,event);
      if(!prior)throw e;
      return prior;
    }
    const persisted=await read(db,day,event);
    if(persisted?.digest!==digest)throw Error('UNCONFIRMED_WRITE');
    return persisted;
  }
  async function register(db,clock){
    let frozen=await read(db,first,'PROTOCOL');
    if(!frozen){
      const history=await bridge(db,clock());
      frozen=await append(db,first,'PROTOCOL',clock,{protocol,revisions,history});
    }
    if(JSON.stringify(frozen.revisions)!==JSON.stringify(revisions))throw Error('NEW_SPEC_REQUIRED');
    return frozen;
  }
  async function history(db,reg,through,cutoff){
    // Project only dated tape columns. No forecast scores or decision states.
    const tape=await seed(),from=indexByDay.get(first),last=indexByDay.get(through);
    tape.push([reg.history.day,reg.history.spy,null,null]);
    const past=new Map();
    for(let pos=from;pos<=last;pos+=400){
      const rows=await db.prepare(`SELECT day,json_extract(body,'$.tape') point FROM k3_journal
          WHERE study=? AND event='ISSUE' AND day BETWEEN ? AND ? AND recorded<? ORDER BY day LIMIT 400`)
        .bind(study,dates[pos],dates[Math.min(last,pos+399)],stamp(cutoff)).all();
      for(const r of rows.results)past.set(r.day,JSON.parse(r.point));
    }
    for(let i=from;i<=last;i++)tape.push([dates[i],...(past.get(dates[i])||[null,null,null])]);
    return tape;
  }
  async function train(db,reg,day,clock){
    const [cut,open]=cutFor(day);
    const known=await read(db,cut,'FIT');
    if(known)return known;
    // Warm fit for launch quarter was built and independently parity-checked.
    // Later fits only see information recorded before the first quarterly open.
    const params=cut===asset.initial.cut?asset.initial:
      fitQuarter(await history(db,reg,dates[indexByDay.get(cut)-1],open),cut);
    return append(db,cut,'FIT',clock,{params,cutoff_exclusive:stamp(open),registration:reg.digest});
  }
  async function mature(db,day,clock){
    const i=indexByDay.get(day);
    for(const h of [21,63]){
      const start=dates[i-h],type='OUTCOME_'+h;
      if(!start||start<first||start>protocol.last_origin||await read(db,start,type))continue;
      const rows=(await db.prepare(`SELECT day,digest,json_extract(body,'$.tape[0]') spy FROM k3_journal
        WHERE study=? AND event='ISSUE' AND day BETWEEN ? AND ? ORDER BY day LIMIT 64`)
        .bind(study,start,day).all()).results;
      if(!rows.length||rows[0].day!==start)continue;
      const tape=rows.map(r=>[r.day,r.spy]);
      const valid=rows.length===h+1&&rows.every((r,j)=>r.day===dates[i-h+j]&&present(r.spy));
      await append(db,start,type,clock,{parent:rows[0].digest,due:day,
        status:valid?'MATURE':'PATH_GAP',path_sha256:await k3Hash(JSON.stringify(tape)),
        result:valid?outcome(tape,0,h):null});
    }
  }
  async function issue(db,day,clock,reg,late=false){
    const i=indexByDay.get(day),open=sessions[i+1][1];
    let failure=late?'MISSED_ISSUE_WINDOW':null,fit=null,state={},proof;
    if(!failure){
      proof=await finalProof(db,day,clock());
      if(!proof)failure='FINAL_VERIFICATION_MISSING_OR_DISPUTED';
    }
    if(!failure){
      state=await inputs(db,day,proof,clock);
      const past=await history(db,reg,dates[i-1],clock()+1);
      past.push([day,state.spy]);
      state.rv21=rv(past,past.length-1);
      fit=await train(db,reg,day,clock);
    }
    const now=clock();
    if(now>=open){failure='MISSED_ISSUE_WINDOW';state={};}
    if(day>protocol.last_origin)failure='MATURITY_ONLY';
    const forecasts=score(state,fit?.params,failure);
    const n=forecasts.filter(x=>x.status==='ISSUED').length;
    const row=await append(db,day,'ISSUE',clock,{
      registration:reg.digest,fit:fit?.digest??null,cutoff_exclusive:stamp(cutFor(day)[1]),
      vintage:revisions.adjusted,verified:!failure,issued_at:n?stamp(now):null,first_action:n?stamp(open):null,
      next_open:stamp(open),due:[dates[i+21],dates[i+63]],source:state.source??null,
      input_state:{spot:state.spot,term:state.term,bits:state.bits,rv21:state.rv21,rv20_pct:state.rv20_pct},
      tape:[state.spy??null,state.vix??null,encode(state.bits)],n_issued:n,forecasts,reason:failure
    });
    await mature(db,day,clock);
    return row;
  }
  async function review(db,prior,clock){
    // One subsequent observation per origin. Never substitute the revised
    // print for an as-issued forecast, including a previous abstention.
    if(!prior.verified||await read(db,prior.day,'RECHECK'))return;
    const proof=await finalProof(db,prior.day,clock());
    const next=proof?await inputs(db,prior.day,proof,clock):null;
    const values=(s)=>[s?.revision,s?.tiingo_spy?.close,s?.yahoo_spy?.close,s?.spot?.value,s?.spot?.independent.value,s?.term?.value,s?.term?.independent.value];
    const changed=JSON.stringify(values(prior.source))!==JSON.stringify(values(next?.source))||
      JSON.stringify(prior.input_state.bits)!==JSON.stringify(next?.bits);
    if(changed)await append(db,prior.day,'CORRECTION',clock,{parent:prior.digest,revision:'review-1',
      status:next?'REVISED_OR_UNAVAILABLE':'PROOF_LOST',observation:next,as_issued_unchanged:true});
    await append(db,prior.day,'RECHECK',clock,{parent:prior.digest,changed});
  }
  async function monitor(db){
    const latest=await db.prepare(`SELECT day,recorded,digest,json_extract(body,'$.n_issued') n,
       json_extract(body,'$.reason') reason FROM k3_journal WHERE study=? AND event='ISSUE' ORDER BY day DESC LIMIT 1`).bind(study).first();
    const reg=await read(db,first,'PROTOCOL');
    return {...header,context_spy_available:present(reg?.history?.spy),release:protocol.release,base:protocol.base_release,first_session:first,
      registered:reg?.recorded??null,protocol_sha256:reg?.digest??null,code:revisions.code,review_utc:protocol.review_utc,
      latest:latest?{...latest,abstentions:models.length-latest.n}:null};
  }
  async function run(db,clock){
    const reg=await register(db,clock);
    const now=clock(),today=et(now).day,local=eodClock.format(new Date(now*1000));
    const last=sessions.findLastIndex(([d,,close])=>d<today||(close<=now&&local>='21:30'));
    let day=dates[last];
    if(!day||day<first)return 'ARMED';
    const end=indexByDay.get(dates.findLast(d=>d<=protocol.last_origin))+63;
    if(last>end+1)return 'WINDOW_CLOSED';
    const recent=await db.prepare("SELECT max(day) AS day FROM k3_journal WHERE study=? AND event='ISSUE'").bind(study).first();
    const start=recent?.day?indexByDay.get(recent.day)+1:indexByDay.get(first);
    // Bounded restart. Missed observations are tombstones, never late forecasts.
    let count=0;
    if(recent?.day)await mature(db,recent.day,clock);
    for(let j=start;j<last&&j<=end;j++){
      if(count++>=6)return 'RECOVERY_PENDING';
      await issue(db,dates[j],clock,reg,true);
    }
    if(last>end)return 'WINDOW_CLOSED';
    const previous=await read(db,day,'ISSUE');
    if(previous){
      if(local<'09:30'&&now<sessions[last+1][1])await review(db,previous,clock);
      return 'ALREADY_RECORDED';
    }
    const row=await issue(db,day,clock,reg,now>=sessions[last+1][1]);
    return row.n_issued?'CAPTURED':'ABSTAINED';
  }
  async function handle(request,env,clock){
    const reply=(body,status=200)=>send({...header,...body},status);
    if(disabled(env))return reply({state:'DISABLED'},503);
    if(request.method!=='POST')return reply({error:'Signed job only'},405);
    const at=clock(),signature=request.headers.get('X-HQ-Run')||'';
    if(!/^[a-f0-9]{64}$/.test(signature)||!env.HQ_K3_JOB)return reply({state:'UNAUTHORIZED'},403);
    const key=await crypto.subtle.importKey('raw',enc.encode(env.HQ_K3_JOB),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    if(!await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),h=>parseInt(h,16)),
        enc.encode('k3-1|'+et(at).day)))return reply({state:'UNAUTHORIZED'},403);
    try{
      const db=env.DB;
      const state=await run(db,clock);
      return reply({state,...await monitor(db)});
    }catch{return reply({state:'RESEARCH_FAILED_RETRY'},503);}
  }
  return {handle};
}
