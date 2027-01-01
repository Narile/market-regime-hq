// Home. Presentation only.
//
// Every verdict, date and hold comes from todayFacts. The forward path and the
// practice tool call forwardRows, the same function as the Scenario Sandbox.
// Nothing here can write to the ledger, a policy, an alert or a schedule. Two
// conveniences stay in this browser: factor sets and the if-then plan.
const homeChosen = () =>
  !clientView() &&
  document.documentElement.dataset.layout === "home";

const homeView = (() => {
  const SERIES = 252,
    NEAR = 15, // creditReview uses the same band
    spans = { "1W": 5, "1M": 21, "3M": 63, "1Y": 251 };
  const names = { c: "Credit", t: "Trend" };
  const keys = { sets: "hq_home_sets", plan: "hq_home_plan", seen: "hq_home_seen" };
  const outcomes = [
    ["none", "Neither test passes", "The model holds 0% equity"],
    ["one", "One passes clearly", "The model holds 50%"],
    ["near", "Credit passes by 15 bps or less", "The model holds 50%, on a near tie"],
    ["both", "Both pass", "The model holds 100%"],
  ];
  const actions = ["Follow the model", "Go partway", "Wait"];
  // key: [group, name, basis, meaning]. Meanings are fixed definitions. They
  // never interpret a direction or suggest a trade.
  const factors = {
    small: ["Stocks", "Small caps", "Against the S&P 500, 63 sessions", "The 63-session return of small companies minus the S&P 500. Below zero means small companies trail."],
    cyclicals: ["Stocks", "Cyclicals", "Industrials against utilities, 63 sessions", "Industrials minus utilities over 63 sessions. Below zero means defensive stocks lead."],
    sectors: ["Stocks", "Sectors in an uptrend", "Above their 50-session average", "How many of nine sector funds closed above their own 50-session average."],
    yieldRange: ["Bonds", "10-year yield", "Place in its 63-session range", "Where the 10-year yield sits between its recent low, 0%, and its recent high, 100%."],
    slope: ["Bonds", "Yield curve", "10-year minus 3-month", "Above zero means long yields exceed short yields, so the curve is not inverted."],
    real: ["Bonds", "Real yields", "Change over 126 sessions", "The change in the 10-year inflation-adjusted yield over about six months."],
    premium: ["Bonds", "Term premium", "Change over 126 sessions", "The change in the extra yield investors ask for holding long bonds."],
    bondVol: ["Bonds", "Bond volatility", "MOVE against its long average", "The MOVE index minus its 756-session average. Below zero means calmer than usual."],
    volatilityCurve: ["Volatility", "Volatility curve", "VIX against 3-month VIX", "Below 1.00 is the usual state. Above 1.00 means near-term fear exceeds longer-term fear."],
    equityVol: ["Volatility", "Stock volatility", "VIX against its long average", "The VIX minus its 756-session average. Below zero means calmer than usual."],
    rv: ["Volatility", "Realized volatility", "S&P 500, 20 sessions", "How much the S&P 500 has actually moved, stated as an annual rate."],
    percentile: ["Volatility", "Volatility percentile", "Against history since 2007", "Realized volatility ranked against its own history. 100 is the most volatile."],
    // Dated studies. Name, basis and meaning come from dailyContext.
    joint: ["Volatility", "Stock and bond volatility"],
    dispersion: ["Volatility", "Sector dispersion"],
    tightening: ["Bonds", "Real yield tightening"],
    spy_ief: ["Diversifiers", "Stocks and bonds", "Correlation", "Below zero means bonds have tended to rise when stocks fall."],
    spy_gld: ["Diversifiers", "Stocks and gold", "Correlation", "Above zero means gold has tended to move with stocks."],
    ief_gld: ["Diversifiers", "Bonds and gold", "Correlation", "Near zero means the two have moved independently."],
    weak: ["Diversifiers", "Bonds on weak stock days", "Average return", "How bonds have done on the days when stocks were weak."],
    commodities: ["Inflation and dollar", "Commodities", "126-session trend", "The broad commodity trend used in the inflation study."],
    gold: ["Inflation and dollar", "Gold", "Against its 126-session average", "How far gold sits above or below its 126-session average."],
    dollar: ["Inflation and dollar", "Dollar", "Against its 126-session average", "How far the dollar fund sits above or below its 126-session average."],
    btc: ["Inflation and dollar", "Bitcoin", "Against its 200-session average", "The input behind the Global liquidity reading. It is a Bitcoin trend and not a direct measure of liquidity."],
  };
  // Favorites comes first and always exists. The rest are ordinary sets that
  // can be renamed, edited or deleted.
  const starter = [
    ["favorites", "Favorites", ["small", "yieldRange", "spy_ief", "gold"]],
    ["risk", "Risk appetite", ["small", "cyclicals", "sectors", "volatilityCurve", "btc"]],
    ["rates", "Rates", ["yieldRange", "slope", "real", "premium", "bondVol", "tightening"]],
    ["hedges", "Hedges", ["spy_ief", "spy_gld", "ief_gld", "weak"]],
    ["inflation", "Inflation", ["commodities", "gold", "dollar", "real"]],
    ["volatility", "Volatility", ["volatilityCurve", "equityVol", "bondVol", "rv", "joint", "dispersion"]],
  ];
  // Rank correlation of month-end readings, July 2007 to December 2026. Pairs at
  // 0.55 or more either way. tests/home-overlap.test.mjs recomputes this table.
  const overlap = [
    ["rv", "percentile", 0.88], ["spy_ief", "weak", -0.84], ["real", "premium", 0.66], ["equityVol", "percentile", 0.6],
    ["equityVol", "rv", 0.59], ["volatilityCurve", "rv", 0.57], ["volatilityCurve", "equityVol", 0.57],
  ];
  const state = { test: "c", span: "1M", at: null, spy: 0, credit: 0, month: null, day: null };
  let store = null, series = null, job = null, now = null, shell = null, geometry = null, hold = false, frame = null, drawn = null, gliding = null;

  const remember = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  };
  const recall = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  };
  // Saved values can be old, edited by hand or from another version.
  function sets() {
    const saved = recall(keys.sets, null), seen = new Set();
    const list = (Array.isArray(saved?.list) ? saved.list : starter.map(([id, name, keys]) => ({ id, name, keys })))
      .filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && Array.isArray(x.keys) && !seen.has(x.id) && seen.add(x.id))
      .map((x) => ({ id: x.id, name: x.name.slice(0, 24), keys: [...new Set(x.keys)].filter((k) => Object.hasOwn(factors, k)) }));
    // Sets saved before the studies existed gain them once, where they belong.
    if (saved?.list && saved.v !== 2)
      for (const [id, more] of [["rates", ["tightening"]], ["volatility", ["joint", "dispersion"]]])
        list.find((x) => x.id === id)?.keys.push(...more.filter((k) => !list.find((x) => x.id === id).keys.includes(k)));
    if (!seen.has("favorites")) list.unshift({ id: "favorites", name: "Favorites", keys: starter[0][2] });
    return { v: 2, list, active: seen.has(saved?.active) ? saved.active : "favorites" };
  }
  const chosen = (all) => all.list.find((x) => x.id === all.active);
  const favorites = () => sets().list.find((x) => x.id === "favorites").keys;
  function change(edit) {
    const all = sets();
    edit(all);
    remember(keys.sets, all);
    const box = shell?.querySelector(".hm-watch");
    if (box && now) {
      box.innerHTML = watch(now);
    }
  }
  const plans = () => {
    const p = recall(keys.plan, {});
    return p && typeof p === "object" && !Array.isArray(p) ? p : {};
  };
  // Rounding must never move a reading onto or across its limit.
  function number(n, places = 2) {
    if (!Number.isFinite(n)) return "No data";
    const size = Math.abs(n);
    const text = size && size < 0.5 * 10 ** -places ? size.toPrecision(1) : size.toFixed(places);
    return (n < 0 ? "−" : n > 0 ? "+" : "") + text;
  }
  const show = { t: (n) => number(n) + "%", c: (n) => number(n) + " bps" };
  const passes = { t: (n) => n >= 0, c: (n) => n > 0 };
  const label = (day, options = { weekday: "short", month: "short", day: "numeric" }) =>
    new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...options });
  const facts = (b) => (b?.today?.crossing ? b.today : null);
  const ready = (t) => !!t && !t.blocked && t.phase === "verified";
  const sessionsLeft = (s) => indexByDay.get(s.review) - indexByDay.get(s.day);

  // A watchlist is a subset. Coverage always refers to all visible Factors.
  const studyRow = (b, key) => {
    const study = dailyContext.study(b.s, key);
    return study && { key, study };
  };
  const rowFor = (b, key) => b.rows.find((r) => r.key === key) || studyRow(b, key);
  // The last completed close behind a reading that this session lacks. During
  // the session that is normal. After the close it marks a real gap. The same
  // dated records feed Compare closes. Never fills a held or replayed reading.
  const older = new WeakMap(), ready7 = new WeakSet();
  // Display-only evidence, deliberately kept out of r.current and every score.
  function observation(s,key){
    if(!s||s.replay||sim||typeof bundle==="undefined"||!bundle||bundle.offline||bundle.suspended||quarantineReason)return null;
    const m=bundle.vintage?.continuity, r=m?.fields?.[key],e=r?.eligibility;
    if(m?.session!==s.day||m.allocation_authority_pct!==0||!Number.isFinite(r?.value)||
       r.verified_through!==r.period||!r.period||r.period>s.day||r.quality==="expired"||
       e?.display!==true||e.scoring!==false||e.decision!==false||e.alert!==false||e.study!==false||
       (r.available_at&&r.available_at.slice(0,10)>s.day))return null;
    const note=r.adjustment_review?"Feed adjustment review":r.available_at?"Released "+r.available_at.slice(0,10):"Dated observation";
    return {n:r.value,date:r.period,note,source:r.source,displayOnly:true};
  }
  function prepare(b) {
    if (!b || ready7.has(b) || b.s.replay || sim) return;
    ready7.add(b);
    const { s, closed, reports = [] } = b, at = indexByDay.get(s.day);
    const study = dailyContext.latest(s);
    // During an ordinary close delay only, read the dated, signed column
    // including the locked session. Do not copy it into any current value.
    const hold=typeof pendingEdition704==="function"&&pendingEdition704();
    const lags=hold?.day===closed&&closed===s.day?[0,1,2]:[1,2];
    const columns = lags.map((n) => dates[at - n]).filter((day) => day && closed && day <= closed).map((day) => {
      const pair = datedReports(day, ...reports);
      // The independent gold average also serves the verified-close view.
      // Use it only on its own date, never for a rejected input or a new vote.
      const gold = study?.day === day && pair.current && !pair.current.missing_inputs?.some((id) => id === "GLD" || (typeof id === "string" && id.startsWith("GLD.")))
        ? study.gold_pct : null;
      return [day, savedColumn(day, pair.current, s.shadow, s.prev), gold, pair.current];
    });
    for (const r of b.rows) {
      if (Number.isFinite(r.current)) continue;
      const display=!r.auth&&observation(s,r.key);
      if(display&&!["DISPUTED","QUARANTINED","STALE_HALTED"].includes(b.item?.eligibility?.rows?.[r.key]?.state)){
        older.set(r,display);continue;
      }
      const refused = [];
      for (const [day, read, gold, report] of columns) {
        if(day===closed&&hold?.day===closed&&(!report||r.auth||
          report.eligibility?.rows?.[r.key]?.eligible===false))continue;
        const x = Object.hasOwn(closeStudies, r.key) ? read(r) : null;
        if (["Late", "Conflict"].includes(x?.state)) { refused.push(day); continue; }
        const n = x?.n ?? (r.key === "gold" ? gold : null);
        if (Number.isFinite(n)) { older.set(r, { n, date: r.key === "btc" ? x.date : day }); break; }
      }
      if (!older.has(r) && Number.isFinite(r.then) && r.previousDate && closed && r.previousDate <= closed &&
          r.previousDate >= dates[at - 2] && !refused.includes(r.previousDate)) older.set(r, { n: r.then, date: r.previousDate });
    }
  }
  const last = (r) => older.get(r) || null;
  // On hold counts too: today has nothing to show, earlier closes still do.
  const early = (s) => !s.settled || !s.agree || !!s.blocked;
  const short = (day) => label(day, { month: "short", day: "numeric" });
  // Only readings with neither a current nor a recent value. Said briefly.
  function gaps(b) {
    if (/^Checking/.test(coverage(b))) return "Checking factors…";
    const none = factorRows(b).filter((r) => !Number.isFinite(r.current) && !last(r)).map((r) => factors[r.key][1]);
    for (const k of Object.keys(factors)) { const x = dailyContext.study(b.s, k); if (x && !x.known) none.push(x.name); }
    return !none.length ? "" : none.length > 3 ? none.length + " factors have no recent data." : none.join(none.length === 2 ? " and " : ", ") + (none.length === 1 ? " has" : " have") + " no recent data.";
  }
  const factorRows = (b) => (b?.rows || []).filter((r) => Object.hasOwn(factors, r.key));
  function coverage(b) {
    // A request still in flight isn't an outage. Wait for the independent
    // studies before counting the unavailable rows on the first render.
    if (b && !b.s.blocked && (growthPending || curvePending || slopePending ||
        trianglePending || !Object.hasOwn(contextReadings, "metal") || (!b.item && !intelFailed)))
      return "Checking factors…";
    if (dailyContext.checking(b.s)) return "Checking factors…";
    const missing = factorRows(b).filter((r) => !Number.isFinite(r.current)).map((r) => factors[r.key][1]);
    missing.push(...dailyContext.missing(b.s));
    return missing.length ? missing.length + " missing · " + missing.join(", ") : "";
  }
  function reading(r, n = r.current) {
    if (!Number.isFinite(n)) return "No data";
    if (r.unit.startsWith(" / ")) return Math.round(n) + " of " + r.unit.slice(3);
    if (r.unit === "×") return n.toFixed(2);
    if (r.key === "percentile") return String(Math.round(n));
    if (r.key === "rv") return n.toFixed(1) + "%";
    if (r.key === "yieldRange") return Math.round(n) + "%";
    return number(n, r.unit === " bps" ? 0 : r.unit === " pts" ? 1 : 2) + r.unit;
  }

  // One row pattern for the whole layout: name, value, basis, prior reading.
  function factorRow(r) {
    const { study } = r;
    if (study) return '<button type="button" class="hm-row" data-hm="factor" data-key="' + r.key + '"><b>' + study.name + '</b><span data-active="' + study.active + '">' + study.state +
      "</span><small>" + study.basis + "</small><small>" + esc(study.brief) + "</small></button>";
    const [, name, basis] = factors[r.key];
    const old = !Number.isFinite(r.current) && last(r), gap = now && !early(now.s);
    const flag=r.key==="dollar"&&observation(now?.s,r.key)?.note==="Feed adjustment review";
    const prior = flag ? "Feed adjustment review" : old?.displayOnly ? old.note : old ? short(old.date) + (gap && old.date!==now.s.day ? ", missing today" : " close")
      : !Number.isFinite(r.current) ? (r.key === "premium" ? "Source unavailable" : "No recent close")
      : !Number.isFinite(r.then) ? "" : reading(r) === reading(r, r.then) ? "Unchanged" : "was " + reading(r, r.then);
    return '<button type="button" class="hm-row" data-hm="factor" data-key="' + r.key + '"><b>' + esc(name) +
      "</b><span>" + esc(old ? reading(r, old.n) : reading(r)) + "</span><small>" + esc(basis) + "</small><small" + (old && gap ? ' data-tone="watch"' : "") + ">" + esc(prior) + "</small></button>";
  }
  const segment = (name, items, chosen, aria) =>
    '<div class="hm-seg" role="group" aria-label="' + aria + '">' + items.map(([id, text, spoken]) =>
      '<button type="button" data-hm="' + name + '" data-key="' + id + '" aria-pressed="' + (id === chosen) + '"' +
      (spoken ? ' aria-label="' + spoken + '"' : "") + ">" + text + "</button>").join("") + "</div>";

  function watch(b) {
    const all = sets(), set = chosen(all);
    const mine = set.keys.map((k) => rowFor(b, k)).filter(Boolean);
    // Readings first. Gaps share one row, and Factors still lists each of them.
    const blank = (r) => !r.study && !Number.isFinite(r.current) && !last(r), none = /^Checking/.test(coverage(b)) ? [] : mine.filter(blank), have = mine.filter((r) => !none.includes(r));
    return '<section><div class="hm-head"><h3>Your risk factors</h3><a class="hm-link" href="#signals">See all</a></div>' +
      '<div class="hm-sets" role="group" aria-label="Factor sets">' + all.list.map((x) =>
        '<button type="button" data-hm="set" data-key="' + esc(x.id) + '" aria-pressed="' + (x === set) + '">' + esc(x.name) + "</button>").join("") + "</div>" +
      (mine.length ? have.map(factorRow).join("") + (!none.length ? "" : none.length === 1 && have.length ? factorRow(none[0]) : hqParts.fold({ key: "set-gaps", name: none.length + " with no recent close", value: "", basis: none.map((r) => factors[r.key][1]).join(", ") }, none.map(factorRow))) : '<p class="hm-soft">This set is empty. Edit it to add factors.</p>') +
      '<div class="hm-setbar"><button type="button" class="hm-link" id="homeEditSet" data-hm="edit-set">Edit ' + esc(set.name) + '</button><button type="button" class="hm-link" id="homeNewSet" data-hm="new-set">New set</button></div></section>';
  }

  const warning = (b) => evidencePages.decline(b.s);
  // On the decision day itself, say so. "before" or "after" today's close.
  const due = (s) => {
    const at = typeof bundle !== "undefined" && Date.parse(bundle?.serverTime), row = sessions[indexByDay.get(s.review)];
    if (!at || !row || s.replay || sim) return "";
    // The deciding close is in, and its decision is not recorded yet.
    if (s.day === s.review) return "after";
    if (et(at / 1000).day !== s.review) return "";
    return at < row[2] * 1000 ? "before" : "after";
  };
  // One row per test. The open one carries the chart, so each number shows once.
  const testRow = (x, k) => {
    const r = x[k === "t" ? "trend" : "credit"], s = now?.s || lastBoard?.s;
    return '<button type="button" class="hm-row hm-test" data-hm="test" data-key="' + k + '" aria-expanded="' + (state.test === k) + '"><b>' + names[k] + "</b><span>" + show[k](r.now) +
      '</span><small>Half the target</small><small data-pass="' + r.pass + '">' + (s && early(s) ? "Provisional · " : "") + (r.pass ? "Passing" : "Not passing") + '</small><i data-spark="' + k + '" aria-hidden="true"></i></button>';
  };
  function panel(b) {
    const { s } = b, t = facts(b), x = t.crossing, known = Number.isFinite(x.equity);
    const next = label(s.review, { weekday: "long", month: "short", day: "numeric" });
    const status = '<button type="button" class="hm-status" data-tool="eodStatus" data-ok="' + (ready(t) && !t.exception) + '"><span>' +
      esc(label(s.day, { weekday: "long", month: "short", day: "numeric" })) + "</span><b>" + esc(t.stamp) + "</b></button>";
    const report=typeof continuity91==="function"&&typeof bundle!=="undefined"&&!s.replay&&!sim&&continuity91(bundle);
    const stop = t.blocked&&!report
      ? '<div class="hm-stop" role="alert"><b>New decisions are on hold.</b><p>' + esc(typeof pendingEdition704==="function"&&pendingEdition704()&&t.detail?.includes("a delayed close")?
        "The target stays in place while both sources are checked.":t.detail) + "</p>" +
        '<button type="button" class="hm-main" data-tool="eodStatus">Review the failed check</button></div>' : "";
    const share = known ? x.equity : null;
    const hero = '<a class="hm-hero"' + (known ? "" : " data-unknown") + ' id="home-target" href="#today/position"><span><h2 tabindex="-1">' +
      (t.blocked ? "Last verified equity target" : "Model equity target") + "</h2><strong>" + (known ? share + "%" : "Unknown") + "</strong><em>" +
      (x.pending ? esc(x.pending) + "." : known ? (share === 0 ? "All in T-bills." : share === 100 ? "Fully invested." : 100 - share + "% in T-bills.") : "No verified record.") +
      " " + (t.blocked ? "Decided " + esc(t.decided) + "." : { before: "The next decision is today, after the close.", after: "The " + esc(label(s.review, { month: "short", day: "numeric" })) + " close decides. Its prices are being checked." }[due(s)] || "Next decision " + esc(next) + ".") + "</em></span>" +
      '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="41"/><circle class="on" cx="50" cy="50" r="41" stroke-dasharray="' +
      ((share || 0) / 100) * 257.6 + ' 258"/></svg></a>';
    const chart = t.blocked ? "" :
      '<div class="hm-chart"><div class="hm-read" id="homeRead"></div><svg id="homeChart" role="slider" tabindex="0" aria-label="Daily closes. Use the left and right arrow keys to move" aria-valuemin="0" aria-valuemax="1" aria-valuenow="1"></svg>' +
      '<div class="hm-tools">' + segment("span", [["1W", "1W", "One week"], ["1M", "1M", "One month"], ["3M", "3M", "Three months"], ["1Y", "1Y", "One year"]], state.span, "Range") +
      '<button type="button" class="hm-link" data-hm="how">How it works</button></div></div>';
    const drivers = chart ? '<section class="hm-group hm-tests" aria-label="The two tests"><div class="hm-head"><h3>The two tests' + (typeof ownerTape!=="undefined" && ownerTape.allowed && !sim && bundle?.locked ? " at the "+esc(label(s.day,{month:"short",day:"numeric"}))+" close" : "") + '</h3><span class="hm-soft">' + (+x.trend.pass + +x.credit.pass) + ' of 2 passing</span></div>' + testRow(x, "t") + (state.test === "t" ? chart : "") + testRow(x, "c") + (state.test === "c" ? chart : "") + "</section>" : "";
    const alt = bundle?.allocations?.extra_patient_me, other = alt?.activeEquityPct;
    const second = [0, 50, 100].includes(other)
      ? '<section><h3>Second opinion</h3><button type="button" class="hm-row" data-hm="second"><b>Low-Turnover model</b><span>' + other +
        "%</span><small>For comparison only</small><small>" + (known && other !== share ? "Differs from yours" : "Agrees") + "</small></button></section>" : "";
    const attention = x.attention ? '<section><h3>Market attention</h3><a class="hm-row" href="#signals/attention"><b>' + esc(x.attention) +
      "</b><span>" + ovIcon("right", 18) + "</span><small>" + (t.partial ? "Some inputs are missing, so it may understate risk" : "Doesn’t change the target") + "</small><small>" + esc(x.observed) + "</small></a></section>" : "";
    const {target,links}=evidencePages.overview710(b), feed=attentionFeed.inspect(b);
    return '<div class="hm" data-view="home">' + status + stop + '<div class="hm-grid"><div>' + hero + since(b) + attentionFeed.drawer(feed) + (typeof ownerTape==="undefined"?"":ownerTape.panel(t.blocked)) + (drivers || target) +
      (typeof signalView730!=="undefined" && !sim && !b.s.replay && !b.s.shadow && homeChosen() ? signalView730.slot(ready(t)) : "") + second +
      '</div><div>' + attentionFeed.pill(feed) + warning(b) + '<div id="homeTip" class="hm-tip" hidden></div>' + attention + '<div class="hm-watch">' + watch(b) + '</div>' + plan(b) + '</div></div><div data-secondary>' + links + '</div></div>';
  }

  // What moved since the reader last saw a verified close. Three numbers and a
  // date stay in this browser. Every value shown comes from the two closes.
  function seen(b) {
    const t = facts(b), x = t?.crossing, { day } = b.s;
    if (!ready(t) || b.s.replay || sim || !Number.isFinite(x.equity)) return null;
    const whole = (p) => p && indexByDay.has(p.day) && [0, 50, 100].includes(p.share) && Number.isFinite(p.t) && Number.isFinite(p.c);
    const saved = recall(keys.seen, {}), last = whole(saved?.last) ? saved.last : null;
    const next = { day, share: b.s.pending?.share ?? x.equity, t: x.trend.now, c: x.credit.now };
    if (last && last.day > day) return null;
    const from = last && last.day < day ? last : whole(saved?.from) && saved.from.day < day ? saved.from : null;
    const out = { last: next, from, played: saved?.played === day ? day : null };
    remember(keys.seen, out);
    return from && { from, to: next, fresh: !out.played, done: () => remember(keys.seen, { ...out, played: day }) };
  }
  function since(b) {
    const x = seen(b);
    if (!x) return "";
    const { from, to } = x, at = indexByDay.get(from.day), decided = dates.slice(at + 1, indexByDay.get(to.day) + 1).findLast(isME);
    const word = (k) => passes[k](from[k]) !== passes[k](to[k]) ? (passes[k](to[k]) ? "now passes" : "no longer passes") : to[k] > from[k] ? "improved" : to[k] < from[k] ? "weakened" : "didn’t move";
    const [a, c] = [word("t"), word("c")], moved = from.share !== to.share;
    return hqParts.fold({ key: "since", name: decided ? label(decided, { month: "long" }) + " decision" : "Since " + short(from.day),
      value: moved ? from.share + "% to " + to.share + "%" : (decided ? "Stays at " : "Still ") + to.share + "%",
      basis: a === c ? "Both tests " + ({ "now passes": "now pass", "no longer passes": "no longer pass" }[a] || a) : "Trend " + a + ", credit " + c },
      hqParts.facts([["Target", moved ? from.share + "% to " + to.share + "%" : to.share + "%, unchanged"], ["Trend", show.t(from.t) + " to " + show.t(to.t)], ["Credit", show.c(from.c) + " to " + show.c(to.c)]]),
      hqParts.soft("From the " + short(from.day) + " close to the " + short(to.day) + " close."), hqParts.link("Compare the closes", "signals/compare"));
  }

  // The strongest dated fact earns the card. Quiet days show none.
  function tip(b) {
    const t = facts(b), x = t?.crossing;
    if (!x || t.blocked) return null;
    if (x.pending || x.effective) return ["The model target is changing.", t.detail, "#today/position", "See the dates"];
    const path = ready(t) && store?.id === b.s.id ? store.path : null, left = sessionsLeft(b.s), end = path?.at(-1);
    if (end && left > 0 && left <= 3 && end.review === "Near tie")
      return ["Credit could go either way on " + label(b.s.review, { weekday: "long" }) + ".",
        "If prices hold flat, it lands " + number(end.spread).replace(/^[+−]/, "") + " bps " + (end.spread > 0 ? "over" : "short of") +
        " the line. A small move would decide it.", "path", "See the path"];
    if (t.family === "changed") return [t.title, t.detail, "#signals/compare", "Compare the closes"];
    if (t.critical) return ["Market attention is critical.", "It has no say in the target. " + (t.partial ? "Some inputs are missing." : ""), "#signals/attention", "See why"];
    return null;
  }

  const planClosed = (review) => {
    const at = Date.parse(bundle?.serverTime) || Date.now();
    return at >= sessions[indexByDay.get(review)][2] * 1000;
  };
  function plan(b) {
    const { review } = b.s, mine = plans()[review] || {}, n = outcomes.filter(([id]) => mine[id]).length;
    return '<section class="hm-plan"><h3>Before ' + (due(b.s) === "before" ? "today’s close" : label(review, { weekday: "long", month: "short", day: "numeric" })) + "</h3>" +
      '<p class="hm-soft">Decide now what you’ll do under each outcome.</p><div class="hm-bar" aria-hidden="true"><i style="width:' + n * 25 + '%"></i></div>' +
      '<button type="button" class="hm-main" data-hm="plan">' + (planClosed(review) ? "See your plan" : n === 4 ? "Review your plan" : n ? "Finish your plan, " + n + " of 4 done" : "Make a plan") + "</button></section>";
  }
  function planSheet() {
    const { review } = now.s, all = plans(), mine = all[review] || {}, closed = planClosed(review);
    const past = Object.keys(all).filter((d) => d < review).sort().reverse();
    return '<div class="hm-sheet"><p>' + (closed ? "Locked at the close. This is what you planned." : "It locks at the close on " + label(review) + ". Saved in this browser only, so leave out client names.") + "</p>" +
      outcomes.map(([id, name, effect]) => '<fieldset class="hm-choice"' + (closed ? " disabled" : "") + "><legend>" + name + "<small>" + effect + "</small></legend>" +
        actions.map((a, i) => '<button type="button" data-hm="choose" data-key="' + id + '" data-pick="' + (i + 1) + '" aria-pressed="' + (mine[id] === i + 1) + '">' + a + "</button>").join("") + "</fieldset>").join("") +
      (past.length ? "<details><summary>Earlier plans</summary>" + past.map((d) => "<p><b>" + label(d, { month: "short", day: "numeric", year: "numeric" }) + "</b><br>" +
        outcomes.map(([id, name]) => name + ": " + (actions[all[d][id] - 1] || "Not set")).join("<br>") + "</p>").join("") + "</details>" : "") + "</div>";
  }
  function choose(id, pick) {
    const { review } = now.s;
    if (planClosed(review)) return;
    const all = plans(), mine = { ...all[review] };
    if (mine[id] === pick) delete mine[id]; else mine[id] = pick;
    all[review] = mine;
    remember(keys.plan, all);
    for (const el of document.querySelectorAll('[data-hm="choose"][data-key="' + id + '"]'))
      el.setAttribute("aria-pressed", String(+el.dataset.pick === mine[id]));
    const old = shell.querySelector(".hm-plan");
    if (!old) return;
    const from = old.querySelector("i").style.width;
    old.outerHTML = plan(now);
    const bar = shell.querySelector(".hm-plan i"), to = bar.style.width;
    if (from !== to && !hqMotion.calm()) bar.animate([{ width: from }, { width: to }], { duration: 320, easing: "ease-out" });
  }

  const facet = (rows) => '<dl class="hm-facts">' + rows.map(([k, v, tone]) => "<div><dt>" + k + "</dt><dd" + (tone ? ' data-pass="' + (tone === "yes") + '"' : "") + ">" + v + "</dd></div>").join("") + "</dl>";
  const evidence = (path, text) => '<a class="hm-main" data-hm="evidence" href="#' + path + '">' + text + "</a>";
  const twins = (key) => {
    const near = overlap.filter((x) => x.includes(key)).map(([a, b, n]) => esc(factors[a === key ? b : a][1]) + " (" + number(n) + ")");
    return near.length ? '<p class="hm-soft"><b>Overlaps with</b> ' + near.join(", ") + ". Month-end rank correlation, 2007 to 2026. 1 is identical, 0 is unrelated, −1 is a mirror image.</p>" : "";
  };
  const symbol = {
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>', cut: '<path d="M6 6l12 12M18 6L6 18"/>', add: '<path d="M12 5v14M5 12h14"/>',
  };
  const tool = (hm, key, icon, spoken, off) => '<button type="button" data-hm="' + hm + '" data-key="' + key + '" aria-label="' + esc(spoken) + '"' + (off ? " disabled" : "") +
    '><svg viewBox="0 0 24 24" aria-hidden="true">' + symbol[icon] + "</svg></button>";
  function setSheet() {
    const set = chosen(sets()), own = set.id !== "favorites", has = set.keys;
    const shared = overlap.filter(([a, b]) => has.includes(a) && has.includes(b));
    return '<div class="hm-sheet" id="homeSet">' +
      (own ? '<label class="hm-name">Name<input id="homeSetName" maxlength="24" autocomplete="off" value="' + esc(set.name) + '"></label>' : "") +
      "<h3>In this set</h3>" + (has.length ? "<ul>" + has.map((k, i) => "<li><span>" + esc(factors[k][1]) + "</span>" +
        tool("lift", k, "up", "Move " + factors[k][1] + " up", !i) + tool("drop", k, "cut", "Remove " + factors[k][1]) + "</li>").join("") + "</ul>" : '<p class="hm-soft">Nothing yet. Add a factor below.</p>') +
      (shared.length ? '<div class="hm-note"><b>Some of these overlap.</b><p>' + shared.map(([a, b]) => esc(factors[a][1]) + " and " + esc(factors[b][1].toLowerCase())).join("; ") +
        ". Since 2007 they have tended to move together or in mirror image, so they are not fully separate evidence.</p></div>" : "") +
      [...new Set(Object.values(factors).map((f) => f[0]))].map((group) => {
        const rest = Object.keys(factors).filter((k) => factors[k][0] === group && !has.includes(k));
        return rest.length ? "<h3>" + (group === "Bonds" ? "Rates" : group) + "</h3><ul>" + rest.map((k) => "<li><span>" + esc(factors[k][1]) + "</span>" + tool("add", k, "add", "Add " + factors[k][1]) + "</li>").join("") + "</ul>" : "";
      }).join("") + '<p class="hm-soft">Changes save as you go, in this browser only. Sets never affect the target.</p>' +
      (own ? '<button type="button" class="hm-main" data-hm="delete-set">Delete set</button>' : "") + "</div>";
  }
  // Redraw the open editor, then return focus to the nearest matching control.
  function editSet(edit, focus) {
    const body = $("dialogBody"), top = body.scrollTop;
    change(edit);
    body.innerHTML = setSheet();
    body.scrollTop = top;
    (focus.map((q) => body.querySelector(q)).find(Boolean) || $("dismiss")).focus({ preventScroll: true });
  }
  const openSet = () => dialog("Edit " + chosen(sets()).name, setSheet());

  function factorSheet(key) {
    const study = dailyContext.study(now.s, key);
    if (study) {
      dialog(study.name, '<div class="hm-sheet"><p>' + study.meaning + "</p>" + facet([[label(study.day || now.s.day), study.state], ...study.facts, ["Sets the target?", "No"]].map(([k, v]) => [k, esc(v)])) +
        (study.known ? "" : '<p class="hm-soft">' + esc(study.brief) + "</p>") + lineage7.sheet(key) + evidence("signals/group/" + study.group, "Source and evidence") + "</div>");
      return;
    }
    const r = now.rows.find((r) => r.key === key), [, name, basis, meaning] = factors[key], old = !Number.isFinite(r.current) && last(r);
    dialog(name, '<div class="hm-sheet"><p>' + esc(meaning) + "</p>" + facet([...(old?.displayOnly ? [[label(old.date),esc(reading(r,old.n))],["Source",esc(old.source)],["Status",esc(old.note)]] : old ? [[label(old.date) + " close", esc(reading(r, old.n))], [label(now.s.day), early(now.s) ? "After the close" : "Missing"]] : [[label(r.asOf || now.s.day), esc(reading(r))], ...(Number.isFinite(r.then) ? [["Prior close", esc(reading(r, r.then))]] : [])]), ["Measured", esc(basis)], ...(r.risk == null || !r.reference ? [] : [["Limit", esc(r.reference)]]), ["Sets the target?", "No"]]) +
      (r.reason && !old ? '<p class="hm-soft">' + esc(hqParts.words(r.reason)) + "</p>" : "") + twins(key) + lineage7.sheet(key) + evidence("signals/reading/" + key, "Source and evidence") + "</div>");
  }
  function howSheet(test) {
    const { i, r } = now.s;
    if (test === "t")
      dialog("How the trend test works", '<div class="hm-sheet"><p>Is the S&amp;P 500 above its average price over the last 200 sessions? Matching the average counts as a pass.</p>' +
        facet([["SPY", "$" + i.spy.toFixed(2)], ["200-session average", "$" + i.sma.toFixed(2)], ["Result", show.t(r.trend_diff), r.trend ? "yes" : "no"], ["Worth", "Half the target"]]) + lineage7.sheet("trend") + evidence("signals/reading/trend", "Source and evidence") + "</div>");
    else
      dialog("How the credit test works", '<div class="hm-sheet"><p>Are riskier company bonds keeping up with safer ones? The result must be above zero. Exactly zero does not pass.</p>' +
        facet([["High-yield bonds, 63 sessions", number(i.hyg) + "%"], ["Hurdle, 0.42 × investment grade", number(i.lqd * 0.42) + "%"], ["Result", show.c(r.credit_bps), r.credit ? "yes" : "no"], ["Worth", "Half the target"]]) +
        '<p class="hm-soft">This compares returns. It is not a yield spread.</p>' + lineage7.sheet("credit") + evidence("signals/reading/credit", "Source and evidence") + "</div>");
  }
  function secondSheet() {
    const alt = bundle.allocations.extra_patient_me, decided = alt.evidence?.active?.day;
    dialog("Low-Turnover model", '<div class="hm-sheet"><p>A slower version of the same idea that trades less. It runs beside the Month-End model and never sets the target.</p>' +
      lineage7.sheet("count") + facet([["Low-Turnover", alt.activeEquityPct + "% equity"], ["Month-End, the governing model", facts(now).active], ...(decided ? [["Decided", label(decided, { month: "short", day: "numeric", year: "numeric" })]] : [])]) +
      evidence("research/comparison", "Compare the two models") + "</div>");
  }

  function factorsPage(b) {
    const list = factorRows(b), mine = favorites(), t = facts(b), missing = gaps(b);
    const core = t && !t.blocked ? '<section class="hm-group"><h3>Sets the target</h3>' + ["trend", "credit"].map((k) => {
      const r = t.crossing[k], id = k[0];
      return '<a class="hm-row" href="#signals/reading/' + k + '"><b>' + names[id] + "</b><span>" + show[id](r.now) + "</span><small>Half the target</small><small data-pass=\"" + r.pass + '">' + (r.pass ? "Passing" : "Not passing") + "</small></a>";
    }).join("") + "</section>" : "";
    return '<div class="hm" data-view="factors"><h2 tabindex="-1">Factors</h2>' +
      '<p class="hm-soft">Star a factor to add it to Favorites on Home.' + (early(b.s) ? " A date marks any reading from an earlier close." : "") + "</p>" + (missing && (!early(b.s) || /^Checking/.test(missing)) ? '<p class="hm-soft">' + esc(missing) + "</p>" : "") + warning(b) + attentionFeed.pill(attentionFeed.inspect(b)) +
      '<div class="hm-groups">' + core +
      [...new Set(Object.values(factors).map((f) => f[0]))].map((group) => {
        const rows = [...list, ...Object.keys(factors).map((k) => studyRow(b, k)).filter(Boolean)].filter((r) => factors[r.key][0] === group);
        return rows.length ? '<section class="hm-group"><h3>' + (group==="Bonds"?"Rates":group) + "</h3>" + rows.map((r) => '<div class="hm-star">' + factorRow(r) + '<button type="button" data-hm="star" data-key="' + r.key +
          '" aria-pressed="' + mine.includes(r.key) + '" aria-label="' + esc(factors[r.key][1]) + ' in Favorites"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/></svg></button></div>').join("") + "</section>" : "";
      }).join("") + '</div><nav class="hm-more" aria-label="More evidence"><a class="hm-link" href="#signals/thresholds">Threshold Radar</a><a class="hm-link" href="#signals/board">All 24 readings</a><a class="hm-link" href="#signals/compare">Compare closes</a><a class="hm-link" href="#signals/attention">Market attention</a><a class="hm-link" href="#signals/domains">Shared inputs</a></nav></div>';
  }

  const presets = [["Flat", 0, 0], ["Stocks up 1%", 1, 0], ["Stocks down 2%", -2, 0], ["Credit up 10 bps", 0, 10], ["Both improve", 1, 10]];
  function whatIfPage(b) {
    const day = b ? label(b.s.review, { weekday: "long", month: "short", day: "numeric" }) : "";
    const lead = '<div class="hm" data-view="what-if"><h2 tabindex="-1">What if?</h2>';
    if (!ready(facts(b))) return lead + '<p class="hm-soft">This works from a verified close. ' + (b && early(b.s) && !b.s.blocked ? "Today’s opens after the price check this evening." : "It opens again once the price check passes.") + '</p>' + evidencePages.hold(b) + '<nav class="hm-more"><button type="button" class="hm-link" data-tool="eodStatus">See the price check</button><a class="hm-link" href="#today/position">See the current target</a></nav></div>';
    return lead + '<p class="hm-soft">Move prices from the next close through ' + day + ' and see where the model would land.</p><p class="hm-tag">Practice only. Your records don’t change.</p>' +
      '<div class="hm-try"><div class="hm-ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="82"/><circle class="on" id="homeArc" cx="100" cy="100" r="82" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg><strong id="homeShare">…</strong><p id="homeResult" role="status">Loading the model</p></div>' +
      '<div><div class="hm-presets" role="group" aria-label="Quick scenarios">' + presets.map(([name], i) => '<button type="button" data-hm="preset" data-key="' + i + '">' + name + "</button>").join("") + "</div>" +
      '<div class="hm-slide"><label for="homeSpy">S&amp;P 500 <output id="homeSpyOut" for="homeSpy"></output></label><input id="homeSpy" type="range" min="-8" max="8" step="0.05" disabled><p><span>Trend test</span><b id="homeTrend"></b></p></div>' +
      '<div class="hm-slide"><label for="homeCredit">Extra move in credit <output id="homeCreditOut" for="homeCredit"></output></label><input id="homeCredit" type="range" min="-100" max="100" step="1" disabled><p><span>Credit test</span><b id="homeCreditTest"></b></p></div></div></div>' +
      '<nav class="hm-more"><a class="hm-link" href="#research/sandbox">Day-by-day table</a></nav></div>';
  }
  // Consumed synchronously while leaving What if. Never seed a different
  // snapshot, a bookmarked sandbox, a held session or another model.
  function scenario(s) {
    if (!shell?.querySelector("#homeArc") || !ready(facts(now)) ||
        store?.id !== s?.id || now.s.id !== s.id || !store?.window) return null;
    return { id: s.id, spy: state.spy, credit: state.credit };
  }
  function simulate() {
    if (!shell?.querySelector("#homeArc")) return;
    const s = now.s, open = store?.id === s.id && store.window;
    for (const id of ["homeSpy", "homeCredit"]) $(id).disabled = !open;
    if (store?.id !== s.id) return;
    if (!open) { $("homeShare").textContent = "—"; $("homeResult").textContent = "Unavailable. The archive and the verified close must match."; return; }
    const rows = forwardRows(s, store.window, { spy: state.spy, credit: state.credit }), end = rows.at(-1);
    $("homeSpy").value = state.spy; $("homeCredit").value = state.credit;
    $("homeSpyOut").textContent = state.spy ? number(state.spy) + "%" : "Flat";
    $("homeCreditOut").textContent = state.credit ? number(state.credit, 0) + " bps" : "None";
    $("homeArc").setAttribute("stroke-dashoffset", 100 - end.target);
    const share = $("homeShare"), was = parseInt(share.textContent, 10);
    if (Number.isFinite(was) && was !== end.target && share.dataset.to !== String(end.target)) hqMotion.roll("what-if", () => $("homeShare"), was, end.target, (n) => Math.round(n) + "%", 320);
    else if (share.dataset.to !== String(end.target)) share.textContent = end.target + "%";
    share.dataset.to = end.target;
    const pass = { t: passes.t(end.trend), c: passes.c(end.spread) };
    $("homeResult").textContent = rows.length === 1 ? "The month-end close is in. Nothing is left to move." :
      (pass.t && pass.c ? "Both tests pass." : pass.t ? "Only trend passes." : pass.c ? "Only credit passes." : "Neither test passes.") + (Math.abs(end.spread) <= NEAR ? " Credit is a near tie." : "");
    for (const [id, k, v] of [["homeTrend", "t", end.trend], ["homeCreditTest", "c", end.spread]]) {
      $(id).textContent = show[k](v) + (pass[k] ? ", passes" : ", does not pass");
      $(id).dataset.pass = pass[k];
    }
  }

  function calendarPage(b) {
    return '<div class="hm" data-view="calendar"><h2 tabindex="-1">History</h2><p class="hm-soft">Tap a day. The number is how many of the two tests passed.</p><div class="hm-days"><div id="homeCalendar" aria-live="off"><p class="hm-soft">Loading closes</p></div><div id="homeDay"></div></div>' +
      '<nav class="hm-more"><a class="hm-link" href="/history?' + keepTodayView(new URLSearchParams({ mode: "quant", theme: document.documentElement.dataset.theme || "original" })) + '">Open the full Time Machine</a></nav></div>';
  }
  function calendar() {
    const box = shell?.querySelector("#homeCalendar");
    if (!box || store?.id !== now.s.id) return;
    const points = store.points, byDay = new Map(points.map((p) => [p.day, p]));
    if (!points.length) { box.innerHTML = '<p class="hm-soft">Chart history is unavailable. Use the Time Machine.</p>'; return; }
    const first = points[0].day.slice(0, 7), last = now.s.day.slice(0, 7);
    state.month = state.month && state.month >= first && state.month <= last ? state.month : last;
    if (!byDay.has(state.day)) state.day = byDay.has(now.s.day) ? now.s.day : points.at(-1).day;
    const [y, m] = state.month.split("-").map(Number), shift = (n) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    let cells = ["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => '<span class="hm-dow">' + d + "</span>").join("");
    const start = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    cells += start > 1 && start < 6 ? '<span aria-hidden="true"></span>'.repeat(start - 1) : "";
    for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) {
      if (d.getUTCDay() % 6 === 0) continue;
      const day = d.toISOString().slice(0, 10), p = byDay.get(day), n = d.getUTCDate();
      if (!p) { cells += '<span class="hm-off">' + n + "<small>" + (!indexByDay.has(day) ? "Closed" : day === now.s.review ? "Decides" : day > now.s.day ? "" : "No data") + "</small></span>"; continue; }
      const count = passes.t(p.t) + passes.c(p.c), open = day === now.s.day && !now.s.settled;
      cells += '<button type="button" data-hm="day" data-key="' + day + '" data-count="' + count + '" aria-pressed="' + (day === state.day) + '" aria-label="' + label(day) + ", " + count + " of 2 " + (open ? "passing so far" : "passed") + '"' + (open ? ' data-open="true"' : "") + ">" + n + "<small>" + (open ? "Live" : count + " of 2") + "</small></button>";
    }
    box.innerHTML = '<div class="hm-month"><button type="button" data-hm="month" data-key="' + shift(-1) + '" aria-label="Previous month"' + (state.month <= first ? " disabled" : "") + ">" + ovIcon("right", 20) + "</button><h3>" +
      label(state.month + "-01", { month: "long", year: "numeric" }) + '</h3><button type="button" data-hm="month" data-key="' + shift(1) + '" aria-label="Next month"' + (state.month >= last ? " disabled" : "") + ">" + ovIcon("right", 20) + '</button></div><div class="hm-cal">' + cells + "</div>";
    const p = byDay.get(state.day), q = keepTodayView(new URLSearchParams({ mode: "quant", theme: document.documentElement.dataset.theme || "original", date: state.day }));
    $("homeDay").innerHTML = "<h3>" + label(p.day, { weekday: "long", month: "long", day: "numeric" }) + "</h3>" + facet([["Trend", show.t(p.t), passes.t(p.t) ? "yes" : "no"], ["Credit", show.c(p.c), passes.c(p.c) ? "yes" : "no"], [p.day === now.s.day && !now.s.settled ? "Tests passing so far" : "Tests passing", passes.t(p.t) + passes.c(p.c) + " of 2"], ["Month-end decision", isME(p.day) ? "Yes" : "No"]]) +
      '<a class="hm-main" href="/history?' + q + '">Open this day’s record</a>';
  }

  // Read-only series. The signed reading always replaces the archived point
  // for its own day, and nothing after it is drawn except the labeled path.
  async function load(b) {
    const s = b.s, id = s.id;
    if (store?.id === id) return store;
    if (job?.id === id) return job.promise;
    const read = async (key) => {
      const res = await fetch("/api/chart/" + key + "?sessions=" + SERIES, { cache: "no-store" });
      ensure(res.ok);
      const { recent } = await res.json();
      ensure(Array.isArray(recent));
      return recent;
    };
    const promise = (async () => {
      const t = facts(b), out = { id, points: [], window: null, path: null };
      if (series?.day === s.day) out.points = [...series.points];
      else try {
        const [trend, credit] = await Promise.all([read("CORE_TREND"), read("CORE_CREDIT")]);
        const spread = new Map(credit.map(([d, v]) => [d, v]));
        out.points = trend.filter(([d, v]) => d < s.day && Number.isFinite(v) && Number.isFinite(spread.get(d))).map(([day, v]) => ({ day, t: v, c: spread.get(day) * 100 }));
        if (out.points.length) series = { day: s.day, points: [...out.points] };
      } catch {}
      if (t && !t.blocked) out.points.push({ day: s.day, t: t.crossing.trend.now, c: t.crossing.credit.now });
      // The confirmed close belongs in the calendar while the next is checked.
      else if (t && typeof pendingEdition704 === "function" && pendingEdition704()?.day === s.day && Number.isFinite(s.r.trend_diff) && Number.isFinite(s.r.credit_bps)) out.points.push({ day: s.day, t: s.r.trend_diff, c: s.r.credit_bps });
      if (ready(t)) try {
        out.window = forwardWindow(forwardSeed, s.day === forwardSeed.day ? [] : await forward.captures(s), s.i);
        out.path = forwardRows(s, out.window, { spy: 0, credit: 0 });
      } catch { out.window = out.path = null; }
      return out;
    })();
    job = { id, promise };
    const data = await promise;
    if (job?.promise === promise) { job = null; store = data; }
    return data;
  }

  const visible = () => {
    // A refresh changes the last point only. Never blank the line for it.
    const x = facts(now)?.crossing;
    const points = store?.id === now?.s.id ? store.points : series?.day === now?.s.day && x?.trend ? [...series.points, { day: now.s.day, t: x.trend.now, c: x.credit.now }] : [];
    return points.slice(-(spans[state.span] + 1));
  };
  function readout(points) {
    const el = shell?.querySelector("#homeRead");
    if (!el) return;
    const k = state.test, live = state.at == null || state.at >= points.length - 1, p = live ? null : points[state.at];
    const x = facts(now).crossing[k === "t" ? "trend" : "credit"], v = p ? p[k] : x.now, ok = p ? passes[k](v) : x.pass;
    const size = number(Math.abs(v)).replace("+", "");
    const where = v === 0 ? "Exactly on the line" : k === "t" ? size + "% " + (v > 0 ? "above" : "below") + " its 200-day average" : size + " bps " + (v > 0 ? "over" : "short of") + " the line";
    // The row above already gives today's number. A past day needs all three.
    el.innerHTML = "<p>" + (p ? "<b>" + label(p.day, { weekday: "short", month: "short", day: "numeric", ...(p.day.slice(0, 4) !== now.s.day.slice(0, 4) ? { year: "numeric" } : {}) }) + "</b> <strong>" + show[k](v) + '</strong> <b data-pass="' + ok + '">' + (ok ? "Passing" : "Not passing") + "</b>" : where) + "</p>";
    const chart = $("homeChart");
    chart.setAttribute("aria-valuemax", Math.max(1, points.length - 1));
    chart.setAttribute("aria-valuenow", live ? Math.max(1, points.length - 1) : state.at);
    chart.setAttribute("aria-valuetext", (p ? label(p.day) : label(now.s.day)) + ", " + show[k](v) + ", " + (ok ? "passing" : "not passing"));
  }
  function draw() {
    const el = shell?.querySelector("#homeChart");
    if (!el) return;
    const points = visible(), k = state.test, W = el.clientWidth, H = el.clientHeight;
    readout(points);
    if (!W) return;
    el.setAttribute("viewBox", "0 0 " + W + " " + H);
    if (points.length < 2) {
      geometry = null;
      el.innerHTML = '<text x="4" y="' + H / 2 + '">' + (store?.id === now.s.id ? "Chart history is unavailable. The reading above is unaffected." : "Loading closes") + "</text>";
      return;
    }
    const path = store?.id === now.s.id && store.path && state.span !== "1Y" ? store.path.slice(1).map((r) => (k === "t" ? r.trend : r.spread)) : [];
    const values = points.map((p) => p[k]), all = [...values, ...path], n = all.length - 1, last = values.length - 1;
    let low = Math.min(...all, 0), high = Math.max(...all, 0);
    const pad = (high - low || 1) * 0.14;
    low -= pad * 0.7; high += pad * 1.5;
    const X = (i) => 8 + (i / n) * (W - 20), Y = (v) => 12 + ((high - v) / (high - low)) * (H - 46), zero = Y(0);
    geometry = { X, last };
    frame = { zero, k, points: Array.from({ length: 80 }, (_, i) => {
      const u = (i / 79) * last, j = Math.min(last - 1, Math.floor(u));
      return [X(u), Y(values[j]) + (Y(values[j + 1]) - Y(values[j])) * (u - j)];
    }) };
    const line = values.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("");
    const area = line + "L" + X(last).toFixed(1) + " " + zero + "L" + X(0) + " " + zero + "Z";
    const at = state.at == null || state.at > last ? last : state.at, ok = passes[k](values[at]);
    // Use the emptier side of zero at the left edge. Draw the caption last
    // on its own background so a crossing can never run through the lettering.
    const first = values.filter((_, i) => X(i) < 82);
    const above = Math.min(zero, ...first.map(Y)) - 12;
    const below = Math.max(zero, ...first.map(Y)) + 21;
    const captionY = above >= 16 && (zero - above <= below - zero || below > H - 29)
      ? above : below <= H - 29 ? below : zero - 10;
    const dots = path.length ? '<path class="hm-path" d="M' + X(last) + " " + Y(values[last]) + path.map((v, i) => "L" + X(last + 1 + i) + " " + Y(v)).join("") + '"/><circle class="hm-end" cx="' + X(n) + '" cy="' + Y(all[n]) + '" r="5"/>' : "";
    el.innerHTML = '<defs><clipPath id="homeOver"><rect width="' + W + '" height="' + zero + '"/></clipPath><clipPath id="homeUnder"><rect y="' + zero + '" width="' + W + '" height="' + H + '"/></clipPath></defs>' +
      '<path class="hm-fill over" d="' + area + '" clip-path="url(#homeOver)"/><path class="hm-fill under" d="' + area + '" clip-path="url(#homeUnder)"/>' +
      '<line class="hm-limit" x2="' + W + '" y1="' + zero + '" y2="' + zero + '"/>' +
      '<path class="hm-line over" pathLength="1" d="' + line + '" clip-path="url(#homeOver)"/><path class="hm-line under" pathLength="1" d="' + line + '" clip-path="url(#homeUnder)"/>' + dots +
      (at === last ? "" : '<line class="hm-hair" x1="' + X(at) + '" x2="' + X(at) + '" y1="4" y2="' + (H - 28) + '"/>') +
      '<circle class="hm-dot ' + (ok ? "over" : "under") + '" cx="' + X(at) + '" cy="' + Y(values[at]) + '" r="7"/>' +
      '<rect class="hm-limit-back" x="1" y="' + (captionY - 14) + '" width="71" height="20" rx="5"/>' +
      '<text class="hm-limit-name" x="6" y="' + captionY + '">Pass line</text>' +
      '<text x="4" y="' + (H - 6) + '">' + label(points[0].day, { month: "short", day: "numeric", ...(state.span === "1Y" ? { year: "numeric" } : {}) }) + '</text><text x="' + (W - 4) + '" y="' + (H - 6) + '" text-anchor="end">' +
      (path.length ? label(now.s.review, { weekday: "short", month: "short", day: "numeric" }) + ", if prices hold flat" : label(now.s.day, { month: "short", day: "numeric" })) + "</text>";
  }
  // Carry the line from one range or test to the next, so the eye keeps it.
  function glide() {
    gliding?.();
    const from = frame;
    draw();
    const to = frame, el = shell?.querySelector("#homeChart");
    if (!from || !to || !geometry || !el || hqMotion.calm()) return;
    const part = (q) => el.querySelectorAll(q), [over, under] = part("clipPath rect"), limit = part(".hm-limit")[0], height = el.clientHeight;
    el.dataset.moving = "yes";
    gliding = hqMotion.tween(340, (p) => {
      const mix = (a, b) => a + (b - a) * p, zero = mix(from.zero, to.zero);
      const line = to.points.map(([x, y], i) => (i ? "L" : "M") + mix(from.points[i][0], x).toFixed(1) + " " + mix(from.points[i][1], y).toFixed(1)).join("");
      for (const x of part(".hm-line")) x.setAttribute("d", line);
      for (const x of part(".hm-fill")) x.setAttribute("d", line + "L" + mix(from.points[79][0], to.points[79][0]) + " " + zero + "L" + to.points[0][0] + " " + zero + "Z");
      limit.setAttribute("y1", zero); limit.setAttribute("y2", zero);
      over.setAttribute("height", zero); under.setAttribute("y", zero); under.setAttribute("height", height);
    }, () => { gliding = null; delete el.dataset.moving; draw(); });
  }
  // A month of each test beside its name. The dashed line is the pass line.
  function sparks() {
    const all = (store?.id === now.s.id ? store.points : series?.points || []).slice(-22);
    for (const el of shell.querySelectorAll("[data-spark]")) {
      const k = el.dataset.spark, v = all.map((p) => p[k]);
      if (v.length < 2) { el.innerHTML = ""; continue; }
      const low = Math.min(0, ...v), high = Math.max(0, ...v), Y = (n) => (3 + ((high - n) / (high - low || 1)) * 24).toFixed(1), X = (i) => (2 + (i / (v.length - 1)) * 64).toFixed(1);
      const line = v.map((n, i) => (i ? "L" : "M") + X(i) + " " + Y(n)).join("");
      el.innerHTML = '<svg viewBox="0 0 68 30"><path class="hm-limit" d="M0 ' + Y(0) + 'H68"/><clipPath id="sparkOver' + k + '"><rect width="68" height="' + Y(0) + '"/></clipPath><clipPath id="sparkUnder' + k + '"><rect y="' + Y(0) + '" width="68" height="30"/></clipPath>' +
        ["Over", "Under"].map((side) => '<path class="hm-line ' + side.toLowerCase() + '" clip-path="url(#spark' + side + k + ')" d="' + line + '"/>').join("") + "</svg>";
    }
  }
  // Runs once for a new close: the old reading turns into the new one.
  function arrive() {
    const x = shell.querySelector(".hm-hero") && seen(now), share = facts(now)?.crossing?.equity;
    if (share) hqMotion.sweep(shell.querySelector(".hm-hero circle.on"), 0, share);
    if (!x?.fresh) return;
    x.done();
    const { from, to } = x;
    for (const k of ["t", "c"]) hqMotion.roll("test-" + k, () => shell.querySelector('.hm-test[data-key="' + k + '"] > span'), from[k], to[k], show[k]);
  }
  function paint() {
    if (!shell?.isConnected || !now) return;
    if (!gliding) draw();
    sparks(); simulate(); calendar(); arrive(); hqMotion.again();
    const chart = shell.querySelector("#homeChart");
    // The line draws itself once. A redraw on the way picks up where it was.
    if (chart && geometry && !hqMotion.calm()) {
      const at = performance.now(), gone = at - (drawn ??= at);
      if (gone < 1100 && !chart.dataset.draw) {
        chart.dataset.draw = "yes";
        chart.style.setProperty("--gone", -gone + "ms");
        setTimeout(() => delete chart.dataset.draw, 1200 - gone);
      }
    }
    const box = shell.querySelector("#homeTip");
    if (!box) return;
    const card = tip(now);
    box.hidden = !card;
    box.innerHTML = card ? "<b>" + esc(card[0]) + "</b><p>" + esc(card[1]) + "</p>" + (card[2] === "path" ? '<button type="button" class="hm-link" data-hm="path">' + card[3] + "</button>" : '<a class="hm-link" href="' + card[2] + '">' + card[3] + "</a>") : "";
  }

  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => now && draw());
  function pick(event) {
    if (!geometry) return;
    const x = event.clientX - $("homeChart").getBoundingClientRect().left;
    let best = 0;
    for (let i = 0; i <= geometry.last; i++) if (Math.abs(geometry.X(i) - x) < Math.abs(geometry.X(best) - x)) best = i;
    if (best !== state.at) { state.at = best; draw(); }
  }
  const release = () => { hold = false; if (state.at != null) { state.at = null; draw(); } };
  function bind(chart) {
    if (!chart || chart.dataset.bound) return;
    chart.dataset.bound = "yes";
    observer?.disconnect();
    observer?.observe(chart);
    chart.addEventListener("pointerdown", (e) => { hold = true; try { chart.setPointerCapture(e.pointerId); } catch {} pick(e); });
    chart.addEventListener("pointermove", (e) => { if (hold || e.pointerType === "mouse") pick(e); });
    chart.addEventListener("pointerup", (e) => { hold = false; if (e.pointerType !== "mouse") release(); });
    chart.addEventListener("pointerleave", release);
    chart.addEventListener("pointercancel", release);
    chart.addEventListener("blur", release);
    chart.addEventListener("keydown", (e) => {
      const last = visible().length - 1, step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (last < 1 || !(step || e.key === "Home" || e.key === "End")) return;
      e.preventDefault();
      state.at = e.key === "Home" ? 0 : e.key === "End" ? last : Math.max(0, Math.min(last, (state.at ?? last) + step));
      draw();
    });
  }
  function mount(root, b) {
    shell = root;
    prepare(b);
    if (!b || !root.querySelector(".hm")) {
      now = null;
      if(typeof ownerTape!=="undefined"&&root.querySelector("#ownerQuotes"))ownerTape.mount();
      return;
    }
    now = b;
    bind(root.querySelector("#homeChart"));
    if(typeof signalView730!=="undefined")signalView730.mount(root,b);
    if(typeof ownerTape!=="undefined")ownerTape.mount();
    paint();
    if (facts(b)) load(b).then(() => { if (now === b || now?.s.id === b.s.id) paint(); });
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-hm]");
    if (!el || !now) return;
    const { hm, key } = el.dataset;
    if (hm === "test" || hm === "span") {
      state[hm] = key; state.at = null;
      for (const b of shell.querySelectorAll('[data-hm="' + hm + '"]')) b.setAttribute(hm === "test" ? "aria-expanded" : "aria-pressed", String(b.dataset.key === key));
      if (hm === "test") el.after(shell.querySelector(".hm-chart"));
      glide();
    } else if (hm === "path") {
      shell.querySelector('[data-hm="test"][data-key="c"]').click();
      shell.querySelector('[data-hm="span"][data-key="1W"]').click();
      shell.querySelector(".hm-chart").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    } else if (hm === "how") howSheet(state.test);
    else if (hm === "factor") factorSheet(key);
    else if (hm === "second") secondSheet();
    else if (hm === "plan") dialog("Your plan for " + label(now.s.review, { weekday: "long", month: "short", day: "numeric" }), planSheet());
    else if (hm === "choose") choose(key, +el.dataset.pick);
    else if (hm === "evidence") { e.preventDefault(); const to = el.getAttribute("href").slice(1); closeSheet(); view.open(to); }
    else if (hm === "star") {
      const on = !favorites().includes(key);
      change((all) => { const x = all.list.find((x) => x.id === "favorites"); x.keys = on ? [...x.keys, key] : x.keys.filter((k) => k !== key); });
      el.setAttribute("aria-pressed", String(on));
      hqMotion.pop(el.firstElementChild);
    } else if (hm === "set") {
      change((all) => { all.active = key; });
      const chip = Array.from(shell.querySelectorAll('[data-hm="set"]')).find((x) => x.dataset.key === key);
      chip.focus({ preventScroll: true }); chip.scrollIntoView({ block: "nearest", inline: "nearest" });
      for (const row of shell.querySelectorAll(".hm-watch :is(.hm-row, .hm-fold)")) hqMotion.swap(row);
    } else if (hm === "edit-set") openSet();
    else if (hm === "new-set") {
      const id = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      openSet(); // Record the opener before the row redraws.
      change((all) => { all.list.push({ id, name: "New set", keys: [] }); all.active = id; });
      openSet(); $("homeSetName").select(); $("homeSetName").focus();
    } else if (hm === "add") editSet((all) => { chosen(all).keys.push(key); }, ['[data-hm="drop"][data-key="' + key + '"]']);
    else if (hm === "drop") editSet((all) => { const x = chosen(all); x.keys = x.keys.filter((k) => k !== key); }, ['[data-hm="add"][data-key="' + key + '"]']);
    else if (hm === "lift") editSet((all) => { const k = chosen(all).keys, i = k.indexOf(key); if (i > 0) k.splice(i - 1, 2, k[i], k[i - 1]); }, ['[data-hm="lift"][data-key="' + key + '"]:not(:disabled)', '[data-hm="drop"][data-key="' + key + '"]']);
    else if (hm === "delete-set") {
      if (el.dataset.sure) { change((all) => { all.list = all.list.filter((x) => x.id !== all.active); all.active = "favorites"; }); closeSheet(); }
      else { el.dataset.sure = "yes"; el.textContent = "Tap again to delete"; }
    } else if (hm === "preset") { [, state.spy, state.credit] = presets[key]; simulate(); }
    else if (hm === "month") { const way = key > state.month ? 1 : -1; state.month = key; calendar(); hqMotion.slide(shell.querySelector(".hm-cal"), way); (shell.querySelector('[data-hm="month"][aria-label="' + el.getAttribute("aria-label") + '"]:not(:disabled)') || shell.querySelector('[data-hm="month"]:not(:disabled)'))?.focus(); }
    else if (hm === "day") { state.day = key; calendar(); shell.querySelector('[data-hm="day"][data-key="' + key + '"]')?.focus(); }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "homeSetName") {
      const name = e.target.value.trim() || "Untitled";
      change((all) => { chosen(all).name = name; });
      $("dialogTitle").textContent = "Edit " + name;
      return;
    }
    if (e.target.id === "homeSpy") state.spy = +e.target.value;
    else if (e.target.id === "homeCredit") state.credit = +e.target.value;
    else return;
    simulate();
  });
  // The router supplies open, so evidence returns to the page it came from.
  const view = { panel, observation, coverage, gaps, prepare, last, early, factorRow, reading, factor: (key) => Object.hasOwn(factors, key) ? factors[key] : null, scenario, factors: factorsPage, whatIf: whatIfPage, calendar: calendarPage, mount, open: () => {} };
  return view;
})();
