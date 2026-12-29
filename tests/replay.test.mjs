import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  api,
  setup,
  datedReading,
  initial,
  spec,
  sessions,
} from "./helpers.mjs";
import handler from "../dist/server/index.js";
const json = (p) => JSON.parse(read(p, "utf8"));
const file = "/data/history_daily_v465.json.gz";
const base = json("seed/history_daily_v465.json");
const playbackCalendar = [
  ...base.days,
  ...sessions.map((x) => x[0]).filter((d) => d > initial.day),
].map((d) => [d]);
const create = Function(
  "spec",
  "sessions",
  [
    "worker/model",
    "worker/market",
    "worker/history",
    "app/charts",
    "app/replay-core",
  ]
    .map((k) => read(k + ".js", "utf8"))
    .join("\n") + ";return createReplay",
)(spec, playbackCalendar);
const replay = create(base);
const modes = ["base_me", "extra_patient_me"];
const cutoff = "2026-11-20";
const keys = [
  "CORE_TREND",
  "CORE_CREDIT",
  "T65",
  "EP",
  "SCORE",
  "SCORE_EP",
  "TARGET",
  "C06",
  "T11",
  "CALENDAR",
];
function trim(to) {
  const data = structuredClone(base),
    n = base.days.indexOf(to) + 1;
  for (const [k, v] of Object.entries(data)) {
    if (k === "creditAnchors")
      data[k] = Object.fromEntries(Object.entries(v).filter(([d]) => d <= to));
    else if (k === "captured") data[k] = v.filter((x) => x.day <= to);
    else if (Array.isArray(v)) v.length = n + v.length - base.days.length;
  }
  return data;
}
test("4,897 live-ETF sessions and 233 paired decisions", () => {
  assert.equal(base.days.length, 4897);
  const rows = json("evidence/parity482.json").rows;
  assert.equal(rows.length, 233);
  for (const { day, before } of rows) {
    const results = modes.map((mode) => replay.snapshot(day, mode));
    assert.deepEqual(
      results.map((v) => v.result.projected_share_pct),
      before,
      day,
    );
    for (const [i, v] of results.entries()) {
      assert.equal(v.review, day);
      assert.equal(replay.snapshot(v.next, v.mode).share, before[i]);
    }
  }
});
test("Latest replay matches the frozen daily state and both captured model targets exactly", () => {
  const expected = api.model({ ...initial.inputs, epPassCount: 104 });
  for (const mode of modes) {
    const v = replay.snapshot(initial.day, mode);
    assert.deepEqual(v.inputs, { ...initial.inputs, epPassCount: 104 });
    assert.deepEqual(v.result, api.model(v.inputs, mode));
    assert.equal(v.share, api.startingDecisions()[mode].share_in_force_pct);
    assert.equal(v.breadth, 3);
    assert.equal(v.result.t11Start, "2026-12-10");
    assert.equal(v.result.t11LastTrigger, "2026-12-16");
    assert.equal(v.result.t11SessionsRemaining, 53);
    assert.equal(v.next, "2027-01-04");
  }
  assert.equal(expected.score, 59);
});
test("Every value of all nine live five-year charts agrees with the replay including vendor-specific credit anchors", () => {
  for (const [key, rows] of Object.entries(json("seed/charts.json"))) {
    const v = replay.snapshot(
      initial.day,
      key === "SCORE_EP" ? modes[1] : modes[0],
    );
    assert.deepEqual(replay.series(v, key), rows, key);
  }
});
test("Time travel uses only the selected prefix including the volatility clock and chart endpoints", () => {
  for (const day of [
    cutoff,
    "2026-12-16",
    "2021-12-28",
    "2008-10-15",
    "2020-03-23",
  ]) {
    const truncated = create(trim(day));
    for (const mode of modes) {
      const v = replay.snapshot(day, mode),
        t = truncated.snapshot(day, mode);
      assert.deepEqual(t, v);
      for (const k of keys) {
        const rows = truncated.series(t, k);
        assert.deepEqual(rows, replay.series(v, k));
        assert.equal(rows.at(-1)[0], day);
        assert.ok(rows.every(([d]) => d <= day));
      }
    }
  }
});
test("No session after the selected date enters a return, range or volatility clock", () => {
  const n = base.days.indexOf(cutoff);
  const data = structuredClone(base);
  for (const [k, v] of Object.entries(data)) {
    if (Array.isArray(v) && k !== "captured" && k !== "days") {
      const cap = n + (v.length - base.days.length);
      data[k] = new Proxy(v, {
        get(target, key) {
          if (typeof key === "string" && /^\d+$/.test(key))
            assert(+key <= cap, k + " future access");
          return target[key];
        },
      });
    }
  }
  const cut = create(data),
    v = cut.snapshot(cutoff, modes[0]);
  for (const k of keys) assert.deepEqual(cut.series(v, k), replay.series(v, k));
});
test("Decisions activate only at the T+1 close and never before the first decision", () => {
  for (const [day, decided, effective, review, next, shares, targets] of [
    [
      "2026-11-20",
      "2026-10-30",
      "2026-11-02",
      "2026-11-30",
      "2026-12-01",
      [50, 50],
      [0, 50],
    ],
    [
      "2026-11-30",
      "2026-10-30",
      "2026-11-02",
      "2026-11-30",
      "2026-12-01",
      [50, 50],
      [0, 50],
    ],
    [
      "2026-12-01",
      "2026-11-30",
      "2026-12-01",
      "2026-12-31",
      "2027-01-04",
      [0, 50],
      [50, 50],
    ],
  ]) {
    modes.forEach((m, i) => {
      const v = replay.snapshot(day, m);
      assert.deepEqual(
        [
          v.decided,
          v.effective,
          v.review,
          v.next,
          v.share,
          v.result.projected_share_pct,
        ],
        [decided, effective, review, next, shares[i], targets[i]],
      );
    });
  }
  assert.equal(replay.snapshot("2007-07-11", modes[0]).share, null);
  assert.equal(replay.snapshot("2007-07-31", modes[0]).share, null);
  assert.equal(replay.snapshot("2007-08-01", modes[0]).decided, "2007-07-31");
});
test("Weekend, Thanksgiving, Hurricane Sandy and bounds use the exchange calendar", () => {
  for (const [a, b] of [
    ["2026-11-21", cutoff],
    ["2026-11-26", "2026-11-25"],
    ["2012-10-30", "2012-10-26"],
  ])
    assert.equal(replay.snap(a), b);
  for (const d of ["2007-07-10", "2026-12-25", "2019-02-29", "not-a-day"])
    assert.throws(() => replay.snap(d));
});
test("Unavailable rates, breadth and volatility never change the allocation or fabricate observations", () => {
  const data = trim(cutoff);
  data.breadth[data.breadth.length - 1] = null;
  data.move[data.move.length - 1] = null;
  data.tnx[data.tnx.length - 1] = null;
  const a = create(data),
    v = a.snapshot(cutoff, modes[0]);
  assert(!v.hasRate && !v.hasVol);
  assert.equal(v.breadth, null);
  assert.equal(v.result.score, null);
  assert.equal(v.share, 50);
  assert.equal(v.result.projected_share_pct, 0);
  assert.equal(a.series(v, "T65").at(-1)[1], null);
  assert.equal(a.series(v, "T11").at(-1)[1], null);
  const missing = replay.snapshot("2010-10-11", modes[0]);
  assert.equal(missing.hasRate, false);
});
test("The replay route is read-only, isolated, gzip-compressed, cacheable and contains no execution tools", async () => {
  const { env, ctx, req, db } = setup();
  const get = (p) => handler.fetch(req(p), env, ctx);
  const before = db.prepare("select total_changes() n").get().n;
  const live = await (await get("/")).text();
  assert.ok(
    !live.includes("history_daily_v465") && live.includes("Time Machine"),
  );
  const page = await (await get("/history?date=" + cutoff)).text();
  assert.match(page, /Historical Snapshot/);
  assert.doesNotMatch(
    page,
    /id="(?:sim|alerts|sync|settings|policyToggle|editor|eodStatus)"|\/api\//,
  );
  const data = await get(file);
  assert.equal(data.status, 200);
  assert.equal(data.headers.get("content-type"), "application/gzip");
  assert.deepEqual(JSON.parse(gunzipSync(await data.arrayBuffer())), base);
  const again = await handler.fetch(
    req(file, null, { "If-None-Match": data.headers.get("ETag") }),
    env,
    ctx,
  );
  assert.equal(again.status, 304);
  assert.equal(db.prepare("select total_changes() n").get().n, before);
});
test("The EOD replay cache can advance, correct and reject a regressing close without touching a seal", async () => {
  const { env, db } = setup(),
    day = "2026-12-28";
  const s = datedReading(day),
    before = await api.verifyLedger(env.DB);
  await api.publishReplay(env.DB, s, 4, 8);
  const proof = { asOf: s.as_of, versions: { base_me: { revision: 2 } } };
  await api.publishReplay(env.DB, s, 5, 9, proof);
  await api.publishReplay(env.DB, s, 2, 7);
  const stored = await api.archivedFile(env.DB);
  assert.equal(stored.through, day);
  const updated = JSON.parse(gunzipSync(stored.archive));
  assert.equal(updated.captured.length, 2);
  const v = create(updated).snapshot(day, modes[0]);
  assert.equal(v.breadth, 5);
  assert.deepEqual(v.proof, proof);
  assert.deepEqual(v.result, api.model(s.inputs));
  assert.deepEqual(await api.verifyLedger(env.DB), before);
  assert.equal(db.prepare("select count(*) n from replay510").get().n, 1);
});

test("Reproduce the audit's concurrent breadth and fast-crash observations without changing the allocation", () => {
  const ratios = json("seed/options-inversions.json");
  const cross = Function("positive", read("worker/curve-rules.js","utf8") + ";return curveCross")(n=>n>0);
  const historical = Object.entries(ratios).map(([d, ratio]) =>
    [replay.snapshot(d, "base_me"), ratio]);
  const fast = historical.filter(([v, r]) => cross(r, v.result.lights) === "FAST_CRASH");
  assert.equal(fast.length, 216);
  const overlap = fast.filter(([v]) => v.breadth !== null && v.breadth <= 1);
  assert.equal(overlap.length, 95);
  assert.equal(overlap.find(([v])=>v.day==="2026-03-23")[1].toFixed(3),"1.002");
});

import {testPanels} from "./time-machine.mjs";
testPanels({test,assert,json,read,api,base,playbackCalendar,spec,replay,create,setup,datedReading,gunzipSync});
test("Post-launch replay does not convert a withheld recorded close into a holding",()=>{
 const data=structuredClone(base);
 for(const day of ["2026-12-31","2027-01-04"]){
   const {inputs}=datedReading(day);
   data.captured.push({day,inputs,lo:4,hi:6,breadth:3});
 }
 data.authorized=[["2026-11-30",0,50]];
 const day="2027-01-04",withheld=create(data);
 assert.equal(withheld.snapshot(day,"base_me").share,0);
 assert.equal(withheld.snapshot(day,"extra_patient_me").share,50);
 data.authorized.unshift(["2026-12-31",100,50]);
 assert.equal(create(data).snapshot("2026-12-31","base_me").share,0);
 assert.equal(create(data).snapshot(day,"base_me").share,100);
 data.authorized=[];
 assert.equal(create(data).snapshot(day,"base_me").share,null);
});
