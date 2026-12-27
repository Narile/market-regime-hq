// Offline research cache. Usage: node scripts/build-stress.mjs yahoo-directory
import fs from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import assert from "node:assert/strict";
const read = (p) => fs.readFileSync(p, "utf8"),
  json = (p) => JSON.parse(read(p));
const hash = (text) => createHash("sha256").update(text).digest("hex");
const dir = process.argv[2];
assert(dir, "Supply unmodified Yahoo v8 daily SPY.json and ^IRX.json files");
const source = json("seed/history_daily_v465.json"),
  spec = json("seed/spec.json");
const through = source.days.at(-1),
  calendar = [
    ...source.days.map((d) => [d]),
    ...json("seed/sessions.json").filter(([d]) => d > through),
  ];
const files = [
  "worker/model",
  "worker/market",
  "worker/providers",
  "worker/history",
  "app/replay-core",
  "worker/stress",
];
const lib = Function(
  "spec",
  "sessions",
  files.map((k) => read(k + ".js")).join("\n") +
    ";return {newStressBook,addStressDay,stressDecision,decodePrices,createReplay,isME,stressWindow}",
)(spec, calendar);
const replay = lib.createReplay(source);
const targets = (day) =>
  ["base_me", "extra_patient_me"].map(
    (mode) => replay.snapshot(day, mode).result,
  );
const book = lib.newStressBook(...targets(source.days[0]));
const hashes = {};
const vendor = (s) => {
  const input = read(join(dir, s + ".json"));
  hashes[s] = hash(input);
  const payload = JSON.parse(input);
  assert.equal(payload.chart.result[0].meta.dataGranularity, "1d");
  return lib.decodePrices(payload, s);
};
const spy = vendor("SPY"),
  irx = vendor("^IRX");
assert.equal(hashes.SPY, json("evidence/replay510.json").hashes.SPY);
for (const [i, day] of source.days.entries()) {
  const prev = source.days[i - 1];
  const price = spy.get(day);
  assert(price?.adj > 0 && price.close === source.spy[i], day);
  const rateDate = irx.has(day) ? day : prev;
  let decision = null;
  if (lib.isME(day)) {
    const results = targets(day);
    decision = lib.stressDecision(day, calendar[i + 1][0], ...results);
  }
  lib.addStressDay(
    book,
    day,
    i === 0 ? 0 : price.adj / spy.get(prev).adj - 1,
    irx.get(rateDate)?.close,
    rateDate,
    decision,
  );
}
const checked = json("evidence/parity482.json").rows;
assert.deepEqual(
  book.decisions.map((d) => [d.signal_date, d.base * 100, d.shadow * 100]),
  checked.map((d) => [d.day, ...d.before]),
);
assert.equal(book.decisions.length, 233);
const encoded = JSON.stringify(book) + "\n";
fs.writeFileSync("seed/stress_daily_v465.json", encoded);
const proof = {
  engineVersion: book.version,
  opening: book.opening,
  changes_the_share: false,
  first: book.dates[0],
  through,
  sessions: book.dates.length,
  month_ends: checked.length,
  sha256: hash(encoded),
  source:
    "Yahoo Finance v8 daily. SPY adjusted close and ^IRX annualized discount rate in percent. Only the last available session is used on bill-market holidays.",
  hashes,
  carried: book.carried,
};
fs.writeFileSync(
  "evidence/stress520.json",
  JSON.stringify(proof, null, 2) + "\n",
);
console.log(proof);
for (const [start, end] of [
  [book.dates[0], through],
  ["2007-10-09", "2009-03-09"],
  ["2020-02-19", "2020-03-23"],
  ["2022-01-03", "2022-10-12"],
]) {
  const v = lib.stressWindow(book, start, end, true);
  console.log(start, v.series.dates.length, v.metrics.base, v.metrics.shadow);
}
