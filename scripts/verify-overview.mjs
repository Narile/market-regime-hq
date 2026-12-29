// Compare full engine results, not just weights, using the original release's
// own inputs, replay calendar and code. No network or ledger writes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const baseline = "6154c9ded760772ef2b1ee4dad8d9b383b8e4d7f";
const prior = (file) =>
  execFileSync("git", ["show", baseline + ":" + file], {
    encoding: "utf8",
    maxBuffer: 8000000,
  });
const current = (file) => readFileSync(file, "utf8");
const digest = (value) => createHash("sha256").update(value).digest("hex");

const rows = JSON.parse(prior("evidence/parity482.json")).rows;
assert.equal(rows.length, 233);
function engine(read) {
  const load = (file) => JSON.parse(read(file));
  const data = load("seed/history_daily_v465.json");
  assert.equal(data.days.length, 4897);
  const calendar = [
    ...data.days,
    ...load("seed/sessions.json")
      .map((a) => a[0])
      .filter((d) => d > data.days.at(-1)),
  ].map((d) => [d]);
  const spec = load("seed/spec.json");
  assert.equal(spec.engineVersion, "v4.6.5");
  const code = [
    "worker/model",
    "worker/market",
    "worker/history",
    "app/charts",
    "app/replay-core",
  ]
    .map((file) => read(file + ".js"))
    .join("\n");
  return Function(
    "spec",
    "sessions",
    code + "\nreturn createReplay;",
  )(
    spec,
    calendar,
  )(data);
}
function decisions(e) {
  return rows.map(({ day, before }) =>
    ["base_me", "extra_patient_me"].map((mode, j) => {
      const p = e.snapshot(day, mode),
        share = e.snapshot(p.next, mode).share;
      assert.equal(p.result.projected_share_pct, before[j]);
      assert.equal(share, before[j]);
      return {
        day,
        mode,
        inputs: p.inputs,
        output: p.result,
        active: p.share,
        next: p.next,
        effective: share,
      };
    }),
  );
}
const original = JSON.stringify(decisions(engine(prior)));
const release = JSON.stringify(decisions(engine(current)));
assert.equal(digest(release), digest(original));
assert(Buffer.from(original).equals(Buffer.from(release)));
console.log(
  "233/233 month-ends × 2 models · raw UTF-8 bytes equal · changes_the_share: false",
);
console.log("Engine outputs SHA-256", digest(release));

// Compare all archived closes as well, including the observed review and activation dates.
// Use the same versioned input on both sides and stop at the first change.
const archive = JSON.parse(prior("seed/history_daily_v465.json"));
const before = engine(prior),
  after = engine(current);
const hash = createHash("sha256");
for (const day of archive.days)
  for (const mode of ["base_me", "extra_patient_me"]) {
    const snapshot = (engine) => JSON.stringify(engine.snapshot(day, mode));
    const frozen = snapshot(before);
    assert.equal(snapshot(after), frozen, mode + " " + day);
    hash.update(frozen + "\n");
  }
console.log(
  archive.days.length,
  "daily snapshots × 2 models · byte-identical",
  hash.digest("hex"),
);
