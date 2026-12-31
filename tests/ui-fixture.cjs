// Only for isolated test processes. No HTTP server, live data, or credentials.
module.exports = async function uiFixture() {
  const { setup, spec, api } = await import("./helpers.mjs");
  const { default: worker } = await import("../dist/server/index.js");
  const { req, env, ctx, db } = setup();
  // Use the archived close in an isolated database. No network or credentials.
  Date.now = () => Date.parse("2026-12-26T19:00:00Z");
  const faults = [];
  global.fetch = async () => {
    faults.push("Unexpected external request");
    throw Error("Network disabled");
  };
  const archive = require("../evidence/sectors.json");
  const series = Object.fromEntries(
    archive.sectors.map((s) => [
      s.symbol,
      new Map(archive.dates.map((date, i) => [date, { close: s.values[i], adj: s.values[i] }])),
    ]),
  );
  for (const rows of Object.values(series)) rows.source = "Yahoo Finance";
  const sectors = {
    ...api.sectorResult(archive.dates.at(-1), series),
    source: "Yahoo Finance",
  };
  const get = (path, mode) => {
    if (path === "/api/sector-breadth") return Response.json(sectors);
    if (path === "/api/eod-cross-check")
      return Response.json({
        state: "single",
        day: spec.baseline_snapshot_date,
      });
    return worker.fetch(
      req(path, null, { Cookie: "hq_view_mode=" + mode }),
      env,
      ctx,
    );
  };
  return { spec, get, faults, db };
};
