import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup, spec, api } from "./helpers.mjs";
import app from "../dist/server/index.js";

const read = (f) => readFileSync(f, "utf8");
const archive = JSON.parse(read("seed/history_daily_v465.json"));
const seed = {
  day: archive.days.at(-1),
  spy: archive.spy.slice(-200),
  hyg: archive.hyg_adj.slice(-64),
  lqd: archive.lqd_adj.slice(-64),
};
const close = JSON.parse(read("seed/close.json"));
const i = close.inputs;
for (const key of ["hyg", "lqd"])
  seed[key][0] = close.diagnostics.credit[key.toUpperCase()].start_adj;
const sessions = JSON.parse(read("seed/sessions.json"));
const { forwardRows, forwardWindow, creditReview } = Function(
  "sessions",
  "spec",
  read("worker/model.js") +
    "\n" +
    read("app/forward.js") +
    "\nreturn {forwardRows,forwardWindow,creditReview}",
)(sessions, spec);
const s = { day: i.day, i, r: api.model(i) };
const zero = { spy: 0, credit: 0 };
test("Flat roll-off uses observed close, NYSE holidays and full-precision band", () => {
  const w = forwardWindow(seed, [], i);
  const rows = forwardRows(s, w, zero);
  assert.deepEqual(
    rows.map((r) => [
      r.day,
      r.trend.toFixed(2),
      r.spread.toFixed(2),
      r.review,
      r.target,
    ]),
    [
      ["2026-12-24", "0.43", "-54.18", "Outside band", 50],
      ["2026-12-28", "0.38", "-43.66", "Outside band", 50],
      ["2026-12-29", "0.33", "-22.79", "Outside band", 50],
      ["2026-12-30", "0.28", "-12.89", "Near tie", 50],
      ["2026-12-31", "0.23", "-4.89", "Near tie", 50],
    ],
  );
  for (const sign of [-1, 1]) {
    assert.equal(creditReview(sign * 15), "Near tie");
    assert.equal(creditReview(sign * 15.0001), "Outside band");
  }
  const shocked = forwardRows(s, w, { spy: 1, credit: 5 });
  assert.deepEqual(shocked[0], rows[0]);
  assert.equal(shocked.at(-1).target, 100);
  assert.equal(shocked.at(-1).spread, rows.at(-1).spread + 5);
  assert.deepEqual(rows, forwardRows(s, w, zero));
});
test("Captured total-return anchors roll past the seed, including new months and stale data", () => {
  let captures = [],
    k = sessions.findIndex(([day]) => day === s.day),
    spy = seed.spy.slice(),
    hyg = seed.hyg.slice(),
    lqd = seed.lqd.slice();
  for (let j = 1; j <= 235; j++) {
    spy.push(seed.spy.at(-1) + j / 10);
    hyg.push(seed.hyg.at(-1) + j / 100);
    lqd.push(seed.lqd.at(-1) + j / 200);
    const tr = (a) => 100 * (a.at(-1) / a.at(-64) - 1);
    let x = {
      day: sessions[k + j][0],
      spy: spy.at(-1),
      hyg: tr(hyg),
      lqd: tr(lqd),
      sma: spy.slice(-200).reduce((a, b) => a + b, 0) / 200,
    };
    captures.push(x);
    const w = forwardWindow(seed, captures, x);
    const rows = forwardRows(
      { day: x.day, i: x, r: api.model({ ...i, ...x }) },
      w,
      zero,
    );
    assert.equal(
      rows.length === 1,
      x.day.slice(0, 7) !== sessions[k + j + 1][0].slice(0, 7),
    );
    rows.forEach((r, n) => {
      const sp = spy.slice(-200 + n).concat(Array(n).fill(x.spy));
      assert(
        Math.abs(
          r.trend - 100 * ((x.spy * 200) / sp.reduce((a, b) => a + b, 0) - 1),
        ) < 1e-7,
      );
      const ret = (a) => a.at(-1) / a.at(-64 + n) - 1;
      assert(Math.abs(r.spread - 10000 * (ret(hyg) - 0.42 * ret(lqd))) < 1e-7);
    });
  }
  assert.throws(() => forwardWindow(seed, captures.slice(1), captures.at(-1)));
  assert.throws(() =>
    forwardWindow(seed, captures, { ...captures.at(-1), sma: 1 }),
  );
  assert.throws(() => forwardWindow({ ...seed, hyg: [] }, [], i));
});
test("Read-only projection extension refuses clients and never settles", async () => {
  const { env, ctx, req, db } = setup(),
    path = "/api/projection-history";
  const count = () => db.prepare("SELECT total_changes() n").get().n;
  const start = count();
  const get = (q = "", headers = {}) =>
    app.fetch(req(path + q, undefined, headers), env, ctx);
  assert.equal((await get("?mode=client")).status, 403);
  assert.equal((await get("", { Cookie: "hq_view_mode=client" })).status, 403);
  assert.deepEqual(await (await get()).json(), {
    through: i.day,
    engine: "v4.6.5",
    captures: [],
    shadow_log: [],
  });
  assert.equal(count(), start);
});
