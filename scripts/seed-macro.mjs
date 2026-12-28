import {
  macroFred,
  macroSample,
  macroPack,
  macroStep,
  macroUnpack,
} from "../worker/macro.js";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const read = (f) => readFileSync(f, "utf8");
const dates = JSON.parse(read("seed/time-machine.json")).dates;
const sources = {};
for (const symbol of ["DFII10", "THREEFYTP10"]) {
  sources[symbol] = macroFred(read(".tmp/66/" + symbol), symbol);
  assert(sources[symbol].size > 5000);
}
for (const symbol of ["GLD", "DBC"]) {
  const q = JSON.parse(read(".tmp/66/" + symbol + ".json")).chart.result[0];
  assert.equal(q.meta.symbol, symbol);
  const adj = q.indicators.adjclose[0].adjclose;
  sources[symbol] = new Map(
    q.timestamp.map((t, i) => [
      new Date(t * 1000).toISOString().slice(0, 10),
      adj[i],
    ]),
  );
  assert(sources[symbol].get(dates.at(-1)) > 0);
}
const rows = [];
let prev, example;
for (const [i, day] of dates.entries()) {
  const input = macroSample(dates, i, sources);
  const row = macroPack(input, prev);
  const daily = macroStep(day, input, prev);
  assert.deepEqual(macroUnpack(day, row), daily);
  if (daily.matrix.tantrumQualifier && daily.tile11.state === "Alert")
    example = day;
  rows.push(row);
  prev = daily;
}
console.log("Last joint alert with duration confirmation", example);
console.log(JSON.stringify(prev));
writeFileSync(
  "seed/macro-66.json",
  JSON.stringify({ start: dates[0], through: dates.at(-1), rows }) + "\n",
);
