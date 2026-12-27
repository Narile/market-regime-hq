// Release-only guard. Building, auditing and market-data jobs remain available.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const start = Date.parse("2026-12-29T00:00:00-05:00");
const end = Date.parse("2027-01-04T16:00:00-05:00");
const now = Date.now();
assert(
  now < start || now > end,
  "Market Regime HQ backend deployment freeze is in effect",
);
const worker = readFileSync("dist/server/index.js", "utf8");
assert(
  worker.includes("233/233 parity verified") &&
    worker.includes(
      'name="release-version" content='.replaceAll('"', '\\"') + '\\"v5.0.0',
    ),
  "Build the verified release before packaging",
);
