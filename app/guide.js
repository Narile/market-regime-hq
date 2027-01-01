// Guide: the plain-language view (mode=client). Presentation only.
//
// It opens with the regime as weather, then what followed the same regime in the
// past, a general takeaway, and the governing answer for the reader's own amount.
// The weather is HQ's own regime: how many of the two month-end checks pass now.
// Every answer, date and hold comes from todayFacts and the server's pending
// decision. Past results come from the bundled archive. It shows no projection,
// scenario or comparison model. The amount never leaves this browser.
const guideView = (() => {
  // Month held and share, from the bundled decision archive. Filled by the build.
  const archive = /*GUIDE_HISTORY*/[]/*END*/;
  // Regime runs and past periods, from scripts/guide-history.mjs. Filled by the build.
  const book = /*GUIDE_WEATHER*/null/*END*/;
  const AMOUNT = "hq_guide_amount", SLOPE = 0.42;
  const words = {
    stocks: ["Stocks", "Small pieces of real companies. Here it means a fund that owns 500 of the largest in America. It can grow a lot, and it can fall a lot."],
    bills: ["Treasury bills", "Short loans to the U.S. government. They pay interest, and their price barely moves. It’s where money waits."],
    gain: ["Typical gain", "Take only the past periods when stocks rose and line them up by size. This is the one in the middle."],
    loss: ["Typical loss", "Take only the past periods when stocks fell and line them up by size. This is the one in the middle."],
    range: ["Worst to best", "The biggest fall and the biggest rise among these past periods."],
  };
  // One entry per HQ regime, by checks passing: Defensive, Mixed, Favorable.
  const skies = [
    { name: "Rainy", noun: "rainy", icon: "rain", favors: "Conditions favor being careful", text: "Both checks are weak. This is a time to go slowly and not add risk in a hurry." },
    { name: "Cloudy", noun: "cloudy", icon: "cloud", favors: "Conditions favor holding steady", text: "The two checks disagree. Keeping what you have and waiting for a clearer picture is reasonable." },
    { name: "Sunny", noun: "sunny", icon: "sun", favors: "Conditions favor adding", text: "Both checks are strong. If you already planned to add to stocks, this is a kinder time to do it." },
  ];
  // HQ's attention level adds what may be on the way. It never sets the weather.
  const ahead = [["", "", "", ", with storms around"], ["", "", ", with storms building", ", with storms building"], ["", ", with a few clouds", ", with clouds building", ", with clouds building"]];
  const spans = ["1 month", "3 months", "6 months", "12 months"];
  const answers = {
    0: ["Stay in Treasury bills", "Keep this money out of stocks for now.", "Move to Treasury bills"],
    50: ["Split it half and half", "Half in stocks, half in Treasury bills.", "Split it half and half"],
    100: ["Be fully in stocks", "None of this money waits in Treasury bills.", "Move fully into stocks"],
  };
  // The decline watch, as one calm fact.
  const drop = { TRIGGERED: "Stocks fell 10% from their high.", PRE_ALERT: "Stocks are getting close to a 10% drop from their high.", APPROACHING: "Stocks are getting close to a 10% drop from their high." };
  let now = null, shell = null, typed = "", fresh = false, month = null, ledger = null, job = null, span = 2, recent = null, asked = "";
  const opened = new Set();
  let amount = 10000;
  try { const n = Number(localStorage.getItem(AMOUNT)); if (Number.isInteger(n) && n > 0 && n < 1e8) amount = n; } catch {}

  const cash = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const day = (d, options = { weekday: "long", month: "short", day: "numeric" }) =>
    new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...options });
  const clock = (seconds) => new Date(seconds * 1000).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const facts = (b) => (b?.today?.crossing ? b.today : null);
  const icon = (d, w = 2.1) => '<svg class="gd-ic" viewBox="0 0 24 24" aria-hidden="true" stroke-width="' + w + '"><path d="' + d + '"/></svg>';
  const go = (tag, attrs, text) => "<" + tag + ' class="gd-go" ' + attrs + ">" + text + "</" + tag + ">";

  // One place decides what the page may say.
  function state(b) {
    const t = facts(b), x = t.crossing, held = [0, 50, 100].includes(x.equity) ? x.equity : null;
    const change = x.pending && [0, 50, 100].includes(b.s.pending?.share) && held !== null ? b.s.pending : null;
    return { t, x, held, change, share: change ? change.share : held, waiting: /pending|Awaiting/.test(t.pending) };
  }
  function step(b, v) {
    const next = day(b.s.review);
    if (v.t.blocked) return ["Make no changes", pendingPriceNote711(b.s) || "A price check didn’t clear, so today’s reading is on hold."];
    if (v.change) {
      const [when, , close] = sessions[indexByDay.get(v.change.day) + 1];
      const size = Math.abs(v.change.share - v.held) / 100, all = size === 1;
      return ["Move " + (all ? "all " : "") + cash(amount * size) + (v.change.share > v.held ? " into stocks" : " into Treasury bills") + " on " + day(when),
        "Do it between " + clock(close - 900) + " and " + clock(close - 300) + " Eastern."];
    }
    if (v.waiting) return ["Make no changes yet", "The new answer is being checked."];
    if (v.x.effective) return ["The new split starts today", "Once your money is moved, you’re done until " + next + "."];
    // The deciding close is in, and its answer is not recorded yet.
    if (b.s.day === b.s.review && !b.s.replay) return ["Make no changes yet", "The prices for " + next + " are being checked. Your new answer comes after that."];
    // On the decision day itself, say today.
    const at = Date.parse(bundle?.serverTime), last = sessions[indexByDay.get(b.s.review)];
    if (at && last && b.s.day < b.s.review && et(at / 1000).day === b.s.review)
      return at < last[2] * 1000 ? ["A new answer comes today", "Make no changes yet. Check back after the market closes at " + clock(last[2]) + " Eastern."] : ["Make no changes yet", "Today’s prices are being checked. Your new answer comes after that."];
    return ["Nothing to do today", "The next answer comes after the market closes on " + next + "."];
  }
  function status(b, v) {
    const phase = v.t.blocked ? "On hold" : v.t.phase === "verified" ? "Prices checked" : v.t.phase === "preview" ? "Live, not final" : "Being checked";
    return '<button type="button" class="gd-status" data-tool="eodStatus" data-ok="' + (!v.t.blocked && v.t.phase === "verified") + '"><span>' + esc(day(b.s.day)) + "</span><b>" + phase + "</b></button>";
  }

  // Distances come from the inputs. Text never claims more than the reading shows.
  function checks(b, v) {
    const { i } = b.s, { trend, credit } = v.x;
    return [
      { id: "market", name: "Stock market", pass: trend.pass, gap: trend.now, scale: 5, now: i.spy, need: i.sma, unit: "$", over: "Needs",
        text: "The S&amp;P 500 fund must be at or above its average price of the last 200 trading days, about ten months." },
      { id: "confidence", name: "Investor confidence", pass: credit.pass, gap: credit.now / 100, scale: 2, now: i.hyg, need: i.lqd * SLOPE, unit: "%", over: "Needs over",
        text: "When investors feel confident, bonds from riskier companies do well. This compares their last three months with what safer bonds earned." },
    ];
  }
  function amounts(c) {
    const show = (n, d) => (c.unit === "$" ? "$" + n.toFixed(d) : (n < 0 ? "−" : "") + Math.abs(n).toFixed(d) + "%");
    let d = c.unit === "$" ? 0 : 2;
    while (d < 6 && c.now !== c.need && show(c.now, d) === show(c.need, d)) d += 1;
    return [show(c.now, d), show(c.need, d)];
  }
  const tag = (pass) => '<span class="gd-tag" data-pass="' + pass + '">' + (pass ? "Passes" : "Not yet") + "</span>";
  function meter(c) {
    const [at, need] = amounts(c), line = 60, reach = c.gap >= 0 ? 34 : 54;
    const move = c.gap === 0 ? 0 : Math.sign(c.gap) * Math.max(6, Math.min(1, Math.abs(c.gap) / c.scale) * reach), x = line + move;
    return '<div class="gd-meter" role="img" aria-label="Now ' + at + ". " + c.over + " " + need + '"><i></i><span class="need" style="left:' + line + '%">' + c.over + "<b>" + need +
      '</b></span><em style="left:' + x + '%"></em><span class="at" data-side="' + (x < 26 ? "start" : "end") + '" style="left:' + x + '%">Now<b>' + at + "</b></span></div>";
  }
  function split(share) {
    const into = Math.round((amount * share) / 100);
    return '<div class="gd-split">' + [["stocks", "Stocks", into, share], ["bills", "Treasury bills", amount - into, 100 - share]].map(([id, name, n, p]) =>
      '<button type="button" data-gd="word" data-key="' + id + '"><small><i data-kind="' + id + '"></i>' + name + "</small><b>" + cash(n) + "</b> <u>" + p + "%</u></button>").join("") + "</div>";
  }
  function money(share) {
    return '<button type="button" class="gd-ring" id="guideAmount" data-gd="amount" aria-label="' + cash(amount) + '. Change amount"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="90"' +
      (share === null ? ' class="none"' : "") + "/>" + (share ? '<circle class="on" cx="100" cy="100" r="90" stroke-dasharray="' + share * 5.655 + ' 566"/>' : "") +
      "</svg><span><strong>" + cash(amount) + "</strong><em>Change amount</em></span></button>" + (share === null ? "" : split(share));
  }

  // Weather. The regime now, and the day it last changed.
  const lights = (v) => +v.x.trend.pass + +v.x.credit.pass;
  function regimeOn(d) {
    if (d <= book.through) return d < book.from ? null : book.runs.findLast(([start]) => start <= d)[1];
    return recent?.get(d) ?? null;
  }
  // Sessions after the bundled archive come from HQ's daily check history.
  const gap = (b) => dates[indexByDay.get(b.s.day) - 1] > book.through;
  function changed(b, v) {
    const sky = lights(v);
    let i = indexByDay.get(b.s.day), before = null;
    while (i > 0) {
      before = regimeOn(dates[i - 1]);
      if (before === null) return "";
      if (before !== sky) break;
      i -= 1;
    }
    if (before === null || before === sky) return "";
    const ago = Math.round((Date.parse(b.s.day) - Date.parse(dates[i])) / 864e5);
    return "Changed from " + skies[before].name + " " + (ago === 0 ? "today" : ago === 1 ? "yesterday" : ago + " days ago");
  }
  const pictures = {
    sun: '<circle cx="32" cy="32" r="12"/><path d="M32 6v7M32 51v7M6 32h7M51 32h7M13.600 13.600l5 5M45.400 45.400l5 5M50.400 13.600l-5 5M18.600 45.400l-5 5"/>',
    cloud: '<path d="M19 48a12 12 0 01-1.500-23.900A16 16 0 0148 27.500 10.500 10.500 0 0147 48z"/>',
    rain: '<path d="M19 40a11 11 0 01-1.500-21.900A15 15 0 0146 21a10 10 0 011 19z"/><path d="M22 48l-3 8M33 48l-3 8M44 48l-3 8"/>',
  };
  const picture = (id) => '<svg class="gd-sky" viewBox="0 0 64 64" aria-hidden="true">' + pictures[id] + "</svg>";
  // A drawer that stays open when prices refresh.
  const drawer = (id, name, body, summary = "<b>" + name + "</b>") => '<details class="' + (id.startsWith("f-") ? "gd-factor" : "gd-more") + '" data-gd-open="' + id + '"' + (opened.has(id) ? " open" : "") + "><summary>" + summary + icon("M6 9l6 6 6-6") + "</summary><div>" + body + "</div></details>";
  const list = (rows) => "<dl>" + rows.map(([a, c]) => "<div><dt>" + a + "</dt><dd>" + c + "</dd></div>").join("") + "</dl>";
  const quant = (key) => '<a class="gd-link" href="/?' + new URLSearchParams({ mode: "quant", theme: document.documentElement.dataset.theme || "original", today: "home" }) + "#signals/reading/" + key + '">See it in Quant</a>';
  const links = (...all) => '<div class="gd-links">' + all.join("") + "</div>";
  const minus = (n, d, unit = "") => (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n).toFixed(d) + unit;
  // Up always means better for stocks. Each is compared with the close before.
  function move(now, then, still) {
    if (!Number.isFinite(now) || !Number.isFinite(then)) return "";
    const d = now - then, way = Math.abs(d) < still ? "steady" : d > 0 ? "up" : "down";
    return '<span class="gd-move" data-move="' + way + '">' + icon({ up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", steady: "M5 12h14" }[way]) + { up: "Up", down: "Down", steady: "Steady" }[way] + "</span>";
  }
  // The same dated records as Compare closes, one session earlier.
  function closeBefore(b, r, date) {
    try {
      const d = dates[indexByDay.get(date) - 1], x = savedColumn(d, datedReports(d, ...(b.reports || [])).current, b.s.shadow, b.s.prev)(r);
      return ["Late", "Conflict"].includes(x.state) ? NaN : x.n;
    } catch { return NaN; }
  }
  // Context readings may be a close behind. They carry that date.
  function context(b, key) {
    const r = b.rows?.find((x) => x.key === key), old = r && !Number.isFinite(r.current) ? homeView.last(r) : null;
    const n = old ? old.n : r?.current;
    if (!Number.isFinite(n)) return null;
    return { n, then: old ? closeBefore(b, r, old.date) : r.then, on: old ? old.date : b.s.day };
  }
  const asOf = (b, v, on) => day(on, { month: "short", day: "numeric" }) + (on === b.s.day && v.t.phase === "preview" ? ", so far" : " close");
  function factors(b, v) {
    const [market, trust] = checks(b, v), { trend, credit } = v.x, before = b.s.prev || {}, [m1, m2] = amounts(market), [c1, c2] = amounts(trust);
    const calm = context(b, "equityVol"), rising = context(b, "sectors"), off = Math.abs(trend.now) < 0.05 ? "just " : Math.abs(trend.now).toFixed(1) + "% ";
    const row = (id, name, text, arrow, body) => drawer("f-" + id, name, body, "<b>" + name + "</b><small>" + text + "</small>" + arrow);
    const link = (id) => '<a class="gd-link" href="#today/why" data-gd="check" data-key="' + id + '">How this check works</a>';
    const dated = (x) => (x.on === b.s.day ? "" : " That was at the " + day(x.on, { month: "short", day: "numeric" }) + " close.");
    return "<h4>These two set the weather</h4>" +
      row("market", market.name, trend.now === 0 ? "Stocks are right at their usual level." : "Stocks are " + off + (trend.now > 0 ? "above" : "below") + " their usual level.", move(trend.now, b.rows?.find((r) => r.key === "trend")?.then ?? before.trend, 0.1),
        list([["S&amp;P 500 fund", m1], ["Its usual level", m2], ["Difference", minus(trend.now, 2, "%")]]) + "<p>The usual level is the fund’s average price over the last 200 trading days.</p>" + links(link("market"), quant("trend"))) +
      row("confidence", trust.name, credit.pass ? "Investors are willing to take risks." : "Investors are more careful than usual.", move(credit.now, b.rows?.find((r) => r.key === "credit")?.then ?? before.credit, 5),
        list([["Riskier bonds, last three months", c1], ["What they need to beat", c2], ["Difference", minus(credit.now / 100, 2, "%")]]) + "<p>When investors feel confident, bonds from riskier companies do better than safer ones.</p>" + links(link("confidence"), quant("credit"))) +
      (calm || rising ? "<h4>These add detail</h4>" : "") +
      (calm ? row("calm", "Market calm", (calm.n <= -1 ? "Investors expect smaller price swings than usual." : calm.n >= 1 ? "Investors expect bigger price swings than usual." : "Investors expect about the usual price swings.") + dated(calm), move(-calm.n, Number.isFinite(calm.then) ? -calm.then : NaN, 0.5),
        list([["Expected swings against usual", minus(calm.n, 1, " points")], ["As of", asOf(b, v, calm.on)]]) + "<p>This compares how much investors expect stock prices to move with what is normal. Below zero is calmer than usual.</p>" + links(quant("equityVol"))) : "") +
      (rising ? row("rising", "Industries doing well", rising.n + " of 9 large industries are in good shape." + dated(rising), move(rising.n, rising.then, 1),
        list([["Industries above their recent average", rising.n + " of 9"], ["As of", asOf(b, v, rising.on)]]) + "<p>When many industries rise together, a good market stands on firmer ground.</p>" + links(quant("sectors"))) : "");
  }
  function weather(b, v) {
    if (v.t.blocked) return '<section class="gd-weather"><h2 tabindex="-1">No weather report right now</h2><p class="gd-lead">' + (pendingPriceNote711(b.s) || "A price check didn’t clear. The report returns once it does.") + '</p></section>';
    const n = lights(v), sky = skies[n], level = b.f?.a?.level_id, since = changed(b, v), { trend, credit } = v.x;
    const text = (trend.pass ? "Stocks are holding up" : "Stocks are below their usual level") + (trend.pass === credit.pass ? " and " : ", but ") + (credit.pass ? "investors are confident" : "investors are cautious") + ". " + (v.change ? "This month’s plan has a step for you below." : sky.favors + ".");
    return '<section class="gd-weather" data-sky="' + sky.icon + '"><div><h2 tabindex="-1">' + sky.name + (ahead[n][level] || "") + "</h2>" + picture(sky.icon) + '</div><p class="gd-lead">' + text + "</p>" + (since ? '<p class="gd-fine">' + since + "</p>" : "") + drawer("why", "Why it’s " + sky.noun, factors(b, v)) + "</section>";
  }

  // Last time it looked like this. The period still running is left out.
  function periods(b, n) {
    // The app's calendar holds recent years only. Earlier periods are long over.
    const at = indexByDay.get(b.s.day);
    return book.past[n].filter(([, end]) => end < dates[0] || at - indexByDay.get(end) >= 21);
  }
  const percent = (x) => (x < 0 ? "−" : "+") + (Math.abs(x) < 9.95 ? Math.abs(x).toFixed(Math.abs(x) < 0.1 ? 2 : 1) : Math.round(Math.abs(x))) + "%";
  const middle = (list) => { const s = [...list].sort((a, c) => a - c), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  function results(b, n, k = span) {
    const rows = periods(b, n).filter((x) => x[3][k] !== null), all = rows.map((x) => x[3][k]), up = all.filter((x) => x > 0), down = all.filter((x) => x <= 0);
    return { rows, total: all.length, up: up.length, gain: up.length ? middle(up) : null, loss: down.length ? middle(down) : null, low: Math.min(...all), high: Math.max(...all) };
  }
  function before(b) {
    const n = lights(state(b)), sky = skies[n], r = results(b, n), later = spans[span] + " later";
    if (!r.total) return '<p class="gd-lead">There are no past periods to compare yet.</p>';
    const month = (d) => day(d, { month: "short", day: "numeric", year: "numeric" }), widest = Math.max(...r.rows.map((x) => Math.abs(x[3][span])));
    const fact = (key, value) => '<button type="button" data-gd="word" data-key="' + key + '"><small>' + words[key][0] + "</small><b>" + value + "</b></button>";
    return '<p class="gd-lead">The last ' + r.total + " times it turned " + sky.noun + ", stocks were higher " + later + " <strong>" + r.up + " times</strong>.</p>" +
      '<div class="gd-spans" role="group" aria-label="How much later">' + spans.map((name, i) => '<button type="button" data-gd="span" data-key="' + i + '" aria-pressed="' + (i === span) + '">' + name + "</button>").join("") + "</div>" +
      '<div class="gd-facts">' + fact("gain", r.gain === null ? "None" : percent(r.gain)) + fact("loss", r.loss === null ? "None" : percent(r.loss)) + fact("range", percent(r.low) + " to " + percent(r.high)) + "</div>" +
      '<p class="gd-fine">That is ' + Math.round((r.up / r.total) * 100) + "% of the time. Starting on any day since " + book.from.slice(0, 4) + ", it was " + book.usual[span] + "%. " +
      (r.total < 15 ? "This rests on only " + r.total + " past periods, so treat it lightly." : "This rests on " + r.total + " past periods.") + " The past doesn’t guarantee the future.</p>" +
      drawer("each", "See each time", '<ol class="gd-times">' + [...r.rows].reverse().map(([start, , , out]) => "<li><span>" + month(start) + '</span><i data-up="' + (out[span] > 0) + '" style="--size:' + Math.max(2, (Math.abs(out[span]) / widest) * 50).toFixed(1) + '%"></i><b>' + percent(out[span]) + "</b></li>").join("") + "</ol>" +
        "<p>Each line starts on the first " + sky.noun + " day and shows how stocks stood " + later + ", with dividends. A new period counts only after 21 trading days without a " + sky.noun + " one. Longer windows can overlap. The current period isn’t included. Data runs from " + month(book.from) + " to " + month(book.through) + ".</p>");
  }
  function meaning(b, v) {
    const n = lights(v), sky = skies[n], r = results(b, n, 2), most = r.total && r.up / r.total > 0.5;
    const calm = n === 0 ? (most ? "There’s no need to panic. Stocks were still higher 6 months later in " + r.up + " of " + r.total + " past rainy periods." : "Weather like this has passed before.") :
      n === 1 ? "Cloudy spells often end quickly, one way or the other." : "Sunny spells can end too, so smaller steps are easier to live with than one big one.";
    // On the days a plan change is due, two suggestions would compete. The plan speaks.
    return '<section class="gd-means"><h3>What this could mean for you</h3><b>' + (v.change ? "This month’s plan has a step for you" : sky.favors) + "</b><p>" + (v.change ? "The step and its date are above. The weather describes today and doesn’t change that step." : sky.text + " " + calm) + '</p><p class="gd-fine">General information. It doesn’t know you or your finances.</p></section>';
  }

  function panel(b) {
    const v = state(b), [title, text] = step(b, v), known = v.share !== null;
    const [head, sub, turn] = known ? answers[v.share] : ["The answer is on hold", "There is no confirmed answer to show."];
    const next = '<div class="gd-step"' + (v.t.blocked ? ' role="alert" data-hold="true"' : "") + "><b>" + title + "</b><span>" + text + "</span>" + (v.t.blocked ? '<button type="button" data-tool="eodStatus">See what happened</button>' : "") + "</div>";
    // A move with a date on it, or a hold, comes before the background.
    const urgent = v.t.blocked || v.change;
    return '<div class="gd" data-view="today">' + status(b, v) + '<div class="gd-cols"><div class="gd-side">' + weather(b, v) + (urgent ? next : "") +
      (v.t.blocked ? "" : '<section><h3>Last time it looked like this</h3><div id="guideBefore">' + before(b) + "</div></section>") + '</div><div class="gd-side">' + (v.t.blocked ? "" : meaning(b, v)) +
      '<section class="gd-plan"><h3>This month’s plan</h3><b class="gd-answer">' + (v.change ? turn : head) + '</b><p class="gd-lead">' +
      (v.change ? "The new answer starts " + day(sessions[indexByDay.get(v.change.day) + 1][0]) + ". Until then it stays at " + v.held + "% stocks." : v.t.blocked && known ? "This is the last confirmed answer." : sub) + "</p>" + (!v.t.blocked && known && !v.change && lights(v) * 50 !== v.held ? '<p class="gd-fine">The weather has changed since this plan was set. The plan waits for the end of the month.</p>' : "") + money(v.share) + (urgent ? "" : next) +
      (known && drop[thresholdRadar.state(b.s).state] ? '<p class="gd-fine">' + drop[thresholdRadar.state(b.s).state] + " That doesn’t change the answer.</p>" : "") +
      (b.rows && !v.t.blocked ? '<a class="gd-link" href="#signals/regime">Market stress radar</a>' : "") +
      (b.rows && !v.t.blocked ? '<a class="gd-link" href="#signals/crossings">Attention feed · ' + esc(attentionFeed.inspect(b).counter) + '</a>' : "") +
      (typeof ownerTape!=="undefined"&&ownerTape.allowed?'<p class="gd-fine"><a href="/?mode=quant&amp;today=home">See live prices in Quant</a></p>':"") +
      '<p class="gd-fine">A fixed rule sets the plan once, at the end of each month. The weather can change any day. <a href="#more">Settings and print view</a></p></section></div></div></div>';
  }
  function whyPage(b) {
    const v = state(b), list = v.t.blocked ? [] : checks(b, v), count = list.filter((c) => c.pass).length;
    return '<div class="gd" data-view="why">' + status(b, v) + '<h2 tabindex="-1">Two checks decide it</h2><p class="gd-lead">Each one that passes puts half of the money in stocks.</p><div class="gd-cols"><section>' +
      (list.length ? list.map((c) => '<div class="gd-check" id="guide-' + c.id + '" tabindex="-1"><div><h3>' + c.name + "</h3>" + tag(c.pass) + "</div>" + meter(c) + "<p>" + c.text + " " +
        (c.pass ? "Right now it passes." : "Right now it falls short.") + "</p></div>").join("") : '<div class="gd-step" role="alert" data-hold="true"><b>The checks are on hold</b><span>' +
        (pendingPriceNote711(b.s) || "A price check didn’t clear, so there is nothing reliable to show yet.") + '</span><button type="button" data-tool="eodStatus">See what happened</button></div>') +
      '</section><section class="gd-side"><div><h3>What each result means</h3><div class="gd-outs">' + ["Neither passes", "One passes", "Both pass"].map((name, i) =>
        "<div" + (list.length && i === count ? ' data-now="true"' : "") + "><small>" + name + '</small><i style="--in:' + i * 50 + '%" role="img" aria-label="' + i * 50 + '% stocks"></i></div>').join("") + "</div>" + key +
      '</div><div><h3>Good to know</h3><p>The rule decides once, on the last trading day of the month. It ignores the days in between, so it can be late, and it can be wrong.</p><a class="gd-link" href="#signals">See the full evidence</a></div></section></div></div>';
  }
  const key = '<div class="gd-key"><span><i data-kind="stocks"></i>Stocks</span><span><i data-kind="bills"></i>Treasury bills</span></div>';

  // The archive ends with the last bundled month. Later months come from the
  // sealed ledger. A month without a record is left out, never filled in.
  function months(b) {
    const all = new Map(archive), last = archive.at(-1)?.[0] || "";
    for (const r of ledger || []) {
      const m = String(r.reading_date_et).slice(0, 7);
      if (r.mode === "base_me" && r.entryType !== "GENESIS_HANDOFF" && m > last && [0, 50, 100].includes(r.share_in_force_pct)) all.set(m, r.share_in_force_pct);
    }
    const { held } = state(b), current = b.s.day.slice(0, 7);
    if (held !== null) all.set(current, held);
    return { last, list: [...all].filter(([m]) => m <= current).sort(([a], [c]) => (a < c ? -1 : 1)).slice(-12) };
  }
  const named = (m, options) => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...options });
  function pastPage(b) {
    return '<div class="gd" data-view="past">' + status(b, state(b)) + '<h2 tabindex="-1">The rule’s past answers</h2><div id="guidePast">' + past(b) + "</div></div>";
  }
  function past(b) {
    const { list, last } = months(b);
    if (!list.length) return '<p class="gd-lead">Past answers are unavailable.</p>';
    if (!list.some(([m]) => m === month)) month = list.at(-1)[0];
    const count = (n) => list.filter(([, x]) => x === n).length, said = [[100, "fully in stocks for "], [50, "half in stocks for "], [0, "out of stocks for "]]
      .filter(([n]) => count(n)).map(([n, text]) => text + count(n)).join(", ");
    const share = list.find(([m]) => m === month)[1], old = list.some(([m]) => m <= last), live = list.some(([m]) => m > last);
    return '<p class="gd-lead">Last ' + list.length + " months: " + said + ".</p>" + '<div class="gd-year" role="group" aria-label="Months" style="--n:' + list.length + '">' + list.map(([m, x]) =>
      '<button type="button" data-gd="month" data-key="' + m + '" aria-pressed="' + (m === month) + '" aria-label="' + named(m, { month: "long", year: "numeric" }) + ", " + x + '% stocks"><i style="--in:' + x + '%"></i>' + named(m, { month: "narrow" }) + "</button>").join("") + "</div>" + key +
      '<div class="gd-month" role="status"><h3>' + named(month, { month: "long", year: "numeric" }) + "</h3><p>" + (share === 100 ? "Fully in stocks." : share ? "Half and half." : "Fully in Treasury bills.") + " With " + cash(amount) + ", " +
      (share ? cash((amount * share) / 100) : "nothing") + " in stocks.</p></div>" + '<p class="gd-fine">' + (old ? "Months through " + named(last, { month: "long", year: "numeric" }) + " were worked out later from past prices. " : "") + (live ? "Later months were recorded as they happened. " : "") + "These are the rule’s answers, not anyone’s results.</p>";
  }

  // Amount pad in the shared dialog, so focus return and Escape already work.
  function pad() {
    return '<div class="gd-pad"><div class="gd-big" id="guideTyped" role="status">' + cash(+typed || 0) + '</div><div class="gd-chips">' + [1000, 10000, 100000].map((n) => '<button type="button" data-gd="sum" data-key="' + n + '">' + cash(n) + "</button>").join("") +
      '</div><div class="gd-keys">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, "000", 0, "del"].map((k) => '<button type="button" data-gd="digit" data-key="' + k + '"' + (k === "del" ? ' aria-label="Delete"' : "") + ">" +
        (k === "del" ? icon("M9 5h11a1 1 0 011 1v12a1 1 0 01-1 1H9l-6-7zM12 9.500l5 5M17 9.500l-5 5") : k) + "</button>").join("") + "</div>" + go("button", 'type="button" id="guideDone" data-gd="done"', "Done") +
      '<p class="gd-fine">Saved only in this browser. Leave out money you need for bills or emergencies.</p></div>';
  }
  function press(k) {
    typed = (k === "del" ? typed.slice(0, -1) : (fresh ? "" : typed) + k).replace(/^0+/, "").slice(0, 8);
    fresh = false;
    $("guideTyped").textContent = cash(+typed || 0);
    $("guideDone").disabled = !+typed;
  }
  function done() {
    if (!+typed) return;
    amount = +typed;
    try { localStorage.setItem(AMOUNT, String(amount)); } catch {}
    if (now) shell.querySelector(".gd").outerHTML = panel(now);
    closeSheet();
  }
  function mount(root, b) {
    shell = root;
    now = b && root.querySelector(".gd") ? b : null;
    const ring = root.querySelector(".gd-ring circle.on");
    if (ring && typeof hqMotion !== "undefined") hqMotion.sweep(ring, 0, Math.round(parseFloat(ring.getAttribute("stroke-dasharray")) / 5.655));
    follow();
    if (!now || ledger || job || !root.querySelector("#guidePast")) return;
    // A failed request keeps the bundled months and tries again on the next visit.
    job = fetch("/api/decision-history", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((r) => { ledger = r?.ledger?.records || null; }).catch(() => {})
      .finally(() => { job = null; const box = shell.querySelector("#guidePast"); if (box && now && ledger) box.innerHTML = past(now); });
  }

  // Only needed once the archive is a session behind. Without it the page
  // leaves out when the weather changed, and says nothing in its place.
  function follow() {
    if (!now || !gap(now) || asked === now.s.day || !shell.querySelector(".gd-weather[data-sky]")) return;
    asked = now.s.day;
    const read = (key) => fetch("/api/chart/" + key + "?sessions=252", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((r) => r.recent);
    Promise.all([read("CORE_TREND"), read("CORE_CREDIT")]).then(([trend, credit]) => {
      const second = new Map(credit.map(([d, n]) => [d, n]));
      recent = new Map(trend.filter(([d, n]) => Number.isFinite(n) && Number.isFinite(second.get(d))).map(([d, n]) => [d, +(n >= 0) + +(second.get(d) > 0)]));
      const box = shell.querySelector('.gd[data-view="today"] .gd-weather');
      if (box && now) box.outerHTML = weather(now, state(now));
    }).catch(() => { asked = ""; });
  }

  document.addEventListener("toggle", (e) => {
    const id = e.target.dataset?.gdOpen;
    if (id) opened[e.target.open ? "add" : "delete"](id);
  }, true);
  document.addEventListener("click", (e) => {
    const el = e.target.closest?.("[data-gd]");
    if (!el || !now) return;
    const { gd, key: k } = el.dataset;
    if (gd === "word") dialog(words[k][0], '<div class="gd-sheet"><p>' + words[k][1] + "</p>" + go("button", 'type="button" data-gd="close"', "Got it") + "</div>");
    else if (gd === "close") closeSheet();
    else if (gd === "amount") { typed = String(amount); fresh = true; dialog("Your amount", pad()); }
    else if (gd === "digit") press(k);
    else if (gd === "sum") { typed = k; press(""); fresh = true; }
    else if (gd === "done") done();
    else if (gd === "span") { span = +k; $("guideBefore").innerHTML = before(now); shell.querySelector('[data-gd="span"][data-key="' + k + '"]').focus(); }
    else if (gd === "month") { month = k; $("guidePast").innerHTML = past(now); shell.querySelector('[data-key="' + k + '"]').focus(); }
    else if (gd === "check") { e.preventDefault(); if (location.hash !== "#today/why") view.open("today/why"); requestAnimationFrame(() => requestAnimationFrame(() => { const c = $("guide-" + k); c?.scrollIntoView({ block: "start" }); c?.focus({ preventScroll: true }); })); }
  });
  document.addEventListener("keydown", (e) => {
    if (!$("sheet").open || !$("guideTyped") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === "Backspace") { e.preventDefault(); press("del"); }
    else if (e.key === "Enter" && !e.target.closest("button")) done();
  });
  const view = { panel, why: whyPage, past: pastPage, mount, open: () => {} };
  return view;
})();
