import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import handler from "../dist/server/index.js";
const read = (p) => readFileSync(p, "utf8"),
  data = (p) => JSON.parse(read(p + ".json"));
const initial = data("seed/close"),
  charts = data("seed/charts"),
  sessions = data("seed/sessions");
const api = Function(
  "initial",
  "sessions",
  "charts",
  "const publicFiles={};" +
    ["model", "market", "providers", "operations", "service"]
      .map((k) => read("worker/" + k + ".js"))
      .join("\n")
      .split("export default")[0] +
    ";return {calculate,decodePrices,model,checked,changes,health,target,step,market,route,creditCheck,symbols,cycle,et,validRate,ledgerCSV,seedClose,providerFor,checkCalendar,preClose,deliver,saveReading,channels,quotes,marketStatus}",
)(initial, sessions, charts);
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(read("drizzle/0000_beta.sql"));
  db.exec(read("drizzle/0001_rules43.sql"));
  db.exec(read("drizzle/0002_production.sql"));
  const DB = {
    batch(queries) {
      db.exec("BEGIN");
      try {
        const out = queries.map((q) => q.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    prepare(sql) {
      const q = db.prepare(sql);
      let args = [];
      return {
        bind(...v) {
          args = v;
          return this;
        },
        first() {
          return q.get(...args);
        },
        all() {
          return { results: q.all(...args) };
        },
        run() {
          return { meta: q.run(...args) };
        },
      };
    },
  };
  const pending = [],
    ctx = {
      waitUntil(x) {
        pending.push(x);
      },
    };
  const server = "https://beta.example.org";
  const req = (path, v, extra = {}) =>
    new Request(server + path, {
      method: v ? "POST" : "GET",
      body: v ? JSON.stringify(v) : undefined,
      headers: { "Content-Type": "application/json", origin: server, ...extra },
    });
  const env = { DB, HQ_FEEDBACK_OWNER: "owner@example.org" };
  const send = (p, v, headers, now = 1798243200) =>
    api.route(req(p, v, headers), env, ctx, now);
  return { env, send, req, ctx, db, pending };
}
test("Hosted bundle only exposes allowlisted files", async () => {
  const { env, req, ctx } = setup();
  const fetch = (p) => handler.fetch(req(p), env, ctx);
  const html = await (await fetch("/")).text();
  const js = await (await fetch(html.match(/script src="([^"]+)"/)[1])).text();
  assert.match(js, /Send feedback/);
  assert.match(js, /Share app link/);
  assert.doesNotMatch(js, /Market-Regime-HQ.zip|Reports & downloads/);
  assert.match(await (await fetch("/files/")).text(), /5\/5 passed/);
  for (const p of [
    "/files/Market-Regime-HQ.zip",
    "/api/spec",
    "/.env",
    "/.git/config",
    "/.openai/hosting.json",
    "/worker/model.js",
    "/api/chart/constructor",
    "/api/feedback",
  ])
    assert.equal((await fetch(p)).status, 404);
  const sw = await (await fetch("/beta-sw.js")).text();
  const paths = JSON.parse(sw.split("paths=")[1].split(";")[0]);
  for (const p of paths) {
    assert(!(p.startsWith("/api/") || p.startsWith("/feedback")));
    assert.equal((await fetch(p)).status, 200);
  }
});
test("All five handoff scenarios match Python output exactly", async () => {
  const { send } = setup();
  for (const { inputs, expected } of data("tests/reference"))
    assert.deepEqual(
      await (await send("/api/simulate", inputs)).json(),
      expected,
    );
});
test("All fourteen presets, both modes, match Python", () => {
  for (const row of Object.values(data("tests/presets")).flat())
    assert.deepEqual(api.model(api.checked(row.inputs)), row.result);
});
test("The 13 charts and alert preview work independently of the current score", async () => {
  const { send } = setup();
  const get = async (p) => (await send(p)).json();
  for (const key of Object.keys(charts)) {
    const r = await get("/api/chart/" + key);
    assert.deepEqual(r.recent, charts[key].recent);
    assert.deepEqual(r.long, charts[key].long);
  }
  const snap = await get("/api/snapshot");
  assert.equal(snap.result.score, 75);
  assert.equal(snap.stale, false);
  assert.equal(
    (await get("/api/snapshot?mode=extra_patient")).inputs.mode,
    "extra_patient",
  );
  const change = await (
    await send("/api/alert-preview", { ...snap.inputs, t65: 88 })
  ).json();
  assert.deepEqual(
    change.changes.map((x) => x.signal),
    ["T65"],
  );
  assert.deepEqual(await get("/api/snapshot"), snap);
  assert.equal(Object.keys((await get("/api/alerts")).watch).length, 9);
});
test("Feedback stored once, escaped in owner-only inbox, inaccessible to other testers", async () => {
  const { send, db } = setup();
  const f = {
    id: crypto.randomUUID(),
    category: "Bug",
    message: "<b>private test</b>",
    mode: "base",
    simulation: false,
    score: 70,
    day: initial.day,
  };
  for (let j = 0; j < 2; j++)
    assert.equal((await send("/api/feedback", f)).status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) as n FROM feedback").get().n, 1);
  assert.equal((await send("/feedback")).status, 403);
  assert.equal(
    (
      await send("/feedback", null, {
        "oai-authenticated-user-email": "friend@example.org",
      })
    ).status,
    403,
  );
  const html = await (
    await send("/feedback", null, {
      "oai-authenticated-user-email": "owner@example.org",
    })
  ).text();
  assert.match(html, /&lt;b&gt;private test/);
  assert.doesNotMatch(html, /<b>private test/);
  assert.equal(
    (await send("/api/feedback", f, { origin: "https://other.example" }))
      .status,
    403,
  );
  assert.equal(
    (await send("/api/feedback", { ...f, message: "x".repeat(1201) })).status,
    422,
  );
  assert.equal((await send("/api/feedback", { ...f, score: "0" })).status, 422);
});
test("Reject incomplete simulations and guard thresholds", async () => {
  const { send } = setup();
  for (const invalid of [
    {},
    { ...initial.inputs, spy: -1 },
    { ...initial.inputs, t65: 101 },
    { ...initial.inputs, extra: true },
  ])
    assert.equal((await send("/api/simulate", invalid)).status, 422);
  assert.equal(
    api.model({ ...initial.inputs, hyg: 0.42, lqd: 1 }).states.CORE_CREDIT,
    "TIGHTENING",
  );
  assert.equal(api.model({ ...initial.inputs, t65: 80 }).macro_veto, false);
  assert.equal(api.model({ ...initial.inputs, t65: 80.0001 }).score, 62);
});
test("NYSE dates, close checkpoint and session expiry respect Christmas and early close", () => {
  const ts = (s) => Date.parse(s) / 1000;
  assert.equal(api.target(ts("2026-12-25T17:00Z")).day, "2026-12-24");
  assert.equal(api.target(ts("2026-12-24T20:00Z")).locked, false);
  assert.equal(api.health(initial, ts("2026-12-30T20:59Z")).stale, false);
  assert.equal(api.health(initial, ts("2026-12-30T21:00Z")).stale, true);
});
test("An unavailable provider holds data and prevents a repeated fetch", async () => {
  const { env, ctx, pending } = setup();
  let calls = 0,
    prior = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    throw Error("unavailable");
  };
  try {
    const now = Date.parse("2026-12-28T16:15Z") / 1000;
    const a = await api.market(env.DB, ctx, now, true);
    assert.equal(a.refreshing, true);
    await Promise.all(pending);
    const count = calls;
    const b = await api.market(env.DB, ctx, now + 12, true);
    assert.equal(calls, count);
    assert.equal(b.day, initial.day);
    assert.ok(b.fault);
  } finally {
    globalThis.fetch = prior;
  }
});
test("Validate distributions before credit can move", () => {
  const i = sessions.findIndex((row) => row[0] === initial.day);
  const series = new Map(
    sessions
      .slice(i - 63, i + 1)
      .map(([day], j) => [
        day,
        { close: j ? 99 : 100, adj: 99, div: j === 1 ? 1 : 0 },
      ]),
  );
  assert.equal(api.creditCheck(series, i).adjusted_pct, 0);
  series.get(initial.day).adj = null;
  assert.throws(() => api.creditCheck(series, i));
});
test("Locks and hold counters are preserved", () => {
  const a = api.step({}, "2026-12-22", 24, 16, true, false);
  const b = api.step(a, "2026-12-23", 36, 17, false, false);
  assert.equal(a.armed, true);
  assert.equal(a.remaining, 63);
  assert.equal(b.vt, "FIRED");
  assert.equal(b.held, 2);
  assert.equal(b.remaining, 62);
});

test("Cycle changes at July 1 ET and the live quote cutoff is exclusive", async () => {
  const ts = (s) => Date.parse(s) / 1000;
  assert.equal(api.cycle(api.et(ts("2027-07-01T03:59:59Z")).day).t62, 1);
  assert.equal(api.cycle(api.et(ts("2027-07-01T04:00:00Z")).day).t62, 0);
  assert.equal(
    api.validRate(
      ts("2027-06-30T19:59:59Z"),
      5,
      "2027-06-30",
      ts("2027-06-30T20:15:00Z"),
    ),
    true,
  );
  assert.equal(
    api.validRate(
      ts("2027-06-30T20:00:00Z"),
      5,
      "2027-06-30",
      ts("2027-06-30T20:15:00Z"),
    ),
    false,
  );
  assert.equal(
    api.validRate(
      ts("2027-06-29T19:59:59Z"),
      5,
      "2027-06-30",
      ts("2027-06-30T20:15:00Z"),
    ),
    false,
  );
});
test("All 25 official expectations and all chart windows", () => {
  let count = 0;
  for (const { inputs, checks } of data("tests/reference")) {
    const result = api.model(api.checked(inputs));
    for (const [key, v] of Object.entries(checks)) {
      if (key === "crosstalk_contains")
        assert.ok(result.crosstalk.some((x) => x.includes(v)));
      else assert.deepEqual(result[key], v);
      count++;
    }
  }
  assert.equal(count, 25);
  assert.equal(Object.keys(charts).length, 13);
  for (const series of Object.values(charts))
    assert.equal(series.recent.length, 252);
});

const ts = (iso) => Date.parse(iso) / 1000;
test("Neutral floor, confirmation windows and exact guardrail boundaries", () => {
  const r = (patch) => api.model({ ...initial.inputs, ...patch });
  for (const vm of ["ACTIVE", "IDLE"]) {
    assert.equal(r({ vm, t65: 91.5 }).score, 62);
    assert.equal(r({ vm, t18: 1 }).points.vix_move_t11, 2);
    assert.equal(r({ vm, t18: 1 }).score, 34);
  }
  assert.equal(r({ vm: "DANGER", t65: 88 }).points.vix_move_t11, 0);
  for (const mode of ["extra_patient", "base"])
    for (const t of [0, 1, 2, 9, 10, 11, 12]) {
      const required =
        t <= 1 || (mode === "extra_patient" && [10, 11].includes(t));
      for (const sign of [-1, 1]) {
        assert.equal(
          r({ mode, t, hyg: sign * 0.15, lqd: 0 }).near_tie,
          required,
        );
        assert.equal(
          r({ mode, t, spy: sign === 1 ? 100.15 : 99.85, sma: 100 }).near_tie,
          required,
        );
        assert.equal(
          r({ mode, t, hyg: sign * 0.15001, lqd: 0 }).near_tie,
          false,
        );
      }
    }
});
test("CSV exports only locked rows, blocks update, delete and replace, preserves vendor precision", async () => {
  const { send, db, env } = setup();
  const response = await send("/api/ledger.csv");
  const csv = await response.text();
  assert.match(response.headers.get("content-disposition"), /attachment/);
  assert.equal(
    csv.split("\r\n")[0],
    "date,spy_close,sma200,ep_pct_126d,hyg_63d_tr,lqd_63d_tr,credit_spread,tnx_yield,t65_range_pct,t18_active,t62_h1_active,t11_state,t63_pct,t74_state,t02_28d_ret,composite_score,regime_stance",
  );
  assert.equal(csv.trim().split("\r\n").length, 2);
  assert.ok(csv.includes("2026-12-24,740.22998046875"));
  assert.match(csv, /,75,Constructive/);
  assert.throws(
    () => db.exec("UPDATE readings43 SET snapshot='{}' WHERE locked=1"),
    /Immutable/,
  );
  assert.throws(
    () => db.exec("DELETE FROM readings43 WHERE locked=1"),
    /Immutable/,
  );
  db.exec(
    "INSERT OR REPLACE INTO readings43(stamp,day,locked,snapshot) VALUES(1,'2026-12-24',1,'{}')",
  );
  db.exec(
    "INSERT INTO readings43(stamp,day,locked,snapshot) VALUES(3,'2026-12-28',0,'{}')",
  );
  assert.equal(await (await api.ledgerCSV(env.DB)).text(), csv);
  assert.equal((await send("/api/ledger.csv", {})).status, 404);
});
test("Scheduled 15:30 decisions compare prior close, observe both margins and respect T-10", async () => {
  const input = { ...initial.inputs, spy: 102, sma: 100, hyg: 2, lqd: 0, t: 0 };
  const make = (patch) => ({
    day: "2026-12-31",
    locked: false,
    inputs: { ...input, ...patch },
  });
  const time = ts("2026-12-31T20:30Z");
  for (const patch of [
    { spy: 100.5 },
    { hyg: -0.5 },
    { spy: 99.5 },
    { hyg: 0.5 },
    { spy: 97 },
    { hyg: -3 },
  ]) {
    const a = make(patch);
    assert.equal(api.preClose(a, make({}), time - 1).length, 0);
    assert.equal(
      api.preClose(a, make({}), time).length,
      patch.spy === 97 ? 1 : 2,
    );
    assert.equal(api.preClose(a, make({}), time + 1800).length, 0);
  }
  assert.equal(api.preClose(make({ spy: 100.5001 }), make({}), time).length, 0);
  assert.equal(
    api.preClose(make({ t: 1, hyg: 0.1 }), make({}), time).length,
    0,
  );
  assert.deepEqual(
    api
      .preClose(make({ t: 10, epPct: 18 }), make({}), time)
      .map((v) => v.signal),
    ["Extra-Patient"],
  );
  const a = make({ spy: 100.1 }),
    { env, db } = setup();
  for (const now of [time, time + 70]) {
    db.prepare(
      "INSERT OR REPLACE INTO refresh43(id,started,finished) VALUES(1,?,0)",
    ).run(now);
    await api.saveReading(env.DB, now, a, make({}), make({}));
  }
  assert.equal(
    db
      .prepare("SELECT COUNT(*) AS n FROM notices43 WHERE token LIKE 'pre-%'")
      .get().n,
    1,
  );
});
test("Calendar events fire without quotes, across weekends, with exactly one per change", async () => {
  const { env, db } = setup();
  for (const date of [
    "2027-01-01T05:00Z",
    "2027-07-01T04:00Z",
    "2027-09-01T04:00Z",
    "2027-10-01T04:00Z",
    "2028-01-01T05:00Z",
  ]) {
    for (const delta of [-1, 0, 1, 120])
      await api.checkCalendar(env.DB, ts(date) + delta);
  }
  assert.deepEqual(
    db
      .prepare("SELECT body FROM notices43 ORDER BY id")
      .all()
      .map((x) => JSON.parse(x.body).changes[0].after),
    ["ON", "OFF", "caution on", "caution off"],
  );
  const changes = api.changes(initial.inputs, {
    ...initial.inputs,
    t02: 10,
    vt: "ARMED",
    t65: 80.01,
    vm: "DANGER",
  });
  assert.deepEqual(
    changes.map((x) => x.signal),
    ["T65", "T11", "T74", "T02"],
  );
  assert.deepEqual(
    api
      .changes(
        { ...initial.inputs, vm: "IDLE", t65: 81 },
        { ...initial.inputs, t65: 80 },
      )
      .map((x) => x.signal),
    ["T65", "T11"],
  );
});
test("Delivery is opt-in, leased, idempotent and retries transient failures without exposing credentials", async () => {
  const { env, db, send } = setup(),
    now = ts("2027-07-01T04:00Z");
  await api.checkCalendar(env.DB, now);
  assert.deepEqual(api.channels(env), []);
  const saved = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([url, init]);
    return new Response("", { status: calls.length === 1 ? 503 : 200 });
  };
  try {
    Object.assign(env, {
      HQ_ALERT_WEBHOOK: "https://example.org/webhook",
      RESEND_API_KEY: "local-only",
      HQ_ALERT_FROM: "from@example.org",
      HQ_ALERT_TO: "to@example.org",
      HQ_PUSH_BRIDGE: "https://example.org/mobile",
      HQ_PUSH_SECRET: "private-test",
    });
    await api.deliver(env, now);
    await api.deliver(env, now + 1);
    assert.equal(calls.length, 3);
    await api.deliver(env, now + 60);
    await api.deliver(env, now + 130);
    assert.equal(calls.length, 4);
    assert.equal(
      calls[0][1].headers["Idempotency-Key"],
      calls[3][1].headers["Idempotency-Key"],
    );
    assert.ok(JSON.parse(calls[2][1].body).apns.aps.alert);
    assert.match(JSON.parse(calls[1][1].body).text, /T62/);
    assert.equal(
      db
        .prepare("SELECT count(*) as n FROM dispatch43 WHERE state='sent'")
        .get().n,
      3,
    );
    assert.doesNotMatch(
      await (await send("/api/alerts")).text(),
      /example.org|local-only|private-test/,
    );
  } finally {
    globalThis.fetch = saved;
  }
});
test("The provider selection is explicit and declines missing keys", async () => {
  assert.equal(api.providerFor().constructor.name, "YahooProvider");
  assert.throws(() => api.providerFor({ MARKET_DATA_PROVIDER: "tiingo" }));
  assert.equal(
    api.providerFor({ MARKET_DATA_PROVIDER: "tiingo", TIINGO_TOKEN: "test" })
      .constructor.name,
    "TiingoProvider",
  );
  assert.throws(() => api.providerFor({ MARKET_DATA_PROVIDER: "typo" }));
});
test("Production clock refreshes at 15:30 and 16:15 regardless of previous poll, without rewriting a lock", async () => {
  const { env, db } = setup();
  const day = "2026-12-31",
    i = sessions.findIndex((s) => s[0] === day),
    t = ts("2026-12-31T20:30Z");
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    const s = decodeURIComponent(new URL(url).pathname.split("/").at(-1));
    const rows = sessions.slice(i - 1499, i + 1);
    const bond = ["HYG", "LQD"].includes(s),
      close = rows.map((r, j) =>
        bond
          ? j === 1499
            ? 99
            : 100
          : s === "^TNX"
            ? 4 + j * 0.001
            : 100 + Math.cos(j) * 0.01,
      );
    return Response.json({
      chart: {
        result: [
          {
            meta: {
              symbol: s,
              regularMarketTime: t - 9,
              regularMarketPrice: 5,
            },
            timestamp: rows.map((r) => r[1]),
            events: bond
              ? { dividends: { a: { date: rows.at(-1)[1], amount: 1 } } }
              : {},
            indicators: {
              quote: [{ close, high: close, low: close }],
              adjclose: [{ adjclose: close.map(() => 99) }],
            },
          },
        ],
      },
    });
  };
  try {
    await api.marketStatus(env, t - 30);
    assert.equal((await api.marketStatus(env, t)).locked, false);
    assert.equal(
      db
        .prepare("SELECT COUNT(*) n FROM notices43 WHERE token LIKE 'pre-%'")
        .get().n,
      1,
    );
    assert.equal((await api.marketStatus(env, t + 2699)).ledger.rows, 1);
    const locked = await api.marketStatus(env, t + 2700);
    assert.equal(locked.ledger.rows, 2);
    assert.equal(locked.ledger.last, day);
    const before = calls;
    await api.marketStatus(env, t + 4000);
    assert.equal(calls, before);
    assert.ok(
      db
        .prepare("SELECT composite_score FROM regime_ledger WHERE date=?")
        .get(day).composite_score > 0,
    );
  } finally {
    globalThis.fetch = old;
  }
});
