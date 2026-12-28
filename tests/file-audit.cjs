const { JSDOM } = require("jsdom");
const assert = require("node:assert/strict");

(async () => {
  Date.now = () => Date.parse("2026-12-26T19:00Z");
  const { setup } = await import("./helpers.mjs");
  const { env, ctx, req } = setup();
  const handler = (await import("../dist/server/index.js")).default;
  const get = (path) => handler.fetch(req(path), env, ctx);
  const response = await get("/files/");
  const csp = response.headers.get("content-security-policy");
  const calls = [];
  const blobs = new Map();
  const ledgerPath = "/api/ledger/verify";
  const modelsPath = "/files/verification.json";
  let intercept;
  const dom = new JSDOM(await response.text(), {
    url: "https://dashboard.test/files/",
    runScripts: "dangerously",
    beforeParse(w) {
      w.Date.now = Date.now;
      w.AbortSignal = AbortSignal;
      w.Blob = Blob;
      w.URL.createObjectURL = (blob) => {
        const url = "blob:" + calls.length;
        blobs.set(url, blob);
        return url;
      };
      w.URL.revokeObjectURL = (url) => blobs.delete(url);
      w.fetch = async (path, options) => {
        calls.push([path, options.cache]);
        const res = await get(path);
        return intercept ? intercept(path, res) : res;
      };
    },
  });
  const doc = dom.window.document;
  const byId = (id) => doc.getElementById(id);
  const run = byId("runAudit"),
    download = byId("exportAudit");
  assert.match(csp, /connect-src 'self'/);
  for (const el of doc.scripts)
    assert(el.nonce && csp.includes("'nonce-" + el.nonce + "'"));
  assert.equal(doc.querySelector(".audit-actions").children.length, 2);
  assert.equal(
    doc.querySelector(".audit-actions a").pathname,
    "/api/ledger.csv",
  );
  assert(!doc.querySelector(".legacy-links").open);
  assert.equal(doc.querySelectorAll(".legacy-links a").length, 2);
  assert.equal(calls.length, 0);
  assert(byId("auditResult").hidden && download.hidden);
  async function check(pass, edit) {
    intercept = edit;
    const n = calls.length;
    run.click();
    assert(run.disabled && download.hidden && !byId("auditResult").hidden);
    assert.equal(byId("auditChecks").children.length, 0);
    run.click();
    for (let i = 0; i < 100 && run.disabled; i++)
      await new Promise((done) => setTimeout(done, 10));
    assert(!run.disabled && !download.hidden);
    assert.deepEqual(calls.slice(n), [
      [ledgerPath, "no-store"],
      [modelsPath, "no-store"],
      ["/api/regime-snapshot", "no-store"],
    ]);
    assert.equal(
      byId("auditStatus").textContent,
      pass ? "Audit passed" : "Audit failed",
    );
    assert.equal(blobs.size, 1);
    const raw = JSON.parse(
      await blobs.get(download.getAttribute("href")).text(),
    );
    assert.equal(raw.passed, pass);
    assert.deepEqual(
      [...doc.querySelectorAll("#auditChecks .pill")].map((e) => e.textContent),
      raw.summary.map((row) => (row.pass ? "PASS" : "FAIL")),
    );
    return raw;
  }
  const original = await check(true);
  assert.equal(original.ledger.data.rows_verified, original.ledger.data.rows);
  assert.deepEqual(
    original.verification.data.automated.vectors.map((v) => v.score),
    [59, 64, 100, 78, 67, 11],
  );
  const modify = (target, mutate) => async (path, res) => {
    if (target !== path) return res;
    const d = await res.json();
    mutate(d);
    return Response.json(d);
  };
  for (const fault of [
    (d) => (d.chain_valid = false),
    (d) => (d.verified = false),
    (d) => d.rows_verified--,
    (d) => (d.head_sha256 = "0".repeat(64)),
    (d) => (d.latest.version = "4.2"),
  ]) {
    const raw = await check(false, modify(ledgerPath, fault));
    assert.deepEqual(
      raw.summary.map((row) => row.pass),
      [false, true, true],
    );
  }
  for (const fault of [
    (d) => d.automated.vectors[0].score++,
    (d) => (d.automated.vectors[2].passed = false),
    (d) => d.automated.vectors.pop(),
    (d) => delete d.checked_at,
    (d) => (d.engineVersion = "v4.8.1"),
  ]) {
    const raw = await check(false, modify(modelsPath, fault));
    assert.deepEqual(
      raw.summary.map((row) => row.pass),
      [true, false, true],
    );
  }
  await check(
    false,
    async (path, res) => new Response(await res.text(), { status: 503 }),
  );
  await check(false, () => new Response("not JSON"));
  await check(false, () => {
    throw new Error("network error");
  });
  for(const fault of [
    d=>delete d.inputs.spy,
    d=>d.daily.results.base_me.credit=true,
    d=>d.daily.results.base_me.trend=false,
    d=>d.daily.results.extra_patient_me.trend=false,
    d=>d.activeEquityPct=150,
    d=>d.projections.base_me=100,
    d=>d.score_secondary++,
    d=>d.inputs.move=null,
    d=>d.serverTime="2026-12-26T18:30:00Z"
  ]){
    const raw=await check(false,modify("/api/regime-snapshot",fault));
    assert.deepEqual(raw.summary.map(row=>row.pass),[true,true,false]);
  }
  const retry = await check(true);
  assert.equal(retry.ledger.data.head_sha256, original.ledger.data.head_sha256);
  dom.window.close();
  console.log(
    "Files audit passed · fresh checks, raw JSON, malformed responses, failed seals and scenarios, offline retry, unchanged ledger",
  );
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
