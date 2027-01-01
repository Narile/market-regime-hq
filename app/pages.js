// The evidence pages behind New Home's Factors, built from hqParts.
// Presentation only. Readings, conditions and wording come from the same board,
// group and attention records as before. A page returns null when its record is
// missing, and the router then shows the native page with its own hold.
const evidencePages = (() => {
  const ui = hqParts;
  const own = {
    trend: ["Trend", "S&P 500 against its 200-session average"], credit: ["Credit", "High-yield against investment-grade bonds"],
    cycle: ["Election cycle", "Where this year falls in the four-year cycle"],
    physical: ["Physical inflation", "Gold over 126 sessions"], count: ["Trend", "Closes above the 200-session average"],
  };
  const series = {
    SPY: "S&P 500", HYG: "High-yield bonds", LQD: "Investment-grade bonds", IWM: "Small caps", XLI: "Industrials", XLU: "Utilities", GLD: "Gold", IEF: "7 to 10-year Treasuries",
    DBC: "Commodities", UUP: "Dollar", VIX: "Stock volatility", VIX3M: "3-month stock volatility", MOVE: "Bond volatility", "^TNX": "10-year yield", TNX: "10-year yield",
    DFII10: "10-year real yield", THREEFYTP10: "Term premium", "BTC-USD": "Bitcoin", T10Y3M: "10-year minus 3-month", "10Y": "10-year yield", "3M": "3-month yield",
  };
  const said = { Pass: "Passing", Fail: "Not passing", Pressure: "Under stress", Clear: "Clear", Missing: "No data" };
  const nameOf = (r) => own[r.key]?.[0] || homeView.factor(r.key)?.[1] || r.name;
  const shown = (r, n = r.current) => (n == null ? "No data" : ["trend", "credit"].includes(r.key) ? (n > 0 ? "+" : "") + boardValue(r, n) : homeView.reading(r, n));
  const toneOf = (r) => (r.current == null || (r.auth && lastBoard?.s.blocked) ? "watch" : r.auth ? (r.risk ? "bad" : "good") : r.risk ? "watch" : "");
  // A held close keeps its values but never a verdict.
  const held = () => !!lastBoard?.s.blocked;
  const verdict = (r) => (held() && r.auth ? "On hold" : said[r.condition] || r.condition);
  const title = (d) => (d.id === "hedge" ? "Diversifiers" : d.title);

  // Today's value, or the last completed close with its date.
  // Notes written for the record, in the words the page uses.
  const aside = (note) => note === "Feed adjustment review" ? "Sources differ" : note === "Dated observation" ? "For reference" : ui.words(note || "");
  const dated = (r) => (r.current == null ? homeView.last(r) : null);
  const best = (r) => (dated(r) ? shown(r, dated(r).n) : shown(r));
  const since = (r) => { const x = dated(r); return x?.displayOnly ? aside(x.note) : x ? ui.day(x.date) + (homeView.early(lastBoard.s) ? " close" : ", missing today") : ""; };

  // Factors keep their own sheet everywhere. The rest open their reading.
  const plainRow = (r) => (homeView.factor(r.key) ? homeView.factorRow(r) : ui.row({
    name: nameOf(r), value: best(r), basis: own[r.key]?.[1] || r.source, to: "signals/reading/" + r.key,
    note: dated(r) ? since(r) : r.auth ? verdict(r) : r.then == null ? "" : shown(r) === shown(r, r.then) ? "Unchanged" : "was " + shown(r, r.then), noteTone: r.auth ? toneOf(r) : "",
  }));
  const limitRow = (r) => ui.row({
    name: nameOf(r), value: best(r), basis: r.reference || "No limit", to: "signals/reading/" + r.key,
    note: dated(r) ? since(r) : r.current == null ? "No recent close" : (r.auth && held() ? "On hold" : r.flip ? "Reversed since the last close" : [said[r.condition], r.distance].filter(Boolean)[r.risk == null ? 1 : 0]) || "Observed only", noteTone: r.current == null ? "" : toneOf(r),
  });
  // A group whose inputs are not in yet is waiting, not broken.
  const waiting = (d, s) => !s.blocked && homeView.early(s) && !d.core && (d.condition === "Unavailable" || /Awaiting close/.test(d.condition));
  const stateOf = (d, s) => (d.core && s.blocked ? "On hold" : waiting(d, s) ? "After the close" : d.condition);

  // The comparison model stays selected until the reader returns. Say so.
  const lens = (s) => (s.shadow ? ui.tip("You’re looking at the Low-Turnover model.", "It is for comparison only and never sets the target.", "today", "Return to Month-End") : "") +
    (s.blocked ? ui.tip("New decisions are on hold.", (pendingPriceNote711(s) || "The latest close did not pass its price check.") + " These values are shown for reference.", "today", "See the hold") : "");

  const filters = {
    all: ["All", () => true], changed: ["Reversed", (r) => r.flip], risk: ["Under stress", (r) => r.risk], missing: ["No data", (r) => r.current == null && !homeView.last(r)],
  };
  function board({ s, f, rows }, key, filter) {
    const limits = key === "detail", group = f.domains.find((d) => d.id === filter), at = filters[filter] ? filter : "all";
    const path = (detail, pick) => "signals/board/" + (detail ? "detail" : "1") + (pick === "all" ? "" : "/" + pick);
    const test = group ? (r) => r.domain === group.id : filters[at][1], left = rows.filter(test);
    return ui.page({ view: "board", title: "All readings", intro: s.shadow ? "" : "Trend and credit set the target. Everything else is context." }, lens(s),
      ui.choices("Filter readings", Object.entries(filters).map(([id, [text, is]]) => [text + " " + rows.filter(is).length, path(limits, id), !group && id === at])),
      ui.choices("What to show", [["Latest and previous", path(false, group?.id || at), !limits], ["Limits", path(true, group?.id || at), limits]]),
      left.length ? ui.columns(f.domains.map((d) => {
        const set = left.filter((r) => r.domain === d.id);
        return set.length && ui.linked({ title: title(d), text: stateOf(d, s), to: "signals/group/" + d.id }, set.map(limits ? limitRow : plainRow));
      })) : ui.soft(at === "missing" ? "Every reading has a recent close." : "No readings match."),
      ui.more(ui.link("Threshold Radar", "signals/thresholds"), ui.link("Compare closes", "signals/compare"), ui.link("Shared inputs", "signals/domains")));
  }

  function group({ s, f, rows }, id) {
    const d = f.domains.find((d) => d.id === id);
    if (!d) return null;
    const stop = d.core && s.blocked, tone = stop ? "watch" : { good: "good", watch: d.core ? "bad" : "watch" }[d.tone];
    const late = id === "rates" && lastBoard.item?.macro?.tile10?.halted && rows.some((r) => r.key === "premium" && r.current == null);
    return ui.page({ view: "group", title: title(d) }, lens(s),
      waiting(d, s) ? ui.big({ value: "After the close", text: "Today’s check needs closing prices. The readings below are from the last completed close." }) :
      ui.big({ value: stop ? "On hold" : d.condition, tone, text: stop ? "" : ui.words([...new Set([d.meaning, d.link])].filter(Boolean).join(" ")) }),
      ui.soft(d.core ? "Half of " + (s.shadow ? "this" : "the") + " model’s target." : "No say in the target."),
      d.notices.length && !waiting(d, s) ? ui.tip("Some of this is incomplete.", d.notices.join(". ") + ".") : "",
      late ? ui.soft("Term premium is unavailable, so the real yield forecast is excluded. The readings below are observations only.") : "",
      id === "vol" ? decline(s, true) : "",
      ui.section("Readings", rows.filter((r) => r.domain === id).map(plainRow), dailyContext.tiles(s, id), sixRow(id, s)),
      ui.section("How to read it", ui.points([["Where the line is", ui.words(d.clears)], ["What it shares", ui.words(d.overlap)]].filter(([, v]) => v))),
      ui.more(ui.link("Shared inputs", "signals/domains/" + id), ui.link("All readings", "signals/board")));
  }

  function inputs({ s, f, rows }, id) {
    const uses = new Map();
    for (const r of rows) for (const x of r.sharedInputs || []) uses.set(x, [...(uses.get(x) || []), r]);
    const focus = f.domains.find((d) => d.id === id);
    const twice = [...uses].filter(([, use]) => use.length > 1 && (!focus || use.some((r) => r.domain === id))).sort((a, b) => b[1].length - a[1].length);
    return ui.page({ view: "inputs", title: focus ? "What " + title(focus).toLowerCase() + " shares" : "Shared inputs", intro: "Readings that use the same prices are not separate evidence. Count each source once." }, lens(s),
      ui.section("Used more than once", twice.length ? twice.map(([x, use]) => ui.fold({ key: x, name: series[x] || x, value: use.length + " readings", basis: x === series[x] ? "" : x },
        use.map((r) => ui.row({ name: nameOf(r), value: best(r), note: since(r), basis: title(f.domains.find((d) => d.id === r.domain)), to: "signals/reading/" + r.key }))))
        : ui.soft("No source here feeds a second reading.")),
      ui.section(focus ? "How it overlaps" : "How the groups overlap", ui.points((focus ? [focus] : f.domains).filter((d) => d.overlap).map((d) => [title(d), ui.words(d.overlap)]))),
      ui.more(!s.replay && !sim ? ui.link("Independence", "research/independence") : "", focus ? ui.link("All shared inputs", "signals/domains") : "", ui.link(focus ? title(focus) : "All readings", focus ? "signals/group/" + id : "signals/board")));
  }

  const levels = ["Routine", "Monitor", "Elevated", "Critical"];
  const risks = { A_trend_vol: ["Trend and volatility", ["trend", "vol"]], B_credit_breadth: ["Credit and breadth", ["credit", "breadth"]], C_rates_bondvol: ["Rates and bond volatility", ["rates"]], D_hedge_efficacy: ["Diversification", ["hedge"]] };
  function attention({ s, f, item }) {
    if (!validIntelligence(item)) return null;
    const a = item.attention, says = (k) => ui.words(item.seven_questions[k]);
    const missing = item.missing_inputs || [], late = item.stale_sources || [];
    const next = a.up_streak ? "One more higher close would raise it." : a.dn_streak ? (3 - a.dn_streak) + " more lower " + (a.dn_streak === 2 ? "close" : "closes") + " would ease it."
      : a.level_id ? "Three lower closes in a row would ease it." : "Two higher closes in a row would raise it.";
    return ui.page({ view: "attention", title: "Market attention" }, lens(s),
      ui.big({ value: a.level, tone: a.level_id > 1 ? "watch" : "", text: "Day " + a.days_in_state + " at this level. " + next }),
      '<ol class="hm-levels" aria-label="Attention scale">' + levels.map((x, i) => "<li" + (i === a.level_id ? ' aria-current="true"' : "") + (i <= a.level_id ? ' data-on="true"' : "") + ">" + x + "</li>").join("") + "</ol>",
      ui.soft("A reason to look closer. It has no say in the target."),
      item.evidence_status === "COMPLETE" ? "" : ui.tip("Some inputs are missing.", (item.attention_uncertain ? "The level could be too low. " : "") +
        [missing.length ? "No reading: " + missing.map(researchLabel).join(", ") : "", late.length ? "Too old to use: " + late.map((x) => researchLabel(x.id) + ", " + ui.day(x.as_of)).join("; ") : ""].filter(Boolean).join(". ") + "."),
      item.conflict_banner ? ui.tip("Two signals disagree.", "Few sectors are in an uptrend while the volatility curve is inverted.", "signals/group/breadth", "See breadth") : "",
      independenceView.glance(s),
      ui.section("What it says", ui.points([["Where we are", says("where")], ["What to watch", says("focus")]]),
        ui.fold({ key: "rest", name: "More about this level", value: " " }, ui.points([["What changed", says("changing")], ["Agreement", says("confirm_vs_contradict")], ["What would change it", says("strengthen_vs_invalidate")], ["What followed in the past", says("historical_next")], ["Easy to misread", says("misread_risk")]]))),
      ui.section("The four risk groups", Object.entries(risks).map(([k, [name, ids]]) => {
        const g = item.clusters[k];
        const checked = k !== "B_credit_breadth" || ["ok", "verified", "historical"].includes(g.iwm_status) ? "" : g.iwm_status === "divergent" ? "Small-company prices disagree" : "Small-company check unavailable";
        return ui.fold({ key: k, name, value: g.stressed === null ? "No data" : g.stressed ? "Stressed" : "Clear", tone: g.stressed === false ? "" : "watch", basis: checked },
          ui.list([...g.primary, ...(g.context_badge ? [g.context_badge] : []), ...g.nested].map(ui.words)),
          ui.more(ids.map((id) => ui.link(title(f.domains.find((d) => d.id === id)) + " readings", "signals/group/" + id))));
      }), ui.soft("The groups can share inputs, so their count is not a count of independent evidence.")),
      ui.main("History and method", { tool: "intelEvidence" }),
      ui.soft("From the Month-End model’s inputs at the " + ui.day(item.as_of_et) + " close. The scale itself is provisional research."));
  }

  const tests = (rows) => rows.filter((r) => ["trend", "credit"].includes(r.domain) && r.auth).map(plainRow);
  const by = (text) => text.replace(/^(Trend|Credit) /, "").replace(/^./, (c) => c.toUpperCase());
  // Where today's prices would leave the target. Null when they can't be used.
  function hold(b) {
    const t = b?.today, x = t?.crossing;
    if (!t || t.blocked || !Number.isFinite(x?.equity)) return "";
    return ui.section("If today’s readings hold", ui.facts([["Target after the next decision", t.projection], ["Trend today", by(t.trend), x.trend.pass ? "good" : "bad"], ["Credit today", by(t.credit), x.credit.pass ? "good" : "bad"]]));
  }
  function position({ s, rows, today: t }) {
    const x = t?.crossing;
    if (!t || t.blocked || !Number.isFinite(x?.equity)) return null;
    const cash = 100 - x.equity, words = (id) => $(id)?.textContent.trim();
    return ui.page({ view: "position", title: "Position record" },
      ui.big({ label: "Model equity target", value: x.equity + "%", text: cash ? cash + "% in T-bills." : "Fully invested." }),
      ui.columns(
        ui.section("The dates", ui.facts([
          ["Decided", t.decided], ["Next decision", ui.day(s.review, { weekday: "short", month: "short", day: "numeric", year: "numeric" })],
          ["Change pending", x.pending || t.pending], ...(words("nextWindow") ? [["Earliest trading window", words("nextWindow")]] : []), ["Kind of record", decisionEra(s.decided)]])),
        ui.section("If today’s readings hold", ui.facts([["Target after the next decision", t.projection], ["Trend today", by(t.trend), x.trend.pass ? "good" : "bad"], ["Credit today", by(t.credit), x.credit.pass ? "good" : "bad"]]),
          ui.link("See the two tests", "signals"))),
      ui.soft("This is the model’s target. It does not confirm what a portfolio holds or any trade."));
  }

  function comparison({ s, rows }) {
    if (!s.shadow || s.blocked || !Number.isFinite(s.share)) return null;
    const main = bundle?.allocations?.base_me?.activeEquityPct;
    return ui.page({ view: "comparison", title: "Low-Turnover model", intro: "A slower version of the same idea that trades less. For comparison only." },
      ui.big({ label: "Its equity target", value: s.share + "%", text: Number.isFinite(main) ? (main === s.share ? "The same as the Month-End model, which sets the target." : "The Month-End model, which sets the target, holds " + main + "%.") : "" }),
      ui.columns(ui.section("Its two tests", tests(rows)),
        ui.section("Its dates", ui.facts([["Decided", ui.day(s.decided, { month: "short", day: "numeric", year: "numeric" })], ["Next decision", ui.day(s.review, { month: "short", day: "numeric", year: "numeric" })],
          ...(Number.isFinite(s.projection) ? [["If its tests hold", s.projection + "% equity"]] : [])]))),
      ui.more(ui.link("Compare model evidence", "signals"), ui.link("Return to Month-End", "today")));
  }
  // The top of the record behind one reading.
  function reading(r) {
    const seen = (iso) => ui.day(iso, { month: "short", day: "numeric", year: "numeric" });
    const at = Number.isFinite(Date.parse(r.availableAt)) ? new Date(r.availableAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "Time not recorded";
    const old = dated(r);
    // Without a reading for this session, say what is known and stop there.
    if (r.current == null) return '<div class="hm-sheet">' + ui.big({ label: old ? ui.day(old.date) + " close" : "", value: old ? boardValue(r, old.n) : "No data",
      text: homeView.early(lastBoard.s) ? "Today’s reading comes after the close." : old ? "Today’s reading is missing." : ui.words(r.reason || "") }) +
      ui.facts([...(r.reference ? [["Limit", r.reference]] : []), ["Source", r.source + ", " + r.period], ["Say in the target", r.authority ? r.authority + "%" : "None"]]) + "</div>";
    return '<div class="hm-sheet">' + ui.big({ label: ui.day(lastBoard.s.day) + (homeView.early(lastBoard.s) ? " so far" : " close"), value: boardValue(r, r.current), tone: toneOf(r) }) + ui.facts([
      ...(r.then == null ? [] : [["Previous close", boardValue(r, r.then) + (r.key === "btc" ? ", " + seen(r.previousDate) + " UTC" : "")], ["Change", boardValue(r, r.delta, true)]]), ...(r.reference ? [["Limit", r.reference]] : []),
      ...(r.reason || !r.condition ? [] : [["Status", verdict(r)], ["Since the last close", r.change === "Persistent" ? "Same status" : r.change]]),
      ["Source", r.source + ", " + r.period], ["Record", r.state], ["Observed", r.observationDate ? seen(r.observationDate) + (r.key === "btc" ? " UTC" : "") : "Not recorded"],
      ...(r.key === "btc" ? [["Stock session", seen(r.sourceSession)]] : []), ...(at === "Time not recorded" ? [] : [["Available", at]]), ["Say in the target", r.authority ? r.authority + "%" : "None"]]) + "</div>";
  }
  // The decline watch. Its states, 21-session life and pulse belong to
  // thresholdRadar. Only the words and the card are New Home's.
  function decline(s, full = false) {
    const w = thresholdRadar.state(s), lock = w.lock, bps = lock?.curve_bps;
    const none = "It has no say in the target.";
    if (w.state === "HIDDEN") return w.incomplete ? ui.tip("Stocks fell 10% from their high.", "The comparison with sectors and yields was incomplete, so there is no further reading. " + none) : "";
    if (w.state === "TRIGGERED") {
      const d = lock.prior_dispersion;
      const gap = Math.abs(bps) < 0.5 ? "level with" : Math.abs(bps).toFixed(0) + " bps below";
      return ui.tip("Stocks fell 10% from their high, with both warning signs present.", "It happened on " + ui.day(lock.asOf) + ". Sectors were moving far apart, and the 10-year yield averaged " + gap + " the Fed funds rate. " + none, full ? "" : "signals/group/vol", "See the evidence", w.state) +
        (full ? ui.facts([["High before the decline", ui.day(lock.anchorDay, { month: "short", day: "numeric", year: "numeric" })], ["Sector dispersion, " + ui.day(d.day), (100 * d.disp21).toFixed(2) + "%"], ["Counts as high above", (100 * d.disp_p90).toFixed(2) + "%"],
          ["10-year yield minus Fed funds", ui.number(bps) + " bps"], ["Averaged over", lock.curve_dates.length + " sessions to " + ui.day(lock.curve_as_of)], ["Watch ends in", w.remaining + (w.remaining === 1 ? " session" : " sessions")]]) : "");
    }
    const sign = (v) => (v == null ? "no data" : v ? "present" : "not present");
    return ui.tip("Stocks are close to a 10% drop from their high.", w.gap.toFixed(2) + " points to go. Sectors far apart: " + sign(w.high) + ". 10-year yield at or below Fed funds: " + sign(w.flat) + ". " + none, full ? "" : "signals/thresholds", "See the radar", w.state);
  }

  // Threshold Radar. Distances and states come from thresholdRadar's rows.
  const lines = {
    trend: ["Trend", "Half the target"], credit: ["Credit", "Half the target"], flat: ["Credit if prices hold flat", "Projection to month-end"], count: ["Low-Turnover trend", "Comparison only"],
    joint: ["Stock and bond volatility", "Percentiles of VIX, then MOVE"], dispersion: ["Sector dispersion", "Percentile of the past year"], tightening: ["Real yield tightening", "Real yields, then expected inflation"],
    TOTCI: ["Business loan growth", "Points below its 1-year peak"], DRTSCILM: ["Banks tightening loans", "Net share of banks"], privateMoney: ["Corporate equity liabilities", "Annual growth"], decline: ["Drop from the high", "S&P 500"],
  };
  const lineName = (z) => (lines[z.key] || homeView.factor(z.key)?.slice(1) || own[z.key] || [z.title, ""]);
  // A projection from an earlier close is described, never passed or failed.
  const past = (z) => !!z.stamp && (z.core || z.flat);
  const lineTone = (z) => (!z.m || past(z) ? "" : z.core || z.flat || z.comparison ? (z.status === "Fail" ? "bad" : "good") : z.attention != null ? ["","near","watch"][z.attention] : z.m.score >= 1 ? "watch" : z.m.score >= 0.8 ? "near" : "");
  const emptyGauge = z => z.unavailable || (z.equityOnly ? z.status : z.status === "Stale — Halted" ? z.status : "No data");
  // Preserve the earlier projection's relation to zero without restoring a live gauge.
  const priorNote = z => (z.release && aside(z.release)) || (!z.flat ? "Earlier close" :
    (z.historical.n < 0 ? "Below its line" : z.historical.n > 0 ? "Above its line" : "At its line") + " · Earlier close");
  const lineState = (z) => (z.historical ? priorNote(z) : !z.m ? emptyGauge(z) : past(z) ? (z.status === "Fail" ? "Below its line" : "Above its line") : { Fail: "Not passing", Pass: "Passing", Beyond: "Past the line", "At line": "At the line", Near: "Near the line", Calm: "Clear" }[z.status] || z.status);
  const plainOf = (n) => ui.words(String(+n.toFixed(1)));
  const lineValue = (z) => (z.equityOnly || z.historical ? ui.words(z.output).replace(/^([−\d.]+) \/ (\d+)$/, "$1 of $2") : !z.m ? emptyGauge(z) : z.key === "joint" ? z.values.map(plainOf).join(" and ") : z.key === "tightening" ? z.values.map(plainOf).join(" and ") + " bps"
    : ui.words(z.output).replace(/ \/ (\d+)$/, " of $1"));
  // Use the watchlist's units and precision for the same dated observation.
  // The sheet retains the full threshold precision and distance.
  const gaugeValue = (z) => z.historical && !z.historical.parts && z.reading && homeView.factor(z.key) ? shown(z.reading,z.historical.n) : z.m && z.stamp && z.reading && homeView.factor(z.key) && z.values.length === 1
    ? shown(z.reading, z.values[0]) : lineValue(z);
  const gauge = (z) => ui.gauge({ key: z.key, omitTrack: !z.m, name: lineName(z)[0], value: gaugeValue(z), basis: lineName(z)[1] + (z.stamp && (z.m || z.historical || z.equityOnly) ? ", " + ui.words(z.stamp.replace(/^As of /, "")).replace(" ", "\u00a0") + (z.key === "btc" ? " UTC bar" : "") : ""), note: z.release ? aside(z.release) : z.historical ? priorNote(z) : z.m ? (z.provisional && z.core ? "Provisional · " : "") + lineState(z) : z.equityOnly ? z.status : "", tone: lineTone(z), at: z.m?.score, other: z.m?.tick });
  const near = (a, b) => (a.m?.distance ?? 2) - (b.m?.distance ?? 2) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const sections = ["", "Volatility", "Breadth", "Rates", "Inflation", "Liquidity", "Diversifiers", "Slow economy", "Decline watch"];
  // Presentation only. Related readings compete for one preview slot. The full
  // board keeps every gauge. These groups make no claim of independence.
  // Generated from the same allow-list as the worker. The build checks the standalone adapter too.
  const previewFamily = {"volatilityCurve":"implied","percentile":"realized","rv":"realized","equityVol":"implied","joint":"implied","dispersion":"sectorFunds","sectors":"sectorFunds","small":"small","cyclicals":"cyclicals","bondVol":"implied","yieldRange":"yieldRange","slope":"slope","real":"realYield","premium":"premium","tightening":"realYield","physical":"gold","commodities":"commodities","btc":"btc","dollar":"dollar","gold":"gold","spy_ief":"hedges","spy_gld":"hedges","ief_gld":"hedges","weak":"hedges","TOTCI":"lending","DRTSCILM":"lending"};
  function previewGauges(context) {
    const picked = [], seen = new Set();
    for (const z of context.filter((x) => x.m && !x.historical && !x.rare && Number.isFinite(x.m.distance) && x.m.distance >= 0 && (x.route ? x.route.eligibleForCompactPreview : Object.hasOwn(previewFamily,x.key))).sort(near)) {
      const family = z.route?.displayFamily ?? previewFamily[z.key];
      if (seen.has(family)) continue;
      seen.add(family);
      picked.push(z);
      if (picked.length === 3) break;
    }
    return picked;
  }
  function radar(rows, preview, closest, b) {
    const core = rows.filter((z) => z.core), context = rows.filter((z) => z.group > 0);
    const outlook = rows.filter((z) => z.flat || z.comparison);
    const box = (html) => '<section data-radar="' + (preview ? "preview" : "full") + '" aria-label="Threshold Radar">' + html + "</section>";
    // Nothing to rank. Leave the space to the rest of Home.
    const nearest = preview ? previewGauges(context) : [];
    if (preview && !nearest.length) return "";
    if (preview) return box("<h3>Closest to their lines</h3>" + ui.soft("Context only. Related readings share one spot. The marker is the line.") +
      nearest.map(gauge).join("") + ui.link("See all thresholds", "signals/thresholds"));
    return box('<div class="hm-sets" role="group" aria-label="Order">' + [["group", "By group", !closest], ["near", "Closest first", closest]].map(([key, text, on]) =>
      '<button type="button" data-sort82="' + key + '" aria-pressed="' + on + '">' + text + "</button>").join("") + "</div>" +
      (closest ? ui.section("Closest first", rows.some(z=>z.m)?rows.filter(z=>z.m).sort(near).map(gauge):ui.soft("No current distances to rank."))+ui.section("Unranked",rows.filter(z=>!z.m).map(gauge)) : ui.columns(ui.section("Sets the target", core.map(gauge)), ...sections.slice(1).map((name, i) => {
        const set = context.filter((z) => z.group === i + 1);
        return set.length && ui.section(name, set.map(gauge));
      }), ui.section(outlook.some((z) => z.flat) ? "Projection and comparison" : "Comparison", outlook.map(gauge)))) +
      ui.soft("Each bar is scaled to its own line. Length does not measure probability. Related readings can reflect the same risk."));
  }
  function thresholds(b) {
    const e = b.s.replay ? null : dailyContext.read(b.s)?.escalation;
    const checked = e?.crossing && ["skipped_20", "not_flagged"].includes(e.result) ? ui.soft("The 10% drop check on " + ui.day(e.asOf) + (e.skipped || e.result === "skipped_20" ? " was skipped, because the first drop was already 20%." : " found no warning.")) : "";
    return ui.page({ view: "thresholds", title: "Threshold Radar", intro: "How close each reading is to its line. Trend and credit set the target. Everything else is context." }, lens(b.s), decline(b.s), checked, b.s.replay || b.s.shadow ? "" : attentionFeed.pill(attentionFeed.inspect(b)), thresholdRadar.board(b), separateReadings(b.s));
  }
  function radarRow(z, day) {
    const [name, basis] = lineName(z);
    dialog(name, '<div class="hm-sheet">' + ui.big({ value: lineValue(z), tone: lineTone(z) === "near" ? "" : lineTone(z), text: basis }) +
      ui.facts([["Status", lineState(z)], [z.stamp ? "As of" : "Close", ui.words(z.stamp ? z.stamp.replace(/^As of /, "") : day)], ["Say in the target", z.core ? "Half" : "None"]]) +
      ui.list(z.description.split(" · Line ").join(". The line is ").split(" · ").map((x) => ui.words(x).replace(/\d+\.\d{3,}/g, (n) => (+n < 0.01 ? n : (+n).toFixed(2))))) + lineage7.sheet(z.key) + (z.reading && z.key !== "count" ? '<a class="hm-main" data-hm="evidence" href="#signals/reading/' + z.key + '">Source and evidence</a>' : "") + "</div>");
  }
  const radarSheet = (rows) => '<div class="hm-sheet">' + ui.section("Real yields and the slow economy", rows.map(gauge)) + "</div>";
  // Two closes side by side. The router reads both columns from the dated records.
  function separateReadings(s) {
    const m=!s.replay&&!sim&&bundle?.vintage?.continuity;
    if(!m||!m.fields||m.allocation_authority_pct!==0||!indexByDay.has(m.session)||m.session<=m.verified_through)return "";
    const labels={slope:["Yield spread"," bps"],volatilityCurve:["Volatility curve","×"],cyclicals:["Cyclicals","%"],dollar:["Dollar","%"],
      spy_gld:["Stocks and gold",""],spy_ief:["Stocks and bonds",""],ief_gld:["Bonds and gold",""],
      gold:["Gold","%"],small:["Small caps","%"],sectors:["Sectors"," of 9"],premium:["Term premium"," bps"],
      percentile:["Realized volatility"," / 100"],dispersion:["Sector dispersion"," / 100"],weak:["Weak days","%"],
      privateMoney:["Corporate equity liabilities","%"],DRTSCILM:["Banks tightening loans","%"],TOTCI:["Loan growth"," points below peak"]};
    const separate=Object.entries(labels).flatMap(([key,[name,unit]])=>{
      const r=m.fields[key];
      if(!r||r.eligibility?.decision!==false||r.eligibility?.scoring!==false)return [];
      const ok=r.eligibility.display===true&&Number.isFinite(r.value)&&r.period<=m.session;
      return [ui.row({name,value:ok?ui.number(r.value).replace("+","")+unit:"No data",basis:ok?ui.day(r.period)+(r.available_at?", released "+ui.day(r.available_at.slice(0,10)):""):aside(r.reason||"No validated observation"),
        note:!ok?"":r.adjustment_review?"Sources differ":r.quality==="expired"?"Outside its release schedule":""})];
    });
    return separate.length?ui.section("For reference",ui.fold({key:"reference",name:"Readings held out of the "+ui.day(m.session)+" check",value:String(separate.length),basis:"Shown with their own dates. Not used in any decision, distance or study."},separate)):"";
  }
  function compare({ s, f }, { left, right, preview, intraday, rows }) {
    const end = (d, live) => ui.day(d) + (live ? " so far" : "");
    const cell = (x, r) => (x.n == null ? { "": "No data", Missing: "No data", Withheld: "On hold", "Awaiting close": "After the close", Late: "Too old", Conflict: "In dispute" }[x.state] ?? x.state : shown(r, x.n));
    const earlier = (was, now) => !preview && was.n != null && now.n == null && now.state === "Missing";
    const line = ({ r, was, now }) => ui.fold({ key: r.key, name: nameOf(r), value: cell(earlier(was, now) ? was : now, r), basis: own[r.key]?.[1] || homeView.factor(r.key)?.[2] || r.source,
      note: earlier(was, now) ? end(left) + " close only" : was.n == null ? "" : cell(now, r) === cell(was, r) ? "Unchanged" : "was " + cell(was, r) },
      ui.facts([[end(left), was.n == null ? "No data" : boardValue(r, was.n)], [end(right, preview), now.n == null ? cell(now, r) : boardValue(r, now.n)],
        ...(was.n == null || now.n == null ? [] : [["Change", boardValue(r, now.n - was.n, true)]]), ["Source", r.source + ", " + r.period],
        ...(now.n != null && now.state === "Late" ? [["Age", "Over two minutes old"]] : []), ...(now.n != null && /^\d{4}-\d\d-\d\d$/.test(now.date || "") && now.date !== right ? [["Released with data for", ui.day(now.date)]] : [])]), ui.more(ui.link("Open reading", "signals/reading/" + r.key)));
    return ui.page({ view: "compare", title: "Compare closes", intro: end(left) + " against " + end(right, preview) + "." }, lens(s),
      intraday ? ui.choices("Comparison period", [["Last two closes", "signals/compare", !preview], ["Today so far", "signals/compare/preview", preview]]) : "",
      preview ? ui.soft("Today’s prices can still change. Most context readings arrive after the close.") : "",
      ui.columns(f.domains.map((d) => { const set = rows.filter(({ r }) => r.domain === d.id); return set.length && ui.section(title(d), set.map(line)); })), preview ? "" : separateReadings(s));
  }
  // No usable snapshot. Say so once, say what is safe, and offer a retry.
  function unavailable() {
    if (clientView()) return ui.page({ view: "unavailable", title: "Prices are still being checked", intro: "Make no changes yet. Your answer returns when the check passes." }, ui.main("Check again", { tool: "sync" }));
    const why = quarantineReason ? readerText(quarantineReason) : "", at = lastMatch ? eastern(lastMatch) : "";
    return ui.page({ view: "unavailable", title: "The numbers aren’t confirmed right now", intro: "New decisions are on hold until the prices pass their checks. Nothing here changes your records." },
      ui.facts([["Model target", "Not confirmed"], ...(at ? [["Last price check that passed", at]] : [])]),
      why?ui.soft("What failed · "+why):"",
      ui.main("Check again", { tool: "sync" }), ui.more('<a class="hm-link" href="/history?mode=quant&today=home">Past closes</a>'));
  }
  // Nine macro readings, one row each. The state machines, records and evidence
  // stay in their own panels. A row opens the same evidence they always did.
  function macro(b) {
    const m=b.item?.macro, up=(n,d=2)=>ui.number(n,d)+"%";
    const tidy=(x)=>ui.words(x).toLowerCase().replace(/^./,(c)=>c.toUpperCase());
    const row=(open,name,g,value,basis,tone)=>'<button type="button" class="hm-row" data-open="'+open+'"'+($(open)?"":" disabled")+">"+
      '<b>'+esc(name)+'</b><span'+(g&&tone?' data-tone="'+tone+'"':"")+">"+esc(g?tidy(value):(b.s.blocked?"On hold":"No data"))+"</span><small>"+esc(g?basis:b.s.blocked?"":"No recent close")+"</small><small>"+esc(!g?.date?"":g.differ?"Sources differ":(g.stale||g.halted||g.eligible===false?"Last reading ":"")+ui.day(g.date))+"</small></button>";
    const flag=(c)=>({red:"watch",amber:"watch",purple:"watch"}[c]||"");
    const growth=shownGrowth(),tri=shownTriangle(),curve=shownCurve(),slope=shownSlope(),{small,metal,coin}=contextReadings;
    const differ=(v)=>v?.uup_divergence_warning===true;
    const dated=(g,day,v)=>g&&{...g,date:day,differ:differ(v)};
    const card=(key,open,name,day,basis)=>{const g=contextReadings[key];return row(open,name,dated(g,day,g?.verification),g?phase67(g.live_quad??g.live_state,true):"",g?basis(g.metrics):"");};
    const tile=(i,name)=>{const t=i?m?.tile11:m?.tile10,s=m?.sources;
      return row("macro"+(10+i),name,m?.matrix&&t?{date:i?s?.GLD?.date:s?.DFII10?.date}:null,t?.halted?"Not enough data":t?.state,
        i?"Gold "+up(100*t?.gld_126,1)+", commodities "+up(100*t?.dbc_126,1):"Real yields "+macroBps(t?.d_dfii126).replace(/(\.\d+)? bps/," bps")+" in 126 sessions",t?.state==="Calm"?"":"watch");};
    return ui.page({view:"macro",title:"Macro forecasts",intro:"What growth, rates and money are doing. None of it changes the target."},decline(b.s),b.s.blocked?ui.soft("These return when the price check passes."):"",ui.columns(
      ui.section("Growth and markets",
        row("growth","Growth and the dollar",dated(growth,growth?.as_of_live,growthData?.verification),growth?growthNames[growth.live_quad][1].split(" · ")[0]:"",growth?"Cyclicals "+up(growth.metrics.xli_xlu_63d_pct,1)+", dollar "+up(growth.metrics.uup_dist_ma126_pct,1):"",flag(growthNames[growth?.live_quad]?.[2])),
        row("triangle","Stocks, bonds and gold",dated(tri,tri?.as_of_live),tri?triangleNames[tri.live_state]:"",tri?"Stocks and bonds "+ui.number(tri.metrics.corr_spy_ief_63d):""),
        card("small","smallcap","Small companies",small?.as_of_live,(x)=>up(x.iwm_spy_63d_pct,1)+" against the S&P 500")),
      ui.section("Rates",
        row("slope","Yield curve",dated(slope,slope?.as_of),slope?slopeLabels[slope.quadrant][1].split(" · ")[0]:"",slope?"10-year minus 3-month "+up(slope.T10Y3M?.value):"",flag(slopeLabels[slope?.quadrant]?.[2])),
        tile(0,"Real yield pressure")),
      ui.section("Inflation and money",
        tile(1,"Physical inflation"),
        card("metal","macro12","Dollar and gold",metal?.as_of_live,(x)=>"Dollar "+up(x.uup_dist_ma126_pct,1)+", gold "+up(x.gld_dist_ma126_pct,1)),
        card("coin","macro13","Bitcoin",coin?.as_of_live,(x)=>up(x.btc_dist_ma200_pct,1)+" against its 200-session average")),
      ui.section("Fast shocks",
        row("curve","Volatility curve",dated(curve,curve?.as_of_live),curve?curveLabel(curve,true):"",curve?"VIX is "+curve.metrics.vix_ratio.toFixed(2)+" of 3-month VIX":"",flag(curveNames[curve?.live_state]?.[2])))),
      ui.soft("Research preview through 2027."),
      ui.more($("macroMatrix")?'<button type="button" class="hm-link" data-open="macroMatrix">Where the forecasts agree</button>':"",ui.link("Capital cycle","signals/capital"),ui.link("Threshold Radar","signals/thresholds")));
  }
  document.addEventListener("click",(e)=>{const at=e.target.closest?.('.hm [data-open]');if(at)$(at.dataset.open)?.click();});
  function capital(b) {
    const rows=thresholdRadar.snapshot(b).filter(z=>z.group===7);
    return ui.page({view:"capital", title:"Capital cycle",intro:"Business lending, credit standards and corporate equity liabilities."},
      b.s.replay || b.s.shadow ? "" : attentionFeed.cycle(attentionFeed.inspect(b,rows)),ui.section("Latest releases",rows.map(gauge)),ui.soft("Corporate equity liabilities measure equity financing. They carry no private credit signal. All three readings are context only."),
      ui.more(ui.link("See all thresholds","signals/thresholds")));
  }
  function overview710(b) {
    const rows=thresholdRadar.snapshot(b),core=rows.filter(z=>z.core),nearby=previewGauges(rows.filter(z=>z.group>0))[0];
    const date=ui.day(b.s.day), latest=rows.filter(z=>z.group===7).flatMap(z=>String(z.stamp+" "+(z.release||"")).match(/\d{4}-\d\d-\d\d/g)||[]).filter(d=>d<=b.s.day).sort().pop();
    const target=ui.section("The two tests",core.map(gauge));
    // Open inside the app, so the back link returns here without a reload.
    // Only the Time Machine is a separate document.
    const link=(to,name,basis)=>ui.row({name,basis,to});
    const past='<a class="hm-row" href="'+esc("/history?"+keepTodayView(new URLSearchParams({mode:"quant",theme:document.documentElement.dataset.theme||"original"})))+'"><b>Time Machine</b><span>'+ovIcon("right",18)+'</span><small>Any close through '+esc(date)+'</small><small></small></a>';
    const macro=b.item?.as_of_et===b.s.day&&!b.s.blocked?b.item?.macro?.tile10:null;
    const value=macro?.halted===false&&Number.isFinite(macro.d_tp126)?"Term premium "+ui.number(macro.d_tp126*100,0)+" bps in 126 sessions":"Growth, rates and money";
    const links=ui.section("Explore",
      !sim&&!b.s.replay&&!b.s.shadow?link("signals/regime","Market stress radar","Short-term shocks, washouts and Treasury risk"):"",
      link("signals/thresholds","Threshold Radar",nearby?lineName(nearby)[0]+" is nearest its line":rows.length+" readings"),
      !sim&&!clientView()?link("research/early-warning","Early warning","When a small drop becomes a big one"):"",
      link("research/independence","Independence",independenceView.summary(b.s)),
      link("signals/capital","Capital cycle",latest?"Updated "+ui.day(latest):"Quarterly releases"),
      link("signals/macro","Macro forecasts",value),
      link("research/sandbox","Scenario Sandbox",$("caseTab")?.disabled?"Locked until the close is verified":"Test a change against the close"),past,typeof ownerTape==="undefined"?"":ownerTape.entry());
    return {target,links};
  }
  return {macro,capital,overview710,previewGauges, compare, hold, nameOf, unavailable, decline, radar, radarRow, radarSheet, thresholds, reading, board, group, inputs, attention, position, comparison };
})();
