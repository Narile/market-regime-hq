// Guide: the plain-language view (mode=client). Presentation only.
//
// It starts with the reader's own amount, states the governing answer and the
// next step, then explains the two checks. Every answer, date and hold comes
// from todayFacts and the server's pending decision. It shows no projection,
// scenario, comparison model or return. The amount never leaves this browser.
const guideView = (() => {
  // Month held and share, from the bundled decision archive. Filled by the build.
  const archive = /*GUIDE_HISTORY*/[]/*END*/;
  const AMOUNT = "hq_guide_amount", NEAR = 15, SLOPE = 0.42;
  const words = {
    stocks: ["Stocks", "Small pieces of real companies. Here it means a fund that owns 500 of the largest in America. It can grow a lot, and it can fall a lot."],
    bills: ["Treasury bills", "Short loans to the U.S. government. They pay interest, and their price barely moves. It’s where money waits."],
  };
  const answers = {
    0: ["Stay in Treasury bills", "Keep this money out of stocks for now.", "Move to Treasury bills"],
    50: ["Split it half and half", "Half in stocks, half in Treasury bills.", "Split it half and half"],
    100: ["Be fully in stocks", "None of this money waits in Treasury bills.", "Move fully into stocks"],
  };
  // The decline watch, as one calm fact.
  const drop = { TRIGGERED: "Stocks fell 10% from their high.", PRE_ALERT: "Stocks are getting close to a 10% drop from their high.", APPROACHING: "Stocks are getting close to a 10% drop from their high." };
  let now = null, shell = null, typed = "", fresh = false, month = null, ledger = null, job = null;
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
    return ["Nothing to do today", "The next answer comes after the market closes on " + next + "."];
  }
  function status(b, v) {
    const phase = v.t.blocked ? "On hold" : v.t.phase === "verified" ? "Prices checked" : v.t.phase === "preview" ? "Live, not final" : "Being checked";
    return '<button type="button" class="gd-status" data-tool="eodStatus" data-ok="' + (!v.t.blocked && v.t.phase === "verified") + '"><span>' + esc(day(b.s.day)) + "</span><b>" + phase + "</b></button>";
  }

  // Distances come from the inputs. Text never claims more than the reading shows.
  function checks(b, v) {
    const { i } = b.s, { trend, credit } = v.x;
    const rising = Number.isFinite(credit?.prior) && credit.now > credit.prior;
    return [
      { id: "market", name: "Stock market", pass: trend.pass, gap: trend.now, scale: 5, now: i.spy, need: i.sma, unit: "$", over: "Needs",
        short: trend.now === 0 ? "Right at its usual level" : (Math.abs(trend.now) < 1 ? "Just " : "") + (trend.pass ? "above" : "below") + " its usual level",
        text: "The S&amp;P 500 fund must be at or above its average price of the last 200 trading days, about ten months." },
      { id: "confidence", name: "Investor confidence", pass: credit.pass, gap: credit.now / 100, scale: 2, now: i.hyg, need: i.lqd * SLOPE, unit: "%", over: "Needs over",
        short: credit.pass ? (credit.now <= NEAR ? "Only just strong enough" : "Strong enough") : credit.now >= -NEAR ? "Very close, but short" : rising ? "Improving, but still short" : "Not strong enough",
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

  function panel(b) {
    const v = state(b), [title, text] = step(b, v), known = v.share !== null;
    const [head, sub, turn] = known ? answers[v.share] : ["The answer is on hold", "There is no confirmed answer to show."];
    const list = v.t.blocked ? [] : checks(b, v), count = list.filter((c) => c.pass).length * 50;
    return '<div class="gd" data-view="today">' + status(b, v) + '<div class="gd-cols"><section><h2 tabindex="-1">' + (v.change ? turn : head) + "</h2><p class=\"gd-lead\">" +
      (v.change ? "The new answer starts " + day(sessions[indexByDay.get(v.change.day) + 1][0]) + ". Until then it stays at " + v.held + "% stocks." : v.t.blocked && known ? "This is the last confirmed answer." : sub) + "</p>" + money(v.share) + '</section><section class="gd-side">' +
      '<div class="gd-step"' + (v.t.blocked ? ' role="alert" data-hold="true"' : "") + "><b>" + title + "</b><span>" + text + "</span>" + (v.t.blocked ? '<button type="button" data-tool="eodStatus">See what happened</button>' : "") + "</div>" +
      (known && drop[thresholdRadar.state(b.s).state] ? '<p class="gd-fine">' + drop[thresholdRadar.state(b.s).state] + " That doesn’t change the answer.</p>" : "") +
      (list.length ? "<div><h3>Why</h3>" + list.map((c) => '<a class="gd-row" href="#today/why" data-gd="check" data-key="' + c.id + '"><b>' + c.name + "</b><small>" + c.short + "</small>" + tag(c.pass) + icon("M9 5l7 7-7 7") + "</a>").join("") +
        (!v.change && count !== v.held ? '<p class="gd-fine">These move every day. The answer only changes at the end of the month, so the two can differ.</p>' : "") + "</div>" : "") +
      (b.rows && !v.t.blocked ? '<a class="gd-link" href="#signals/crossings">Attention feed · ' + esc(attentionFeed.inspect(b).counter) + '</a>' : "") +
      (typeof ownerTape!=="undefined"&&ownerTape.allowed?'<p class="gd-fine"><a href="/?mode=quant&amp;today=home">See live prices in Quant</a></p>':"") +
      '<p class="gd-fine">A fixed rule gives this answer. It doesn’t know you or your finances. <a href="#more">Settings and print view</a></p></section></div></div>';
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
    if (!now || ledger || job || !root.querySelector("#guidePast")) return;
    // A failed request keeps the bundled months and tries again on the next visit.
    job = fetch("/api/decision-history", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((r) => { ledger = r?.ledger?.records || null; }).catch(() => {})
      .finally(() => { job = null; const box = shell.querySelector("#guidePast"); if (box && now && ledger) box.innerHTML = past(now); });
  }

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
