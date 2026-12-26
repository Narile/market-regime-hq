import { prepareBaseline } from "../baseline.mjs";
import { adapter } from "../sqlite.mjs";

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const read = (p) => readFileSync(p, "utf8"),
  data = (p) => JSON.parse(read(p + ".json"));
const initial = data("seed/close"),
  charts = data("seed/charts"),
  sessions = data("seed/sessions");
const api = Function(
  "spec",
  "initial",
  "sessions",
  "charts",
  "const publicFiles={};" +
    [
      "model",
      "validation",
      "market",
      "providers",
      "sectors",
      "history",
      "reconcile",
      "operations",
      "integrity",
      "audit",
      "ledger",
      "launch",
      "service",
    ]
      .map((k) => read("worker/" + k + ".js"))
      .join("\n")
      .split("export default")[0] +
    ";return {chartHistory,validateSnapshot,validateComparison,recount,verifyTie,observedPrint,nearTieEvidence,runScheduled,settleLedger,ledgerSlot,rateComparison,sectorDay,sectorResult,fetchSectors,sectorReading,radarHistory,replayRadar,t11,executionText,cycleLabel,fillTime,calculate,decodePrices,model,simulation,changes,clockHealth,target,route,creditCheck,symbols,cycle,et,validRate,ledgerCSV,seedClose,providerFor,checkCalendar,preClose,deliver,saveReading,channels,quotes,marketStatus,decisionsAt,appendCorrection,viewOf,startingDecisions,summary,verifyLedger,confirmPrices,compareLights,sync,readBundle,auditCredit,expose,latest,bookRow}",
)(data("seed/spec"), initial, sessions, charts);
prepareBaseline(initial, data("seed/t11-history"), api.replayRadar);
export function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(read("drizzle/0000_beta.sql"));
  db.exec(read("drizzle/0001_rules43.sql"));
  db.exec(read("drizzle/0002_production.sql"));
  db.exec(read("drizzle/0003_month_end.sql"));
  db.exec(read("drizzle/0004_audit.sql"));
  db.exec(read("drizzle/0005_breadth.sql"));
  db.exec(read("drizzle/0006_eod_check.sql"));
  db.exec(read("drizzle/0007_settlement.sql"));
  db.exec(read("drizzle/0008_launch.sql"));
  db.exec(read("drizzle/0009_chart_breadth.sql"));
  const DB = adapter(db);
  const pending = [],
    ctx = {
      waitUntil(x) {
        pending.push(x);
      },
    };
  const server = "https://hq.example.org";
  const req = (path, v, extra = {}) =>
    new Request(server + path, {
      method: v ? "POST" : "GET",
      body: v ? JSON.stringify(v) : undefined,
      headers: { "Content-Type": "application/json", origin: server, ...extra },
    });
  const env = { DB, HQ_FEEDBACK_OWNER: "owner@example.org" };
  const send = (p, v, headers, now = 1798243200) =>
    api.route(req(p, v, headers), env, ctx, now);
  return { env, send, req, ctx, db, pending };
}
const spec = data("seed/spec"),
  ts = (s) => Date.parse(s) / 1000;
export { api, initial, charts, sessions, spec, ts };
