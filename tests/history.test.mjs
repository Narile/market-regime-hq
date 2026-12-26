import test from "node:test";
import assert from "node:assert/strict";
import { api, setup, sessions, initial, spec, charts, ts } from "./helpers.mjs";
const at = ts("2026-12-26T19:00Z");
const request = async (send, key, time = at) =>
  (
    await (
      await send("/api/chart/" + key + "?sessions=1260", null, {}, time)
    ).json()
  ).recent;

test("All chart windows end at the close and leave the ledger unchanged", async () => {
  const { env, send } = setup();
  await api.seedClose(env.DB, at);
  const before = await api.verifyLedger(env.DB);
  const end = sessions.findIndex(([day]) => day === initial.day);
  const dates = sessions.slice(end - 1259, end + 1).map(([day]) => day);
  for (const key of Object.keys(charts)) {
    const points = await request(send, key);
    assert.deepEqual(
      points.map((p) => p[0]),
      dates,
      key,
    );
    for (const n of [126, 252, 504, 756, 1260])
      assert.equal(points.at(-n)[0], dates.at(-n));
    const legacy = await (await send("/api/chart/" + key)).json();
    assert.deepEqual(
      legacy.recent,
      points.slice(-252).map((p) => p.slice(0, 2)),
    );
  }
  assert.deepEqual((await request(send, "CORE_TREND")).at(-1).slice(2), [
    initial.inputs.spy,
    initial.inputs.sma,
  ]);
  assert.equal((await request(send, "T65")).at(-1)[2], initial.inputs.y10);
  assert.equal(
    (await request(send, "SCORE")).at(-1)[1],
    api.model(initial.inputs).score,
  );
  assert.equal((await request(send, "C06")).at(-1)[1], 3);
  const radar = await request(send, "T11");
  assert.equal(radar.filter((r) => r[1] === null).length, 9);
  assert.equal(radar.slice(-252).filter((r) => r[1] === null).length, 2);
  assert.equal(radar.at(-1)[2], initial.inputs.vix);
  assert.deepEqual(await api.verifyLedger(env.DB), before);
  assert.equal("v" + before.latest.version, spec.engineVersion);
  assert.notEqual(spec.uiVersion, spec.engineVersion);
});
test("Chart history uses full NYSE slots, no forward fill, no future bars", async () => {
  const { env, send } = setup();
  const d = "2026-12-29";
  const frames = Object.fromEntries(
    spec.tier_3_tactical_radar_info_only.signals.c06.symbols.map((k) => [
      k,
      new Map(
        sessions
          .filter(([day]) => day <= d)
          .slice(-51)
          .map(([day], i) => [day, { close: 100 + i }]),
      ),
    ]),
  );
  await api.fetchSectors({ getEquityHistory: (k) => frames[k] }, d, env.DB);
  const data = await request(send, "C06", ts(d + "T21:15Z"));
  assert.deepEqual(data.slice(-2), [
    ["2026-12-28", 9],
    [d, 9],
  ]);
  const yesterday = await request(send, "C06", ts(d + "T21:14Z"));
  assert.equal(yesterday.at(-1)[0], "2026-12-28");
  const later = structuredClone(initial);
  later.day = later.inputs.day = d;
  await api.seedClose(env.DB, at);
  await api.saveReading(env.DB, ts(d + "T21:15Z"), later, initial, initial);
  const rows = await request(send, "CORE_CREDIT", ts(d + "T22:20Z"));
  assert.equal(rows.length, 1260);
  assert.deepEqual(rows.at(-2), ["2026-12-28", null]);
  assert.equal(rows.at(-1)[0], d);
});

test("Pre-scan Dec 24 snapshots show both volatility averages without changing the stored source", async () => {
  const old = structuredClone(initial);
  for (const key of ["vixMA", "moveMA", "t11SessionsRemaining"])
    delete old.inputs[key];
  const snapshot = JSON.stringify(old);
  const stub = {
    prepare: () => ({
      bind: () => ({ all: () => ({ results: [{ snapshot }] }) }),
    }),
  };
  const history = await api.chartHistory(stub, "T11", old.day, true);
  assert.deepEqual(history.at(-1), [
    old.day,
    old.inputs.move,
    old.inputs.vix,
    initial.inputs.moveMA,
    initial.inputs.vixMA,
  ]);
  assert.equal(JSON.stringify(old), snapshot);
});
