// npm run release:prepare builds and tests. npm run release:check verifies
// the exact same candidate and the browser worksheet. Neither command deploys.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import {
  buildIdentity,
  json,
  requireReview,
  sessionNotice,
  worksheet,
} from "./release-policy.mjs";

const run = (...args) =>
  execFileSync(process.execPath, args, { stdio: "inherit" });
const write = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const task = process.argv[2];
assert(["prepare", "check"].includes(task));
const directory = ".tmp/release";
const passed = directory + "/automated.json";
if (task === "prepare") {
  mkdirSync(directory, { recursive: true });
  rmSync(passed, { force: true });
}
try {
  run("build.mjs");
  run("scripts/check-deploy.mjs");
  run("scripts/design-check.mjs");
  const build = buildIdentity();
  const review = directory + "/browser-" + build.artifact + ".json";
  if (task === "prepare") {
    for (const suite of ["test", "test:mandate", "test:ui", "test:charter"])
      execFileSync("npm", ["run", suite], { stdio: "inherit" });
    run("tests/themes.cjs");
    assert.deepEqual(buildIdentity(), build, "Build changed during QA");
    if (!existsSync(review)) write(review, worksheet(build));
    write(passed, { build, completedAt: new Date().toISOString() });
    console.log(
      "Automated suites passed. Complete the rendered view and privacy checks in",
      review,
    );
  } else {
    const notice = sessionNotice(json("seed/sessions.json"), Date.now() / 1000);
    if (notice) console.warn(notice);
    assert(existsSync(passed), "Run npm run release:prepare first");
    assert.deepEqual(
      json(passed).build,
      build,
      "Build changed. Repeat release:prepare",
    );
    assert(existsSync(review), "Missing review " + review);
    const record = json(review);
    requireReview(record, build);
    if (record.comprehensionWithin15s !== true)
      console.log(record.comprehensionWithin15s === false
        ? "Readability follow-up recommended."
        : "Optional timed reader check omitted.");
    console.log("QA complete", build.ui, build.engine, build.artifact);
  }
} catch (error) {
  console.error("Release review incomplete —", error.message);
  process.exitCode = 1;
}
