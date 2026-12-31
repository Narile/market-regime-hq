// Both routes hand off a single captured view. Evidence and exports never read
// a second snapshot, the chart cache, the simulator or the broker.
const briefDate = (day, year = true) =>
  day
    ? new Date(day + "T12:00Z").toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
        ...(year ? { year: "numeric" } : {}),
      })
    : "Unavailable";
const eastern = (at) =>
  at && Number.isFinite(Date.parse(at))
    ? new Date(at).toLocaleString("en-US", {
        timeZone: "America/New_York",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      }) + " ET"
    : "Unavailable";
const earlyClose = (day) => {
  const row = sessions[indexByDay.get(day)];
  return row?.[2] - row?.[1] === 12600 || spec.earlyCloses?.includes(day);
};
const displayGap = (n, d = 1) => {
  if (!Number.isFinite(n)) return "Unavailable";
  if (n === 0) return "0";
  const mag = Math.abs(n);
  return (
    (n < 0 ? "−" : "+") +
    (mag < 0.5 * 10 ** -d
      ? Number(mag.toPrecision(2)).toString()
      : mag.toFixed(d))
  );
};
const allocationWords = (share, plain = false) =>
  share == null
    ? "Unavailable"
    : plain
      ? { 0: "out of stocks", 50: "half in stocks", 100: "fully in stocks" }[
          share
        ]
      : share + "% equity";
const driverText = (s, kind, plain = false) => {
  const r = s.r;
  if (s.disputed === kind) return "Disputed";
  if (kind === "credit")
    return plain
      ? r.credit
        ? "Healthy"
        : "Cautious"
      : displayGap(r.credit_bps) + " bps vs. zero";
  return plain
    ? r.trend
      ? "Uptrend"
      : "Downtrend"
    : s.shadow
      ? s.i.epPassCount + " of 126 closes"
      : displayGap(r.trend_diff, 2) + "% vs. 200-day avg";
};
function snapshotBrief(v, b, feed, time, correctionNotice = "") {
  const replay = !b,
    i = v.inputs,
    r = v.result,
    day = i.day,
    mode = v.mode,
    shadow = mode !== "base_me";
  const d = v.decision,
    revision = b?.vintage?.versions?.[mode] ?? v.proof?.versions?.[mode],
    serial = revision?.revision ?? 1;
  const settled = replay || b.locked,
    held = b?.hold,
    prior = v.prior,
    old = revision?.previous;
  const prev =
    (revision?.prior?.day === day ? revision.prior : old) ??
    revision?.prior ??
    (prior && {
      day: prior.day,
      trend: prior.result.trend_diff,
      count: prior.inputs.epPassCount,
      credit: prior.result.credit_bps,
      score: prior.result.score,
      cal: prior.result.calPts,
      rate: prior.result.ratePts,
      projection: prior.result.projected_share_pct,
    });
  const share = replay
    ? v.share
    : v.health.withdraw
      ? null
      : d.share_in_force_pct;
  const decided = replay ? v.decided : d.decision_date_et;
  const nextClose = dates[indexByDay.get(decided) + 1];
  // One presentation snapshot for every consumer. Raw engine results and
  // historical corrections stay intact, including in a verification hold.
  const blocked = !replay && !!(held || v.withheld || v.status?.held ||
    v.health.stale || b.suspended || b.offline || feed?.state === "warning");
  const projection = blocked ? null : r.projected_share_pct;
  const pending = blocked || v.status?.waiting ? null : replay
    ? v.review === day
      ? { day, share: r.projected_share_pct }
      : null
    : d.pending;
  const review = pending
    ? nextME(pending.day)
    : replay
      ? v.review
      : d.next_decision_date_et;
  const due = pending ? dates[indexByDay.get(pending.day) + 1] : nextClose;
  const agree =
    !blocked && settled && feed?.state === "verified" && feed.day === day &&
    (feed.policy!=="tiingo_primary_15_v1"||feed.confirmation_status==="confirmed_tiingo_primary"&&
      b?.vintage?.core?.checked_at===feed.checked_at);
  const calendar = b?.daily.calendarDate ?? day;
  const asOf = b?.as_of ?? v.proof?.asOf ?? null;
  const obs = settled
    ? briefDate(day) +
      " · " +
      (earlyClose(day) ? "1:00 PM ET · Early close" : "4:00 PM ET close")
    : eastern(asOf) + " · Provisional";
  const execution = replay
    ? "Historical model only · Execution not verified in HQ"
    : shadow
      ? "Comparison only · No live authority"
      : blocked
        ? "Hold prior allocation · Verify any trades independently"
        : pending
          ? "Pending T+1 execution · " +
            briefDate(due, false) +
            ", " +
            (earlyClose(due) ? "12:45–12:55" : "3:45–3:55") +
            " PM ET (Not yet verified)"
          : due === calendar
            ? "Effective today · Execution not verified in HQ"
            : "Model target only · Verify any trades independently";
  const a = held?.details.primary,
    z = held?.details.secondary;
  const absentConfirmation = held?.details?.reason === 'final_confirmation_missing';
  const contested = held && !absentConfirmation
    ? held.details.dispute?.label === "equity trend"
      ? "trend"
      : a.credit_spread > 0 !== z.credit_spread > 0
        ? "credit"
        : "trend"
    : null;
  const delta =
    held?.details.dispute?.delta ??
    (held
      ? Math.abs(
          contested === "credit"
            ? a.credit_spread - z.credit_spread
            : a.trend_diff - z.trend_diff,
        ) * 100
      : null);
  const trusted = b?.vintage?.verified ?? (agree ? day : null);
  const warning = absentConfirmation
    ? "Final closing verification incomplete · Holding the prior allocation"
    : held
    ? "Awaiting verified " +
      (contested === "credit" ? "credit" : "equity trend") +
      " close · " +
      (trusted
        ? "Showing last trustworthy target as of " + briefDate(trusted)
        : "Last verified close unavailable · Prior decision " +
          briefDate(decided)) +
      " · Vendor difference " +
      displayGap(delta, 2).replace("+", "") +
      " bps"
    : null;
  const warnings = replay
    ? [
        v.captured
          ? "Historical capture"
          : "Reconstructed historical prices may reflect revisions",
      ]
    : [...v.warnings];
  if (warning) warnings.unshift(warning);
  if (!replay && correctionNotice) warnings.push(correctionNotice);
  if (!replay && !agree) warnings.push(feed?.policy?"Closing verification incomplete":"Dual-feed verification incomplete");
  if (r.score == null) warnings.push("Context unavailable");
  if (!replay && (b.offline || v.health.stale))
    warnings.push(
      (b.offline ? "Cached" : "Delayed") +
        " · " +
        Math.max(0, Math.floor((time - Date.parse(asOf) / 1000) / 3600)) +
        "h since capture · Last observation " +
        day,
    );
  if (shadow) warnings.push("Comparison only · Month-End governs");
  const id = [
    replay ? "REPLAY" : "HQ",
    day,
    shadow ? "shadow" : "base",
    "v" + serial,
    asOf ? Date.parse(asOf) : "archive",
    calendar,
    share ?? "NA",
    pending?.share ?? "none",
    blocked ? "hold" : agree ? "verified" : "reference",
    spec.engineVersion,
  ].join("/");
  const change =
    prev &&
    prev !== old &&
    prev.cal !== r.calPts &&
    prev.rate === r.ratePts &&
    prev.trend === r.trend_diff &&
    prev.credit === r.credit_bps &&
    prev.score !== r.score &&
    (prev.share === undefined || prev.share === share);
  const equalsTarget = share === r.projected_share_pct;
  const market =
    blocked || replay || shadow || share == null
      ? null
      : change
        ? "Calendar change only · Confirmed model target unchanged at " +
          share +
          "%."
        : !pending &&
            agree &&
            !equalsTarget &&
            prev?.projection != null &&
            prev.projection !== r.projected_share_pct
          ? "Projection updated to " +
            r.projected_share_pct +
            "% Equity. Confirmed target remains " +
            share +
            "% until month-end."
          : null;
  const tick = b?.diagnostics?.near_tie_quotes;
  const sourceTimes = held?.details.near_tie_quotes;
  const proofTimes = sourceTimes
    ? [
        sourceTimes.yahoo?.HYG?.observed_at,
        sourceTimes.tiingo?.HYG?.observed_at,
      ]
    : null;
  const ts =
    feed?.day === day ? feed.checked_at : tick?.tiingo?.SPY?.observed_at;
  return Object.freeze({
    id,
    day,
    mode,
    shadow,
    serial,
    replay,
    obs,
    review,
    statusLine:v.status?.message,
    execution:v.status?.held?"Holding the last verified target":v.status?.unchanged?"No order":v.status?.waiting?"Waiting for lock":execution,
    effective: replay ? v.effective : nextClose,
    execution_verified: null,
    proofTimes,
    pending,
    projection,
    verification: replay ? "Historical" : blocked ? "Suspended" : agree ? "Verified" : "Provisional",
    share,
    decided,
    due,
    settled,
    blocked,
    agree,
    disputed: contested,
    market,
    warning,
    warnings,
    prev,
    old,
    i,
    r,
    calendar,
    asOf,
    lockedAt: b?.lockedAt ?? v.proof?.settled,
    checked: ts ?? v.proof?.checked,
    primaryFeed:feed?.policy==="tiingo_primary_15_v1"&&day===feed.day?feed:null,
    max: feed?.day === day ? feed.max_core_bps : (v.proof?.max ?? null),
    calendarOnly: !!change,
    settlement: b?.allocations?.[mode]?.evidence?.active,
  });
}
function committeeText(s, plain = false) {
  const context =
    s.r.score == null ? "Unavailable" : plain ? s.r.tier : s.r.score + "/100";
  const lines = [
    "Market Regime HQ · " +
      (s.replay ? "Historical replay" : plain ? "Client briefing" : "Committee briefing"),
    ...(s.statusLine?[s.statusLine]:[]),
    "Snapshot ID · " + s.id,
    "Observation date & session · " + s.obs,
    "Mode · " +
      (s.shadow ? "Low-Turnover (Comparison Only)" : "Month-End") +
      " · Engine " +
      spec.engineVersion +
      " · v" +
      s.serial,
    (s.replay
      ? "Historical model target"
      : s.shadow
        ? "Comparison target"
        : s.blocked
          ? "Prior target"
          : "Confirmed target") +
      " · " +
      allocationWords(s.share, plain) +
      " · Decided " +
      briefDate(s.decided) + (s.decided ? " · " + decisionEra(s.decided) : ""),
    ...(s.pending
      ? [
          decisionEra(s.pending.day) + " · Pending target · " +
            allocationWords(s.pending.share, plain) +
            " · " +
            briefDate(s.due),
        ]
      : []),
    "Conditional projection · " + (s.projection == null ? "Unavailable" : allocationWords(s.projection,plain)),
    "Execution status · " + s.execution,
    "Decisive drivers · Equity trend " +
      driverText(s, "trend", plain) +
      " · Credit " +
      driverText(s, "credit", plain),
    "Observational context (Zero Authority) · " +
      context +
      " · Calendar " +
      s.calendar,
    "Warnings / caveats · " +
      [
        ...s.warnings.map((x) =>
          x.replace(/[\w.+-]+@[\w.-]+|\b\d{7,}\b/g, "[redacted]"),
        ),
        plain && s.market
          ? "Only the projection or context changed."
          : s.market,
        "Model only. Holdings and fills unverified.",
      ]
        .filter(Boolean)
        .join(" · "),
    "Next eligible review · " + briefDate(s.review) + " · NYSE close",
  ];
  return lines.join("\n");
}
function evidenceText(s, key, plain) {
  const { i, r } = s;
  const authority = s.shadow
    ? "Comparison only · Zero allocation authority"
    : "50% of model allocation";
  const confirmed = s.settlement;
  const decisionProof =
    confirmed?.provenance === "locked_core"
      ? "Decision inputs · SPY $" +
        fmt(confirmed.spy) +
        " vs. $" +
        fmt(confirmed.sma) +
        " · HYG " +
        displayGap(confirmed.hyg, 4) +
        "% · LQD " +
        displayGap(confirmed.lqd, 4) +
        "%"
      : s.replay
        ? "Replayed from the last eligible historical decision."
        : "Initial ledger handoff · No underlying vendor prints attached to the handoff.";
  const definitions = {
    target: [
      "Model target",
      "Effective from the next NYSE close after " +
        briefDate(s.decided) +
        ". " +
        s.execution,
      plain
        ? "Two signals contribute equal halves. The most recent close is shown separately from the effective decision."
        : decisionProof,
      (s.shadow ? "Comparison only" : "Month-end evaluation") +
        " · " +
        (plain
          ? "Two equal signals"
          : s.blocked
            ? "Promotion suspended"
            : "Current reading: " +
              r.lights +
              " × 50% = " +
              r.projected_share_pct +
              "% projected"),
    ],
    trend: [
      "Equity trend",
      plain
        ? s.shadow
          ? "At least 26 of the last 126 closes must be at or above the long-term average."
          : "Stocks qualify at or above their long-term average."
        : s.shadow
          ? i.epPassCount + " qualifying closes ≥ 26 of 126 required."
          : "SPY $" +
            fmt(i.spy) +
            " ≥ $" +
            fmt(i.sma) +
            " (200-session average) required.",
      plain
        ? driverText(s, key, true)
        : "(" +
          fmt(i.spy, 4) +
          " ÷ " +
          fmt(i.sma, 4) +
          " − 1) × 100 = " +
          displayGap(r.trend_diff, 4) +
          "% · " +
          (r.trend ? "Pass" : "Fail"),
      plain ? (s.shadow ? "Comparison only" : "Half of the model") : authority,
    ],
    credit: [
      "Credit spread",
      plain
        ? "Credit qualifies only above zero. Equality fails."
        : "63-session total returns · HYG − 0.42 × LQD > 0 required.",
      plain
        ? driverText(s, key, true)
        : displayGap(i.hyg, 5) +
          "% − 0.42 × (" +
          displayGap(i.lqd, 5) +
          "%) = " +
          displayGap(r.credit_bps, 3) +
          " bps · " +
          (r.credit ? "Pass" : "Fail"),
      plain ? (s.shadow ? "Comparison only" : "Half of the model") : authority,
    ],
    context: [
      "Observational context",
      r.score == null
        ? "Unavailable"
        : plain
          ? "Seasonal and rate conditions describe the market backdrop."
          : r.floor +
            " + round(" +
            r.rawCtx +
            " ÷ 30 × " +
            r.span +
            ") = " +
            r.score +
            "/100",
      "Calendar as of " + briefDate(s.calendar),
      "Zero Allocation Authority",
    ],
    review: [
      "Next eligible decision",
      briefDate(s.review) + " · Final trading session of the month",
      "Next possible effective date · " +
        briefDate(dates[indexByDay.get(s.review) + 1]) +
        " at the NYSE close. Broker execution is unverified.",
      "Only the two allocation drivers can change the target.",
    ],
  };
  return definitions[key];
}
function openProof(s, key, trigger, plain) {
  const modal = document.createElement("dialog"),
    committee = key === "committee";
  modal.className = "proof-sheet" + (committee ? " committee-sheet" : "");
  modal.setAttribute("aria-labelledby", "proofTitle");
  const title = committee
    ? "Committee briefing"
    : evidenceText(s, key, plain)[0];
  modal.innerHTML =
    '<header><div><h2 id="proofTitle">' +
    esc(title) +
    "</h2><strong>" +
    esc(
      (s.replay
        ? "Replay"
        : s.shadow
          ? "Comparison"
          : s.blocked
            ? "Prior target"
            : "Confirmed target") +
        " · " +
        allocationWords(s.share, plain),
    ) +
    '</strong></div><button type="button" aria-label="Close evidence">Close</button></header><div class="proof-content"></div>';
  const body = modal.lastElementChild;
  const block = (tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    body.append(el);
    return el;
  };
  if (committee) {
    const text = committeeText(s, plain);
    const copy = block("button", "Copy Plain-Text Briefing");
    const pre = block("pre", text);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = "Copied";
      } catch {
        window.getSelection().selectAllChildren(pre);
        copy.textContent = "Text selected · Copy manually";
      }
    };
  } else {
    block("small", s.obs + " · v" + s.serial);
    if (s.warning) {
      block("p", s.warning).className = "red";
      if (s.proofTimes)
        block(
          "p",
          "Disputed observation · Yahoo " +
            eastern(s.proofTimes[0]) +
            " · Tiingo " +
            eastern(s.proofTimes[1]),
        );
      block("strong", "Reference reading only · No projection promotion");
    }
    for (const p of evidenceText(s, key, plain).slice(1)) block("p", p);
    if (s.old) {
      const diff = block("details", "");
      const h = document.createElement("summary");
      h.textContent = "Compare v" + (s.serial - 1) + " vs. v" + s.serial;
      diff.append(h);
      for (const [n, p] of [
        [s.serial - 1, s.old],
        [
          s.serial,
          {
            credit: s.r.credit_bps,
            trend: s.r.trend_diff,
            projection: s.projection,
            at: s.lockedAt,
          },
        ],
      ]) {
        const line = document.createElement("p");
        line.textContent =
          "v" +
          n +
          " · " +
          eastern(p.at) +
          " · " +
          (plain
            ? (p.credit > 0 ? "Healthy" : "Cautious") + " credit"
            : displayGap(p.credit, 3) +
              " bps credit · " +
              displayGap(p.trend, 3) +
              "% trend") +
          " · " +
          allocationWords(p.projection, plain) +
          " projected · Engine " +
          spec.engineVersion;
        diff.append(line);
      }
    }
    block("h3", "Source record");
    block(
      "p",
      (s.primaryFeed?"Tiingo capture · ":"Yahoo capture · ") +
        eastern(s.asOf) +
        (s.primaryFeed?"\n"+primaryMessage717(s.primaryFeed)+" · ":"\nTiingo check · ") +
        eastern(s.checked) +
        ((s.agree || s.replay) && Number.isFinite(s.max) && !plain
          ? "\nMaximum close difference · " + s.max.toFixed(4) + " bps"
          : "") +
        (s.settled ? "\nSettlement · " + eastern(s.lockedAt) : ""),
    );
    block(
      "small",
      (s.replay ? "Historical replay · " : "") + "Snapshot ID · " + s.id,
    );
  }
  if(plain){
    const k=({target:"share",context:"score"})[key]||key;
    modal.querySelector("h2").textContent=plainNames[k];
    modal.querySelector("header strong").textContent=plainShare(s)+" · "+briefDate(s.day);
    body.innerHTML=plainDetail(s,k);
    if(s.old)block("p","Corrected reading · Earlier preview "+s.old.projection+"% stocks.");
    block("h3","Sources");
    block("p",s.replay?"Historical market data. Earlier values can reflect later corrections.":s.primaryFeed?primaryMessage717(s.primaryFeed)+" · "+eastern(s.asOf):"Yahoo Finance · "+eastern(s.asOf)+" · Tiingo check · "+(s.agree?eastern(s.checked):"Not confirmed"));
    block("small","Model "+spec.engineVersion);
  }
  const close = () => {
    if (modal.open) modal.close();
    modal.remove();
    trigger.focus({ preventScroll: true });
  };
  modal.querySelector("button").onclick = close;
  modal.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  modal.onclick = (e) => {
    if (
      e.target === modal &&
      (e.clientX < modal.getBoundingClientRect().left ||
        e.clientY < modal.getBoundingClientRect().top ||
        e.clientY > modal.getBoundingClientRect().bottom ||
        e.clientX > modal.getBoundingClientRect().right)
    )
      close();
  };
  modal.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
    if (e.key === "Tab") {
      const focus = [...modal.querySelectorAll("a[href],button,summary")];
      const edge = e.shiftKey ? 0 : focus.length - 1;
      if (document.activeElement === focus[edge]) {
        e.preventDefault();
        focus[e.shiftKey ? focus.length - 1 : 0].focus();
      }
    }
  };
  dialogHome(modal.querySelector("header > div"));
  document.body.append(modal);
  modal.showModal();
  modal.querySelector("button").focus();
}
let activeBrief;
function renderLiving(s, plain) {
  activeBrief = s;
  if(plain && !s.replay && !s.old && typeof priorReading==="function"){
    const earlier=priorReading();
    if(earlier?.verified)s={...s,prev:earlier};
  }
  const text = $("livingText");
  const parts = plain?plainBrief(s):[
    [
      s.replay
        ? s.shadow
          ? "Historical comparison "
          : "Historical target "
        : s.shadow
          ? "Comparison target "
          : s.blocked
            ? "Prior target "
            : "Confirmed target ",
      "target",
      (s.share != null &&
      s.prev?.share === s.share &&
      !s.pending &&
      !s.blocked &&
      !s.old
        ? "remains "
        : "") + allocationWords(s.share, plain),
    ],
    [
      ". " + (plain ? "Stock trend " : "Equity trend "),
      "trend",
      driverText(s, "trend", plain),
    ],
    [" and credit ", "credit", driverText(s, "credit", plain)],
    [
      ". Context ",
      "context",
      s.r.score == null
        ? "Unavailable"
        : plain
          ? { AMBER: "mixed", RED: "unfavorable", GREEN: "favorable" }[s.r.tier]
          : s.r.score +
            "/100" +
            (s.prev?.score === s.r.score ? " (unchanged)" : ""),
    ],
    [". Next review ", "review", briefDate(s.review)],
  ];
  // Keep button identity across polling so close always restores focus.
  parts.forEach(([prefix, key, value], idx) => {
    let btn = text.children[idx];
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("aria-haspopup", "dialog");
      text.append("", btn);
    }
    btn.dataset.proof = key;
    btn.previousSibling.data = prefix;
    btn.textContent = value;
    btn.setAttribute(
      "aria-label",
      prefix.replace(/^[. ]+|^and /g, "") + value + " · Inspect evidence",
    );
    btn.onclick = () => openProof(s, key, btn, plain);
  });
  if (text.lastChild.nodeType === 1) text.append(".");
  // Only bind the memo while its Quant control is mounted.
  const memo = document.getElementById("committee");
  if (memo) {
    memo.disabled = false;
    memo.onclick = () => openProof(s, "committee", memo, false);
  }
  $("marketNotice").hidden = !s.market;
  $("marketNotice").textContent = !s.market
    ? ""
    : plain
      ? s.calendarOnly
        ? "Only the calendar changed. The target is unchanged."
        : "The preview changed. The official target stays in place until the next decision takes effect."
      : s.market;
  $("living").dataset.id = s.id;
}
