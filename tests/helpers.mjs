import {closingPolicy} from "../scripts/closing-policy.mjs";
import {etfModule} from "../scripts/etf-module.mjs";
import { prepareBaseline } from "../baseline.mjs";
import { adapter } from "../sqlite.mjs";

import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";

import {displayCopy} from "../scripts/display-copy.mjs";
const read = (p) => displayCopy(p, readFileSync(p, "utf8")),
  data = (p) => JSON.parse(read(p + ".json"));
const initial = data("seed/close"),
  charts = data("seed/charts"),
  sessions = data("seed/sessions");
const api = Function(
  "spec",
  "initial",
  "sessions",
  "charts",
  "publicFiles",
  "stressSeed",
  "growthSeed",
  "triangleSeed",
  "curveSeed",
  "slopeSeed",
  "contextSeed","intelSeed","intelEvidence",
  [
    "model",
    "validation",
    "quality",
    "status",
    "market",
    "providers",
    "sectors",
    "growth",
    "triangle-rules",
    "triangle",
    "slope-rules",
    "slope",
    "curve-rules",
    "curve",
    "history",
    "reconcile", "eod-provider", "eod-continuity", "delivery", "observations91", "vendors91",
    "operations",
    "integrity",
    "audit",
    "ledger",
    "launch",
    "vintage", "decision-reference",
    "observational-rules","context67","macro","intelligence","publications","coin-feed","daily-feeds","feed-repair","close710","atomic-close","macro-feeds","intelligence-feeds","forecast-audit","hedge-rules","hedge-sources","hedge-log","intelligence-store",
    "observation-pack",
  "replay",
    "stress",
    "primary-policy","quote-preview","regime-radar","regime-inputs","signal-rules","signal-inputs","signal-store","signal-close",
    "service",
  ]
    .map((k) => k==="launch"?closingPolicy(read("worker/launch.js")):k==="reconcile" ? etfModule(read("worker/reconcile.js")) : read("worker/" + k + ".js").replace(/^import .*macro\.js.*$/gm,"").replace(/^export (?=function |const )/gm,""))
    .join("\n")
    .split("export default")[0] +
    read("worker/tiingo-tape.mjs").replace(/^export /gm,"")+"\n"+
    read("worker/tiingo-review.mjs").replace(/^export /gm,"")+"\n"+
    ";return {close710,observations91,vendors91,delivery90,dailyFeeds,moveHistory,coinLoader,tiingoCoin,curveSeries,publications701,official704,capturePreClose,gatePresentation,closingLabels,enforceClosingEvidence,scheduledFixture:(env)=>({...env,[verificationRun]:true}),eodCheck,settlementRun,hedgePeriod,hedgeRidge,hedgeFit,hedgeErrors,hedgeCSV,hedgeTail,hedgeOutcome,hedgeFreeze,hedgeTape,hedgeReference,hedgePanelSource,hedgePriceSource,runHedgeResearch,matureHedges,hedgeAppend,uupEvidence,priorYield,growthWindow,etfPanel67,liquidityReading,completeCoinBars,visibleLiquidity,coinSeries,smallPanel,metalPanel,goldAverage67,matureForecasts,forecastRows,macroYahoo,writeIntelligenceShadow,captureIntelligence,intelligenceFeeds,realYieldObservation,packObservations,slopeReading,slopeResult,slopeFredRows,slopeRates,curveEnvelope,curveResult,curveState,curveCross,curveReading,curveCboeRows,curveYahooRows,triangleResult,triangleWindows,trianglePearson,triangleState,triangleReading,growthReading,growthQuad,growthAt,ageGrowth,decisionLine,exchangeClock,assessReading,displayBundle,sideFaults,thresholdDispute,orderedNotices,readStressBook,refreshStress,stressWindow,archivedFile,publishReplay,dailyState,checkObservation,chartHistory,validateSnapshot,validateComparison,recount,verifyTie,observedPrint,nearTieEvidence,runScheduled,settleLedger,ledgerSlot,rateComparison,sectorDay,sectorResult,fetchSectors,sectorReading,radarHistory,replayRadar,t11,executionText,cycleLabel,fillTime,calculate,decodePrices,model,simulation,changes,clockHealth,target,route,creditCheck,symbols,cycle,et,validRate,ledgerCSV,seedClose,providerFor,checkCalendar,preClose,deliver,saveReading,channels,quotes,marketStatus,decisionsAt,appendCorrection,viewOf,startingDecisions,summary,verifyLedger,confirmPrices,compareLights,sync,readBundle,auditCredit,expose,latest,bookRow}",
)(data("seed/spec"), initial, sessions, charts, {
  "/data/history_daily_v465.json.gz": [
    "application/gzip",
    gzipSync(read("seed/history_daily_v465.json")).toString("base64"),
    true,
  ],
}, data("seed/stress_daily_v465"), data("seed/growth-dollar"), data("seed/triangle"),data("seed/curve"), data("seed/slope"), data("seed/context67"), (()=> {
 const rows=data("seed/intelligence-65").rows,history=data("seed/history_daily_v465");
 const macro=data("seed/macro-66").rows.slice(-rows.length);
 rows.forEach((r,i)=>r.macro=macro[i]);
 return {latest:rows.at(-1),closes:history.days.slice(-20).map((d,i)=>[d,history.spy.at(i-20)]),
  vols:rows.map(x=>x.inputs.rv20).filter(Number.isFinite),tape:gzipSync(JSON.stringify(rows)).toString("base64")};
})(),data("seed/cond_probs_v215"));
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
  db.exec(read("drizzle/0010_snapshot_guards.sql"));
  db.exec(read("drizzle/0011_replay.sql"));
  db.exec(read("drizzle/0012_stress.sql"));
  db.exec(read("drizzle/0013_growth.sql"));
  db.exec(read("drizzle/0014_triangle.sql"));
  db.exec(read("drizzle/0015_curve.sql"));
  db.exec(read("drizzle/0016_slope.sql"));
  db.exec(read("drizzle/0017_intelligence.sql"));
  db.exec(read("drizzle/0018_macro_forecasts.sql"));
  db.exec(read("drizzle/0019_evidence.sql"));
  db.exec(read("drizzle/0020_liquidity.sql"));
  db.exec(read("drizzle/0021_hedge_research.sql"));
  db.exec(read("drizzle/0022_yahoo_eod.sql"));
  db.exec(read("drizzle/0023_correction_delivery.sql"));
  db.exec(read("drizzle/0024_correction_trace.sql"));
  db.exec(read("drizzle/0025_orthogonal_research.sql"));
  db.exec(read("drizzle/0029_context.sql"));
  db.exec(read("drizzle/0030_capital.sql"));
  db.exec(read("drizzle/0031_advisory.sql"));
  db.exec(read("drizzle/0032_observation_cache.sql"));
  db.exec(read("drizzle/0033_official_closes.sql"));
  db.exec(read("drizzle/0034_provider_cache.sql"));
  db.exec(read("drizzle/0035_delivery.sql"));
  db.exec(read("drizzle/0036_observations.sql"));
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
  const send = (p, v, headers, now = 1798311600) =>
    api.route(req(p, v, headers), env, ctx, now);
  const runComparison=async time=>api.eodCheck(api.scheduledFixture(env),time,ctx);
  const runSettlement=async time=>api.settlementRun(api.scheduledFixture(env),time,ctx,()=>time);
  return { env, send, req, ctx, db, pending,runComparison,runSettlement };
}
const spec = data("seed/spec"),
  ts = (s) => Date.parse(s) / 1000;
export { api, initial, charts, sessions, spec, ts };

// Roll a synthetic reading to an actual exchange session, including its evidence.
export function datedReading(day, patch = {}, locked = true) {
  const value = structuredClone(initial),
    s = value.inputs,
    d = value.diagnostics;
  if (day !== initial.day) {
    value.day = day;
    const close = sessions.find((row) => row[0] === day)[2];
    value.as_of = new Date(
      (close + (locked ? 900 : -1800)) * 1000,
    ).toISOString();
    d.tnx_at = new Date((close - (locked ? 60 : 1860)) * 1000).toISOString();
    for (const key in d.price_dates) d.price_dates[key] = day;
    Object.assign(s, {
      day,
      t11Start: null,
      t11LastTrigger: null,
      t11SessionsElapsed: 0,
      t11SessionsRemaining: 0,
    });
  }
  Object.assign(s, patch);
  if (s.epPassCount == null || Object.hasOwn(patch, "epPct")) {
    s.epPassCount = Math.round((s.epPct * 126) / 100);
    s.epPct = (100 * s.epPassCount) / 126;
  }
  for (const k of ["hyg", "lqd"])
    if (Object.hasOwn(patch, k)) {
      const c = d.credit[k.toUpperCase()];
      c.adjusted_pct = s[k];
      c.end_adj = c.start_adj * (1 + s[k] / 100);
    }
  value.locked = locked;
  return value;
}
