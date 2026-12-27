import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildIdentity,
  json,
  requireReview,
  sessionNotice,
  verifyCore,
  worksheet,
} from "../scripts/release-policy.mjs";

const build = buildIdentity();
const spec = json("seed/spec.json");
test("UI versions are independent, policy, fixtures and protected files stay frozen", () => {
  assert.equal(verifyCore({ ...spec, uiVersion: "v6.2.2" }), 233);
  assert.throws(
    () => verifyCore({ ...spec, engineVersion: "v4.6.6" }),
    /Frozen engine/,
  );
  for (const key of ["core_governance", "qa_parity_test_vectors"])
    assert.throws(
      () => verifyCore({ ...spec, [key]: [] }),
      /policy or validation/,
    );
  for (const target of Object.keys(json("evidence/core-v465.json").files))
    assert.throws(
      () =>
        verifyCore(spec, (path) =>
          path === target ? "modified" : readFileSync(path),
        ),
      /Protected input/,
    );
});
test("NYSE final session notice follows session timestamps, weekends, DST and short days", () => {
  const check = (iso) =>
    Boolean(sessionNotice(json("seed/sessions.json"), Date.parse(iso) / 1000));
  assert(!check("2026-11-30T15:00Z"));
  assert(!check("2026-12-30T19:59Z"));
  assert(!check("2026-12-31T14:29:59Z"));
  assert(check("2026-12-31T14:30Z"));
  assert(check("2026-12-31T20:59:59Z"));
  assert(!check("2026-12-31T21:00Z"));
  assert(check("2027-01-29T19:00Z"));
  assert(!check("2027-01-31T19:00Z"));
  assert(check("2027-06-30T13:30Z"));
  assert(check("2030-11-29T17:59:59Z"));
  assert(!check("2030-11-29T18:00Z"));
  assert.throws(() => check("2042-02-02T12:00Z"), /Renew NYSE/);
});
test("Every route, view, size, and theme needs exact build review with zero reported errors", () => {
  const evidence = worksheet(build);
  assert.throws(() => requireReview(evidence, build), /40 browser/);
  // Synthetic records exercise the gate in memory only. Never write approval.
  for (const row of Object.values(evidence.views))
    for (const key of Object.keys(row)) row[key] = true;
  Object.assign(evidence, {
    consoleErrors: 0,
    runtimeErrors: 0,
    privacyReviewed: true,
    clientSeparation: true,
    comprehensionWithin15s: true,
    changeNote: "Example test record",
  });
  requireReview(evidence, build);
  for (const result of [null, false]) {
    const record = { ...evidence, comprehensionWithin15s: result };
    requireReview(record, build);
    assert.equal(record.comprehensionWithin15s, result);
  }
  assert.throws(
    () => requireReview(evidence, { ...build, artifact: "different" }),
    /different build/,
  );
  for (const [key, value] of Object.entries({
    consoleErrors: 1,
    runtimeErrors: null,
    privacyReviewed: "yes",
    clientSeparation: false,
    clientSeparation: null,
    privacyReviewed: false,
    changeNote: " ",
  }))
    assert.throws(() => requireReview({ ...evidence, [key]: value }, build));
  delete evidence.views["390x844 ft-paper"]["/ client"];
  assert.throws(() => requireReview(evidence, build), /1 browser/);
});
