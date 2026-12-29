// Disposable SQLite and synthetic providers. Never calls a scheduler or a vendor.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { setup, ts } from "./helpers.mjs";
const day = "2026-12-28",
  prior = "2026-12-24",
  at = ts("2026-12-29T01:15Z");
const name = "correction_verification",
  key = "offline-test-key";
function local(t) {
  const original = global.fetch,
    ctx = setup();
  global.fetch = async () => {
    throw Error("offline");
  };
  ctx.env.HQ_SCHEDULE_IDS = JSON.stringify({ [name]: key });
  const header = {
    "X-HQ-Run": createHmac("sha256", key)
      .update(name + "|" + day)
      .digest("hex"),
  };
  t.after(async () => {
    await Promise.allSettled(ctx.pending);
    global.fetch = original;
    ctx.db.close();
  });
  return {
    ...ctx,
    post: async (now) =>
      (await ctx.send("/api/scheduled/" + name, {}, header, now)).json(),
    read: async (path, now) => (await ctx.send(path, null, {}, now)).json(),
  };
}
const blank = [null, null],
  complete = [100, 100];
for (const [order, one, two] of [
  ["missing raw first", [null, 110], blank],
  ["missing adjusted first", [110, null], blank],
  ["missing raw second", blank, [null, 110]],
  ["missing adjusted second", blank, [110, null]],
  ["stale second after revision", [null, 110], complete],
  ["unconfirmed raw only", [100, null], complete],
  ["unconfirmed adjusted only", [null, 100], complete],
  ["invalid raw", [0, 100], blank],
])
  test("No false verification for " + order, async (t) => {
    const { db, env, read } = local(t);
    env.TIINGO_API_KEY = "dummy";
    let changed = false,
      requests = 0;
    global.fetch = async (raw) => {
      const url = new URL(raw),
        symbol = url.pathname.split("/").at(-1);
      if (url.hostname === "api.tiingo.com") {
        requests++;
        return Response.json([
          { date: day + "T00:00:00Z", adjClose: 100, close: 100, divCash: 0 },
        ]);
      }
      const [v, a] =
        changed && symbol === "SPY"
          ? url.hostname.startsWith("query1")
            ? one
            : two
          : complete;
      return Response.json({
        chart: {
          result: [
            {
              meta: { symbol },
              timestamp: [ts(prior), ts(day)],
              indicators: {
                quote: [{ close: [100, v] }],
                adjclose: [{ adjclose: [100, a] }],
              },
            },
          ],
        },
      });
    };
    const path = "/api/eod-cross-check";
    assert.equal((await read(path, ts(day + "T22:45Z"))).state, "verified");
    changed = true;
    const r = await read(path, at);
    assert.equal(r.state, "single");
    assert.deepEqual(r.missing, ["SPY"]);
    assert.equal(r.checks[0].bps, null);
    assert(!r.earlier_check && !r.yahoo_reuse);
    const saved = JSON.parse(
      db.prepare("SELECT payload FROM eod_checks WHERE slot=2").get().payload,
    );
    assert.deepEqual(saved.yahoo_unresolved, ["SPY"]);
    const pairs = saved.yahoo_observations.SPY.filter((p) => p.day === day);
    assert.deepEqual(
      pairs.map((p) => [p.close, p.adj]),
      [one, two],
    );
    assert.deepEqual(
      pairs.map((p) => p.endpoint),
      ["query1", "query2"],
    );
    for (const p of pairs) {
      assert.equal(p.provider, "Yahoo Finance");
      assert.equal(p.bar_at.slice(0, 10), day);
      assert.equal(p.observed_at, saved.checked_at);
    }
    assert.deepEqual(
      (await read(path, at + 300)).yahoo_observations,
      saved.yahoo_observations,
    );
    assert.equal(requests, 24);
  });
test("No proof of a finished check remains unresolved after the window, without replay", async (t) => {
  const { db, post, read } = local(t);
  db.prepare(
    "INSERT INTO correction_delivery(market_date,claimed_at) VALUES(?,?)",
  ).run(day, new Date(at * 1000).toISOString());
  for (const when of [at + 300, at + 4400]) {
    const result = await post(when);
    assert(result.duplicate);
    assert.equal(result.resolution, "unresolved");
  }
  const r = await read("/api/receipts", at + 4800);
  assert.equal(r.recent.length, 0);
  assert.equal(r.corrections[0].age_seconds, 4800);
  assert.match(r.corrections[0].notice, /No durable result.*21:28:20.*80 min/);
  assert.equal(db.prepare("SELECT count(*) n FROM journal465").get().n, 0);
});
test("A previous release committed the receipt but lost its acknowledgement", async (t) => {
  const { db, post, read } = local(t);
  db.prepare(
    "INSERT INTO correction_delivery(market_date,claimed_at) VALUES(?,?)",
  ).run(day, new Date(at * 1000).toISOString());
  db.prepare(
    "INSERT INTO receipts465(job_name,market_date,run_at_et,status,symbols_verified) VALUES(?,?,?,?,?)",
  ).run(name, day, day + " 20:15:00.000 ET", "review", 9);
  const recovered = await post(at + 300);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.receipt.symbols_verified, 9);
  const r = await read("/api/receipts", at + 4400);
  assert.equal(r.recent.length, 1);
  assert.equal(r.corrections[0].open, false);
  assert.equal(r.corrections[0].resolution, "unresolved");
});
test("Provider outage + lost receipt never promotes a pending outcome", async (t) => {
  const { db, post, read } = local(t);
  db.exec(
    "CREATE TRIGGER cut BEFORE INSERT ON receipts465 BEGIN SELECT RAISE(ABORT,'lost write'); END",
  );
  await assert.rejects(post(at), /lost write/);
  const open = (await read("/api/receipts", at + 60)).corrections[0];
  assert(open.open);
  assert.equal(open.age_seconds, 60);
  assert.equal(open.phase, "Receipt pending");
  db.exec("DROP TRIGGER cut");
  const results = await Promise.all([
    post(at + 300),
    post(at + 300),
    post(at + 4400),
  ]);
  assert.equal(results.filter((x) => x.recovered).length, 1);
  for (const r of results) assert.equal(r.resolution, "unresolved");
  assert.equal((await read("/api/receipts", at + 4500)).recent.length, 1);
});
