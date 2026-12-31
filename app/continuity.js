// Describe outages at the point of failure. A failed request does not
// establish a vendor outage. Never use these display facts to lift a hold.
let lastMatch = null,
  availability = [];
// Operational status only. A previous price match cannot certify today's attempt.
function continuity91(b){
  const m=b?.vintage?.continuity,r=m?.latest;
  if(!r||m.allocation_authority_pct!==0||!indexByDay.has(r.day)||r.day!==m.session||
     r.day<b.day||!r.run_at&&r.day<=m.verified_through||!indexByDay.has(m.verified_through)||m.verified_through>r.day)return '';
  if(r.confirmed&&r.day===m.verified_through)return '';
  const fresh=b.vintage.core;
  if(fresh?.day===b.day&&b.day===r.day&&fresh.status==="matched"&&fresh.allocation_authority_pct===0)
    return "Core prices matched · "+hqParts.day(b.day)+". "+(r.confirmed?"Research archive updating.":"Full verification incomplete. No new decision authorized.");
  const day=d=>new Date(d+"T12:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
  const matched=Number.isInteger(r.matched)&&r.matched>=0&&r.matched<=12?r.matched+' of 12 matched':'No completed comparison';
  const reason=[r.yahoo_missing?.length?'Yahoo missing '+r.yahoo_missing.length:'',
    r.tiingo_missing?.length?'Tiingo missing '+r.tiingo_missing.length:'',
    r.conflict?.length?'Prices disagree':'',r.pending?.length?'Distribution review':''].filter(Boolean).join(', ');
  return 'Last verified '+day(m.verified_through)+' · '+day(r.day)+' check '+(r.confirmed?'complete':'incomplete')+' · '+matched+
    (r.confirmed?' · Context pending':(reason?' · '+reason:'')+' · New decisions paused'+
      (r.next==='Escalated'?' · Escalated':r.next?' · Next '+r.next:''));
}
function recordAvailability(live, comparison, candidate, verified, failed) {
  const messages = [];
  // Attribution is descriptive only. A rejected comparison never supplies
  // prices or permission to trade, even if its failure can be localized.
  const raw = comparison.status === "fulfilled" ? comparison.value : null;
  if (raw?.day === closingSession() && raw?.policy!=="tiingo_primary_15_v1") {
    const withheld = twelve.filter(k => Array.isArray(raw.yahoo_unresolved) && raw.yahoo_unresolved.includes(k));
    if (withheld.length)
      messages.push("Yahoo recheck unresolved for " + withheld.join(", ") + ". Earlier prices cannot verify this close.");
  }
  if (!verified && Array.isArray(raw?.checks) && raw.day === closingSession()) {
    for (const [label, key] of [
      ["Yahoo", "yahooDate"],
      ["Tiingo", "tiingoDate"],
    ]) {
      const names = twelve.filter((k) =>
        raw.checks.some((x) => x?.symbol === k && x[key] !== raw.day),
      );
      if (names.length)
        messages.push(
          label + " prices missing or misdated for " + names.join(", ") + ".",
        );
    }
  }
  if (verified?.yahoo_reuse)
    messages.push(
      "Yahoo prices from " +
        eastern(verified.yahoo_reuse.observed_at) +
        " compared at " +
        eastern(verified.checked_at) +
        " · " +
        verified.yahoo_reuse.symbols.join(", ") +
        ".",
    );
  if (verified?.yahoo_provenance_unknown)
    messages.push("Original Yahoo observation time unavailable.");

  if (live.status === "rejected")
    messages.push(
      "Market snapshot service unavailable. Yahoo prices could not be checked.",
    );
  else if (!candidate) messages.push("Market snapshot validation failed.");
  if (failed) messages.push(readerText(failed));
  if (comparison.status === "rejected")
    messages.push(
      "Yahoo / Tiingo verification service unavailable. Vendor status unknown.",
    );
  else if (!verified)
    messages.push("Cross-check response incomplete or invalid.");
  else if (verified.earlier_check)
    messages.push(
      "Yahoo correction incomplete at " +
        eastern(verified.checked_at) +
        ". Tiingo matched the earlier Core close.",
    );
  else if (verified.state !== "verified") {
    const rows = Array.isArray(verified.checks) ? verified.checks : [];
    for (const [label, key] of [
      ["Yahoo", "yahooDate"],
      ["Tiingo", "tiingoDate"],
    ]) {
      const missing = rows
        .filter(
          (q) => q && twelve.includes(q.symbol) && q[key] !== verified.day,
        )
        .map((q) => q.symbol);
      if (missing.length)
        messages.push(
          label +
            " close missing or dated differently for " +
            missing.join(", ") +
            ".",
        );
    }
    if (!messages.length)
      messages.push(
        verified.state === "checking"
          ? "Cross-check in progress."
          : verified.state === "warning"
            ? "Price or distribution check unresolved."
            : "Full Yahoo / Tiingo agreement not established.",
      );
  }
  availability = messages;
  const checked =
    verified?.earlier_check?.checked_at ??
    (verified?.state === "verified" && !verified.yahoo_provenance_unknown
      ? verified.checked_at
      : null);
  if (
    checked &&
    Number.isFinite(Date.parse(checked)) &&
    (!lastMatch || Date.parse(checked) > Date.parse(lastMatch))
  )
    lastMatch = checked;
}

function continuityPanel(cold, held) {
  const host = $("continuity");
  $("workspace").classList.toggle("no-snapshot", cold);
  $("positionRecord").hidden = cold;
  $("btnBase").disabled = cold;
  if (
    !cold &&
    !held &&
    !intelFailed &&
    !availability.length &&
    (breadth || breadthBusy)
  ) {
    host.hidden = true;
    return;
  }
  const plain = clientView();
  // The label and every archive link must identify the same dated close.
  const prior=!cold&&typeof pendingEdition704==="function"&&pendingEdition704();
  const evidenceDay = prior?.day||(!cold && !held && bundle?.locked && activeBrief?.agree
    ? activeBrief.day : spec.baseline_snapshot_date);
  const link = (key, name) =>
    '<a href="' + datedEvidence(key, plain, evidenceDay) + '">' + name + (calm ? "</a>" : " ↗</a>");
  const calm = ["home", "guide"].includes(document.documentElement.dataset.layout);
  // New Home already says what failed, at the top of the page.
  host.dataset.cold = String(!!cold);
  const lines = [...availability];
  if (!breadth && !breadthBusy)
    lines.push(
      "Sector participation needs nine validated, same-session closes.",
    );
  if (!lines.length && held)
    lines.push(
      "Decision inputs on hold. " +
        readerText(
          quarantineReason ||
            current?.status?.message ||
            "Check the market snapshot.",
        ),
    );
  if (intelFailed)
    lines.push(
      "No validated market attention report for this close. Its linked forecasts cannot be confirmed.",
    );
  const stamp = lastMatch ? eastern(lastMatch) : "unavailable";
  host.hidden = false;
  // Routine: the close is verified and nothing failed. The lines only say when
  // prices were collected, which the status dialog also shows.
  host.dataset.routine = String(!cold && !held && !intelFailed && !!(breadth || breadthBusy) &&
    eod?.state === "verified" && (!!activeBrief?.agree || (!!bundle && !bundle.locked && eod.day === bundle.lastLocked)));
  host.innerHTML =
    '<div class="gap-notice"><strong>Data availability</strong> · ' +
    esc(lines.join(" ")) +
    "<p>Last verified cross-check · " +
    esc(stamp) +
    ". Separate studies show their own observation dates and carry no allocation weight.</p></div>" +
    '<nav class="archive-paths" aria-label="Dated historical evidence"><b>' + (calm ? "Studies from the " : "Read-only archive · ") +
    esc(calm ? hqParts.day(evidenceDay) + " close" : evidenceDay) +
    "</b>" +
    link("marketBackdrop", "Market Backdrop") +
    link("breadth", "Breadth") +
    link("triangle", "Correlations") +
    (plain
      ? ""
      : link("macroMatrix", "Macro forecast matrix") +
        link(
          "intelEvidence",
          "Historical analogues &amp; forecast validation",
        )) +
    "</nav>";
}
function coldOverview() {
  const plain = clientView();
  lastBoard = null;
  $("policyToggle").textContent = "Policy unavailable";
  $("policyToggle").disabled = true;
  $("workspace").hidden = $("levels").hidden = $("dashboard").hidden = false;
  for (const id of [
    "btnEP",
    "sandboxShortcut",
    "alerts",
    "settings",
    "copy",
    "brief",
    "committee",
    "simToggle",
    "feedback",
  ])
    $(id).disabled = true;
  // Standalone studies still pass their own validators. Without Core,
  // no stock/volatility interaction or decision is inferred.
  renderGrowth();
  renderTriangle();
  renderCurve();
  renderSlope();
  renderBreadth();
  if (breadth?.day)
    $("breadth")
      .querySelector(".signal-data")
      .append(" · " + breadth.day);
  $("domainWeight").textContent =
    "Read-only archive · " + spec.baseline_snapshot_date;
  $("domainTitle").textContent = plain
    ? "Market details"
    : "Market Intelligence";
  $("researchTitle").textContent = plain
    ? "Explore the readings"
    : "Quantitative Research";
  ovSet(
    $("levelNav"),
    '<a href="#overview">Overview</a><a href="#domains">Intelligence</a><a href="#research">Research</a>' +
      (plain
        ? ""
        : '<a href="' +
          datedEvidence("board", false) +
          '">Archived Full Signal Board</a>'),
  );
  ovSet(
    $("overview"),
    [
      [
        "Current Position",
        "Allocation unavailable. No decision or projection can be confirmed.",
      ],
      [
        "Market State",
        "No verified Core snapshot. Independent studies are dated below.",
      ],
      ["Material Developments", "A verified comparison is unavailable."],
      ["Decision Thresholds", "New decisions suspended."],
    ]
      .map(
        ([key, value]) =>
          "<section><h3>" + key + "</h3><p>" + value + "</p></section>",
      )
      .join(""),
  );
  $("fullBoard").hidden = true;
  $("domainList").hidden = false;
  ovSet(
    $("domainList"),
    '<nav class="archive-paths">' +
      [
        ["trend", "Trend"],
        ["credit", "Credit"],
        ["breadth", "Breadth"],
        ["move", "Volatility"],
        ["gate", "Rates"],
        ["macro13", "Liquidity"],
        ["triangle", "Diversification"],
      ]
        .map(
          ([id, name]) =>
            '<a href="' + datedEvidence(id, plain) + '">' + name + " ↗</a>",
        )
        .join("") +
      "</nav>",
  );
  ovSet(
    $("researchLinks"),
    '<a href="/history?mode=' +
      (plain ? "client" : "quant") +
      '">Time Machine</a><a href="#macroForecasts">Forecasters</a>' +
      (plain
        ? ""
        : '<a href="/stress-test">Stress Test</a><a href="/files/">Audit &amp; Files</a>'),
  );
  continuityPanel(true, true);
  if (!plain)
    $("continuity").insertAdjacentHTML(
      "beforeend",
      "<p>Allocation drivers, Decision Workbench and Sandbox require a valid snapshot. Use Time Machine to inspect past signals.</p>",
    );
}
