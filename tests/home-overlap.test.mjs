// Recomputes the overlap table in app/home.js from the bundled archives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const json = (f) => JSON.parse(readFileSync(new URL("../seed/" + f, import.meta.url), "utf8"));

test("overlap table matches month-end rank correlations", () => {
  const { rows } = json("intelligence-65.json"), machine = json("time-machine.json"), macro = json("macro-66.json").rows, context = json("context67.json");
  const at = new Map(machine.dates.map((d, i) => [d, i])), coin = new Map(context.points.map(([d, p, m]) => [d, p / m - 1]));
  const month = rows.filter((r, i) => r.day.slice(0, 7) !== rows[i + 1]?.day.slice(0, 7));
  const inputs = { small: "iwm_spy", cyclicals: "xli_xlu", sectors: "c06_cnt", yieldRange: "t65", slope: "t10y3m", bondVol: "move_gap", volatilityCurve: "vix_ratio",
    equityVol: "vix_gap", rv: "rv20", percentile: "rv20_pct", spy_ief: "spy_ief", spy_gld: "spy_gld", ief_gld: "ief_gld", weak: "ief_worst" };
  const read = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, (r) => r.inputs[v]]));
  for (const [k, i] of [["real", 0], ["premium", 1], ["commodities", 3]]) read[k] = (r) => macro[at.get(r.day)]?.[0][i];
  read.gold = (r) => context.gold[at.get(r.day)];
  read.dollar = (r) => machine.growth[at.get(r.day)]?.[2];
  read.btc = (r) => coin.get(r.day);
  const rank = (v) => {
    const order = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), out = [];
    for (let i = 0, j; i < order.length; i = j) {
      for (j = i; j < order.length && order[j][0] === order[i][0]; j++);
      for (let k = i; k < j; k++) out[order[k][1]] = (i + j - 1) / 2;
    }
    return out;
  };
  const rho = (a, b) => {
    const pairs = month.map((r) => [read[a](r), read[b](r)]).filter((p) => p.every(Number.isFinite));
    const [x, y] = [0, 1].map((i) => rank(pairs.map((p) => p[i]))), m = (pairs.length - 1) / 2;
    let xy = 0, xx = 0, yy = 0;
    x.forEach((v, i) => { xy += (v - m) * (y[i] - m); xx += (v - m) ** 2; yy += (y[i] - m) ** 2; });
    return xy / Math.sqrt(xx * yy);
  };
  const source = readFileSync(new URL("../app/home.js", import.meta.url), "utf8");
  const table = Function("return " + source.match(/const overlap = (\[[\s\S]*?\n  \]);/)[1])();
  const names = Object.keys(read), found = new Map();
  assert.equal(names.length, 20);
  names.forEach((a, i) => names.slice(i + 1).forEach((b) => { const n = rho(a, b); if (Math.abs(n) >= 0.55) found.set([a, b].sort().join(), n); }));
  assert.deepEqual(table.map(([a, b]) => [a, b].sort().join()).sort(), [...found.keys()].sort());
  for (const [a, b, n] of table) assert(Math.abs(found.get([a, b].sort().join()) - n) < 0.0051, a + " " + b);
});
