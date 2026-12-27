(() => {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const run = byId("runAudit"),
    result = byId("auditResult"),
    checks = byId("auditChecks"),
    status = byId("auditStatus"),
    time = byId("auditTime"),
    download = byId("exportAudit");
  const home = new URL(byId("auditHome").href);
  home.searchParams.set("theme", document.documentElement.dataset.theme);
  const mode = new URLSearchParams(location.search).get("mode");
  if (mode === "client" || mode === "quant") home.searchParams.set("mode", mode);
  byId("auditHome").href = home;
  const engine = document.querySelector('meta[name="engine-version"]').content;
  const expected = /*EXPECTED_VECTORS*/ [];
  let exportUrl;
  async function read(url) {
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      return {
        ok: response.ok,
        status: response.status,
        data: await response.json(),
      };
    } catch {
      return {
        ok: false,
        status: null,
        error: "Response unavailable or malformed",
      };
    }
  }
  function checkLedger(response) {
    const d = response.data;
    const pass =
      response.ok &&
      d?.verified === true &&
      d.chain_valid === true &&
      Number.isSafeInteger(d.rows) &&
      d.rows > 0 &&
      d.rows_verified === d.rows &&
      typeof d.head_sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(d.head_sha256) &&
      d.latest?.row_sha256 === d.head_sha256 &&
      "v" + d.latest.version === engine;
    return {
      title: "SHA-256 ledger chain",
      pass,
      detail: pass
        ? d.rows_verified + " / " + d.rows + " seals verified"
        : !response.status || response.status >= 500
          ? "Ledger unavailable. Retry the audit."
          : "Check ledger integrity and engine version.",
    };
  }
  function checkScenarios(response) {
    const d = response.data,
      vectors = d?.automated?.vectors;
    const valid =
      expected.length === 6 &&
      Array.isArray(vectors) &&
      vectors.length === expected.length &&
      d.engineVersion === engine &&
      Number.isFinite(Date.parse(d.checked_at));
    const failed = valid
      ? expected
          .filter((ref) => {
            const v = vectors.find((item) => item?.id === ref.id);
            return !(
              v?.passed === true &&
              v.score === ref.score &&
              v.tier === ref.tier &&
              v.projected === ref.projected
            );
          })
          .map((ref) => ref.id)
      : [];
    const pass = response.ok && valid && !failed.length;
    return {
      title: "Model scenarios",
      pass,
      detail: pass
        ? expected.length +
          " / " +
          expected.length +
          " scores, tiers and targets matched"
        : failed.length
          ? "Mismatch in " + failed.join(", ")
          : "Could not verify the scenario results.",
    };
  }
  function renderCheck({ title, pass, detail }) {
    const row = document.createElement("div"),
      copy = document.createElement("div"),
      label = document.createElement("strong"),
      note = document.createElement("span"),
      badge = document.createElement("span");
    row.className = "audit-check";
    label.textContent = title;
    note.textContent = detail;
    note.className = "sub";
    badge.className = "pill " + (pass ? "green" : "red");
    badge.textContent = pass ? "PASS" : "FAIL";
    copy.append(label, note);
    row.append(copy, badge);
    return row;
  }
  run.addEventListener("click", async () => {
    if (run.disabled) return;
    run.disabled = true;
    run.setAttribute("aria-expanded", "true");
    result.hidden = false;
    result.setAttribute("aria-busy", "true");
    checks.replaceChildren();
    status.textContent = "Checking ledger seals and model scenarios…";
    time.textContent = "";
    download.hidden = true;
    download.removeAttribute("href");
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    try {
      const [ledger, verification] = await Promise.all([
        read("/api/ledger/verify"),
        read("/files/verification.json"),
      ]);
      const summary = [checkLedger(ledger), checkScenarios(verification)];
      const passed = summary.every((check) => check.pass);
      const checkedAt = new Date().toISOString();
      status.textContent = passed ? "Audit passed" : "Audit failed";
      time.textContent = checkedAt.slice(0, 19).replace("T", " ") + " UTC";
      checks.append(...summary.map(renderCheck));
      const raw = { checkedAt, passed, summary, ledger, verification };
      exportUrl = URL.createObjectURL(
        new Blob([JSON.stringify(raw, null, 2)], { type: "application/json" }),
      );
      download.href = exportUrl;
      download.hidden = false;
    } finally {
      run.disabled = false;
      result.setAttribute("aria-busy", "false");
    }
  });
})();
