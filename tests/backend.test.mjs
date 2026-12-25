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
    ["model", "market", "service"]
      .map((k) => read("worker/" + k + ".js"))
      .join("\n")
      .split("export default")[0] +
    ";return {calculate,decodePrices,model,checked,changes,health,target,step,market,route,creditCheck,symbols,cycle,et,validRate}",
)(initial, sessions, charts);
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(read("drizzle/0000_beta.sql"));
  db.exec(read("drizzle/0001_rules43.sql"));
  const DB = {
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
  assert.match(js, /Share beta link/);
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
  assert.equal(Object.keys((await get("/api/alerts")).watch).length, 8);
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
  assert.equal(api.model({ ...initial.inputs, t65: 80.0001 }).score, 61);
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
