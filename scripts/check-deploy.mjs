// Release-only guard. Building, auditing and market-data jobs remain available.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { project_id } = JSON.parse(
  readFileSync("dist/.openai/hosting.json", "utf8"),
);
assert(
  project_id.startsWith("appgprj_") &&
    project_id !== "appgprj_6b2edfcb91308191834e37b4ae5fc120",
  "No isolated Shadow Pilot destination. Never package this build for production.",
);
const start = Date.parse("2026-12-29T00:00:00-05:00");
const end = Date.parse("2027-01-04T16:00:00-05:00");
const now = Date.now();
assert(
  now < start || now > end,
  "Market Regime HQ backend deployment freeze is in effect",
);
const worker = readFileSync("dist/server/index.js", "utf8");
const hasStamp = (name, version) =>
  worker.includes(
    JSON.stringify(`name="${name}-version" content="${version}"`).slice(1, -1),
  );
assert(
  worker.includes("233/233 parity verified") &&
    hasStamp("application", "v6.0.0") &&
    worker.includes('"/history":') &&
    worker.includes('"/data/history_daily_v465.json.gz":') &&
    hasStamp("release", "v5.0.0"),
  "Build the verified release before packaging",
);
