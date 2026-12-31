// Local QA only. Nothing here is imported by the dashboard or the worker.
import assert from "node:assert/strict";
import {closingPolicy} from "./closing-policy.mjs";
import {observeReceipts} from "./split-build.mjs";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const json = (path) => JSON.parse(readFileSync(path, "utf8"));

export function verifyCore(spec, read = readFileSync) {
  const lock = json("evidence/core-v465.json");
  assert.equal(lock.engine, "v4.6.5");
  assert.equal(
    spec.engineVersion,
    lock.engine,
    "Frozen engine version changed",
  );
  assert.equal("v" + spec.version, lock.engine);
  assert.equal(
    sha(JSON.stringify([spec.core_governance, spec.qa_parity_test_vectors])),
    lock.governanceAndVectors,
    "Allocation policy or validation fixtures changed",
  );
  // v6.3 safety fixes and the v6.4.1 provider comparison have scoped deltas.
  // Check both the complete reviewed files and
  // the original digests. The frozen model itself has no exceptions.
  const safety = json("evidence/safety-v63.json");
  const approved = [
    "worker/validation.js",
    "worker/ledger.js",
    "worker/operations.js",
  ];
  assert.deepEqual(Object.keys(safety), approved);
  const gate = json("evidence/eligibility74.json");
  assert.equal(gate.before, safety["worker/ledger.js"].after);
  safety["worker/ledger.js"].after=gate.after;
  assert.equal(sha(read("worker/launch.js")),gate.proof);
  const primary=json("evidence/tiingo-primary717.json");
  assert.equal(primary.previousValidation,safety["worker/validation.js"].after);
  safety["worker/validation.js"].after=primary.validation;
  assert.equal(sha(read("scripts/closing-policy.mjs")),primary.hooks);
  assert.equal(sha(closingPolicy(observeReceipts(read("worker/launch.js").toString()))),primary.launch);
  const disputes=json("evidence/settlement102.json");
  assert.equal(disputes["worker/primary-policy.js"].before,primary.policy);
  for(const path of ["worker/primary-policy.js","worker/vendors91.js","worker/eod-provider.js"])
    assert.equal(sha(read(path)),disputes[path].after,path+" unreviewed settlement evidence change");
  assert.equal(sha(read("drizzle/0039_primary_policy.sql")),primary.migration);
  const comparison = json("evidence/verification-v641.json");
  assert.deepEqual(Object.keys(comparison), ["worker/providers.js"]);
  Object.assign(safety, comparison);
  approved.push("worker/providers.js");
  const issuer = json("evidence/issuer-calendar-guard.json");
  assert.equal(issuer["worker/providers.js"].before, comparison["worker/providers.js"].after);
  safety["worker/providers.js"].after = issuer["worker/providers.js"].after;
  assert.equal(sha(read("worker/market.js")), issuer["worker/market.js"].after);
  const source = "evidence/issuer-calendar-source.json";
  assert.equal(sha(read(source)), issuer[source]);
  for (const [file, digest] of Object.entries(lock.files)) {
    const guard = approved.includes(file) && safety[file];
    if (guard)
      assert.equal(guard.before, digest, "Original guard changed: " + file);
    assert.equal(
      sha(read(file)),
      guard ? guard.after : digest,
      "Protected input changed: " + file,
    );
  }
  const proof = json("evidence/parity482.json");
  assert.equal(proof.engineVersion, lock.engine);
  assert.equal(proof.changes_the_share, false);
  assert(
    proof.rows.length >= 233 &&
      proof.rows.every(
        (row) =>
          row.before.length === 2 &&
          row.after.length === 2 &&
          row.before.every(
            (share, i) =>
              [0, 50, 100].includes(share) && share === row.after[i],
          ),
      ),
    "Paired month-end evidence failed",
  );
  return proof.rows.length;
}

// Only files that ship. A different worker, migration, or binding needs new evidence.
export function buildIdentity() {
  const spec = json("seed/spec.json");
  const months = verifyCore(spec);
  assert.equal(spec.uiVersion, "v" + json("package.json").version);
  const migrations = readdirSync("drizzle")
    .filter((p) => p.endsWith(".sql"))
    .sort();
  assert.deepEqual(
    readdirSync("dist/drizzle")
      .filter((p) => p.endsWith(".sql"))
      .sort(),
    migrations,
  );
  const hashes = {};
  for (const path of [
    ".openai/hosting.json",
    ...migrations.map((p) => "drizzle/" + p),
  ]) {
    hashes[path] = sha(readFileSync(path));
    assert.equal(
      hashes[path],
      sha(readFileSync("dist/" + path)),
      "Stale build: " + path,
    );
  }
  const worker = sha(readFileSync("dist/server/index.js"));
  return {
    ui: spec.uiVersion,
    engine: spec.engineVersion,
    months,
    worker,
    artifact: sha(JSON.stringify({ worker, hashes })),
  };
}

// The exchange calendar stores session opens and closes as UTC seconds, including
// early closes. Use consecutive sessions to distinguish a Friday from month-end.
export function sessionNotice(calendar, now) {
  assert(Number.isFinite(now));
  const i = calendar.findIndex(([, , close]) => now < close);
  assert(
    i >= 0 && i + 1 < calendar.length,
    "Renew NYSE calendar before release review",
  );
  const [day, open] = calendar[i];
  return day >= "2026-12-31" &&
    now >= open &&
    day.slice(0, 7) !== calendar[i + 1][0].slice(0, 7)
    ? "NYSE month-end session " +
        day +
        " is open. Only verified builds are eligible."
    : "";
}

export const themes = ["original", "daylight", "ft-paper", "obsidian-gold"];
export const viewports = [
  [390, 844],
  [1280, 800],
];
export const screens = [
  ["/", "client"],
  ["/", "quant"],
  ["/history", "client"],
  ["/history", "quant"],
  ["/stress-test", "quant"],
];
export function worksheet(build) {
  const views = {};
  for (const [width, height] of viewports)
    for (const theme of themes) {
      const key = width + "x" + height + " " + theme;
      views[key] = Object.fromEntries(
        screens.map(([path, mode]) => [path + " " + mode, null]),
      );
    }
  return {
    build,
    views,
    consoleErrors: null,
    runtimeErrors: null,
    comprehensionWithin15s: null,
    clientSeparation: null,
    privacyReviewed: null,
    changeNote: null,
  };
}

export function requireReview(record, build) {
  assert.deepEqual(
    record.build,
    build,
    "Browser review belongs to a different build",
  );
  const pending = [];
  for (const [group, checks] of Object.entries(worksheet(build).views)) {
    for (const view of Object.keys(checks))
      if (record.views?.[group]?.[view] !== true)
        pending.push(group + " " + view);
  }
  assert.equal(
    pending.length,
    0,
    pending.length + " browser checks pending or failed. First: " + pending[0],
  );
  for (const field of ["consoleErrors", "runtimeErrors"])
    assert.equal(record[field], 0, field + " must be measured and zero");
  // Timed reader feedback is optional. Preserve null for an untested build.
  for (const field of ["clientSeparation", "privacyReviewed"])
    assert.equal(record[field], true, field + " review required");
  assert(
    typeof record.changeNote === "string" && record.changeNote.trim(),
    "Release note required",
  );
}

// Use exchange sessions for offsets, then wall time for the 16:15 ET cutoff,
// including on shortened sessions and across holidays and DST changes.
export function monthEndWindow(calendar, seconds) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(seconds * 1000))
      .map(({ type, value }) => [type, value]),
  );
  const day = [parts.year, parts.month, parts.day].join("-");
  assert(
    calendar[2][0] <= day && day < calendar.at(-3)[0],
    "Refresh release calendar",
  );
  for (let i = 2; i < calendar.length - 1; i++) {
    const end = calendar[i + 1][0];
    if (calendar[i][0].slice(0, 7) === end.slice(0, 7)) continue;
    const start = calendar[i - 2][0];
    if (
      day >= start &&
      (day < end || (day === end && parts.hour + parts.minute <= "1615"))
    )
      return start + " through " + end + " 4:15 PM ET";
  }
  return "";
}
