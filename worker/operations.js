// The read-only projection uses the recorded result, never today's model or vendor history.
const columns =
  "date,spy_close,sma200,ep_pct_126d,hyg_63d_tr,lqd_63d_tr,credit_spread,tnx_yield,t65_range_pct,t18_active,t62_h1_active,t11_state,t63_pct,t02_28d_ret,composite_score,regime_stance".split(
    ",",
  );
function csvCell(v) {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  ensure(typeof v === "string" && !/^[\s=+@-]/.test(v), "Invalid ledger field");
  return /[",\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
}
async function legacyCSV(db) {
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
function noticeQuery(db, token, now, day, phase, countdown, items) {
  const body = JSON.stringify({
    day,
    snapshot_id: [day, phase, now, VERSION].join("/"),
    stamp: new Date(now * 1000).toISOString(),
    phase,
    countdown,
    changes: items,
  });
  const sql = "INSERT OR IGNORE INTO notices43(token,stamp,body) SELECT ?,?,?";
  return db.prepare(sql).bind(token, now, body);
}
async function checkCalendar(db, now) {
  const { day } = et(now),
    prior = iso(Date.parse(day) / 1000 - 86400);
  const a = cycle(prior),
    b = cycle(day);
  if (a.t18 === b.t18 && a.t62 === b.t62) return;
  const items = changes(
    { ...initial.inputs, day: prior },
    { ...initial.inputs, day },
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
  if (i < 0 || snap.locked || !isME(s.day) || !previous) return [];
  const start = sessions[i][2] - 1800;
  if (now < start || now >= sessions[i][2]) return [];
  const daily = snap.daily ?? dailyState(s),
    results = daily.results.base_me,
    items = [];
  for (const key of ["Base", "Extra-Patient"]) {
    const ep = key === "Extra-Patient";
    const state = daily.watch,
      prev = watch(previous.inputs),
      last = watch(confirmed[key]?.inputs ?? previous.inputs);
    const flipped = (k) => [prev[k], last[k]].some((v) => v !== state[k]);
    const trend =
      flipped(key) || daily.preClose.trend || (ep && daily.preClose.ep);
    const credit = flipped("Credit") || daily.preClose.credit;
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
function channels(env) {
  const list = [];
  if (env.HQ_ALERT_WEBHOOK) list.push("Webhook");
  if (env.RESEND_API_KEY && env.HQ_ALERT_FROM && env.HQ_ALERT_TO)
    list.push("Email");
  if (env.HQ_PUSH_BRIDGE && env.HQ_PUSH_SECRET) list.push("Mobile");
  return list;
}
function activeNotice(e) {
  const allowed = new Set([
    "T65",
    "T65 · Extra-Patient",
    "T11",
    "September",
    "T62",
    "Base",
    "Extra-Patient",
    "Credit",
  ]);
  return {
    ...e,
    changes: e.changes
      .filter((c) => allowed.has(c.signal))
      .map((c) =>
        c.signal === "T62" ? { ...c, reading: "Year 3 Jan–Jun" } : c,
      ),
  };
}
async function sendNotice(env, channel, record) {
  const event = activeNotice(JSON.parse(record.body));
  if (!event.changes.length) return;
  const id = "hq43-" + record.token;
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
