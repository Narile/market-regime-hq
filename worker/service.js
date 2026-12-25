// All requests share one rate-limited market refresh. Only the server chooses the target day and vendors.
async function latest(db, locked = false) {
  const row = await db
    .prepare(
      "SELECT snapshot FROM readings43 " +
        (locked ? "WHERE locked=1 " : "") +
        "ORDER BY day DESC,seq DESC LIMIT 1",
    )
    .first();
  return row ? JSON.parse(row.snapshot) : initial;
}
async function update(db, now, targetDay, last, env) {
  let reason = null;
  try {
    const previous = await latest(db, true);
    if (previous.day >= targetDay.day) return;
    const snap = calculate(
      await quotes(targetDay.day, now, providerFor(env)),
      targetDay,
      previous.state,
      now,
    );
    await saveReading(db, now, snap, last, previous);
    await deliver(env, now);
  } catch (e) {
    reason = [
      "Missing valid market data.",
      "No same-session ^TNX quote before 16:00 ET",
    ].includes(e.message)
      ? e.message
      : "Waiting for complete, verified market data.";
  } finally {
    await db
      .prepare(
        "UPDATE refresh43 SET finished=1,reason=? WHERE id=1 AND started=?",
      )
      .bind(reason, now)
      .run();
  }
}
async function market(db, ctx, now, active, env = { DB: db }) {
  let [last, info] = await Promise.all([
    latest(db),
    db.prepare("SELECT * FROM refresh43 WHERE id=1").first(),
  ]);
  const inputs = { ...last.inputs, ...cycle(et(now).day) };
  const current = health({ ...last, inputs, result: model(inputs) }, now);
  if (now < sessions[dates.indexOf(last.day)][1])
    return {
      ...current,
      stale: true,
      fault:
        "Historical example only. The saved date is ahead of the server clock.",
    };
  let want;
  try {
    want = target(now);
  } catch {
    return {
      ...current,
      stale: true,
      fault: "The NYSE calendar needs an update.",
    };
  }
  const locked = want.day === last.day && last.locked;
  const need = !locked && (want.day > last.day || !last.locked);
  const open = sessions[want.i][1],
    pre = open + 21600,
    eod = open + 24300;
  const delay = info?.finished ? (info.reason ? 120 : 900) : 45;
  const ready =
    !info ||
    now - info.started >= delay ||
    (info.finished &&
      ((want.locked && info.started < eod) ||
        (now >= pre && info.started < pre)));
  let refreshing = need && !!info && !info.finished && now - info.started < 45;
  if (active && need && ready) {
    const res = await db
      .prepare(
        "INSERT INTO refresh43(id,started,finished) VALUES (1,?,0) ON CONFLICT(id) DO UPDATE SET started=excluded.started,finished=0 WHERE refresh43.started=? AND refresh43.started<?",
      )
      .bind(now, info?.started ?? -1, now)
      .run();
    if (res.meta.changes > 0) {
      ctx.waitUntil(update(db, now, want, last, env));
      refreshing = true;
    }
  }
  return { ...current, refreshing, fault: (need && info?.reason) || null };
}
function chartPoint(k, snap) {
  const s = snap.inputs,
    d = snap.diagnostics,
    r = snap.result;
  const val = {
    CORE_TREND: r.trend_diff,
    EP: s.epPct,
    CORE_CREDIT: r.credit_spread,
    T65: s.t65,
    T18: s.t18,
    T62: s.t62,
    T11: s.vix >= d.vix_avg + 5 ? (d.move < d.move_avg + 15 ? 1 : -1) : 0,
    T63: s.t63,
    T02: s.t02,
    T74: s.vtExp,
    rvol: s.rv20,
    curve: r.vix_ratio,
    breadth: s.sec,
  }[k];
  return [snap.day, Number(val.toFixed(5))];
}
async function history(db, k) {
  const base = charts[k],
    points = new Map(base.recent);
  const rows = await db
    .prepare(
      "SELECT snapshot FROM readings43 WHERE locked=1 ORDER BY day DESC LIMIT 270",
    )
    .all();
  for (const entry of rows.results.reverse()) {
    const [day, v] = chartPoint(k, JSON.parse(entry.snapshot));
    points.set(day, v);
  }
  const arr = [...points].sort(([a], [b]) => a.localeCompare(b));
  const long = new Map(base.long.map((pair) => [pair[0].slice(0, 7), pair]));
  for (const pair of arr) long.set(pair[0].slice(0, 7), pair);
  return {
    recent: arr.slice(-252),
    ...(base.missing ? { missing: base.missing } : {}),
    long: [...long.values()].slice(-361),
  };
}
const safeHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const send = (object, code = 200) =>
  Response.json(object, { status: code, headers: safeHeaders });
const htmlPage = (body) =>
  new Response(body, {
    headers: {
      ...safeHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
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
async function route(request, env, ctx, now) {
  const db = env.DB,
    url = new URL(request.url),
    p = url.pathname;
  const get = request.method === "GET" || request.method === "HEAD";
  if (get && Object.hasOwn(publicFiles, p)) {
    const [type, data, binary] = publicFiles[p];
    return new Response(
      request.method === "HEAD"
        ? null
        : binary
          ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          : data,
      {
        headers: {
          ...safeHeaders,
          "Content-Type": type,
          "Cache-Control":
            p.startsWith("/assets/") || p.startsWith("/_expo/")
              ? "public, max-age=31536000, immutable"
              : "no-cache",
        },
      },
    );
  }
  if (request.method === "GET" && p === "/api/ledger.csv") return ledgerCSV(db);
  if (request.method === "GET" && p === "/api/operations")
    return send(await marketStatus(env, now));
  if (request.method === "GET" && p === "/api/feed-status")
    return send(await checkSource(env, now));
  if (get && ["/api/snapshot", "/api/alerts"].includes(p)) {
    await checkCalendar(db, now);
    if (channels(env).length) ctx.waitUntil(deliver(env, now));
  }
  if (get && p === "/feedback") return inbox(request, env, url);
  if (get && p === "/api/snapshot") {
    const mode = url.searchParams.get("mode") || "base";
    if (!["base", "extra_patient"].includes(mode))
      return send({ error: "Invalid mode" }, 422);
    const snap = await market(db, ctx, now, true, env),
      inputs = { ...snap.inputs, mode };
    // Pre-score midnight changes so an open tab can flip even during network loss.
    const today = et(now).day,
      nextDate = iso(Date.parse(today) / 1000 + 86400);
    let calendar_next;
    if (JSON.stringify(cycle(today)) !== JSON.stringify(cycle(nextDate))) {
      const t = Date.parse(nextDate) / 1000;
      const midnight = et(t + 14400).day === nextDate ? t + 14400 : t + 18000;
      const next = { ...inputs, ...cycle(nextDate) };
      calendar_next = { at: midnight, inputs: next, result: model(next) };
    }
    return send({ ...snap, inputs, result: model(inputs), calendar_next });
  }
  if (get && p.startsWith("/api/chart/") && Object.hasOwn(charts, p.slice(11)))
    return send(await history(db, p.slice(11)));
  if (get && p === "/api/alerts") {
    const snap = await market(db, ctx, now, true, env);
    const recent = await db
      .prepare(
        "SELECT id AS seq,body AS event FROM notices43 UNION ALL SELECT -seq AS seq,event FROM readings43 WHERE event IS NOT NULL ORDER BY seq DESC LIMIT 40",
      )
      .all();
    return send({
      events: recent.results.map((r) => ({
        id: r.seq,
        ...JSON.parse(r.event),
      })),
      channels: channels(env),
      watch: watch(snap.inputs),
      day: snap.day,
      paused: !!(snap.stale || snap.fault),
      webKey: null,
      native: false,
    });
  }
  if (
    request.method === "POST" &&
    ["/api/feedback", "/api/simulate", "/api/alert-preview"].includes(p)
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
    const s = checked(v);
    if (!s) return send({ ok: false }, 422);
    if (p === "/api/simulate") return send(model(s));
    const snap = await latest(db);
    return send({ day: snap.day, changes: changes(snap.inputs, s) });
  }
  return send({ error: "Not found" }, 404);
}
export default {
  async fetch(req, env, ctx) {
    try {
      return await route(req, env, ctx, Math.floor(Date.now() / 1000));
    } catch {
      return send({ error: "Service temporarily unavailable" }, 503);
    }
  },
};
