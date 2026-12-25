// The read-only projection uses the recorded result, never today's model or vendor history.
const columns =
  "date,spy_close,sma200,ep_pct_126d,hyg_63d_tr,lqd_63d_tr,credit_spread,tnx_yield,t65_range_pct,t18_active,t62_h1_active,t11_state,t63_pct,t74_state,t02_28d_ret,composite_score,regime_stance".split(
    ",",
  );
async function seedClose(db) {
  // Carry over the one verified v4.3 Yahoo close, with its real capture timestamp.
  const stamp = Math.floor(Date.parse(initial.as_of) / 1000);
  await db
    .prepare(
      "INSERT OR IGNORE INTO readings43(stamp,day,locked,snapshot) SELECT ?,?,1,? WHERE NOT EXISTS(SELECT 1 FROM readings43 WHERE day=? AND locked=1)",
    )
    .bind(stamp, initial.day, JSON.stringify(initial), initial.day)
    .run();
}
function csvCell(v) {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  ensure(typeof v === "string" && !/^[\s=+@-]/.test(v), "Invalid ledger field");
  return /[",\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
}
async function ledgerCSV(db) {
  await seedClose(db);
  const limit = 600,
    lines = [columns.join(",")];
  let after = "";
  const max = (
    await db
      .prepare("SELECT MAX(day) AS d FROM readings43 WHERE locked=1")
      .first()
  ).d;
  while (after < max) {
    const { results } = await db
      .prepare(
        "SELECT * FROM regime_ledger WHERE date>? AND date<=? ORDER BY date LIMIT ?",
      )
      .bind(after, max, limit)
      .all();
    if (!results.length) break;
    for (const row of results)
      lines.push(columns.map((k) => csvCell(row[k])).join(","));
    after = results.at(-1).date;
  }
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      ...safeHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="Market-Regime-Ledger-v4.3.csv"',
    },
  });
}
const calendarSignals = ["September", "T62"];
function noticeQuery(
  db,
  token,
  now,
  day,
  phase,
  countdown,
  items,
  reading = false,
) {
  const body = JSON.stringify({
    day,
    stamp: new Date(now * 1000).toISOString(),
    phase,
    countdown,
    changes: items,
  });
  const sql =
    "INSERT OR IGNORE INTO notices43(token,stamp,body) SELECT ?,?,?" +
    (reading
      ? " WHERE EXISTS(SELECT 1 FROM readings43 WHERE stamp=? AND day=?)"
      : "");
  return db.prepare(sql).bind(token, now, body, ...(reading ? [now, day] : []));
}
async function checkCalendar(db, now) {
  const { day } = et(now),
    prior = iso(Date.parse(day) / 1000 - 86400);
  const a = cycle(prior),
    b = cycle(day);
  if (a.t18 === b.t18 && a.t62 === b.t62) return;
  const items = changes(
    { ...initial.inputs, ...a },
    { ...initial.inputs, ...b },
  ).filter((v) => calendarSignals.includes(v.signal));
  if (items.length)
    await noticeQuery(
      db,
      "calendar-" + day,
      now,
      day,
      "Calendar",
      null,
      items,
    ).run();
}
function preClose(snap, previous, now, confirmed = {}) {
  const s = snap.inputs,
    i = dates.indexOf(snap.day);
  if (i < 0 || snap.locked || ![0, 10].includes(s.t) || !previous) return [];
  const start = sessions[i][1] + 21600; // 15:30 Eastern
  if (now < start || now >= sessions[i][2]) return [];
  const results = model(s),
    items = [];
  for (const key of s.t === 0 ? ["Base", "Extra-Patient"] : ["Extra-Patient"]) {
    const ep = key === "Extra-Patient";
    const state = watch(s),
      prev = watch(previous.inputs),
      last = watch(confirmed[key]?.inputs ?? previous.inputs);
    const flipped = (k) => [prev[k], last[k]].some((v) => v !== state[k]);
    const trend =
      flipped(key) ||
      Math.abs(results.trend_diff) <= 0.5 ||
      (ep && Math.abs(s.epPct - 20) <= 0.5);
    const credit = flipped("Credit") || Math.abs(results.credit_spread) <= 0.5;
    if (!trend && !credit) continue;
    const desc = (v) =>
      [trend && "Trend " + v[key], credit && "Credit " + v.Credit]
        .filter(Boolean)
        .join(", ");
    items.push({
      signal: key,
      before: desc(last),
      after: desc(state),
      reading:
        "Check before close · SPY " +
        signed(results.trend_diff, 3) +
        "%" +
        (ep ? " · EP " + s.epPct.toFixed(2) + "%" : "") +
        " · Credit " +
        signed(results.credit_spread, 3) +
        "%",
    });
  }
  return items;
}
async function confirmations(db, day) {
  const rows = await db
    .prepare(
      "SELECT snapshot FROM readings43 WHERE locked=1 AND day<? ORDER BY day DESC LIMIT 32",
    )
    .bind(day)
    .all();
  const history = rows.results.map((row) => JSON.parse(row.snapshot));
  return {
    Base: history.find((s) => s.inputs.t === 0),
    "Extra-Patient": history.find((s) => [0, 10].includes(s.inputs.t)),
  };
}
async function saveReading(db, now, snap, last, previous) {
  const diffs = changes(last.inputs, snap.inputs).filter(
    (v) => !calendarSignals.includes(v.signal),
  );
  const checks = preClose(
    snap,
    previous,
    now,
    [0, 10].includes(snap.inputs.t) && !snap.locked
      ? await confirmations(db, snap.day)
      : {},
  );
  const queries = [
    db
      .prepare(
        "INSERT OR IGNORE INTO readings43(stamp,day,locked,snapshot) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM refresh43 WHERE id=1 AND started=?) AND NOT EXISTS(SELECT 1 FROM readings43 WHERE day>=? AND locked=1)",
      )
      .bind(
        now,
        snap.day,
        Number(snap.locked),
        JSON.stringify(snap),
        now,
        snap.day,
      ),
  ];
  if (diffs.length)
    queries.push(
      noticeQuery(
        db,
        "state-" + now,
        now,
        snap.day,
        snap.locked ? "Close" : "Intraday",
        snap.inputs.t,
        diffs,
        true,
      ),
    );
  if (checks.length)
    queries.push(
      noticeQuery(
        db,
        "pre-" + snap.day,
        now,
        snap.day,
        "Pre-close",
        snap.inputs.t,
        checks,
        true,
      ),
    );
  await db.batch(queries);
}
function channels(env) {
  const list = [];
  if (env.HQ_ALERT_WEBHOOK) list.push("Webhook");
  if (env.RESEND_API_KEY && env.HQ_ALERT_FROM && env.HQ_ALERT_TO)
    list.push("Email");
  if (env.HQ_PUSH_BRIDGE && env.HQ_PUSH_SECRET) list.push("Mobile");
  return list;
}
async function sendNotice(env, channel, record) {
  const event = JSON.parse(record.body),
    id = "hq43-" + record.token;
  const title = "Market Regime HQ · " + event.phase + " · " + event.day;
  const text = event.changes
    .map(
      (x) => x.signal + " · " + x.before + " → " + x.after + "\n" + x.reading,
    )
    .join("\n\n");
  let url = env.HQ_ALERT_WEBHOOK,
    token = env.HQ_WEBHOOK_TOKEN,
    body = { id, title, text, event };
  if (channel === "Email") {
    url = "https://api.resend.com/emails";
    token = env.RESEND_API_KEY;
    body = {
      from: env.HQ_ALERT_FROM,
      to: [env.HQ_ALERT_TO],
      subject: title,
      text,
    };
  } else if (channel === "Mobile") {
    url = env.HQ_PUSH_BRIDGE;
    token = env.HQ_PUSH_SECRET;
    body = {
      id,
      apns: { aps: { alert: { title, body: text } } },
      fcm: { notification: { title, body: text } },
      data: { screen: "alerts", eventId: id },
    };
  }
  const parsed = new URL(url);
  ensure(parsed.protocol === "https:" && !parsed.username && !parsed.password);
  const headers = { "Content-Type": "application/json", "Idempotency-Key": id };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  ensure(response.ok);
}
async function deliver(env, now) {
  const db = env.DB,
    configured = channels(env);
  if (!configured.length) return;
  const { results } = await db
    .prepare(
      "SELECT * FROM notices43 WHERE stamp>? ORDER BY stamp DESC LIMIT 8",
    )
    .bind(now - 3600)
    .all();
  for (const r of results) {
    if (
      r.token.startsWith("pre-") &&
      now >= sessions[dates.indexOf(JSON.parse(r.body).day)][2]
    )
      continue;
    for (const channel of configured) {
      const claim = await db
        .prepare(
          "INSERT INTO dispatch43(notice,channel,state,attempts,due) VALUES(?,?,'waiting',1,?) ON CONFLICT(notice,channel) DO UPDATE SET attempts=attempts+1,due=excluded.due WHERE state='waiting' AND attempts<4 AND due<=?",
        )
        .bind(r.id, channel, now + 60, now)
        .run();
      if (!claim.meta.changes) continue;
      try {
        await sendNotice(env, channel, r);
        await db
          .prepare(
            "UPDATE dispatch43 SET state='sent' WHERE notice=? AND channel=?",
          )
          .bind(r.id, channel)
          .run();
      } catch {
        await db
          .prepare(
            "UPDATE dispatch43 SET state='failed' WHERE notice=? AND channel=? AND attempts>=4",
          )
          .bind(r.id, channel)
          .run();
      }
    }
  }
}
// GET only. No caller can specify a date, prices, destinations, messages or scores.
// Use the same server-owned refresh clock and lock as interactive requests.
async function marketStatus(env, now) {
  const db = env.DB;
  await seedClose(db);
  await checkCalendar(db, now);
  const work = [];
  const first = await market(
    db,
    {
      waitUntil(p) {
        work.push(p);
      },
    },
    now,
    true,
    env,
  );
  await Promise.all(work);
  await deliver(env, now);
  const current = work.length ? await market(db, null, now, false, env) : first;
  const ledger = await db
    .prepare("SELECT COUNT(*) AS rows, MAX(date) AS last FROM regime_ledger")
    .first();
  const recent = await db
    .prepare("SELECT token FROM notices43 ORDER BY id DESC LIMIT 1")
    .first();
  const pending = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM dispatch43 JOIN notices43 ON notice=id WHERE stamp>? AND state!='sent'",
    )
    .bind(now - 3600)
    .first();
  return {
    day: current.day,
    locked: current.locked,
    serverTime: new Date(now * 1000).toISOString(),
    session: target(now).day,
    score: current.result.score,
    ledger,
    refreshing: !!current.refreshing,
    fault: current.fault,
    stale: current.stale,
    lastAlert: recent?.token || null,
    pending: pending.n,
    channels: channels(env),
  };
}

// A read-only feed check. Do not feed replay data into alerts or the ledger.
async function checkSource(env, now) {
  const db = env.DB,
    day = target(now);
  const lease = await db
    .prepare(
      "INSERT INTO source_check43(id,started,status) VALUES(1,?,NULL) ON CONFLICT(id) DO UPDATE SET started=excluded.started,status=NULL WHERE started<=?",
    )
    .bind(now, now - 900)
    .run();
  if (!lease.meta.changes) {
    const row = await db
      .prepare("SELECT status FROM source_check43 WHERE id=1")
      .first();
    return row?.status ? JSON.parse(row.status) : { checking: true };
  }
  let status = {
    verified: false,
    day: day.day,
    checked: new Date(now * 1000).toISOString(),
  };
  try {
    const f = await quotes(day.day, now, providerFor(env));
    const snap = calculate(f, day, null, now);
    status = {
      ...status,
      verified: true,
      symbols: Object.keys(f).length,
      source: f.HYG.source,
      tnx_at: snap.diagnostics.tnx_at,
      adjusted_spread: snap.result.credit_spread,
    };
  } catch (e) {
    status.reason = String(e.message).match(
      /^(Some market inputs|A data provider|A primary price|No same-session|Dividend|[A-Z]+ history)/,
    )
      ? e.message
      : "Incomplete data";
  }
  await db
    .prepare("UPDATE source_check43 SET status=? WHERE started=?")
    .bind(JSON.stringify(status), now)
    .run();
  return status;
}
