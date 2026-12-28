// Release-only guard. Building, auditing and market-data jobs remain available.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { project_id } = JSON.parse(
  readFileSync("dist/.openai/hosting.json", "utf8"),
);
const source = JSON.parse(readFileSync(".openai/hosting.json", "utf8"));
const spec = JSON.parse(readFileSync("seed/spec.json", "utf8"));
assert(
  project_id === source.project_id &&
    project_id === "appgprj_6b2edfcb91308191834e37b4ae5fc120" &&
    source.d1 === "DB",
  "Build for the existing Market Regime HQ site and database.",
);
const worker = readFileSync("dist/server/index.js", "utf8");
const hasStamp = (name, version) =>
  worker.includes(
    JSON.stringify(`name="${name}-version" content="${version}"`).slice(1, -1),
  );
assert(
  worker.includes("233/233 parity verified") &&
    hasStamp("application", spec.uiVersion) &&
    hasStamp("engine", spec.engineVersion) &&
    worker.includes('"/history":') &&
    worker.includes('"/data/history_daily_v465.json.gz":') &&
    hasStamp("release", spec.releaseVersion),
  "Build the verified release before packaging",
);

import { releaseFreeze, json } from "./release-policy.mjs";
const freeze = releaseFreeze(json("seed/sessions.json"), Date.now() / 1000);
assert(!freeze, "Monthly deployment freeze in effect " + freeze);
