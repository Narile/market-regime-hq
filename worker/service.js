const safeHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const send = (object, code = 200) =>
  Response.json(object, { status: code, headers: safeHeaders });
const htmlPage = (body, nonce) =>
  new Response(body, {
    headers: {
      ...safeHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" +
        (nonce ? "; connect-src 'self'; script-src 'nonce-" + nonce + "'" : ""),
    },
  });
const escapeText = (str) =>
  String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
async function inbox(request, env, url) {
  const email = request.headers.get("oai-authenticated-user-email");
  if (!email)
    return new Response(
      '<!DOCTYPE html><html lang="en"><title>Feedback inbox</title><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:17px/1.6 system-ui;color:#f1f5fb;background:#070b14;max-width:560px;margin:10vh auto;padding:20px"><h1>Feedback inbox</h1><p>Only the site owner can read feedback.</p><a style="color:#38bdf8" target="_top" href="/signin-with-chatgpt?return_to=%2Ffeedback">Sign in with ChatGPT</a><p>If you land on the dashboard, reopen this inbox link.</p></body></html>',
      {
        status: 403,
        headers: { ...safeHeaders, "Content-Type": "text/html; charset=utf-8" },
      },
    );
  if (
    !env.HQ_FEEDBACK_OWNER ||
    email.toLowerCase() !== env.HQ_FEEDBACK_OWNER.toLowerCase()
  )
    return send({ error: "Sign in as the site owner to view feedback." }, 403);
  const cursor =
    Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
  const { results } = await env.DB.prepare(
    "SELECT rowid AS num,* FROM feedback WHERE rowid<? ORDER BY rowid DESC LIMIT 51",
  )
    .bind(cursor)
    .all();
  const more = results.length > 50;
  return htmlPage(
    '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feedback inbox · Regime HQ</title><style>body{max-width:690px;background:#070b14;color:#f1f5fb;font:16px/1.55 system-ui;margin:40px auto;padding:0 18px}article{background:#101929;border:1px solid #233047;border-radius:18px;padding:18px;margin:12px 0;overflow-wrap:anywhere}a,b{color:#38bdf8}small{color:#a3b2ca}p{white-space:pre-wrap}</style><a href="/">Market Regime HQ</a><h1>Feedback inbox</h1><small>Visible only to the site owner</small>' +
      (results.length
        ? results
            .slice(0, 50)
            .map(
              (r) =>
                "<article><b>" +
                escapeText(r.category) +
                "</b> · <small>" +
                new Date(r.received * 1000).toUTCString() +
                "</small><p>" +
                escapeText(r.message) +
                "</p><small>" +
                escapeText(r.day) +
                " · " +
                (r.simulation ? "Simulation · " : "") +
                (r.mode === "base" ? "Base" : "Extra-Patient") +
                " · " +
                Number(r.score) +
                "/100</small></article>",
            )
            .join("")
        : "<p>No feedback yet.</p>") +
      (more
        ? '<a href="?before=' + Number(results[49].num) + '">Older feedback</a>'
        : "") +
      "</html>",
  );
}
async function accept(db, v, now) {
  if (
    !v ||
    typeof v.message !== "string" ||
    v.message.trim().length < 3 ||
    v.message.length > 1200 ||
    typeof v.id !== "string" ||
    !/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i.test(
      v.id,
    ) ||
    !["Idea", "Bug", "Numbers", "Other"].includes(v.category) ||
    !["base", "extra_patient"].includes(v.mode) ||
    !dates.includes(v.day) ||
    !Number.isInteger(v.score) ||
    v.score < 0 ||
    v.score > 100 ||
    typeof v.simulation !== "boolean"
  )
    return send({ ok: false }, 422);
  const res = await db
    .prepare(
      "INSERT OR IGNORE INTO feedback(id,received,category,message,day,mode,score,simulation) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM feedback WHERE received>?)<30 AND (SELECT count(*) FROM feedback WHERE received>?)<500",
    )
    .bind(
      v.id,
      now,
      v.category,
      v.message.trim(),
      v.day,
      v.mode,
      v.score,
      Number(v.simulation),
      now - 60,
      now - 86400,
    )
    .run();
  if (
    !res.meta.changes &&
    !(await db.prepare("SELECT 1 FROM feedback WHERE id=?").bind(v.id).first())
  )
    return send({ ok: false }, 429);
  return send({ ok: true }, 201);
}
// The first close has two cache formats. On the first trading morning
// after a holiday, the normal read can return the undated legacy copy.
// Serve only the later, already-sealed proof for the very same session.
// This is display-only: no feed calls, settlements or writes.
async function datedLaunchProof(db, check, now) {
  const day = sectorDay(now);
  if (!check.quarantine || check.day !== day || day !== initial.day ||
      et(now).day <= day || !indexByDay.has(et(now).day)) return check;
  try {
    const old = await cachedCheck(db, day, 2);
    if (old?.state !== "verified" || old.checks?.length !== 12 ||
        !old.checks.every(q => !Object.hasOwn(q, "day"))) return check;
    const row = await db.prepare("SELECT payload FROM proof465 WHERE day=?").bind(day).first();
    if (!row?.payload) return check;
    const proof = validateComparison(JSON.parse(row.payload), day, now);
    if (proof.proof !== true || proof.state !== "verified" || proof.slot !== 2 ||
        !(instant(proof.checked_at) > instant(old.checked_at))) return check;
    const ledger = await verifyLedger(db);
    const sealed = ledger.latest;
    if (!ledger.verified || sealed.reading_date_et !== day || sealed.checkSlot !== 3 ||
        sealed.crossCheckStatus !== "verified" || sealed.checkedAt !== proof.checked_at ||
        sealed.etfChecks !== provenance(proof, day, now).etfChecks) return check;
    return proof;
  } catch {
    return check;
  }
}

async function route(request, env, ctx, now, clock = () => now) {
  const db = env.DB,
    url = new URL(request.url),
    p = ["/today","/signals/thresholds","/signals/independence","/signals/capital","/signals/macro","/sandbox"].includes(url.pathname) ? "/" : url.pathname;
  const get = request.method === "GET" || request.method === "HEAD";
  if(p===signalClose731.path)return signalClose731.handle(request,env,now);
  if(p===signalStore730.path)return signalStore730.handle(request,env,now);
  if(p===regimeInputs720.path)return regimeInputs720.handle(request,env,now);
  if(p==="/api/market-tape")return preview716.handle(request,env,clock);
  if(p==="/api/admin/refresh")return close710.handle(request,env,now,clock);
  if(p==="/api/provider-health"||p==="/feed-health"){
    if(get){
      const report=await dailyFeeds.health(db,now);
      return p==="/feed-health"?htmlPage(providerReport(report)):send(report);
    }
    if(p!=="/api/provider-health"||request.method!=="POST")return send({error:"Read only."},405);
    // A single-purpose check can fill the fixed feed cache only. It cannot
    // call any scheduler, edit a decision or choose arbitrary instruments.
    const [expiry,digest]=(env.HQ_FEED_PROBE??"").split(".");
    const token=request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if(url.search||!token||!(Number(expiry)>now&&Number(expiry)<=now+3600)||
       Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),
         b=>b.toString(16).padStart(2,"0")).join("")!==digest)
      return send({error:"Feed check authorization required."},403);
    const ran=await dailyFeeds.capture(env,now,{probe:true});
    return send({ran,...await dailyFeeds.health(db,now)});
  }
  if(p==="/api/research/early-warning"){
    if(!get)return send({error:"Read only."},405);
    try{return send(await earlyWarning.report(db,now,env));}
    catch(e){return send({status:"UNVERIFIED",fault:e.ewFault||"STORE_UNAVAILABLE",
      allocation_authority_pct:0,changes_the_share:false},503);}
  }
  if (p === "/api/research/k3") return k3.handle(request,env,clock);
  if (p === "/api/research/sd2") return sd2Study.handle(request,env,clock);
  if (p === "/api/research/severe") return severeStudy.handle(request,env,clock);
  if(p==="/files/attention-episodes.csv")return get?attentionEpisodes(db):send({error:"Read only."},405);
  // Date-addressed research documents are independent of the replay tape.
  // No operational API, live feed or mutable data path is used by Time Machine.
  const supplement=/^\/data\/six-1\/(\d{4}-\d{2}-\d{2})\.json$/.exec(p);
  if(supplement){
    if(!get)return send({error:"Read only.",allocation_authority_pct:0},405);
    try{return send(await researchSix.read(env,supplement[1],now));}
    catch{return send({error:"Research unavailable",allocation_authority_pct:0},503);}
  }
  const datedRadar=/^\/data\/radar\/(\d{4}-\d\d-\d\d)\.json$/.exec(p);
  if(datedRadar){
    if(!get)return send({error:"Read only.",allocation_authority_pct:0},405);
    try{return send(await context81.read(env,datedRadar[1],now,true));}
    catch{return send({error:"Dated evidence unavailable",allocation_authority_pct:0},503);}
  }
  const panel67={"/api/smallcap-breadth":"small","/api/dollar-gold-quad":"metal","/api/btc-liquidity":"coin"}[p];
  const sectorKey=p.slice(5),officialRequest=get&&p.startsWith('/api/')&&!(sectorKey==='intelligence-snapshot'&&url.searchParams.has('date'))&&
    (panel67||official704.panels.has(sectorKey)||sectorKey==='eod-cross-check'||['snapshot','regime-snapshot'].includes(sectorKey));
  if(get&&p==='/api/observation-status'){
    try{return send(await observations91.manifest(env,now,await official704.select(db,now)));}
    catch{return send({allocation_authority_pct:0,error:'Dated evidence unavailable'},503);}
  }
  if(get&&p==='/api/price-evidence'){
    const day=url.searchParams.get('day');
    if(!indexByDay.has(day)||day>sectorDay(now))return send({error:'Unknown close'},404);
    const item=await cachedCheck(db,day,2);
    if(item?.day!==day||!item?.checked_at)return send({day,state:'single'});
    const q=await publishedCheck(env,now);
    if(primary717.active(q)&&q.day===day){
      const proof=await primary717.confirmation(db,q,now);
      return send({...q,confirmation_status:proof?.status??"pending"});
    }
    // A failed all-ETF attempt is still available verbatim in the audit.
    // Partial pricing is never presented as a verified 12-symbol comparison.
    if(q.day===day&&q.state==='single'&&q.missing?.length&&!q.quarantine&&
       !q.pending?.length&&!q.divergent?.length&&
       await close710.current(db,await latest(db),now).catch(()=>null))
      return send({day,state:'single'});
    return send(q.day===day?q:{day,state:'single'});
  }
  let edition=null;
  if(officialRequest&&!(url.searchParams.get('view')==='intraday'&&['snapshot','regime-snapshot'].includes(sectorKey))){
    try{
      if(sectorKey==="eod-cross-check"&&!url.searchParams.has("edition")&&sectorDay(now)>="2026-12-31"){
        const q=await publishedCheck(env,now);
        if(primary717.active(q)){
          const proof=await primary717.confirmation(db,q,now);
          return send({...q,confirmation_status:proof?.status??"pending"});
        }
      }
      edition=await official704.select(db,now,url.searchParams.get('edition'));
      if(typeof reviewSeed711!=='undefined'&&edition&&!url.searchParams.has('edition')&&edition.day<sectorDay(now)&&
         ['growth-dollar','market-context','independence','intelligence-snapshot','sector-breadth'].includes(sectorKey)){
        const reviewed=await review711.report(env,sectorKey,now).catch(()=>null);
        if(reviewed)return send(reviewed);
      }
      // Unpinned readers can see a complete newer secondary module even
      // while another one is unavailable. A pinned historical view never moves.
      if(edition&&!url.searchParams.has('edition')&&edition.day<sectorDay(now)&&
        ['growth-dollar','corr-triangle','vix-curve-radar','yield-curve','sector-breadth'].includes(sectorKey)){
        const fresh=await close710.independent(db,sectorKey,sectorDay(now),now).catch(()=>null);
        if(fresh)return send(fresh);
      }
      if(edition&&panel67)return researchResponse67(env,now,panel67,edition);
      if(edition&&!['snapshot','regime-snapshot'].includes(sectorKey)){
        const item=await official704.report(env,edition,sectorKey,now);
        if(!item)throw Error('Incomplete report');
        const reply=send(item);
        reply.headers.set('X-HQ-Observation-Session',sectorDay(now));
        reply.headers.set('X-HQ-Edition',edition.id);
        return reply;
      }
    }catch{
      return send({error:'Official close evidence unavailable. Refresh the close.',allocation_authority_pct:0},503);
    }
  }
  if(p==="/api/market-context"){
    if(!get)return send({error:"Read only.",allocation_authority_pct:0},405);
    try{return send(await marketContext610(env,now));}
    catch{return send({error:"Daily studies unavailable",allocation_authority_pct:0},503);}
  }
  if(p==="/api/independence"){
    const absent={error:"Research unavailable",allocation_authority_pct:0,alert_authority_pct:0,confidence_change:0,changes_the_share:false};
    if(!get)return send(absent,405);
    try{
      const last=await db.prepare("SELECT record,revision FROM intelligence_daily ORDER BY day DESC LIMIT 1").first();
      const raw=last?JSON.parse(last.record):intelSeed.latest;
      const row=last&&!raw.proof88&&!raw.disputed?reviewed701(raw,last.revision,now):raw;
      const study=await independence7(env,row.day,now,intelligenceSnapshot(row,intelEvidence));
      return study?send(study):send(absent,503);
    }catch{return send(absent,503)}
  }
  if(p==="/api/intelligence-snapshot"){
    if(!get)return send({error:"Read only."},405);
    try{return await intelligenceRead(env,url.searchParams.get("date"),now);}
    catch{return send({error:"Context unavailable"},503);}
  }
  const lab = p.replace(/\/+$/, "");
  // Quant-only, read-only extension of the embedded v6.0.2 lookbacks.
  // Send only captures after the seed. No market requests or settlement.
  if (p === "/api/projection-history") {
    if (!get) return send({ error: "Read only." }, 405);
    if (stressClient(request, url)) return send({ error: "Quant view required." }, 403);
    const { through, archive } = await archivedFile(db);
    const stream = new Response(archive).body.pipeThrough(new DecompressionStream("gzip"));
    const data = await new Response(stream).json();
    const captures = data.captured.filter(row => row.day > initial.day)
      .map(({inputs: {day,spy,hyg,lqd}}) => ({day,spy,hyg,lqd}));
    const first=dates[Math.max(0,indexByDay.get(through)-19)];
    const shadow_log=[...(await forecastRows(db,first,through)).values()].sort((a,b)=>b.market_date.localeCompare(a.market_date));
    return send({ engine:data.version, through, captures,shadow_log });
  }
  if (lab === "/stress-test" || lab === "/api/stress-test") {
    const api = lab.startsWith("/api/");
    const headers = { ...safeHeaders, Vary: "Cookie" };
    if (stressClient(request, url)) {
      if (api) return send({ error: "Quant view required." }, 403);
      return new Response(null, {
        status: 302,
        headers: { ...headers, Location: "/" },
      });
    }
    if (!get) return send({ error: "Read only." }, 405);
    if (api) return stressResponse(db, url, now);
    const [type, body] = publicFiles[lab];
    return new Response(request.method === "HEAD" ? null : body, {
      headers: { ...headers, "Content-Type": type },
    });
  }
  if (get && p === replayPath) return replayFile(request, db, now);
  if (get && p === "/history/")
    return new Response(null, {
      status: 308,
      headers: { Location: "/history" + url.search },
    });
  if (get && p === "/api/decision-history") return decisionReference(db, now);
  if (get && p === "/api/delivery-status") return send(await delivery90.audit(db,now));
  if (get && p === "/api/receipts") return send(await receipts(db,now));
  if (request.method === "POST" && p.startsWith("/api/scheduled/")) {
    const name = p.split("/").at(-1);
    if(p==="/api/scheduled/display-probe")return official704.stage(request,env,now);
    if (!(await signedJob(request, env, name, now)))
      return send({ error: "Job authentication required" }, 403);
    if(Object.hasOwn(preJobs,name)){
      if(url.search || await request.text())return send({error:"Empty job request required"},400);
      return send(await capturePreClose(env,now,clock,name));
    }
    const pending=[];
    const observer=ctx?.waitUntil?{waitUntil(p){pending.push(p);ctx.waitUntil(p);}}:ctx;
    const result=await delivery90.deliverOnce(env, now, observer, clock, name);
    if(result.duplicate||!result.receipt)return send(result);
    // Keep the market-data cache detached from settlement and its evidence.
    if(ctx?.waitUntil && ["verified","pending","review"].includes(result.receipt.status)){
      if(name.endsWith("_verification"))
        observer.waitUntil(dailyFeeds.capture(env,now).catch(()=>console.warn("Daily feed cache unavailable")));
      else observer.waitUntil(liquidityReading(db,now,coinLoader(env,now)).catch(()=>null));
    }
    // Isolated side cache. No additional jobs, receipt changes or core writes.
    // Verified EOD replay publishes these same four readings once.
    const replaying=name.endsWith("_verification") && result.receipt.status==="verified" &&
      result.receipt.market_date>initial.day;
    if(!replaying && ctx?.waitUntil && ["verified","pending","review"].includes(result.receipt.status)) {
      observer.waitUntil(growthReading(env,now).catch(()=>null));
      observer.waitUntil(slopeReading(env,now).catch(()=>null));
      observer.waitUntil(curveReading(env,now).catch(()=>null));
      observer.waitUntil(triangleReading(env,now).catch(()=>null));
    }
    if(ctx?.waitUntil&&['pending','review','verified'].includes(result.receipt?.status))
      ctx.waitUntil(Promise.allSettled(pending).then(()=>observations91.capture(env,result.receipt.market_date,Math.floor(clock())))
        .catch(()=>console.warn('Observation capture incomplete')));
    if(ctx?.waitUntil&&name==="correction_verification"&&result.receipt.status==="verified")
      ctx.waitUntil(Promise.allSettled(pending).then(()=>signalStore730.capture(env,result.receipt.market_date,clock()))
        .catch(()=>console.warn("Signal Radar unavailable")));
    return send(result);
  }
  if (get && p === "/files/verification.json" && publicFiles[p]) {
    // Re-run only the signed-off fixtures. No live quote calls or ledger writes.
    const report = JSON.parse(publicFiles[p][1]);
    const expected = report.automated.vectors;
    report.automated.vectors = spec.qa_parity_test_vectors.map((input, i) => {
      const result = simulation(input, initial.inputs).result;
      const ref = expected[i];
      const { score, tier, projected_share_pct: projected } = result;
      const passed =
        ref?.id === input.id &&
        ref.passed === true &&
        score === ref.score &&
        tier === ref.tier &&
        projected === ref.projected;
      return { id: input.id, score, tier, projected, passed };
    });
    report.checked_at = stamp(now);
    const pass =
      report.automated.vectors.length === 6 &&
      report.automated.vectors.every((v) => v.passed);
    return send(report, pass ? 200 : 409);
  }
  if (get && p === "/files/" && publicFiles[p]) {
    await seedClose(db, now, env, clock);
    const report = await verifyLedger(db);
    const panel = receiptPanel(await receipts(db,now));
    const nonce = crypto.randomUUID();
    return htmlPage(
      publicFiles[p][1]
        .replaceAll("<script>", '<script nonce="' + nonce + '">')
        .replace(
          "<!--LEDGER-->",
          // Change only the HTML caption. Signed records and CSVs retain their original text.
          () =>
            auditReport(report).replace(
              /\bFDRXX\b(?: \(Fidelity Government Cash Reserves\))?/g,
              "T-Bills",
            ) + panel,
        ),
      nonce,
    );
  }
  if (get && Object.hasOwn(publicFiles, p)) {
    const [type, content, binary] = publicFiles[p];
    const signed=p==="/"&&quoteViewer(request,env);
    const data=signed?content.replace('<html lang="en">','<html lang="en" data-quote-viewer>'):content;
    // Safari may read the install link from the original HTML before JS runs.
    const mode = url.searchParams.get("mode"), today = url.searchParams.get("today");
    const install = p !== "/" ? null : mode === "quant" && today === "home" ? "/new-home.webmanifest"
      : ["client", "guide"].includes(mode) && [null, "home"].includes(today) ? "/guide.webmanifest" : null;
    return new Response(
      request.method === "HEAD"
        ? null
        : binary
          ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          : install
            ? data.replace('href="/manifest.webmanifest"', 'href="' + install + '"')
            : data,
      {
        headers: {
          ...safeHeaders,
          "Content-Type": type,
          "Cache-Control":
            signed ? "private, no-store" : p.startsWith("/assets/") || p.startsWith("/_expo/")
              ? "public, max-age=31536000, immutable"
              : "no-cache",
        },
      },
    );
  }

  if (get && p === "/feedback") return inbox(request, env, url);
  if (get && p === "/api/ledger-v4.3.csv") return legacyCSV(db);
  if (get && p === "/api/ledger-v4.5.csv") return ledgerCSV(db, true);
  if (get && (p === "/api/ledger/verify" || p === "/api/ledger")) {
    await seedClose(db, now, env, clock);
    const report = await verifyLedger(db);
    const notes = await db
      .prepare(
        "SELECT entry_type,original_sha256,reason,recorded_at FROM display_notes482 ORDER BY id",
      )
      .all();
    return send(
      { ...ledgerView(report), ...(typeof reviewSeed711!=="undefined"?await review711.exceptions(db,report,now).catch(()=>({})):{}), latest_month_end_status:(await closingLabels(db,now))(lastME(now)), displayCorrections: notes.results },
      report.verified ? 200 : 409,
    );
  }
  if (get && p === "/api/ledger.csv") {
    const latest = url.searchParams.getAll("latest");
    if (latest.length > 1 || (latest.length && !["1", "true"].includes(latest[0])))
      return send({ error: "Use latest=1 or latest=true, or omit it for the full ledger." }, 400);
    await seedClose(db, now, env, clock);
    return auditCSV(db, latest.length === 1, now);
  }
  if (get && p === "/api/half-day") {
    const local = et(now).day,
      row = sessions[indexByDay.get(local)];
    if (!row || row[2] - row[1] !== 12600)
      return send({ day: local, half_day: false });
    return send({ half_day: true, ...(await publicOperations(env, now, clock)) });
  }
  if (get && p === "/api/operations")
    return send(await publicOperations(env, now, clock));
  if (request.method === "GET" && p === "/api/eod-cross-check") {
    try {
      const check = await publishedCheck(env, now);
      const evidence = await datedLaunchProof(db, check, now);
      const comparison = await closeContinuity(db, evidence, now);
      const notice = await correctionNotice(db,now);
      return send(notice ? {...comparison,correction_notice:notice} : comparison);
    } catch {
      return send({ state: "single", day: sectorDay(now) });
    }
  }
  if (get && p === "/api/yield-curve")
    return send(await slopeReading(env, now));
  if (get && p === "/api/vix-curve-radar")
    return send(await curveEnvelope(env, now));
  if (get && p === "/api/corr-triangle")
    return send(await triangleReading(env,now));
  if(panel67)return get?researchResponse67(env,now,panel67):send({allocation_authority_pct:0,error:"Read only."},405);
  if (get && p === "/api/growth-dollar")
    return send({...contextOnly,...await growthReading(env,now)});
  if (get && p === "/api/sector-breadth")
    return send(await sectorReading(env, now));
  if (get && p === "/api/feed-status") return send(await checkSource(env, now));
  if (
    get &&
    [
      "/api/snapshot",
      "/api/regime-snapshot",
      "/api/widget",
      "/api/alerts",
    ].includes(p)
  ) {
    let mode;
    try {
      mode = modeOf(url.searchParams.get("mode"));
    } catch {
      return send({ error: "Unknown mode" }, 422);
    }
    let b, s;
    try {
      await enforceClosingEvidence(db, now);
      // Leave month-end staging and both evening leases to scheduled jobs.
      const session = target(now);
      if(!edition&&!session.locked && now<sessions[session.i][2]) {
        await seedClose(db,now,env,clock);
        await refreshPreview(env,now);
      }
      b = await readBundle(env, now, !edition && !(session.locked && isME(session.day)), clock);
      await gatePresentation(db,b,now);
      if(edition)b=await official704.project(db,b,edition,now);
      else if(officialRequest&&url.searchParams.get('view')!=='intraday')b=await official701(db,b,now);
      else if(officialRequest&&!b.locked)b.vintage={...b.vintage,non_governing:true};
      if (b.hold?.details?.reason==="final_confirmation_missing")
        b.hold.message="Final closing verification incomplete · Hold prior allocation";
      s = assessReading(expose(b, mode, now), now);
    } catch (error) {
      if (!error.invalidPayload) throw error;
      return send(
        {
          withheld: true,
          error: error.message,
          staleSeries: error.staleSeries ?? b?.staleSeries ?? [],
        },
        422,
      );
    }
    if (p === "/api/widget") {
      const status=decisionLine(s,now,"",mode!=="base_me");
      return send({
        version: VERSION,
        day: s.day,
        mode: modeName(mode),
        governingPolicy: "base_me",
        comparisonOnly: mode !== "base_me",
        share_in_force_pct: s.share_in_force_pct,
        decision_date_et: s.decision_date_et,
        next_decision_date_et: status.review,
        projected_share_pct: s.projected_share_pct,
        stale: s.stale,
        warnings: s.warnings,
        expires_at: Math.min(
          s.expires_at,
          b.decisions[mode].pending?.at || Infinity,
        ),
        score_secondary: s.score_secondary,
        decision_status:status.kind, summary: status.message,
      });
    }
    if (p === "/api/alerts") {
      const q = await db
        .prepare("SELECT id,body FROM notices43 ORDER BY id DESC LIMIT 40")
        .all();
      return send({
        correction_notice: await correctionNotice(db,now),
        decision_status:decisionLine(s,now).message,
        events: orderedNotices(q.results, b),
        day: b.day,
        watch: visibleWatch(b.daily),
        as_of: b.as_of,
        channels: channels(env),
        paused: s.stale,
      });
    }
    if (s.diagnostics) {
      // A cached intraday Yahoo history may contain a different final print.
      // Resolve only the immediately preceding session, never an older close.
      const prior = await priorYield(db, s.day, s.diagnostics.tnx_prior);
      s = {...s, diagnostics:{...s.diagnostics, tnx_prior:prior}};
    }
    if (s.hold)
      s.can_review =
        !!env.HQ_FEEDBACK_OWNER &&
        request.headers.get("oai-authenticated-user-email")?.toLowerCase() ===
          env.HQ_FEEDBACK_OWNER.toLowerCase();
    if(primary717.tagged(s))await primary717.present(db,s,edition,now);
    if(edition||primary717.tagged(s)){
      // Ancillary errors cannot withhold a separately valid governing response.
      try{s.vintage.continuity=await observations91.manifest(env,now,edition,s);}
      catch{s.vintage.continuity={allocation_authority_pct:0,reason:'Observation monitor unavailable'};}
    }
    if(s.vintage?.core?.status==='matched'&&s.vintage.core.day===s.day)
      s.feed_edition="Yahoo Finance + Tiingo · Core closes";
    const response=send(s);
    if(edition)response.headers.set('X-HQ-Edition',edition.id);
    if(s.vintage?.core)response.headers.set('X-HQ-Price-Session',s.vintage.core.day);
    return response;
  }
  if (
    get &&
    p.startsWith("/api/chart/") &&
    Object.hasOwn(charts, p.slice(11))
  ) {
    const key = p.slice(11);
    // Older installed copies still expect two columns and one year.
    const counts = url.searchParams.getAll("sessions");
    if (counts.length === 0)
      return send({ recent: await chartHistory(db, key, sectorDay(now), false) });
    const count = Number(counts[0]);
    if (counts.length !== 1 || !/^\d+$/.test(counts[0]) || !Number.isSafeInteger(count) || count < 1)
      return send({ error: "sessions must be a positive integer." }, 400);
    const rows = await chartHistory(db, key, sectorDay(now), true);
    return send({ recent: rows.slice(-Math.min(count, 1260)) });
  }
  if (
    request.method === "POST" &&
    [
      "/api/feedback",
      "/api/simulate",
      "/api/alert-preview",
      "/api/correction",
      "/api/vendor-review",
      "/api/policy",
      "/api/display-correction",
    ].includes(p)
  ) {
    if (
      request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json"
    )
      return send({ ok: false }, 403);
    if (Number(request.headers.get("Content-Length")) > 8192)
      return send({ ok: false }, 413);
    const reader = request.body?.getReader();
    if (!reader) return send({ ok: false }, 400);
    const decoder = new TextDecoder();
    let data = "",
      len = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      len += value.byteLength;
      if (len > 8192) {
        await reader.cancel();
        return send({ ok: false }, 413);
      }
      data += decoder.decode(value, { stream: true });
    }
    let v;
    try {
      v = JSON.parse(data + decoder.decode());
    } catch {
      return send({ ok: false }, 400);
    }
    if (p === "/api/feedback") return accept(db, v, now);

    if (
      [
        "/api/correction",
        "/api/vendor-review",
        "/api/policy",
        "/api/display-correction",
      ].includes(p)
    ) {
      const email = request.headers.get("oai-authenticated-user-email");
      if (
        !email ||
        email.toLowerCase() !== env.HQ_FEEDBACK_OWNER?.toLowerCase()
      )
        return send({ error: "Owner required" }, 403);
      if (p === "/api/policy") {
        if (!modes.includes(v?.mode))
          return send({ error: "Unknown policy" }, 422);
        return send(
          { error: "Month-End governs. Low-Turnover is comparison only." },
          403,
        );
      }
      if (p === "/api/display-correction") {
        if (
          typeof v?.reason !== "string" ||
          v.reason.trim().length < 3 ||
          v.reason.length > 220 ||
          !/^[a-f0-9]{64}$/.test(v.original_sha256)
        )
          return send({ error: "Invalid reference or note" }, 422);
        const result = await db
          .prepare(
            "INSERT INTO display_notes482(original_sha256,reason,recorded_at) SELECT row_sha256,?,? FROM journal465 WHERE row_sha256=?",
          )
          .bind(v.reason.trim(), stamp(now), v.original_sha256)
          .run();
        return result.meta.changes
          ? send({ entry_type: "correction" }, 201)
          : send({ error: "Unknown seal" }, 404);
      }
      if (p === "/api/vendor-review") {
        if (
          !indexByDay.has(v?.day) ||
          typeof v?.reason !== "string" ||
          v.reason.trim().length < 3 ||
          v.reason.length > 220
        )
          return send({ error: "Decision date and review note required" }, 422);
        const record = await db
          .prepare(
            "SELECT day FROM discrepancies46 WHERE day=? AND reviewed IS NULL",
          )
          .bind(v.day)
          .first();
        if (!record) return send({ error: "No outstanding discrepancy" }, 409);
        try {
          const prior = await latest(db, v.day);
          const snap = await observe(
            env,
            v.day,
            now,
            prior?.inputs,
            true,
            true,
          );
          ensure(snap.diagnostics.cross_check.status === "verified" && prior);
          await verifyObservation(env, snap, now, true);
          const original = await db
            .prepare(
              "SELECT row_id FROM book45 WHERE reading_date_et=? AND mode='base_me' ORDER BY row_id DESC LIMIT 1",
            )
            .bind(v.day)
            .first();
          if (original)
            await appendCorrection(
              db,
              snap,
              now,
              v.reason.trim(),
              original.row_id,
              true,
            );
          else await saveReading(db, now, snap, prior, prior, v.reason.trim());
          await db
            .prepare("UPDATE sync45 SET problem=NULL WHERE id=1 AND problem=?")
            .bind(mismatchMessage)
            .run();
          const settlement = await settleLedger(
            env,
            now,
            v.day,
            null,
            clock,
          ).catch(() => "pending");
          return send({ verified: true, day: v.day, settlement }, 201);
        } catch {
          return send(
            {
              error:
                "Could not verify agreement. The decision remains on hold.",
            },
            409,
          );
        }
      }
      if (
        !Number.isInteger(v?.row_id) ||
        !Number.isSafeInteger(v.row_id) ||
        typeof v.reason !== "string" ||
        v.reason.trim().length < 3 ||
        v.reason.length > 220
      )
        return send({ error: "Base row ID and reason required" }, 422);
      const row = await db
        .prepare(
          "SELECT reading_date_et AS day FROM book45 WHERE row_id=? AND mode='base_me'",
        )
        .bind(v.row_id)
        .first();
      if (!row) return send({ error: "Unknown reading" }, 404);
      try {
        const prior = await latest(db, row.day);
        const replacement = await observe(
          env,
          row.day,
          now,
          prior?.inputs,
          true,
          isME(row.day),
        );
        await verifyObservation(env, replacement, now, true);
        await appendCorrection(db, replacement, now, v.reason, v.row_id);
        const settlement = await settleLedger(
          env,
          now,
          row.day,
          null,
          clock,
        ).catch(() => "pending");
        return send({ appended: true, settlement }, 201);
      } catch {
        return send(
          {
            error:
              "Correction requires a current row and complete verified inputs",
          },
          409,
        );
      }
    }
    const last = (await latest(db)) || initial;
    try {
      const sim = simulation(v, last.inputs);
      return send(
        p === "/api/simulate"
          ? { ...sim.result, mode: sim.mode, simulation: true }
          : { day: last.day, changes: changes(last.inputs, sim.inputs) },
      );
    } catch {
      return send({ error: "Incomplete simulation inputs" }, 422);
    }
  }
  return send({ error: "Not found" }, 404);
}
export default {
  async fetch(req, env, ctx) {
    const work=[];
    try {
      return await route(
        req,
        env,
        {waitUntil(p){work.push(p);ctx.waitUntil(p);}},
        Math.floor(Date.now() / 1000),
        () => Date.now() / 1000,
      );
    } catch {
      return send({ error: "Service temporarily unavailable" }, 503);
    } finally {
      ctx?.waitUntil?.(Promise.allSettled(work).then(()=>vendors91.flush(new URL(req.url).pathname.startsWith("/api/research/")?null:env.DB)).catch(()=>console.warn("Metering unavailable")));
    }
  },
};
