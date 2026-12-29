// Read-only presentation of the selected model, the existing risk flags and their dated history.
// These priorities control disclosure only. Nothing here is an input to the engine.
const overviewIcons = {
  position: "M3 12a9 9 0 0 0 18 0h-9V3a9 9 0 0 0-9 9ZM16 3v5h5a9 9 0 0 0-5-5Z",
  state: "M2 12h5l3-8 4 16 3-8h5",
  change: "M4 6h16M4 12h10M4 18h6M16 16l3 3 3-3M19 12v7",
  threshold: "M3 7h7m4 0h7M3 17h12m4 0h2M12 4v6M17 14v6",
  check: "M4 12l5 5L20 6",
  alert: "M12 3 2 21h20ZM12 9v5m0 3v.5",
  clear: "M4 12h16",
  shift: "M5 7h15l-4-4M19 17H4l4 4",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
  right: "m9 5 7 7-7 7",
  next: "M5 12h14m-6-6 6 6-6 6",
  out: "M6 18 18 6M7 6h11v11",
  down: "m6 9 6 6 6-6",
  trend: "M3 17l6-6 4 4 8-9M14 6h7v7",
  credit: "M3 5h18v14H3zM3 10h18M7 15h3",
  breadth: "M4 20V9m5 11V4m5 16v-8m5 8V6",
  rates:
    "M5 19 19 5M7 4a3 3 0 1 1 0 6 3 3 0 1 1 0-6M17 14a3 3 0 1 1 0 6 3 3 0 1 1 0-6",
  liquidity: "M3 7h18M6 12h12M9 17h6",
  hedge: "M12 4 3 19h18ZM7 12h10M12 12v7",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5m0-3v.3",
  stop: "m8 3-5 5v8l5 5h8l5-5V8l-5-5ZM12 7v6m0 3v.2",
};
const ovIcon = (k, n = 16) => glyph(overviewIcons[k], n);
const ovTone = (label, tone = "quiet", icon = "clear") =>
  '<span class="ov-tag" data-tone="' +
  tone +
  '">' +
  ovIcon(icon, 14) +
  esc(label) +
  "</span>";
const ovNames = {
  trend: ["Equity trend", "Stock trend"],
  credit: ["Credit health", "Borrowing conditions"],
  breadth: ["Sector breadth", "Participation by sector"],
  smallcap: ["Small-cap breadth", "Small companies"],
  calendar: ["Election cycle", "Election cycle"],
  audit: ["Context score", "Market mood"],
  growth: ["Growth & dollar", "Growth and the dollar"],
  triangle: ["Correlation analysis", "Stocks, bonds and gold"],
  move: ["Volatility stress", "Stocks and bonds"],
  curve: ["Volatility curve", "Short-term market worries"],
  gate: ["10-year yield", "Long-term rates"],
  slope: ["Yield curve", "Short and long rates"],
  macro10: ["Real yields", "Rates after inflation"],
  macro11: ["Physical inflation", "Price pressures"],
  macro12: ["Dollar & gold", "Dollar and gold"],
  macro13: ["Global liquidity", "Availability of money"],
};
function ovInspect(id, label, body, css = "ov-link") {
  return (
    '<button type="button" class="' +
    css +
    '" data-open-reading="' +
    id +
    '" aria-label="' +
    esc(label) +
    '">' +
    body +
    "</button>"
  );
}
function ovPrior(s, v, context) {
  const yesterday = dates[indexByDay.get(s.day) - 1];
  const old = [
    v.prior && {
      day: v.prior.day,
      trend: v.prior.result.trend_diff,
      credit: v.prior.result.credit_bps,
      count: v.prior.inputs.epPassCount,
    },
    s.prev,
    context.prior,
  ].find((x) => x?.day && x.day === yesterday);
  const day =
    yesterday && context.comparison?.as_of_et === yesterday
      ? context.comparison
      : null;
  if (!old)
    return day
      ? {
          trend: s.shadow ? null : day.trend_ok,
          credit: day.credit_ok,
          day: yesterday,
        }
      : {};
  return {
    trend: s.shadow
      ? Number.isInteger(old.count)
        ? old.count >= 26
        : null
      : (day?.trend_ok ?? (Number.isFinite(old.trend) ? old.trend >= 0 : null)),
    credit:
      day?.credit_ok ?? (Number.isFinite(old.credit) ? old.credit > 0 : null),
    day: yesterday,
  };
}
// State transitions use the existing engine flags, never a vote across panels.
// A comparison requires the immediately preceding NYSE session for that series.
function ovDomains(s, v, item, earlier, plain, context) {
  const { r } = s,
    prior = ovPrior(s, v, { ...context, comparison: earlier });
  const prev =
    item && earlier?.as_of_et === dates[indexByDay.get(item.as_of_et) - 1]
      ? earlier
      : null;
  const active = (report, flags) =>
    Array.isArray(report?.active_flags)
      ? report.active_flags.some((x) => flags.includes(x))
      : null;
  const missing = [
    ...(item?.missing_inputs || []),
    ...(item?.stale_sources || []).map((x) => x.id),
  ];
  const affected = (report, re) =>
    !report ||
    (report.missing_inputs || []).some((k) => re.test(k)) ||
    (report.stale_sources || []).some((k) => re.test(k.id));
  const tr = !r.trend,
    cr = !r.credit;
  const sector = ["breadth_washout", "breadth_narrow"];
  const vol = ["options_inversion", "rv20_80", "rv20_90"];
  const rate = ["high_yield_range", "curve_inversion", "bond_volatility"];
  const hedge = ["weak_diversification"];
  const { small, coin, metal } = contextReadings;
  const ok = (x) => x && !x.halted;
  const same = (now, then) =>
    now == null || then == null ? null : now === then;
  const reportRow = (flags, unavailable) => {
    const current = affected(item, unavailable) ? null : active(item, flags);
    const was = affected(prev, unavailable) ? null : active(prev, flags);
    // A washout can replace a narrow reading while the broader warning remains on.
    const escalated =
      current &&
      was &&
      flags.some(
        (key) =>
          active(item, [key]) &&
          !active(prev, [key]) &&
          !(key === "breadth_narrow" && active(prev, ["breadth_washout"])) &&
          !(key === "rv20_80" && active(prev, ["rv20_90"])),
      );
    return [current, was, escalated];
  };
  const breadthPair = reportRow(sector, /breadth|^c06/i),
    volPair = reportRow(vol, /^rv20|options\.vix3m|^vix/i),
    ratePair = reportRow(rate, /move|^t65|^tnx|t10y3m|^rates|yield_range/i),
    hedgePair = reportRow(hedge, /spy_ief|spy_gld|ief_gld|correl|hedge/i);
  if (item?.clusters.D_hedge_efficacy.stressed == null) hedgePair[0] = null;
  if (prev?.clusters.D_hedge_efficacy.stressed == null) hedgePair[1] = null;
  if (context.faults?.rate) ratePair[0] = null;
  if (context.faults?.vol) volPair[0] = null;
  const smallWeak = ok(small) && !small.metrics.broad_on;
  const globalStress = ok(metal) && metal.stress_active;
  const coinWeak = ok(coin) && !coin.metrics.liq_on;
  const creditOpposes = cr !== tr;
  const coinWeek = ok(coin) && coin.week_end_state;
  const pressure =
    globalStress || coinWeak ? true : ok(coin) && ok(metal) ? false : null;
  const def = [
    [
      "trend",
      plain ? "Stock trend" : "Trend",
      "trend",
      [tr, prior.trend == null ? null : !prior.trend],
      s.shadow
        ? tr
          ? "Below pass count"
          : "Pass count met"
        : tr
          ? "Below average"
          : "Passing",
      tr
        ? "The trend signal is off."
        : "The trend signal supports equity exposure.",
      creditOpposes
        ? "Trend and credit disagree."
        : "Trend and credit point the same way.",
      s.shadow
        ? "The comparison switches at 26 qualifying closes out of 126."
        : "A close below the 200-day average fails this signal. Equality passes.",
      ["trend", "calendar", "audit"],
      "Trend and volatility both use stock prices.",
    ],
    [
      "credit",
      plain ? "Credit conditions" : "Credit",
      "credit",
      [cr, prior.credit == null ? null : !prior.credit],
      cr ? "Weak" : "Healthy",
      cr
        ? "Riskier bonds are failing the credit test."
        : "Riskier bonds are passing the credit test.",
      creditOpposes
        ? "Credit and trend disagree."
        : "Credit is aligned with the stock trend.",
      plain
        ? "Riskier bonds must beat their adjusted benchmark over 63 trading days."
        : "The hedged 63-session return spread must be strictly positive.",
      ["credit"],
      "Credit and breadth share one attention group.",
    ],
    [
      "breadth",
      plain ? "Market participation" : "Breadth",
      "breadth",
      breadthPair,
      breadthPair[0]
        ? "Few sectors leading"
        : smallWeak
          ? "Small stocks lag"
          : "Participating",
      breadthPair[0]
        ? "Two or fewer sectors are above trend."
        : smallWeak
          ? "Large companies are leading."
          : "Participation extends beyond a few sectors.",
      breadthPair[0] && !tr
        ? "Few sectors support the positive stock trend."
        : "Sector participation puts the index trend in context.",
      "The narrow-sector flag clears above two of nine sectors. A washout requires one or fewer.",
      ["breadth", "smallcap", "growth"],
      "Small companies and industrial stocks also appear in the growth comparison. Count that evidence once.",
    ],
    [
      "vol",
      plain ? "Market swings" : "Volatility",
      "state",
      volPair,
      volPair[0] ? "High stress" : "Below stress levels",
      volPair[0]
        ? "Price swings or near-term protection costs are high."
        : "Neither volatility test signals heightened stress.",
      volPair[0] && !tr
        ? "Stress contrasts with the stock trend."
        : "Large swings can reinforce a weak stock trend.",
      plain
        ? "Stress eases when recent swings fall below the top fifth of history and short-term protection costs less than longer-term protection."
        : "Stress clears below the 80th volatility percentile and a short-to-long volatility ratio of 1.",
      ["curve", "move"],
      "Equity volatility is shared across these readings. Bond volatility also appears in rates.",
    ],
    [
      "rates",
      plain ? "Interest rates" : "Rates",
      "rates",
      ratePair,
      ratePair[0] ? "Under pressure" : "No pressure flag",
      ratePair[0]
        ? "Borrowing or bond-market stress is present."
        : "The existing rate tests show no stress.",
      "Rates can move with bond volatility. They do not change the credit signal.",
      "Pressure clears when the yield is at or below 80% of its range, long rates are at least short rates and bond volatility is less than 15 points above average.",
      ["gate", "slope", "macro10", "macro11"],
      "Bond prices and inflation affect several readings. Gold also appears in liquidity.",
    ],
    [
      "liquidity",
      plain ? "Access to money" : "Liquidity",
      "liquidity",
      [pressure, null],
      globalStress
        ? "Dollar and gold rising"
        : coinWeak
          ? "Tightening"
          : "Supportive",
      globalStress
        ? "Both the dollar and gold are above trend."
        : coinWeak
          ? "Bitcoin is below its long-run average."
          : "Bitcoin is at or above its long-run average.",
      "Funding conditions can move with both interest rates and stock prices.",
      "Bitcoin recovers at its 200-session average. Joint dollar and gold stress ends when either is at or below its 126-session average.",
      ["macro13", "macro12"],
      "The dollar is shared with growth. Gold is shared with inflation and diversification.",
    ],
    [
      "hedge",
      plain ? "How assets move together" : "Diversification & correlations",
      "hedge",
      hedgePair,
      hedgePair[0] ? "Moving together" : "No joint flag",
      hedgePair[0]
        ? "Bonds and gold may cushion losses less."
        : "The joint warning is clear. Protection is not guaranteed.",
      "When assets fall together, stock-market stress can spread.",
      plain
        ? "The warning clears when either bonds or gold moves less closely with stocks."
        : "The warning clears when either stock correlation falls below +0.15.",
      ["triangle"],
      "The two comparisons share the same stock returns.",
    ],
  ];
  return def.map(
    (
      [
        id,
        title,
        icon,
        [risk, was, escalated],
        condition,
        meaning,
        link,
        clears,
        targets,
        overlap,
      ],
      idx,
    ) => {
      const core = idx < 2;
      const unavailable = risk == null;
      const changed = !!escalated || same(risk, was) === false;
      const conflict =
        (core && creditOpposes) ||
        (id === "breadth" && (smallWeak || risk) && !tr) ||
        (id === "vol" && risk && !tr);
      const change = unavailable
        ? "Unavailable"
        : escalated
          ? "Worsened"
          : changed
            ? risk
              ? "New stress"
              : "Improved"
            : was != null
              ? risk
                ? "Persistent"
                : "Unchanged"
              : "No comparison";
      const crossing = !core && changed;
      const fresh = core && changed;
      const notices = [];
      if (!core && unavailable) notices.push("Reading incomplete");
      if (id === "breadth" && !ok(small))
        notices.push("Small companies unavailable");
      if (
        id === "rates" &&
        missing.some((k) => /DFII10|THREEFYTP10|GLD|DBC/i.test(k))
      )
        notices.push("Inflation or real yield data delayed");
      if (id === "liquidity") {
        if (!ok(coin)) notices.push("Bitcoin unavailable");
        if (!ok(metal)) notices.push("Dollar and gold unavailable");
        if (metal?.verification?.uup_divergence_warning)
          notices.push("Dollar sources differ");
      }
      const transition =
        id === "liquidity" && coinWeek && !globalStress
          ? coinWeek === coin.live_state
            ? "Stable vs. week"
            : coinWeak
              ? "Weaker vs. week"
              : "Stronger vs. week"
          : change;
      const near =
        core &&
        (id === "credit"
          ? Math.abs(r.credit_bps) <= 15
          : s.shadow
            ? [25, 26].includes(s.i.epPassCount)
            : Math.abs(r.trend_diff) <= 0.15);
      const p =
        fresh && !s.shadow && !s.replay && !s.blocked && s.agree
          ? 1
          : crossing || fresh
            ? 2
            : risk || conflict || notices.length || near
              ? 3
              : 4;
      return {
        id,
        title,
        icon,
        core,
        risk,
        near,
        priority: p,
        changed,
        conflict,
        targets,
        overlap,
        notices,
        condition: unavailable ? "Unavailable" : condition,
        change: transition,
        meaning: unavailable ? "Current evidence is incomplete." : meaning,
        link,
        clears,
        tone: unavailable
          ? "quiet"
          : risk
            ? fresh || (item?.attention?.level === "Critical" && (crossing || (globalStress && id === "liquidity")))
              ? "danger"
              : "watch"
            : core
              ? "good"
              : conflict
                ? "watch"
                : "quiet",
        target:
          id === "liquidity" && globalStress
            ? "macro12"
            : id === "breadth" && smallWeak && !risk
              ? "smallcap"
              : targets[0],
      };
    },
  );
}

function ovFacts(s, v, item, earlier, plain, ctx) {
  const a = item?.attention;
  const held = !!(s.blocked || ctx.halted || ctx.status?.held);
  const pending = s.pending;
  const provisional = !s.replay && !held && (!s.agree || !!ctx.status?.waiting);
  const locked = !!pending && !held && !ctx.status?.waiting;
  const activation = pending && dates[indexByDay.get(pending.day) + 1];
  const domains = ovDomains(s, v, item, earlier, plain, ctx);
  const flips = domains.filter((d) => d.core && d.changed);
  const changed =
    !held &&
    !!(
      (locked && pending.share !== s.share) ||
      (!s.shadow && (ctx.status?.rebalance || ctx.justActivated))
    );
  const priority = held
    ? 0
    : s.shadow
      ? 4
      : changed || (flips.length && !provisional)
        ? 1
        : 4;
  const movement = changed
    ? pending
      ? "Change locked"
      : "Change effective"
    : flips.length === 2
      ? "Both signals changed"
      : flips
          .map((d) => d.title + (d.risk ? " turned weak" : " recovered"))
          .join(" · ");
  const riskChange =
    a && item.prior_attention && a.level !== item.prior_attention;
  if (held)
    for (const d of domains)
      if (d.core) {
        Object.assign(d, {
          priority: 0,
          condition: "On hold",
          change: "Unverified",
          tone: "danger",
          risk: null,
          meaning: "New decisions are suspended.",
          conflict: false,
          link: "The last verified target is retained.",
        });
      }
  const risks = [];
  // Report component moves even when another warning keeps the group active.
  // These are developments, not additional independent confirmations.
  const observations = ctx.rows || [];
  for (const d of domains) {
    const group = observations.filter(x=>x.domain===d.id);
    d.readings=group;
    const reversals=group.filter(x=>x.flip && !x.auth);
    const main=group.find(x=>x.current!=null && (x.id===d.target || x.risk)) ??
      group.find(x=>x.current!=null) ?? group[0];
    const line=reversals[0] || main;
    if(line && line.current!=null) d.readout=(line.id===d.target?"":({
      smallcap:"Small caps ",macro10:"Real yield ",macro13:"BTC ",macro12:line.name.split(" ")[0]+" ",
      growth:"Cyclicals ",slope:"Slope ",gate:"10Y ",curve:"VIX ",intelEvidence:"Volatility "
    })[line.id] || "")+boardValue(line,line.current);
    if(d.id==="rates" && group.some(x=>x.id==="macro10" && x.risk) && d.risk===false) {
      d.conflict=true;
      d.meaning="Real yields are rising despite a clear rate range.";
      d.link="The 126-session yield change differs from the 63-session rate position.";
    }
    if (held && d.core) continue;
    if(d.id==="breadth" && d.target==="smallcap" && group.some(x=>x.id==="smallcap" && x.risk && x.was))d.change="Persistent";
    if(reversals.length){
      d.priority=Math.min(2,d.priority);
      d.change=reversals.some(x=>x.risk) ? "Deterioration" : "Recovery";
      if(reversals.some(x=>x.risk) && reversals.some(x=>!x.risk)) d.change="Diverging";
    }
    if(d.id==="breadth"){
      const small=group.find(x=>x.id==="smallcap");
      if(small?.risk!=null && d.risk!=null && small.risk!==d.risk){
        d.conflict=true;
        d.link=small.risk?"Small stocks lag despite wider sector participation.":"Small stocks lead despite limited sector participation.";
      }
      if(small?.flip) {
        d.change=small.risk?"Reversal ↓":"Recovery ↑";
        d.readout=boardValue(small,small.current);
        d.meaning=plain?(small.risk?"Small stocks fell behind.":"Small stocks regained the lead."):
          "Small caps "+displayGap(small.then,2)+"% → "+displayGap(small.current,2)+"%.";
      }
    }
    for(const x of group) {
      if (x.auth || !x.flip && !(x.risk && x.id==="smallcap")) continue;
      if(d.changed && d.target===x.id && x.id!=="smallcap") continue;
      const label=x.id==="smallcap" ? (plain?"Small stocks":"Small caps") :
        plain ? (ovNames[x.id]?.[1] || d.title) : x.name;
      risks.push({id:x.id,priority:x.flip?2:3,tone:x.risk?"watch":"good",
        change:x.flip?(x.risk?(x.id==="smallcap"?"Reversal":"New"):"Recovery"):"Persistent",
        text:label+(x.flip?" "+displayGap(x.then,x.precision)+x.unit+" → "+displayGap(x.current,x.precision)+x.unit:
          " lag · "+boardValue(x,x.current))});
    }
  }
  if (riskChange)
    risks.push({
      id: "intelligence",
      priority: 2,
      tone: a.level_id >= 2 ? "danger" : "info",
      text:
        "Attention moved from " +
        item.prior_attention.toLowerCase() +
        " to " +
        a.level.toLowerCase() +
        ".",
      change: "Changed",
    });
  const descriptions = {
    credit: plain
      ? "Riskier bonds are lagging."
      : "Credit is at or below zero.",
    trend: s.shadow
      ? "Too few closes passed the trend test."
      : "Stocks are below their 200-day average.",
    breadth: "Two or fewer sectors are above trend.",
    vol: "Market volatility is under stress.",
    rates: "The rate pressure warning is active.",
    hedge: "Bonds and gold are moving with stocks.",
    liquidity: domains[5].meaning,
  };
  // Rank changes to governing evidence first, then existing attention groups.
  for (const d of domains) {
    if ((held && d.core) || (!d.risk && !d.changed)) continue;
    const text = d.risk
      ? descriptions[d.id]
      : d.id === "trend" && !s.shadow
        ? "Stocks regained the 200-day average."
        : d.title + " recovered.";
    risks.push({
      id: d.target,
      priority: d.priority,
      tone: d.tone,
      text,
      change:
        d.change === "Stable vs. week"
          ? "Ongoing"
          : d.change === "New stress"
            ? "New"
            : d.change === "Improved"
              ? "Cleared"
              : d.change === "No comparison"
                ? "Active"
                : d.change,
    });
  }
  for(const risk of risks) {
    const domain=domains.find(d=>d.target===risk.id || d.targets.includes(risk.id));
    if(domain?.core && domain.changed)risk.priority=1;
    if(a?.level==="Critical" && domain?.risk) {
      risk.priority=Math.min(2,risk.priority);
      risk.tone="danger";
    }
  }
  risks.sort((x,y)=>x.priority-y.priority || Number(y.tone==="danger")-Number(x.tone==="danger"));
  const critical = a?.level === "Critical";
  const current =
    domains[0].changed ||
    domains[1].changed ||
    riskChange ||
    domains.some((d) => d.priority === 2);
  const note = held
    ? "Current signals are unverified."
    : current
      ? "Since the previous close"
      : domains.slice(0, 2).every((d) => d.change !== "No comparison")
        ? "Neither primary signal changed."
        : "Previous close unavailable.";
  return {
    a,
    held,
    locked,
    activation,
    pending,
    provisional,
    domains,
    flips,
    priority,
    movement,
    risks: risks.slice(0,3),
    more: risks.slice(3),
    critical,
    note,
  };
}
function ovHead(icon, title, hint = "") {
  return (
    "<header>" +
    ovIcon(icon, 19) +
    "<h3>" +
    esc(title) +
    "</h3>" +
    hint +
    "</header>"
  );
}
function ovAllocation(value, plain) {
  return [0, 50, 100].includes(value)
    ? "<b>" +
        value +
        "%</b> " +
        (plain ? "stocks" : "equity") +
        " <span>· " +
        (100 - value) +
        "% T-Bills</span>"
    : "Unavailable";
}
function ovPosition(s, f, plain, ctx) {
  const improvement =
    f.flips.length &&
    f.flips.every((d) => !d.risk) &&
    !f.pending &&
    !ctx.status?.rebalance &&
    !ctx.justActivated;
  const valid = [0, 50, 100].includes(s.share);
  const badge = s.shadow
    ? ovTone("Comparison only", "info", "info")
    : f.held
      ? ovTone("Prior only", "danger", "stop")
      : f.movement
        ? ovTone(
            f.movement,
            improvement ? "good" : f.provisional ? "info" : "danger",
            improvement ? "check" : "shift",
          )
        : s.replay
          ? ovTone("Historical", "info", "clock")
          : "";
  const active = valid
    ? '<span class="ov-amount"><strong>' +
      s.share +
      "%</strong><span>" +
      (plain ? "Stocks" : "Equity") +
      "</span><em>" +
      (100 - s.share) +
      '% T-Bills</em></span><span class="ov-bar" aria-hidden="true"><i style="width:' +
      s.share +
      '%"></i></span>'
    : '<span class="ov-no-position">No prior decision</span>';
  const confirm = f.locked
    ? (f.pending.share === s.share
        ? "No change"
        : ovAllocation(f.pending.share, plain)) +
      "<small>" +
      esc(briefDate(f.activation, false)) +
      " close</small>"
    : f.held
      ? "Withheld"
      : ctx.status?.waiting
        ? "Awaiting verification"
        : ctx.status?.unchanged
          ? "No change"
          : "None";
  const projected = f.held
    ? "Unavailable"
    : ovAllocation(s.projection, plain);
  const status = f.held
    ? "Last verified"
    : s.shadow
      ? "Comparison"
      : s.replay
        ? "In force then"
        : "In force";
  return (
    '<section class="ov-card ov-position" data-priority="' +
    f.priority +
    '">' +
    ovHead("position", "Current Position", badge) +
    ovInspect(
      "hero",
      "Inspect position and decision dates",
      '<span class="ov-alloc"><span class="ov-main"><span class="ov-cap">' +
        esc(status) +
        "</span>" +
        active +
        '</span><span class="ov-next"><span class="ov-entry" data-state="pending" aria-label="Confirmed pending activation"><span class="ov-cap">' +
        ovIcon("clock", 14) +
        "Confirmed pending activation</span><span>" +
        confirm +
        '</span></span><span class="ov-entry" data-state="projection" aria-label="Conditional month-end projection"><span class="ov-cap">' +
        ovIcon("next", 14) +
        (plain
          ? "If the month ended now"
          : "Conditional month-end projection") +
        "</span><span>" +
        projected +
        '</span></span></span></span><span class="ov-foot">Next decision <b>' +
        esc(briefDate(s.review)) +
        "</b>" +
        ovIcon("out") +
        "</span>",
      "ov-hit",
    ) +
    "</section>"
  );
}
function ovState(s, f, item, plain, ctx) {
  const a = f.a;
  const tier = a?.level;
  const tone = ["quiet", "watch", "watch", "danger"][a?.level_id] || "quiet";
  const regime = f.held
    ? "Assessment paused"
    : plain
      ? [
          "Both signals are weak",
          "Signals disagree",
          "Both signals are strong",
        ][s.r.lights]
      : ["Defensive", "Mixed", "Favorable"][s.r.lights];
  const caption = f.held
    ? "Hold the last verified reading."
    : s.r.lights === 1
      ? s.r.trend
        ? "Trend is positive. Credit is weak."
        : "Credit is positive. Trend is weak."
      : s.r.lights === 0
        ? "Neither signal passes."
        : "Trend and credit both pass.";
  const transition = !a
    ? ctx.checking && !f.held
      ? "Checking the close"
      : "Attention unavailable"
    : a.up_streak
      ? "Higher reading · " + a.up_streak + " of 2 closes"
      : a.dn_streak
        ? "Lower reading · " + a.dn_streak + " of 3 closes"
        : "Day " + a.days_in_state + " at this level";
  return (
    '<section class="ov-card ov-state" data-critical="' +
    f.critical +
    '">' +
    ovHead("state", "Market State", "<small>0% weight</small>") +
    ovInspect(
      "intelligence",
      "Review the market assessment",
      '<span class="ov-regime">' +
        esc(regime) +
        '</span><span class="ov-caption">' +
        esc(caption) +
        '</span><span class="ov-attention" data-tone="' +
        tone +
        '">' +
        ovIcon(f.critical ? "stop" : a?.level_id ? "alert" : "state", 18) +
        "<strong>" +
        esc(tier || "Attention") +
        '</strong><span class="ov-meter" aria-hidden="true">' +
        [0, 1, 2, 3]
          .map(
            (n) =>
              '<i class="' + (a && n <= a.level_id ? "lit" : "") + '"></i>',
          )
          .join("") +
        "</span><small>" +
        esc(transition) +
        "</small></span>" +
        (item?.attention_uncertain
          ? '<span class="ov-partial">' +
            ovIcon("alert", 14) +
            "Missing data may understate risk.</span>"
          : "") +
        (a && item.as_of_et !== s.day
          ? "<small>Attention as of " +
            esc(briefDate(item.as_of_et)) +
            "</small>"
          : ""),
      "ov-hit",
    ) +
    "</section>"
  );
}
function ovRiskRows(rows) {
  return rows
      .map((d) =>
        ovInspect(
          d.id,
          d.text,
          ovTone(
            d.change,
            d.tone,
            d.change === "New"
              ? "alert"
              : d.change === "Cleared"
                ? "check"
                : "next",
          ) +
            "<span>" +
            esc(d.text) +
            "</span>" +
            ovIcon("right"),
          "ov-risk",
        ),
      )
      .join("");
}
function ovChanges(f, plain) {
  const hint =
    f.note === "Since the previous close" && f.risks.length
      ? ""
      : '<div class="ov-since"><small>' + esc(f.note) + "</small></div>";
  return (
    '<section class="ov-card ov-developments">' +
    ovHead(
      "change",
      "Material Developments",
      hint ? "" : "<small>Since prior close</small>",
    ) +
    hint +
    (ovRiskRows(f.risks) ||
      '<p class="ov-calm">' +
        ovIcon(f.held ? "stop" : "clear") +
        (f.held
          ? "Waiting for reliable inputs."
          : f.a
            ? "No material change in the available readings."
            : "Market context unavailable.") +
        "</p>") +
    (f.more.length ? '<details class="ov-more"><summary>' + f.more.length +
      (f.more.length===1?' more development':' more developments') + (f.more.some(d=>d.tone==="danger")?' · includes unresolved stress':'')+
      ovIcon("down",14)+'</summary>'+ovRiskRows(f.more)+'</details>' : "") +
    "</section>"
  );
}
function ovThresholds(s, f, plain) {
  const { r, i } = s;
  const text = [
    s.shadow
      ? "Pass at 26 of 126 closes"
      : (r.trend ? "Weakens below" : "Recovers at") + " $" + i.sma.toFixed(2),
    r.credit
      ? plain
        ? "Weakens at zero or below"
        : "Fails at or below 0 bps"
      : plain
        ? "Recovers above zero"
        : "Passes above 0 bps",
  ];
  const numbers = [
    s.shadow
      ? Number.isInteger(i.epPassCount)
        ? i.epPassCount + " / 126"
        : displayGap(i.epPct, 2) + "%"
      : plain
        ? "$" + i.spy.toFixed(2)
        : displayGap(r.trend_diff, 2) + "%",
    plain
      ? displayGap(r.credit_spread, 2) + "%"
      : displayGap(r.credit_bps, 1) + " bps",
  ];
  return (
    '<section class="ov-card ov-thresholds">' +
    ovHead("threshold", "Decision Thresholds", "<small>50% each</small>") +
    f.domains
      .slice(0, 2)
      .map((d, j) => {
        const label = plain ? (j ? "Credit" : "Stocks") : d.title;
        const near = d.near;
        return ovInspect(
          d.id,
          "Inspect " + label,
          '<span class="ov-rule-name">' +
            ovIcon(f.held ? "stop" : d.risk ? "alert" : "check", 16) +
            esc(label) +
            "</span>" +
            "<strong>" +
            esc(f.held ? "Held" : numbers[j]) +
            "</strong><small>" +
            esc(f.held ? "Awaiting verification" : text[j]) +
            "</small>" +
            ovIcon("right"),
          "ov-rule " +
            (f.held ? "paused" : d.risk ? "weak" : "pass") +
            (near && !f.held ? " close-call" : ""),
        );
      })
      .join("") +
    "</section>"
  );
}
function ovDomain(d, f, plain, open) {
  const flagged = d.priority < 3;
  const status = d.notices.length
    ? "Limited data"
    : d.near && !f.held
      ? "Near threshold"
      : d.condition;
  const label = d.change === "Unavailable" ? "" : d.change;
  const links = d.targets
    .map((id) => {
      const el = $(id),
        name = ovNames[id][+plain];
      return !el || el.hidden || el.disabled
        ? ovInspect(id, name+" availability", esc(name)+" · unavailable"+ovIcon("info",14))
        : ovInspect(id, name, esc(name) + ovIcon("out", 14));
    })
    .join("");
  return (
    '<details class="ov-domain" data-tier="' +
    d.priority +
    '" data-key="' +
    d.id +
    '"' +
    (open ? " open" : "") +
    "><summary>" +
    ovIcon(d.icon, 18) +
    "<b>" +
    esc(d.title) +
    (d.readout && !plain ? '<span class="domain-number">'+esc(d.readout)+'</span>' : "")+
    "</b>" +
    ovTone(
      status,
      d.notices.length || (d.near && !f.held) ? "watch" : d.tone,
      d.notices.length
        ? "alert"
        : d.risk === null
          ? "info"
          : d.risk
            ? "alert"
            : d.core
              ? "check"
              : "clear",
    ) +
    '<span class="ov-flow">' +
    esc(label) +
    '</span><span class="ov-meaning">' +
    esc(d.meaning) +
    "</span>" +
    (d.conflict
      ? '<span class="ov-conflict">' +
        ovIcon("shift", 14) +
        "Disagreement</span>"
      : "") +
    ovIcon("down", 16) +
    '</summary><div class="ov-explain">' +
    (d.notices.length
      ? '<p class="ov-outage">' +
        ovIcon("info") +
        "Research only · " +
        esc(d.notices.join(" · ")) +
        "</p>"
      : "") +
    "<p><b>" +
    (d.core ? (plain ? "Primary signal" : "Primary input") : "Context only") +
    "</b> " +
    esc(d.link) +
    "</p><p><b>What would change it</b> " +
    esc(d.clears) +
    "</p>" +
    "<p><b>" +
    (plain ? "Shared information" : "Overlapping evidence") +
    "</b> " +
    esc(d.overlap) +
    " " +
    (plain
      ? "An independent link is unverified."
      : "Independent confirmation unverified.") +
    "</p>" +
    '<div class="ov-links">' +
    links +
    "</div></div></details>"
  );
}

function ovSet(node, html) {
  if (node._lastMarkup === html) return;
  const key = node.contains(document.activeElement)
    ? document.activeElement.closest("[data-key]")?.dataset.key
    : null;
  const action = node.contains(document.activeElement)
    ? document.activeElement.dataset.openReading
    : null;
  node.innerHTML = html;
  node._lastMarkup = html;
  const scope = (key && node.querySelector('[data-key="' + key + '"]')) || node;
  if (action)
    scope
      .querySelector('[data-open-reading="' + action + '"]')
      ?.focus({ preventScroll: true });
  else if (key) scope.querySelector("summary")?.focus({ preventScroll: true });
}
function showOverview(s, v, item, earlier, plain, ctx) {
  const root = $("levels");
  if (!root || !s?.r) return;
  const rows = signalRows(s,v,item,earlier,ctx);
  const f = ovFacts(s, v, item, earlier, plain, {...ctx,rows});
  lastBoard = {s,f,rows};
  root.hidden = false;
  const dateKey = s.id + "|" + plain;
  const same = root.dataset.closeKey === dateKey;
  root.dataset.closeKey = dateKey;
  root.dataset.attention = f.a?.level || "Unavailable";
  const links = [
    ["overview", "Overview"],
    ["domains", plain ? "Market details" : "Intelligence"],
    ["research", plain ? "Explore" : "Research"],
  ];
  ovSet(
    $("levelNav"),
    links
      .map(([hash, title]) => '<a href="#' + hash + '">' + title + "</a>")
      .join("") +
      (plain ? "" : '<button type="button" id="boardToggle" aria-controls="fullBoard" aria-expanded="false">Full Signal Board</button>') +
      '<span class="ov-nav-aside">' +
      (s.replay
        ? "Historical · " + esc(briefDate(s.day))
        : s.shadow
          ? "Comparison only"
          : plain
            ? "Month-end model"
            : "Executive overview") +
      "</span>",
  );
  const quality = f.held
    ? ovTone(
        "Governing data unavailable · New decisions suspended",
        "danger",
        "stop",
      )
    : f.provisional
      ? ovTone(
          ctx.feed === "warning"
            ? "Data check required · Provisional reading"
            : ctx.savedClose
              ? "Yahoo close saved · Tiingo matched Core · Full recheck incomplete"
            : ctx.feed === "single"
              ? "Single source · Provisional reading"
              : "Pending verification · Provisional reading",
          "info",
          "clock",
        )
      : "";
  paintBoard(boardOpen);
  const alert = $("overviewAlert");
  if (alert) {
    alert.hidden = !quality;
    ovSet(alert, quality);
    alert.dataset.priority = f.held ? "0" : "verification";
  }
  ovSet(
    $("overview"),
    ovPosition(s, f, plain, ctx) +
      ovState(s, f, item, plain, ctx) +
      ovChanges(f, plain) +
      ovThresholds(s, f, plain),
  );
  $("domainTitle").textContent = plain
    ? "Market details"
    : "Market Intelligence";
  $("domainWeight").textContent = plain
    ? "Background only · 0% weight"
    : "Two governing signals · All other readings 0%";
  const list = $("domainList");
  const opens = new Set(
    same
      ? Array.from(
          list.querySelectorAll("details[open]"),
          (el) => el.dataset.key,
        )
      : [],
  );
  const expanded = (d) => opens.has(d.id) ||
    (!same && f.critical && d.priority<=2 && d.risk===true);
  ovSet(
    list,
    f.domains.map((d) => ovDomain(d, f, plain, expanded(d))).join("") +
      '<details class="ov-method" data-key="method"><summary>' +
      ovIcon("info", 15) +
      (plain ? "How the signals are related" : "Evidence and overlap") +
      "</summary><p>" +
      (plain
        ? "These groups describe different parts of the market. Several use the same prices. When they move together, that may be one story seen more than once. Only the two primary tests set the model percentage."
        : "Economic differences do not establish independence. Overlapping readings describe a single theme. Low redundancy is unverified without tests across regimes, nonlinear relationships, shared inputs, stress periods and incremental out-of-sample value. No independent confirmation or incremental predictive status is assigned here.") +
      "</p></details>",
  );
  $("researchTitle").textContent = plain
    ? "Explore the readings"
    : "Quantitative Research";
  const paths = [];
  if (!s.replay)
    paths.push(["replayLink", plain ? "Past dates" : "Time Machine"]);
  if (!plain) paths.push(["intelEvidence", s.replay ? "Historical analogues" : "Analogues & forecast validation"]);
  if (s.replay && !plain) paths.push(["stressLink", "Stress Test"]);
  if (!plain && !s.replay)
    paths.push(["stressLink", "Stress Test"], ["auditFiles", "Audit & Files"]);
  if (!plain) paths.push(["macroMatrix","Decision Matrix"]);

  ovSet(
    $("researchLinks"),
    paths.map(([id, t]) => ovInspect(id, t, t + ovIcon("out", 14))).join("") +
      (plain ? "" : '<a href="#marketBackdrop">Market Backdrop</a><a href="#workbench">'+(s.replay?'Changes':'Workbench')+'</a><a href="#macroForecasts">Forecasters</a>')+
    '<a href="#overview">Back to overview</a>',
  );
}
function installOverview() {
  const root = document.getElementById("levels");
  if (!root) return;
  root.addEventListener("click", (e) => {
    if(e.target.closest("#boardToggle")){
      boardOpen=!boardOpen;
      try { localStorage.setItem(boardKey,boardOpen?"open":"closed"); } catch {}
      paintBoard(boardOpen);
      if(boardOpen) {
        $("fullBoard").focus({preventScroll:true});
        $("fullBoard").scrollIntoView({block:"start"});
      }
      return;
    }
    const btn = e.target.closest("button[data-open-reading]");
    if (!btn) return;
    const target = $(btn.dataset.openReading);
    if (!target || target.hidden || target.disabled || target.closest("[hidden]") ||
        (target.tagName==="BUTTON" && !target.onclick && target.id!=="hero" && !target.dataset.inspect)) {
      const domain = $("domainList").querySelector(
        '[data-key="' + btn.dataset.openReading + '"]',
      );
      if (domain && !domain.closest("[hidden]")) {
        domain.open = true;
        domain.querySelector("summary").focus();
      } else explainGap(btn.dataset.openReading);
      return;
    }
    if (target.id === "intelligence") {
      const evidence = target.querySelector("button");
      if (evidence) evidence.click();
      else {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
      }
    } else if(target.tagName==="A" || target.tagName==="BUTTON") target.click();
    else { target.tabIndex=-1;target.focus();target.scrollIntoView({block:"center"}); }
    const dialog = $("sheet");
    if (dialog?.open)
      dialog.addEventListener(
        "close",
        () => btn.isConnected && btn.focus({ preventScroll: true }),
        { once: true },
      );
  });
}
installOverview();
