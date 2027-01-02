import {closingPolicy} from "./scripts/closing-policy.mjs";
import {bindDualEvidence} from "./scripts/dual-evidence.mjs";
import {compileEW,bindEW} from "./scripts/ew-build.mjs";
import { guideHistory } from "./scripts/guide-history.mjs";
import {compileSplit,observeReceipts} from "./scripts/split-build.mjs";
import {compileSD2} from './scripts/sd2-seed.mjs';
import {compileSevere} from './scripts/severe-seed.mjs';
import {compileK3} from "./scripts/k3-seed.mjs";
import {compileSix} from "./scripts/six-seed.mjs";
import {etfModule} from "./scripts/etf-module.mjs";
import {
  readFileSync as readFile,
  writeFileSync as write,
  mkdirSync,
  cpSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { dockIcon } from "./app/dock-icons.mjs";
import { prepareBaseline } from "./baseline.mjs";
import {displayCopy} from "./scripts/display-copy.mjs";
const read = (p) => displayCopy(p, readFile(p, "utf8")),
  json = (p) => JSON.parse(read(p));
const manifest = json(".openai/hosting.json");
if (!manifest.project_id || manifest.d1 !== "DB")
  throw Error("Site and DB binding required");
const spec = json("seed/spec.json"),
  initial = json("seed/close.json"),
  sessions = json("seed/sessions.json");
const { engineVersion, uiVersion } = spec;
const releaseVersion=uiVersion;
if(spec.releaseVersion!==releaseVersion)throw Error("Release and UI stamps differ");
if (
  engineVersion !== "v" + spec.version ||
  !/^v\d+\.\d+\.\d+(?:-[a-z0-9-]+)?$/.test(uiVersion)
)
  throw Error("Invalid engine or UI version");
const release = json("evidence/release500.json");
const parity = json("evidence/parity482.json");
if (
  release.releaseVersion !== "v5.0.0" || // the immutable historical parity artifact
  release.engineVersion !== engineVersion ||
  release.changes_the_share !== false ||
  parity.changes_the_share !== false ||
  parity.rows.length !== 233 ||
  new Set(parity.rows.map((row) => row.day.slice(0, 7))).size !== 233 ||
  !parity.rows.every(
    (row) =>
      row.before.length === 2 &&
      JSON.stringify(row.before) === JSON.stringify(row.after),
  ) ||
  createHash("sha256")
    .update(readFile("evidence/parity482.json"))
    .digest("hex") !== release.parity.sha256
)
  throw Error("Release and paired replay evidence do not match");
const releaseLine = [
  release.releaseVersion,
  release.verifiedUtc,
  "engineVersion: " + engineVersion,
  "changes_the_share: no",
  "233/233 parity verified",
].join(" | ");
import {reference86} from "./scripts/dimension-reference.mjs";
import {pairedArchive7} from "./scripts/paired-overlap.mjs";
import {panel7,observe7} from "./worker/independence.mjs";
const architecture=json("seed/architecture.json");
const advisoryRoutes=json("seed/advisory-routes.json");
const radarSource=(()=>{
  const order=JSON.parse(read("app/thresholds.js").match(/const keys=(\[.*?\]);/s)[1].replaceAll("'",'"'));
  if(createHash("sha256").update(readFile("seed/advisory-routes.json")).digest("hex")!=="bed9f61f05e099b7373a90e349423696b9262bd29cb31344489d367bf47ed0e1")throw Error("Advisory dependency map changed");
  const config=json("seed/thresholds.json"), rows=architecture.threshold_radar_indicators;
  if(architecture.baseline_verified.engine_version!==engineVersion || architecture.baseline_verified.changes_the_share!==false ||
    rows.some((r,i)=>Object.entries(config.threshold_radar_indicators[i]).some(([k,v])=>k!=="is_new"&&JSON.stringify(v)!==JSON.stringify(r[k]))))throw Error("Radar drift");
  if(rows.length!==34||config.changes_the_share!==false||config.engine_version!==engineVersion||
    rows.some((r,i)=>r.weight!==(i<2 ? .5 : 0)))throw Error("Threshold configuration");
  if(advisoryRoutes.length!==34||advisoryRoutes.some((r,i)=>order[i]!==r.key||rows[i].weight!==r.baseWeight||rows[i].id!==r.id))
    throw Error("Unmatched evidence route or weight");
  const families=Object.fromEntries(advisoryRoutes.filter(r=>r.eligibleForCompactPreview).map(r=>[r.key,r.displayFamily]));
  if(!read("app/pages.js").includes("const previewFamily = "+JSON.stringify(families)+";"))throw Error("Preview mapping changed");
  const colors=config.threshold_radar_visual_spec.colors;
  return "const radarConfig="+JSON.stringify({rows,colors,routes:advisoryRoutes})+";\n"+
    read("app/crossing-state.mjs").replace(/^export /gm,"")+"\n"+read("app/threshold-math.mjs").replace(/^export /gm,"")+"\n"+read("app/thresholds.js")+"\n";
})();
const originalCss = read("app/dashboard.css");
const css = originalCss + "\n" + read("app/themes.css");
// Choose the presentation before the first paint, also on the reference pages.
const versionMeta =
  `<meta name="release-version" content="${releaseVersion}"><meta name="application-version" content="${uiVersion}"><meta name="engine-version" content="${engineVersion}">`;
// Static references work offline and without scripts. The fragment selects a
// fixed, allow-listed return destination for links opened from the audit page.
function referenceHome(page) {
  const mark = read("app/index.html").match(/<svg width="36".*?<\/svg>/)[0];
  const link = (key,route) => '<a '+key+'href="/'+route+'">'+mark+"Market Regime HQ</a>";
  const variants = ["client","quant"].flatMap(mode =>
    ["original","daylight","obsidian-gold","ft-paper"].map(theme =>
      link('id="home-'+mode+'-'+theme+'" ', '?mode='+mode+'&amp;theme='+theme)
    )
  );
  const style = ".reference-home a{display:inline-flex;align-items:center;gap:.6em;font-weight:650;text-decoration:none}.reference-home svg{width:1.5em;height:1.5em}.reference-home a[id],.reference-home a:target~a:last-child{display:none}.reference-home a[id]:target{display:inline-flex}";
  return page.replace(/<a href="\/">(?:Dashboard|Market Regime HQ)<\/a>/,
    () => '<span class="reference-home">'+variants.join("")+link("","")+"</span>")
    .replace("</style>",style+"</style>");
}
const file = (name) => {
  const page = read("app/" + name + ".html")
    // A same-page URL change can prompt a favicon request in Chromium.
    .replace("{{iconData}}", () =>
      readFile("client/hq-192.png").toString("base64"),
    )
    .replace(/{{dock:(\w+)}}/g, dockIcon)
    .replaceAll("{{releaseLine}}", releaseLine)
    .replaceAll("{{uiVersion}}", uiVersion)
    .replaceAll("{{uiRelease}}", uiVersion)
    .replaceAll("{{engineVersion}}", engineVersion);
  // The methodology archive is intentionally script-free.
  if (name === "methodology")
    return referenceHome(page)
      .replace("<style>", versionMeta + "<style>")
      .replace("/*APP_CSS*/", () => originalCss);
  const styled = ["index", "replay", "stress"].includes(name)
    ? css +
      "\n" +
      read("app/clarity.css") +
      "\n" +
      read("app/personas.css") +
      "\n" +
      read("app/tearsheets.css") +
      "\n" +
      read("app/quick-view.css") +
      "\n" +
      read("app/desk.css") + "\n" + read("app/experience.css") +
      (name === "replay" ? "\n" + read("app/replay.css") : "") +
      (name !== "stress" ? "\n" + read("app/intelligence.css") + "\n" + read("app/macro.css")+"\n"+read("app/context67.css")+"\n"+read("app/backdrop.css") + "\n" + read("app/overview.css") + "\n" + read("app/signals.css") + "\n" + read("app/thresholds.css") : "") +
      (name === "stress"
        ? "\n" + read("app/stress.css") + "\n" + read("app/protection.css")
        : "\n" + read("app/briefing.css") + (name === "index" ? "\n" + read("app/forward.css") : ""))
    : name === "report"
      ? css + "\n" + read("app/file-audit.css") + "\n" + read("app/experience.css")
      : css;
  return page
    .replace("</body>", () => "<script>" + read("app/destinations.js") + "</script></body>")
    .replace("<style>", versionMeta + "<style>")
    .replace("/*APP_CSS*/", () => styled + "\n" + read("app/navigation.css") + (name === "index" ? "\n" + read("app/home.css") + "\n" + read("app/pages.css") + "\n" + read("app/signal-board.css") + "\n" + read("app/guide.css") :
      name === "replay" ? "\n" + read("app/home.css") + "\n" + read("app/pages.css") + "\n" + read("app/records.css") :
      ["stress", "report"].includes(name) ? "\n" + read("app/records.css") : ""))
    .replace("</style>", () =>
      "</style><script>" + read("app/themes.js") + "</script>" +
      (["index", "replay", "stress","report"].includes(name)
        ? "<script>" + read("app/view-init.js") + "</script>"
        : ""),
    );
};
const intelRows=json("seed/intelligence-65.json").rows;
const intelPrices=json("seed/history_daily_v465.json");
const macroTape=json("seed/macro-66.json"), replayTape=json("seed/time-machine.json");
const {gold,points,...contextSeed}=json("seed/context67.json");
if(contextSeed.latest.day!==replayTape.dates.at(-1)||gold.length!==replayTape.dates.length)throw Error("Context calendar");
replayTape.gold=gold;
replayTape.coins=points;
const offset=replayTape.dates.indexOf(intelRows[0].day);
if(macroTape.start!==replayTape.dates[0]||macroTape.through!==replayTape.dates.at(-1)||macroTape.rows.length!==replayTape.dates.length)throw Error("Macro calendar");
for(const [i,r] of intelRows.entries()){
 if(r.day!==replayTape.dates[i+offset])throw Error("Macro alignment");
 r.macro=macroTape.rows[i+offset];
}
replayTape.macroWarmup=macroTape.rows.slice(0,offset);
const intelSeed={
 latest:intelRows.at(-1),
 closes:intelPrices.days.slice(-20).map((d,i)=>[d,intelPrices.spy.at(i-20)]),
 vols:intelRows.map(x=>x.inputs.rv20).filter(Number.isFinite),
 tape:gzipSync(JSON.stringify(intelRows),{level:9}).toString("base64")
};
if(intelSeed.latest.day!==intelPrices.days.at(-1)||intelRows.some((row,i)=>row.day!==intelPrices.days[i]))throw Error("Intelligence calendar");
const panel=panel7();
intelRows.forEach(({day,inputs},i)=>observe7(panel,day,intelPrices.spy[i],inputs,intelRows[i-1]?.day));
const independenceSeed={panel,paired:pairedArchive7(intelRows,intelPrices),rules:{gate:architecture.fail_closed_operational_rules.prospective_validation_ledger,
  limit:architecture.canonical_conflict_and_sequence_scenarios[6].n_eff_compression_threshold}};
const intelEvidence=json("seed/cond_probs_v215.json");
const intelRules=(read("worker/macro.js")+"\n"+read("worker/intelligence.js").replace(/^import .*macro\.js.*$/gm,"")).replace(/^export /gm,"");
const worker = [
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
  "vintage",
  "decision-reference",
  "intelligence",
  "observational-rules","context67","context610","context610-feed",
  "publications","coin-feed","daily-feeds","feed-repair","close710","review711","atomic-close","macro-feeds",
  "intelligence-feeds",
  "forecast-audit",
  "hedge-rules", "hedge-sources", "hedge-log",
  "independence-read", "intelligence-store",
  "observation-pack",
  "replay",
  "stress",
  "disagreement",
  "feed-report","primary-policy","quote-preview","regime-radar","regime-inputs","signal-rules","signal-inputs","signal-store","signal-close","service",
]
  .map((s) => s==="context610"?compileSplit(sessions)+read("worker/context610.js"):s==="launch"?closingPolicy(observeReceipts(read("worker/launch.js"))):s==="reconcile"?etfModule(read("worker/reconcile.js")):s==="intelligence"?intelRules:read("worker/" + s + ".js"))
  .join("\n");
const shared = read("worker/model.js") + "\n" + read("worker/validation.js") + "\n" + read("worker/quality.js") + "\n" + read("worker/status.js");
const { startingDecisions, simulation, replayRadar } = Function(
  "spec",
  "sessions",
  shared +
    "\n" +
    read("worker/market.js") +
    "\n" +
    read("worker/ledger.js") +
    ";return {startingDecisions,simulation,replayRadar}",
)(spec, sessions);
prepareBaseline(initial, json("seed/t11-history.json"), replayRadar);
const fallback = {
  ...initial,
  version: spec.version,
  decisions: startingDecisions(),
  lastLocked: initial.day,
};
const tests = spec.qa_parity_test_vectors.map((v) => {
  const r = simulation(v, initial.inputs).result;
  if (
    r.score !== v.expected_score ||
    r.tier !== v.expected_tier ||
    r.projected_share_pct !== v.expected_projected_pct
  )
    throw Error("Parity " + v.id);
  return {
    id: v.id,
    score: r.score,
    tier: r.tier,
    projected: r.projected_share_pct,
    passed: true,
  };
});
const clientSpec = {
  baseline_snapshot_date: initial.day,
  releaseVersion: spec.releaseVersion,
  engineVersion,
  uiVersion,
  c06: spec.tier_3_tactical_radar_info_only.signals.c06,
  version: spec.version,
  qa_parity_test_vectors: spec.qa_parity_test_vectors.map(
    ({ name, ...fields }) => fields,
  ),
  tier_2_core_locked_score: spec.tier_2_core_locked_score,
  core_governance: { execution_modes: Object.fromEntries(Object.entries(spec.core_governance.execution_modes)
    .map(([key,{validation_note,...rule}])=>[key,rule])) },
};
const research = json("app/research.json");
// Inline just the initial trailing window. No live-page archive download.
const daily = json("seed/history_daily_v465.json");
if (daily.tnx.at(-1) !== initial.inputs.y10 ||
    daily.hyg_adj.at(-64) !== initial.diagnostics.credit.HYG.start_adj)
  throw Error("Archive and settlement anchors disagree");
const forwardSeed = {
  day: daily.days.at(-1),
  spy: daily.spy.slice(-200),
  hyg: daily.hyg_adj.slice(-64),
  lqd: daily.lqd_adj.slice(-64),
};
// The captured close has priority over later archive revisions at the two
// observation anchors. Intermediate sessions stay on the archived series.
for (const key of ["hyg", "lqd"]) {
  const anchor = initial.diagnostics.credit[key.toUpperCase()];
  forwardSeed[key][0] = anchor.start_adj;
  forwardSeed[key][63] = anchor.end_adj;
}
if (forwardSeed.day !== initial.day ||
    daily.days.slice(-200).join() !== sessions.filter(([d]) => d <= initial.day).slice(-200).map(([d]) => d).join())
  throw Error("Projection calendar mismatch");
const pageScript =
  "(()=>{'use strict';const spec=" +
  JSON.stringify(clientSpec) +
  ",fallback=" +
  JSON.stringify(fallback) +
  ",sessions=" +
  JSON.stringify(sessions.filter((s) => s[0] >= "2021-01-01")) +
  ";\n" +
  shared +
  "\n" +
  read("app/attribution.js") + "\n" + read("app/observations.js")+"\n"+read("app/backdrop.js") + "\n" +
  read("app/clarity.js") +
  "\n" +
  read("app/client-drivers.js") +
  "\n" +
  read("app/chart-tools.js") +
  "\n" +
  read("app/validate-chart.js") +
  "\n" +
  read("app/charts.js") +
  "\n" +
  "const research = " +
  JSON.stringify(research) +
  ";\n" +
  read("app/view-mode.js") +
  "\n" +
  read("app/tearsheets.js") +
  "\n" +
  read("app/quick-view.js") +
  "\n" +
  "const historicalPanels=false;\n" + read("app/panel-parts.js") + "\n" + read("app/live-observations.js") + "\n" +
  read("worker/observational-rules.js")+"\n"+read("app/context67.js")+"\n"+read("app/live67.js")+"\n"+read("app/macro.js") + "\n" + read("app/intelligence.js") + "\n" + read("app/continuity.js")+"\n"+read("app/today.js") + "\n" + read("app/context610.js") + "\n" + read("app/intelligence-live.js") + "\n" +
  read("app/personas.js") +
  "\n" +
  read("app/overview.js") + "\n" + read("app/six.js") + "\n" + read("app/signals.js") + "\n" + read("app/briefing.js") +
  "\n" +
  "const forwardSeed=" + JSON.stringify(forwardSeed) + ";\n" +
  read("app/forward.js") + "\n" +
  radarSource + read("app/parts.js") + "\n" + read("app/attention.js") + "\n" + read("app/regime-radar.js") + "\n" + read("app/signal-radar.js").replace("/*signal-catalogue*/[]", () => JSON.stringify(json("seed/hq_signal_radar_v741_18families_config.json").signal_families.map(f=>({id:f.id,name:f.name,horizon:f.horizon_days,formula:f.trigger_expression,stats:f.stats,posture:f.desk_posture,tags:f.nested_confluence_tags?.map(({id,label,stats})=>({id,label,stats}))})))) + "\n" + read("app/signal-board.js").replace('/*signal-sizing*/""', () => JSON.stringify(read("app/signal-sizing.css"))) + "\n" + read("app/core-delay.mjs").replace(/^export /gm,"")+"\n"+read("app/lineage.js") + "\n" +
  "const benchmark7="+JSON.stringify((({table,recovery,noise})=>({table,recovery,noise,paired:independenceSeed.paired.archive,reference:reference86(intelRows,intelPrices.spy)}))(json("evidence/benchmark7.json")))+";\n" + read("app/independence.js") + "\n" + read("app/early-warning.js") + "\n" + read("app/quote-preview.js") + "\n" + read("app/motion.js") + "\n" + read("app/home.js") + "\n" + read("app/pages.js") + "\n" +
  read("app/guide.js").replace("/*GUIDE_HISTORY*/[]/*END*/", () => JSON.stringify(
    json("seed/stress_daily_v465.json").decisions.slice(-24).map((d) => [d.exec_date.slice(0, 7), d.base * 100])))
    .replace("/*GUIDE_WEATHER*/null/*END*/", () => JSON.stringify(guideHistory(json("seed/intelligence-65.json").rows, json("seed/stress_daily_v465.json")))) + "\n" +
  read("app/plain.js") + "\n" + read("app/review.js") + "\n" + read("app/workbench.js") +
  "\n" +
  read("app/desk.js") +
  "\n" +
  read("app/comparison.js") +
  "\n" +
  read("worker/slope-rules.js") + "\n" + read("app/slope.js") + "\n" +
  read("worker/curve-rules.js") + "\n" + read("app/curve.js") + "\n" + read("worker/triangle-rules.js") + "\n" + read("app/triangle.js") + "\n" + read("app/growth.js") + "\n" + read("app/status.js") + "\n" + read("app/dashboard.js") + "\n" + read("app/navigation.js") +
  "\n})();";
const html = file("index").replace("/*APP_JS*/", () =>
  pageScript.replaceAll("</script", "<\\/script"),
);
const config = "text/html; charset=utf-8";
// Export the same supplied figures shown in the drawers without synthesizing trades.
const study = research.share;
const summary =
  [
    ["Indicator", "Measure", "Finding", "Comparison"],
    ...Object.values(research).map((item) => [
      item.title,
      "Research summary",
      item.history,
      item.sample || "",
    ]),
    [
      study.title,
      "Low-Turnover CAGR",
      study.lowTurnoverCagr,
      "21-day offset average",
    ],
    [
      study.title,
      "Relative frequency of a ≥5% loss within 21 sessions",
      study.crashRatio,
      "Red vs. Green",
    ],
    [study.title, "Replay assumptions", study.replayNote, "Archived study vs. Stress Test Lab"],
    ...[
      ["Core Base · month-end", research.trend.drawdowns30Y.base],
      ["Core Base · 21-date median", research.trend.drawdowns30Y.median21],
      ["Low-Turnover", research.trend.drawdowns30Y.lowTurnover],
      ["SPY buy & hold", research.trend.drawdowns30Y.spy],
    ].map(([name, value]) => [
      research.trend.title, "Max drawdown · " + name, value, "1996–2026 · 5 bps per leg",
    ]),
    ...[
      ["Month-end", research.credit.tradeDaysPerYear.monthEnd],
      ["21-date median", research.credit.tradeDaysPerYear.median21],
      ["Daily switching", research.credit.tradeDaysPerYear.daily],
    ].map(([name, value]) => [
      research.credit.title, "Trade days per year · " + name, value, "2007–2026 · 5 bps per leg",
    ]),
    ...[
      ["Reported drag", research.gate.oldVeto.drag],
      ["CAGR", research.gate.oldVeto.cagr],
      ["Max drawdown", research.gate.oldVeto.maxDD],
    ].map(([name, value]) => [
      research.gate.title, name, value, "Old unconditional rate veto · 0% live weight",
    ]),
    [
      research.calendar.title,
      "Standalone September exit vs. holding",
      "Edge " + research.calendar.septemberEdge,
      "1928–2026 · Before trading costs · 0% live weight",
    ],
    [
      research.move.title,
      "Treasury volatility",
      research.move.treasuryDays,
      "0% live weight",
    ],
    [
      research.move.title,
      "Joint VIX + MOVE control",
      research.move.interval,
      "63-session washout",
    ],
    [
      research.credit.title,
      "Total-return HYG/LQD",
      research.credit.errors,
      "Dividend-drop errors since 2007",
    ],
    ...study.drawdowns.map(([label, base, parallel]) => [
      study.title,
      "Max drawdown · 2007–2026 BIL study · " + label,
      "Base " + base,
      "Extra-Patient " + parallel,
    ]),
    ...study.losses.map(([label, rate]) => [
      study.title,
      "Loss ≥5% within 21 sessions",
      rate,
      label + " days",
    ]),
    ...study.delays.map(([label, value]) => [
      study.title,
      "Base max drawdown · 2007–2026 BIL study",
      value,
      label,
    ]),
    ...research.move.controls.map(([label, value]) => [
      research.move.title,
      label,
      value.startsWith("+") ? "Edge " + value : value,
      label.includes("Sharpe") ? "Same-risk portfolio" :
        label === "VIX-only control" ? "63-session washout · Varies by specification" : "63-session washout",
    ]),
  ]
    .map((row) => row.map((s) => '"' + s.replaceAll('"', '""') + '"').join(","))
    .join("\r\n") + "\r\n";
// Separate document and payload. The live page never downloads the archive.
const archive = read("seed/history_daily_v465.json");
const proof = json("evidence/replay510.json");
if (
  proof.engineVersion !== engineVersion ||
  proof.last !== initial.day ||
  proof.changes_the_share !== false ||
  createHash("sha256").update(archive).digest("hex") !== proof.sha256
)
  throw Error("Replay archive integrity");
const replaySpec = {
  baseline_snapshot_date: initial.day,
  version: spec.version,
  engineVersion,
  earlyCloses: sessions.filter((x) => x[2] - x[1] === 12600).map((x) => x[0]),
  core_governance: clientSpec.core_governance,
  tier_2_core_locked_score: clientSpec.tier_2_core_locked_score,
};
// Serialize only the pure helpers. No server adapter, endpoints or credentials
// are included in the replay page.
const pure = Function(
  "spec",
  "sessions",
  read("worker/model.js") +
    "\n" +
    read("worker/market.js") +
    "\n" +
    read("worker/history.js") +
    "\nreturn {roc,rateBand,historyPoint}",
)(spec, sessions);
const replayShared = [
  "(()=>{'use strict';",
  "const spec=" + JSON.stringify(replaySpec) + ";",
  "const sessions=" +
    JSON.stringify([
      ...JSON.parse(archive).days,
      ...sessions.map((x) => x[0]).filter((d) => d > initial.day),
    ]) +
    ".map(day=>[day]);",
  read("worker/model.js"),
  "const roc=" + pure.roc.toString() + ";",
  pure.rateBand.toString(),
  pure.historyPoint.toString(),
  read("app/client-drivers.js"),
  read("app/chart-tools.js"),
  read("app/charts.js"),
  read("app/replay-core.js"),
].join("\n");
const replayScript = [
  replayShared,
  read("app/attribution.js"),
  read("app/observations.js")+"\n"+read("app/backdrop.js"),
  "const positive = n => Number.isFinite(n) && n > 0;",
  read("worker/curve-rules.js"),
  "const historicalPanels=true;",
  "const historicalBytes='" + gzipSync(JSON.stringify({...replayTape,intelligence:intelRows,thresholds:{...json("seed/threshold-history.json"),slow:json("seed/capital.json")}}),{level:9}).toString("base64") + "';",
  read("worker/slope-rules.js"),
  intelRules, "const intelEvidence="+JSON.stringify(intelEvidence)+";",
  read("worker/observational-rules.js"),read("app/context67.js"),read("app/replay67.js"),
  read("app/macro.js"),
  read("app/intelligence.js"),
  read("app/time-machine.js"),
  read("app/panel-parts.js"),
  ...["growth","triangle","curve","slope","replay-observations"].map(k=>read("app/"+k+".js")),
  read("app/overview.js") + "\n" + read("app/six.js") + "\n" + read("app/signals.js") + "\n" + read("app/briefing.js"),
  read("app/plain.js"),
  radarSource,read("app/parts.js"),read("app/lineage.js"),read("app/radar-history.js"),read("app/replay.js"),
  read("app/navigation.js"),
  "})();",
].join("\n");
const home = read("app/index.html");
function component(from, to) {
  const start = home.indexOf(from),
    end = home.indexOf(to, start);
  if (start < 0 || end < 0) throw Error("Missing dashboard component " + from);
  return home.slice(start, end);
}
const replayPage = file("replay")
  .replace("{{identity}}", () =>
    component('<a class="identity"', '<div class="model-chooser">'),
  )
  .replace("{{views}}", () =>
    component('<div class="view-picker"', "</header>"),
  )
  .replace("{{themePicker}}", () =>
    component('<div id="themePicker">', '<a aria-current="page"'),
  )
  .replace("{{workspace}}", () =>
    component('<div class="desk-grid"', '<p id="briefEvidence"')
      .replace(
        /<button id="compareDates".*?<\/button>/,
        '<span id="previousDay"></span>',
      )
      .replace(
        /<div class="bench-panel">[\s\S]*?<\/section>/,
        '<div class="shift-body" id="diff"></div></section>',
      )
      .replace(
        'id="changesTitle">Decision workbench',
        'id="changesTitle">What changed?',
      )
      .replace("Order window", "Earliest T+1"),
  )
  .replace("{{dialog}}", () => home.match(/<dialog id="sheet".*?<\/dialog>/)[0])
  .replace("/*REPLAY_JS*/", () =>
    replayScript.replaceAll("</script", "<\\/script"),
  );
const stressPage = file("stress")
  .replace("{{identity}}", () =>
    component('<a class="identity"', '<div class="model-chooser">'),
  )
  .replace("{{views}}", () =>
    component('<div class="view-picker"', "</header>"),
  )
  .replace("{{themePicker}}", () =>
    component('<div id="themePicker">', '<a aria-current="page"'),
  )
  .replace("/*STRESS_JS*/", () =>
    read("app/attribution.js") + "\n" + read("app/stress.js").replace("/*STUDY_JS*/",()=>read("app/disagreement.js")).replace("/*PROTECTION_JS*/", () => read("app/protection.js")).replaceAll("</script", "<\\/script"),
  );
const stress = read("seed/stress_daily_v465.json");
const stressProof = json("evidence/stress520.json");
if (
  stressProof.engineVersion !== engineVersion ||
  stressProof.through !== initial.day ||
  stressProof.month_ends !== parity.rows.length ||
  stressProof.changes_the_share !== false ||
  createHash("sha256").update(stress).digest("hex") !== stressProof.sha256
)
  throw Error("Invalid research cache or parity evidence");
const files = {
  "/stress-test": [config, stressPage, false],
  "/history": [config, replayPage, false],
  "/data/history_daily_v465.json.gz": [
    "application/gzip",
    gzipSync(archive, { level: 9 }).toString("base64"),
    true,
  ],
  "/assets/inter-v6.woff2": [
    "font/woff2",
    readFile("client/inter-v6.woff2").toString("base64"),
    true,
  ],
  "/assets/Inter-OFL.txt": ["text/plain", read("client/Inter-OFL.txt"), false],
  "/files/month-end-check.html": [config, referenceHome(read("app/month-end-check.html")), false],
  "/files/research-v2.14.csv": ["text/csv; charset=utf-8", summary, false],
  "/": [config, html, false],
  "/files/": [
    config,
    file("report").replace("{{identity}}",()=>component('<a class="identity"', '<div class="model-chooser">')).replace("{{views}}",()=>component('<div class="view-picker"', "</header>")).replace("/*AUDIT_JS*/", () =>
      read("app/file-audit.js").replace("/*LIVE_RULES*/", () =>
        "const spec="+JSON.stringify(clientSpec)+",sessions="+JSON.stringify(sessions.filter(s=>s[0]>="2021-01-01"))+";\n"+shared+"\n"
      ).replace(
        /\/\*EXPECTED_VECTORS\*\/\s*\[\]/,
        JSON.stringify(tests),
      ),
    ),
    false,
  ],
  "/files/methodology/": [config, file("methodology"), false],
  "/files/verification.json": [
    "application/json",
    JSON.stringify(
      {
        version: spec.version,
        engineVersion,
        uiVersion,
        releaseVersion,
        release,
        automated: {
          vectors: tests,
          checks: spec.audit_acceptance_tests.map((x) => ({
            id: x.id,
            name: x.name,
            status:
              x.id === "A6"
                ? "Original Yahoo input replay matched both modes. See /api/ledger/verify for integrity. Commercial validation and role grants pending."
                : x.id === "A5"
                  ? "Tested with injected discrepancies"
                  : "Tested locally",
          })),
        },
        edition: "Yahoo Finance · Tiingo EOD cross-check for 12 ETFs",
        ledger: "/api/ledger/verify",
        eod_check: "/api/eod-cross-check",
        execution:
          "T+1 close, 3:45–3:55 PM ET via marketable limit orders. On 1 PM ET half-days the window is 12:45–12:55 PM ET.",
        radar_baseline: initial.diagnostics.radar,
        breadth: {
          id: "C06",
          title: "Sector Breadth",
          source: "/api/sector-breadth",
          period: 50,
          symbols: spec.tier_3_tactical_radar_info_only.signals.c06.symbols,
          points: 0,
        },
        baseline: initial.day,
        tnx_at: initial.diagnostics.tnx_at,
      },
      null,
      2,
    ),
    false,
  ],
};
for (const size of [180, 192, 512]) {
  const name = "/hq-" + size + ".png";
  files[name] = [
    "image/png",
    readFile("client" + name).toString("base64"),
    true,
  ];
}
files["/manifest.webmanifest"] = [
  "application/manifest+json",
  read("client/manifest.webmanifest"),
  false,
];
// A saved New Home shortcut must work even with a fresh, isolated iOS store.
// Never copy a historical date, simulation, comparison or arbitrary query.
const homeStart = "/?mode=quant&today=home";
files["/new-home.webmanifest"] = [
  "application/manifest+json",
  JSON.stringify({ ...json("client/manifest.webmanifest"), id: homeStart, start_url: homeStart }),
  false,
];
const guideStart = "/?mode=client";
files["/guide.webmanifest"] = [
  "application/manifest+json",
  JSON.stringify({ ...json("client/manifest.webmanifest"), id: guideStart, start_url: guideStart }),
  false,
];
const ver = createHash("sha256").update(html).digest("hex").slice(0, 14);
files["/beta-sw.js"] = [
  "text/javascript; charset=utf-8",
  'const version="regime-web-' +
    ver +
    '",paths=["/","/assets/inter-v6.woff2","/hq-180.png","/hq-192.png","/hq-512.png","/manifest.webmanifest","/new-home.webmanifest","/guide.webmanifest"];' +
    'self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(version);await c.addAll(paths);await self.skipWaiting()})()));' +
    'self.addEventListener("activate",e=>e.waitUntil((async()=>{for(const n of await caches.keys())if(n.startsWith("regime-web-")&&n!==version)await caches.delete(n);await self.clients.claim()})()));' +
    'self.addEventListener("fetch",e=>{const url=new URL(e.request.url);if(e.request.method==="GET"&&url.origin===location.origin&&paths.includes(url.pathname))e.respondWith(fetch(e.request).catch(()=>caches.match(url.pathname)))})',
  false,
];
files["/robots.txt"] = ["text/plain", "User-agent: *\nDisallow: /", false];
// Read exact decision-day inputs from the same audited historical replay as Time Machine.
const pairedReplay=Function("data","return "+replayShared+"\nreturn createReplay(data);})();")(daily);
const studyInputs={};
for(const d of JSON.parse(stress).decisions){
  const event=pairedReplay.snapshot(d.signal_date,"base_me");
  const shadow=pairedReplay.snapshot(d.signal_date,"extra_patient_me");
  if(event.result.projected_share_pct!==100*d.base || shadow.result.projected_share_pct!==100*d.shadow)
    throw Error("Disagreement source mismatch on "+d.signal_date);
  studyInputs[d.signal_date]={trend:event.result.trend_diff,count:event.inputs.epPassCount,credit:event.result.credit_bps};
}
// Reuse the same calendar, return chaining and validation as Sandbox.
const flatHelpers = read("app/forward.js").split("const forward = (() => {");
if(flatHelpers.length!==2||!flatHelpers[0].includes("function forwardRows("))
  throw Error("Projection helpers changed");
const code =
  "const publicFiles=" +
  JSON.stringify(files) +
  ",spec=" +
  JSON.stringify(spec) +
  ",initial=" +
  JSON.stringify(initial) +
  ",charts=" +
  read("seed/charts.json") +
  ",sectorReview710=" + read("seed/sector-review710.json") +
  ",sessions=" +
  JSON.stringify(sessions) +
  ",stressSeed=" +
  stress +
  ",slopeSeed=" + read("seed/slope.json") +
  ",curveSeed=" + read("seed/curve.json") +
  ",triangleSeed=" + read("seed/triangle.json") +
  ",growthSeed=" + read("seed/growth-dollar.json") +
  ",contextSeed="+JSON.stringify(contextSeed)+
  ",contextTape="+read("seed/context610.json").trim()+
  ",intelSeed="+JSON.stringify(intelSeed)+",intelEvidence="+JSON.stringify(intelEvidence)+
  ",studyInputs=" + JSON.stringify(studyInputs) +
  ";\n" +
  "const feedParts=(()=>{const esc=value=>escapeText(value);"+read("app/parts.js")+"\nreturn hqParts;})();\n"+
  "const feedStyles="+JSON.stringify([read("app/themes.css").split(":root[data-theme")[0],read("app/home.css"),read("app/pages.css")].join("\n"))+";\n"+
  "const advisoryRoutes88="+JSON.stringify(advisoryRoutes)+";\n"+read("worker/observations88.js")+"\n"+
  "const independenceSeed="+JSON.stringify(independenceSeed)+";\n"+read("worker/independence.mjs").replace(/^export /gm,"")+"\n"+
  "const forwardSeed=" + JSON.stringify(forwardSeed) + ";\n" +
  flatHelpers[0] + "\n" + read("worker/flat-radar.js") + "\n" +
  "const archive704="+read("seed/close704.json").trim()+";\n"+
  "const signalSeed730="+JSON.stringify(json("seed/hq_signal_radar_14families_config.json"))+";\n"+
  "const reviewSeed711="+read("seed/review711.json").trim()+";\n"+
  "const repairSeed701="+read("seed/repair701.json").trim()+";\n"+
  "const capitalSeed="+JSON.stringify(json("seed/capital.json"))+";\n"+
  read("worker/capital.mjs").replace(/^export /gm,"")+"\n"+read("worker/capital-feed.js")+"\n"+
  compileSix(sessions) +
  bindDualEvidence(compileK3(),
    bindEW(compileSevere(),compileSD2())) +
  compileEW(intelPrices,intelRows,JSON.parse(stress)) +
  read("worker/tiingo-tape.mjs").replace(/^export /gm,"")+"\n"+
  read("worker/tiingo-review.mjs").replace(/^export /gm,"")+"\n"+
  worker;
mkdirSync("dist/server", { recursive: true });
mkdirSync("dist/.openai", { recursive: true });
cpSync(".openai/hosting.json", "dist/.openai/hosting.json");
cpSync("drizzle", "dist/drizzle", { recursive: true });
write("dist/server/index.js", code);
console.log(
  "HQ UI",
  uiVersion,
  "· server",
  releaseVersion,
  "· engine",
  engineVersion,
  "· 6/6 scores, tiers and projections ·",
  Buffer.byteLength(code),
  "bytes",
);
