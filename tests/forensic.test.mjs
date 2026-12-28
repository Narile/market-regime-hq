import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { api, setup, initial, spec } from "./helpers.mjs";
const read = (path) => readFileSync(path, "utf8");

test("Chart windows are explicit, bounded and backwards compatible", async () => {
  const { send } = setup();
  const chart = (query) => send("/api/chart/CORE_TREND" + query);
  const legacy = (await (await chart("")).json()).recent;
  assert.equal(legacy.length, 252);
  assert.equal(legacy.at(-1).length, 2);
  const full = (await (await chart("?sessions=1260")).json()).recent;
  assert.equal(full.length, 1260);
  for (const n of [1, 10, 126, 252, 504, 756, 1259, 9999]) {
    const response = await chart("?sessions=" + n);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).recent, full.slice(-n));
  }
  for (const bad of ["0", "-5", "", "10.1", "10x", "1e2", "10&sessions=20"])
    assert.equal((await chart("?sessions=" + bad)).status, 400);
});

test("CSV aliases and projected genesis dates leave the sealed ledger intact", async () => {
  const { send } = setup();
  const verify = async () => await (await send("/api/ledger/verify")).json();
  const before = await verify();
  const csv = async (suffix) => (await send("/api/ledger.csv" + suffix)).text();
  const all = (await csv("")).trim().split(/\r?\n/);
  const latest = await csv("?latest=true");
  assert.equal(latest, await csv("?latest=1"));
  assert.deepEqual(latest.trim().split(/\r?\n/), [all[0], all.findLast(line=>line.includes(",base_me,"))]);
  for (const bad of ["", "false", "abc", "2", "1&latest=true"])
    assert.equal((await send("/api/ledger.csv?latest=" + bad)).status, 400);
  const { ledger } = await (await send("/api/decision-history")).json();
  assert.equal(ledger.records[0].effective_date, "2026-12-01");
  assert.equal(ledger.records[0].row_id, 0);
  assert.deepEqual(await verify(), before);
  assert(before.chain_valid);
});

test("Captured history anchors use the locked close without changing September's original print", async () => {
  const { send } = setup();
  const raw = await send("/data/history_daily_v465.json.gz");
  const data = JSON.parse(gunzipSync(await raw.arrayBuffer()));
  assert.equal(data.tnx.at(-1), initial.inputs.y10);
  assert.equal(data.hyg_adj.at(-64), initial.diagnostics.credit.HYG.start_adj);
  assert.equal(data.creditAnchors["2026-09-25"].hyg_close, 76.2926254272461);
  const rates = data.tnx.slice(-63);
  const pct =
    (100 * (rates.at(-1) - Math.min(...rates))) /
    (Math.max(...rates) - Math.min(...rates));
  assert(Math.abs(pct - initial.inputs.t65) < 1e-7);
  assert(
    Math.abs(
      (data.hyg_adj.at(-1) / data.hyg_adj.at(-64) - 1) * 100 -
        initial.inputs.hyg,
    ) < 1e-7,
  );
});

test("Omitted and empty end resolve identically. The replay note reconciles both reference windows", async () => {
  const { send } = setup();
  const url = "/api/stress-test?start=2007-07-11";
  const full = await (await send(url)).json();
  const empty = await send(url + "&end=");
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), full);
  const gfc = await (
    await send("/api/stress-test?start=2007-10-09&end=2009-03-09")
  ).json();
  const savings = Math.round(
    (gfc.metrics.base.total_return - gfc.metrics.spy.total_return) * 1e6,
  );
  const note = JSON.parse(read("app/research.json")).share.replayNote;
  assert.equal(savings, 369558);
  assert(note.includes(savings.toLocaleString("en-US")));
  assert(
    note.includes((Math.abs(full.metrics.base.max_dd) * 100).toFixed(2) + "%"),
  );
  assert(
    note.includes(full.meta.cash_source) &&
      note.includes(full.meta.cash_fee_bps + " bp"),
  );
});

test("Calendar-only attribution respects both prior lights. Flip distance reprices the last bar", () => {
  const src = read("app/workbench.js").split("const workbench =")[0];
  const { flipDistance, diffTable } = Function(
    "displayGap",
    "briefDate",
    "esc",
    "spec",
    src + "; return {flipDistance,diffTable}",
  )(
    (n, d) => n.toFixed(d),
    (x) => x,
    (x) => x,
    spec,
  );
  for (const [before, after] of [
    ["2027-06-30", "2027-07-01"],
    ["2026-08-31", "2026-09-01"],
    ["2026-09-30", "2026-10-01"],
  ]) {
    for (const mode of ["base_me", "extra_patient_me"]) {
      const i = initial.inputs,
        r = api.model(i, mode, after),
        prior = api.model(i, mode, before);
      const prev = {
        archive: true,
        trend: prior.trend_diff,
        count: 104,
        credit: prior.credit_bps,
        cal: prior.calPts,
        score: prior.score,
        projection: null,
        rate: null,
        day: before,
      };
      const input = {
        prev,
        i,
        r,
        day: after,
        shadow: mode === "extra_patient_me",
      };
      assert.match(diffTable(input), /Calendar rollover/);
      assert.doesNotMatch(
        diffTable({ ...input, prev: { ...prev, credit: 10 } }),
        /Calendar rollover/,
      );
      if (!input.shadow) {
        const pct = Number(flipDistance(input)[1].match(/(-?\d+\.\d+)%/)[1]);
        const next = i.spy * (1 + pct / 100);
        assert(Math.abs(next - (i.sma + (next - i.spy) / 200)) < 0.0004);
      }
    }
  }
});
