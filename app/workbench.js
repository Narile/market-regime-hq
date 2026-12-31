// Isolated, local what-if. Reprice today's last bar with prior bars held
// constant. Do not simulate future months or borrow values from another close.
function scenarioResult(s, edits) {
  const { i, r } = s;
  const spy = i.spy * (1 + edits.spy / 100);
  const sma = i.sma + (spy - i.spy) / 200;
  const count = i.epPassCount + Number(spy >= sma) - Number(i.spy >= i.sma);
  const [a, b] = decimal(r.credit_bps),
    [x, y] = decimal(edits.credit);
  const shifted = fraction(a * y + x * b, b * y);
  const trend = s.shadow ? count >= 26 : spy >= sma;
  return {
    baseline_id: s.id,
    edited_inputs: { ...edits },
    hypo_target_pct: 50 * (Number(trend) + Number(shifted > 0)),
    isolated: true,
    spy,
    sma,
    count,
    shifted,
  };
}

function flipDistance(s) {
  const { r, i } = s;
  const trend = s.shadow
    ? (r.trend
        ? "Fail at 25 qualifying closes"
        : "Pass at 26 qualifying closes") +
      " · " +
      i.epPassCount +
      " now"
    : (r.trend ? "Fail below " : "Pass at or above ") +
      displayGap(((200 * i.sma - i.spy) / 199 / i.spy - 1) * 100, 4) +
      "% SPY including the updated average";
  const credit =
    (r.credit ? "Fail at or below " : "Pass beyond ") +
    displayGap(-r.credit_bps, 3) +
    " bps shift";
  return [
    "Month-end close evaluation only.",
    trend + ".",
    credit + ". Equality fails for credit.",
  ];
}

function diffTable(s) {
  const p = s.prev;
  const current = s.r;
  const delta = (v, unit) =>
    Number.isFinite(v) ? displayGap(v, 2) + unit : "—";
  const rows = [
    [
      "Trend",
      s.shadow ? p?.count : p?.trend,
      s.shadow ? s.i.epPassCount : current.trend_diff,
      (v) => (s.shadow ? v + " / 126" : delta(v, "%")),
    ],
    ["Credit", p?.credit, current.credit_bps, (v) => delta(v, " bps")],
    ["Context", p?.score, current.score, (v) => v + "/100"],
    ["Projection", p?.projection, s.projection, (v) => v + "%"],
  ];
  // A chart-only prior has neither a sealed projection nor a rate field.
  // Attribute a rollover only if both lights match and the calendar alone
  // explains the prior score within today's tier. Never fill the missing target.
  const calendarChange = () => {
    if (current.calPts === p.cal) return false;
    if (!p.archive)
      return (
        p.rate === current.ratePts &&
        p.projection === current.projected_share_pct
      );
    const trend = s.shadow ? p.count >= 26 : p.trend >= 0;
    if (trend !== current.trend || p.credit > 0 !== current.credit)
      return false;
    const priorPoints = p.cal === 0 ? 0 : p.cal + current.ratePts;
    return (
      p.score === current.floor + Math.round((priorPoints / 30) * current.span)
    );
  };
  const cause = (key, a, b) =>
    a == null || b == null
      ? "Unavailable"
      : a === b
        ? "Unchanged"
        : s.old && !s.calendarOnly
          ? "Data correction"
          : key === "Context" && calendarChange()
            ? "Calendar rollover"
            : "Market move";
  const stamp = p
    ? p.archive
      ? "Chart · " + briefDate(p.day, false)
      : s.calendarOnly
        ? "Calendar · " + briefDate(s.calendar, false)
        : s.old
          ? "Correction · v" + (s.serial - 1) + " → v" + s.serial
          : briefDate(p.day, false) + " → " + briefDate(s.day, false)
    : "No earlier close on record";
  return (
    "<table><caption>" +
    esc(stamp + " · Engine " + spec.engineVersion) +
    "</caption><thead><tr><th>Field</th><th>Prior</th><th>" + esc(s.blocked ? "Reference · "+s.day : s.replay ? "Historical · "+s.day : s.agree ? "Current" : "Provisional · "+s.day) + "</th><th>Cause</th></tr></thead><tbody>" +
    rows
      .map(
        ([name, a, b, format]) =>
          "<tr>" +
          [
            name,
            a == null ? "—" : format(a),
            b == null ? "Unavailable" : format(b),
            cause(name, a, b),
          ]
            .map((t) => "<td>" + esc(t) + "</td>")
            .join("") +
          "</tr>",
      )
      .join("") +
    "</tbody></table>"
  );
}

const workbench = (() => {
  let tab = 0,
    base = null,
    fresh = null,
    undo = [],
    edits = { spy: 0, credit: 0 },
    installed = false;
  const tabs = ["delta", "rule", "case"];
  let linkRequested = location.hash === "#sim",
    waitingForClose = false;
  function openLinkedSandbox() {
    if (!linkRequested || !fresh || clientView() || sim) return;
    linkRequested = false;
    setSimulatorExpanded(true);
    waitingForClose = !allowed(fresh) && !base;
    if (waitingForClose) {
      $("caseView").hidden = false;
      $("casePending").hidden = false;
      $("caseView").classList.add("waiting-close");
      $("deltaView").hidden = $("ruleView").hidden = true;
      for (const key of tabs)
        $(key + "Tab").setAttribute("aria-selected", String(key === "case"));
    } else select(2);
    requestAnimationFrame(() =>
      $("workbench").scrollIntoView({
        block: "start",
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")
          .matches
          ? "auto"
          : "smooth",
      }),
    );
  }
  window.addEventListener("hashchange", () => {
    linkRequested = location.hash === "#sim";
    if (
      linkRequested &&
      clientView() &&
      !new URLSearchParams(location.search).has("mode")
    )
      $("viewQuant")?.click();
    openLinkedSandbox();
  });
  const allowed = (s) => s?.agree && !s.blocked && s.settled && s.share != null;
  function renderCase() {
    if (!base) return;
    const result = scenarioResult(base, edits);
    forward.render(base, fresh, edits, allowed(fresh));
    $("baseValue").textContent = base.r.projected_share_pct + "% projected";
    $("hypoValue").textContent = result.hypo_target_pct + "% equity";
    $("caseNote").textContent =
      briefDate(base.day) +
      " · " +
      (base.shadow ? "Comparison only" : "Month-End") +
      " · In force " +
      base.share +
      "% · SPY $" +
      fmt(result.spy) +
      " · " +
      displayGap(result.shifted, 2) +
      " bps credit. " +
      (fresh.id !== base.id
        ? "New reading available. Edits remain pinned. "
        : "") +
      (!allowed(fresh) ? "Waiting for verified data." : "");
    for (const k of ["spy", "credit"]) {
      $(k + "Move").value = edits[k];
      $(k + "Amount").textContent =
        displayGap(edits[k], k === "spy" ? 2 : 1) + (k === "spy" ? "%" : " bps");
    }
    $("undoCase").disabled = !undo.length;
    $("resetCase").disabled = !edits.spy && !edits.credit;
    $("rebaseCase").hidden = fresh.id === base.id || !allowed(fresh);
  }
  function select(n) {
    if (n === 2 && !base && !allowed(fresh)) return;
    waitingForClose = false;
    $("casePending").hidden = true;
    $("caseView").classList.remove("waiting-close");
    const entering = n === 2 && tab !== n;
    tab = n;
    for (const [idx, k] of tabs.entries()) {
      $(k + "View").hidden = idx !== tab;
      $(k + "Tab").tabIndex = idx === tab ? 0 : -1;
      $(k + "Tab").setAttribute("aria-selected", String(idx === tab));
    }
    $("sandboxBanner").hidden = n !== 2;
    if (n === 2) {
      base ??= fresh;
      renderCase();
      if (entering) $("workbench").scrollIntoView({ block: "start" });
    } else {
      forward.clear();
      base = null;
      edits = { spy: 0, credit: 0 };
      undo = [];
    }
  }
  function install() {
    installed = true;
    tabs.forEach((key, n) => {
      const t = $(key + "Tab");
      t.onclick = () => select(n);
      t.onkeydown = (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const length = $("caseTab").disabled ? 2 : 3;
        const i =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? length - 1
              : (n + (e.key === "ArrowLeft" ? -1 : 1) + length) % length;
        select(i);
        $(tabs[i] + "Tab").focus();
      };
    });
    $("sandboxShortcut").onclick = () => {
      select(2);
      $("caseTab").focus({ preventScroll: true });
    };
    $("exitSandbox").onclick = () => {
      select(0);
      $("sandboxShortcut").focus();
    };
    for (const k of ["spy", "credit"]) {
      const input = $(k + "Move");
      let dragging = false;
      input.onpointerdown = () => {
        dragging = false;
      };
      input.oninput = () => {
        if (!base) return;
        if (!dragging) undo.push(edits);
        dragging = true;
        edits = { ...edits, [k]: input.valueAsNumber };
        renderCase();
      };
      input.onchange =
        input.onpointerup =
        input.onblur =
          () => {
            dragging = false;
          };
    }
    $("undoCase").onclick = () => {
      edits = undo.pop() || edits;
      renderCase();
    };
    $("resetCase").onclick = () => {
      undo.push(edits);
      edits = { spy: 0, credit: 0 };
      renderCase();
    };
    $("rebaseCase").onclick = () => {
      if (allowed(fresh)) {
        base = fresh;
        renderCase();
      }
    };
  }
  return {
    openScenario(shock) {
      if (shock && allowed(fresh) && shock.id === fresh.id && !sim && !clientView()) {
        base = fresh;
        edits = { spy: shock.spy, credit: shock.credit };
        undo = [];
      }
      select(2);
    },
    update(s) {
      if (!installed) install();
      fresh = s;
      if (s?.blocked && base) select(0);
      if (sim || clientView()) {
        select(0);
        $("workbench").hidden = true;
        $("sandboxShortcut").hidden = true;
        return;
      }
      $("workbench").hidden = $("sandboxShortcut").hidden = false;
      $("diff").innerHTML = diffTable(s);
      $("ruleView").innerHTML =
        flipDistance(s)
          .map((x) => "<p>" + esc(x) + "</p>")
          .join("") + '<button id="why">Full calculation ↗</button>';
      $("why").onclick = showWhy;
      for (const b of [$("caseTab"), $("sandboxShortcut")]) {
        b.disabled = !base && !allowed(s);
        b.title = b.disabled
          ? "A verified close is required for scenarios."
          : "Isolated scenario · No orders";
      }
      if (waitingForClose) linkRequested = true;
      select(tab);
      openLinkedSandbox();
    },
  };
})();

function renderPilot(v) {
  $("living").hidden = !!sim;
  $("committee").hidden = !!sim;
  if (sim) {
    workbench.update(null);
    return;
  }
  const s = activeBrief;
  const plain = clientView();
  renderLiving(s, plain);
  $("targetCaveat").textContent = s.execution;
  if (s.pending && !s.shadow && !s.blocked)
    $("projectionTitle").textContent = "Confirmed · Pending T+1";
  if (s.old && !s.blocked && !s.shadow)
    $("targetReason").textContent =
      "Corrected close · v" +
      s.serial +
      " · Select a briefing figure to compare revisions.";
  if (s.agree && s.market && !s.calendarOnly && !plain && !eod?.policy && !eod?.yahoo_reuse && !eod?.yahoo_provenance_unknown) {
    const pill = $("eodStatus");
    pill.firstElementChild.textContent = "Feeds Healthy";
    pill.setAttribute(
      "aria-label",
      "Feeds Healthy · Yahoo + Tiingo (" +
        s.max.toFixed(4) +
        " bps max Δ) · Inspect market data and ledger",
    );
  }
  const alert = $("disputeNotice");
  const age = s.warnings.find((x) => /^(Cached|Delayed) ·/.test(x));
  alert.hidden = !s.warning && !age;
  alert.textContent = s.warning || age || "";
  if (s.disputed) {
    $("signalCount").textContent = "Disputed";
    $("projSummary").hidden = true;
    $("projectionNote").textContent =
      "Projection withheld until the vendors agree.";
  }
  if (s.agree && !breadth)
    $("breadth").title = "Sector count unavailable. Primary drivers verified.";
  $("briefEvidence").textContent = committeeText(s, plain);
  workbench.update(s);
}
