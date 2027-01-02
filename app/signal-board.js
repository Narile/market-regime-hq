// Signal board. Every observational signal as one light in a fixed place.
// Size is evidence and only changes when a study does. Light is today.
// It reads the two radars as they are and never adds a rule of its own.
const signalBoard = (() => {
  // Keep the base board readable on engines that cannot parse container rules.
  if (typeof CSS !== "undefined" && CSS.supports?.("container-type", "size")) {
    const sizing = document.createElement("style");
    sizing.textContent = /*signal-sizing*/"";
    document.head.append(sizing);
  }
  const ui = hqParts, path = "signals/matrix";
  const groups = { fall: "Falls", swing: "Swings", bounce: "Rebounds", bond: "Gold, bonds" };
  const spans = { 21: "a month", 63: "3 months", 84: "4 months", 126: "6 months" };
  const drop = (n) => "stocks fell " + n + "% or more within ", swing = "volatility ran above 1.5 times its usual level over ";
  const brief = (then) => /^volatility ran above/.test(then) ? "stayed volatile" : /^volatility/.test(then) ? "turned volatile" : /^gold/.test(then) ? "gold rose over 2%" : then.match(/(fell|were down|gained) \d+%/)[0].replace("were down", "ended down") + " or more";
  // Signal Radar, by id: group, short name, what followed, what turns it on.
  const words = {
    w1_core_green_air_pocket: ["fall", "Air pocket", drop(5), "Both tests pass, yet credit spreads are wider than their 1-year average, the VIX is above 20, and small caps or discretionary stocks lag."],
    w1_real_yield_dollar_shock: ["fall", "Yield and dollar shock", drop(5), "Real yields rose 50 bps or more in 3 months while stocks were unusually volatile. Or real yields rose 40 bps and the dollar 4%, with the VIX at 25 or more."],
    w4_flight_to_safety_shock: ["fall", "Flight to safety", drop(10), "Stocks fell 7% or more in a month while the 2-year yield dropped 25 bps or more."],
    w4_four_pillar_stress_zscore: ["fall", "Four-pillar stress", drop(10), "Drawdown, credit spreads, the 10-year yield and small caps are together well above their 3-year norm."],
    w4_gold_bear_surge: ["fall", "Gold surge", drop(10), "Gold beat stocks by more than 10% over 3 months, with stocks below their 200-day average."],
    w2_persistent_bear_credit_move: ["fall", "Bear credit", drop(10), "For 10 sessions in a row, stocks were below their 200-day average and credit spreads were wider than their 1-year average. Or 5 sessions, when bond volatility was high too."],
    w2_yc_uninversion_bear: ["fall", "Curve un-inversion", drop(10), "The yield curve turned positive again, with stocks below their 200-day average and credit spreads wider than their 1-year average."],
    w2_65y_bear_trend_vol: ["fall", "Bear trend", drop(10), "Stocks are more than 5% below their 200-day average, below their 50-day average, and unusually volatile."],
    w2_four_pillar_quorum_endpoint: ["fall", "Four-pillar quorum", "stocks were down 5% or more after ", "At least three are true: stocks below their 200-day average, credit spreads wider than their 1-year average, the VIX above 22, an inverted yield curve."],
    w2_bear_credit_vol_storm: ["swing", "Credit storm", swing, "Stocks are below their 200-day average and credit spreads are wider than their 1-year average, with the VIX above 25 or stocks unusually volatile."],
    w2_credit_velocity_shock: ["swing", "Credit jump", swing, "Credit spreads widened 25 bps or more in a month."],
    w3_126d_vol_clustering: ["swing", "Vol cluster", swing, "At least two are true: stocks unusually volatile, credit spreads 20 bps wider in a month, the VIX above 25. Or spreads widened 15 bps while stocks fell 4%."],
    w4_63d_deep_washout: ["bounce", "3-month washout", "stocks gained 15% or more over ", "The VIX is above 30 and stocks are more than 10% below their 200-day average, after a 10% fall in 3 months or with two or fewer sectors in an uptrend. Or the VIX is above 32.26 with wide credit spreads."],
    w3_126d_deep_washout: ["bounce", "6-month washout", "stocks gained 20% or more over ", "Stocks are more than 10% below their 200-day average, with discretionary stocks well behind staples or two or fewer sectors in an uptrend. Or the VIX is above 28 with wide credit spreads and discretionary stocks well behind."],
    w5_high_altitude_vol_churn: ["fall", "Churn near highs", "stocks peaked and then fell 5% or more within ", "Stocks are within 5% of their 1-year high, while the VIX and recent volatility are both high for the past year."],
    w7_flagship_vol_storm: ["swing", "Flagship storm", "volatility ran at least 1.4 times its usual level, or reached 20%, over ", "The VIX is above the 3-month VIX, and less than 2 points above the volatility of the last 20 sessions."],
    w7_vix_crush_upside_thrust: ["bounce", "VIX crush", "stocks gained 7% or more over ", "The VIX has fallen 25% or more from a peak above 30 in the last 15 sessions."],
    w7_gold_real_yield_bull: ["bond", "Gold trend", "gold gained more than 2% over ", "The 10-year real yield fell 40 bps or more in 3 months."],
  };
  // Patterns that raise or explain one signal. They never light a square.
  const tagged = { "W5-02": "A rally, then a VIX jump", "W5-03": "High rates and high volatility", "W5-04": "A VIX jump, then a 2% down day" };
  // Background readings, from Signal Radar. No squares and no alerts.
  const backdrop = {
    pill_bond_hedge_state: ["Bond hedge", { WORKING: ["Working", "Treasuries have tended to rise when stocks fall", "good"], FAILING: ["Failing", "Stocks and Treasuries have been moving together", "watch"], NEUTRAL: ["Mixed", "No clear pattern between stocks and Treasuries"] }],
    pill_vol_tape_state: ["Volatility", { CALM_CHOP: ["Calm", "The VIX is at 16 or lower", "good"], NORMAL: ["Normal", "The VIX is between 16 and 25"], ELEVATED: ["High", "The VIX is at 25 or higher", "watch"] }],
  };
  // Stress radar: row, state, short name, and its own conditions when a
  // higher-ranked state is showing. Its Air pocket is the same rule as above.
  const patterns = [
    { id: "macro", group: "fall", row: "stress", state: "Macro shock", name: "Macro shock", legs: ["dfii10_shock", "dxy_surge", "move_spike", "credit_red"] },
    { id: "sequence", group: "fall", row: "stress", state: "Defensive sequence", name: "Utilities lead", legs: ["def_seq_lead"], also: (l) => l.def_seq_lead === true },
    { id: "chop", group: "swing", row: "shock", state: "Chop watch", name: "Chop", legs: ["core_green", "vix_elev", "rsp_lag"], also: (l) => l.core_green === true && l.vix_elev === true && l.rsp_lag === true },
    { id: "washout", group: "bounce", row: "stress", state: "Washout bounce", name: "Rally", legs: ["eq_washout", "dfii10_shock", "move_spike"], also: (l) => l.eq_washout === true && l.dfii10_shock === false && l.move_spike === false },
    { id: "hedge", group: "bond", row: "hedge", state: "Bond hedge risk", name: "Treasury risk", legs: ["dxy_six", "gold_above", "bond_gold", "dfii10_shock"] },
  ];
  const inputs = [["credit spreads", /baa10y/], ["the 200-day average", /sma200/], ["the VIX", /\bvix\b/], ["recent volatility", /rv20|vrp/]];

  // Size. The low end of the 95% range for the hit rate (Wilson), less the
  // usual rate: the edge that survives a small sample. A pattern whose study
  // gave no number of cases takes the smallest size.
  const FLOOR = 11, Z = 1.96;
  function edge(s) {
    const n = s?.n_episodes, p = s?.hit_rate_pct / 100;
    if (!(n > 0) || !Number.isFinite(p) || !Number.isFinite(s.base_rate_pct)) return FLOOR;
    const low = (p + Z * Z / (2 * n) - Z * Math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n))) / (1 + Z * Z / n);
    return Math.max(FLOOR, 100 * low - s.base_rate_pct);
  }
  // A treemap. Percentages of the box, strongest first. Two ways to lay it out
  // are tried, and the one whose squares leave the most room for a name wins.
  function pack(items, width, height) {
    const list = [...items].sort((a, b) => b.size - a.size || (a.id < b.id ? -1 : 1)), scale = width * height / list.reduce((n, x) => n + x.size, 0);
    const cost = ([, , w, h]) => Math.max(w / (2.4 * h), 1.15 * h / w);
    const rows = () => {
      // Best split into full rows, by the worst square in each.
      const best = [{ cost: 0, from: [] }];
      for (let end = 1; end <= list.length; end++) for (let start = 0; start < end; start++) {
        const row = list.slice(start, end), deep = row.reduce((n, x) => n + x.size * scale, 0) / width;
        const worst = Math.max(best[start].cost, ...row.map((x) => cost([0, 0, x.size * scale / deep, deep])));
        if (!best[end] || worst < best[end].cost) best[end] = { cost: worst, from: [...best[start].from, row] };
      }
      const out = []; let y = 0;
      for (const row of best.at(-1).from) {
        const deep = row.reduce((n, x) => n + x.size * scale, 0) / width; let x = 0;
        for (const r of row) { const w = r.size * scale / deep; out.push([r.id, [x, y, w, deep]]); x += w; }
        y += deep;
      }
      return out;
    };
    const square = () => {
      const out = [], rest = [...list]; let x = 0, y = 0, w = width, h = height;
      const worst = (row, side) => { const sum = row.reduce((n, r) => n + r.size * scale, 0); return Math.max(...row.map((r) => Math.max(side * side * r.size * scale / sum ** 2, sum ** 2 / (side * side * r.size * scale)))); };
      while (rest.length) {
        const side = Math.min(w, h), row = [rest.shift()];
        while (rest.length && worst([...row, rest[0]], side) <= worst(row, side)) row.push(rest.shift());
        const deep = row.reduce((n, r) => n + r.size * scale, 0) / side;
        let at = 0;
        for (const r of row) { const long = r.size * scale / deep; out.push([r.id, w < h ? [x + at, y, long, deep] : [x, y + at, deep, long]]); at += long; }
        if (w < h) { y += deep; h -= deep; } else { x += deep; w -= deep; }
      }
      return out;
    };
    const worst = (out) => Math.max(...out.map(([, at]) => cost(at))), [one, two] = [square(), rows()];
    return new Map((worst(one) <= worst(two) ? one : two).map(([id, at]) => [id, at.map((v, i) => +(100 * v / (i % 2 ? height : width)).toFixed(3))]));
  }

  // One list for both radars. state: on, recent, off or none.
  function lights({ report, stress, records = {} } = {}) {
    const fine = ["Ready", "Incomplete"].includes(stress?.status), legs = (fine && stress.legs) || {};
    const list = signalView730.catalogue.map((c) => {
      const f = report?.families.find((x) => x.id === c.id), [group, name, then, when] = words[c.id], stats = { ...c.stats, ...f?.stats };
      const x = { id: c.id, group, name, full: c.name, f, stats, then: then + spans[c.horizon], size: edge(c.stats),
        // Plain words only for the exact rule they describe.
        when: !f?.formula || f.formula === c.formula ? when : "", formula: f?.formula || c.formula, config: c, state: "none", note: report && !f ? "Not live yet" : "", pending: !!report && !f };
      // Same rule on the other radar, for a night this one has no edition.
      if (!f && c.id === "w1_core_green_air_pocket" && fine && !["Incomplete", undefined].includes(stress.states?.shock)) {
        x.state = stress.states.shock === "Air pocket" ? "on" : "off"; x.from = "stress"; x.fresh = !!records.shock?.event;
      }
      if (!f) return x;
      if (f.status !== "ready") return { ...x, note: f.status === "definition" ? "Not live yet" : f.status === "stale" ? "Data is old" : f.status === "pending" ? "Waiting" : "", pending: f.status === "definition" };
      return { ...x, state: f.active ? "on" : f.remaining > 0 ? "recent" : "off", since: f.fired_date, fresh: f.fired, left: f.remaining, level: f.level, half: !f.active && f.precursor === true };
    });
    for (const p of patterns) {
      const now = fine ? stress.states?.[p.row] : undefined, r = records[p.row], x = { ...p, full: p.state, pattern: p, size: FLOOR, state: "none", note: "" };
      if (now && now !== "Incomplete") {
        x.state = now === p.state ? "on" : p.also?.(legs) ? "recent" : "off";
        if (x.state === "on") { x.since = r?.exact ? r.onset : null; x.fresh = !!r?.event; }
        if (x.state === "recent") x.behind = now;
      }
      list.push(x);
    }
    return list;
  }

  const label = (x) => x.state === "on" ? (x.fresh ? "New" : x.since ? "Since " + ui.day(x.since) : "On")
    : x.half ? "1 of 2 met" : x.state === "recent" ? (x.behind ? "Present" : x.left + (x.left === 1 ? " day left" : " days left")) : x.note;
  const said = { on: "On", recent: "Off, with recent activity", off: "Off", none: "No reading" };
  const shape = {}; // Layouts, by the sizes that made them.
  function layout(list) {
    const id = list.map((x) => x.id + x.size.toFixed(2)).join();
    if (shape.id === id) return shape;
    const of = (g) => list.filter((x) => x.group === g), sum = (...gs) => gs.flatMap(of).reduce((n, x) => n + x.size, 0);
    const phone = 20, places = { phone: new Map(), wide: new Map() }, all = sum(...Object.keys(groups)), right = sum("swing", "bounce", "bond"), low = sum("bounce", "bond");
    // The same area buys the same evidence in every group, on both shapes.
    const tall = 0.098, H = 27, head = 2.6, W = 52, left = W / (1 + right / sum("fall") * H / (H - head)), R = W - left, upper = (H - head) * sum("swing") / right;
    const boxes = { fall: [[phone, sum("fall") * tall], [left, H]], swing: [[phone, sum("swing") * tall], [R, upper]],
      bounce: [[phone * sum("bounce") / low, low * tall], [R * sum("bounce") / low, H - head - upper]], bond: [[phone * sum("bond") / low, low * tall], [R * sum("bond") / low, H - head - upper]] };
    for (const g of Object.keys(groups)) ["phone", "wide"].forEach((k, i) => { for (const [x, at] of pack(of(g), ...boxes[g][i])) places[k].set(x, at); });
    return Object.assign(shape, { id, all, places, boxes, columns: [left, R * sum("bounce") / low, R * sum("bond") / low], low: [sum("bounce"), sum("bond")] });
  }
  function squares(list, mini) {
    const { places, boxes, columns, low } = layout(list);
    // Place and size on a phone, then on a wide screen.
    const spot = (x) => [...places.phone.get(x.id), ...places.wide.get(x.id)].map((n, i) => ["", ";--y:", ";--w:", ";--h:", ";--wx:", ";--wy:", ";--ww:", ";--wh:"][i] + n + "%").join("");
    const tile = (x) => {
      const near = Number.isFinite(x.level) && x.state === "off" ? '<i style="width:' + Math.min(100, Math.max(0, 2 * x.level)).toFixed(0) + '%"></i>' : "";
      const marks = ' data-sb-state="' + x.state + '"' + ' style="--x:' + spot(x) + '"';
      if (mini) return "<span" + marks + "></span>";
      const odds = x.state === "on" && x.stats ? "<strong>" + Math.round(x.stats.hit_rate_pct) + "%</strong><em>" + esc(brief(x.then)) + "</em>" : "";
      return '<button type="button" data-sb-id="' + esc(x.id) + '"' + marks + ' aria-label="' + esc(x.name + ". " + said[x.state] + (label(x) && !/^(On|)$/.test(label(x)) ? ". " + label(x) : "")) + '"><b>' + esc(x.name) + "</b>" + odds + "<small>" + esc(label(x)) + "</small>" + near + "</button>";
    };
    const group = ([g, name]) => {
      const all = list.filter((x) => x.group === g).sort((a, b) => b.size - a.size), on = all.filter((x) => x.state === "on").length;
      return '<section data-sb-group="' + g + '">' + (mini ? "" : "<h3>" + name + (on ? "<span>" + on + " on</span>" : "") + "</h3>") +
        '<div style="--tall:' + boxes[g][0][1].toFixed(2) + "rem;--wide:" + boxes[g][1][1].toFixed(2) + 'rem">' + all.map(tile).join("") + "</div></section>";
    };
    return '<div data-sb-board' + (mini ? ' data-mini aria-hidden="true"' : "") + '><div style="--a:' + low[0].toFixed(1) + "fr;--b:" + low[1].toFixed(1) + "fr;--wa:" + columns[0].toFixed(2) + "fr;--wb:" + columns[1].toFixed(2) + "fr;--wc:" + columns[2].toFixed(2) + 'fr">' +
      Object.entries(groups).map(group).join("") + "</div></div>";
  }

  // The sentence. Never "all clear" while a reading is missing.
  function summary(list) {
    const on = list.filter((x) => x.state === "on"), gaps = list.filter((x) => x.state === "none" && !x.pending), pending = list.filter((x) => x.pending), read = list.length - gaps.length - pending.length;
    const near = list.filter((x) => x.state === "off" && Number.isFinite(x.level)).sort((a, b) => b.level - a.level)[0];
    const recent = list.filter((x) => x.state === "recent").length;
    const names = on.map((x) => x.name), many = names.length > 3 ? names.slice(0, 2).join(", ") + " and " + (names.length - 2) + " more" : names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0];
    const title = !read ? "No readings yet" : on.length ? on.length + " on" : gaps.length ? "None on so far" : "All off";
    return { on, gaps, pending, read, title,
      text: !read ? "The signals wait for a verified close." : on.length ? many + "." : recent ? recent + " turned on recently." : near ? "Closest to turning on: " + near.name + "." : "",
      cover: !read ? "" : gaps.length ? "Radar: " + read + " of " + (read + gaps.length) + " ready. " + gaps.length + " waiting for data from this close." : "" };
  }
  function overlap(on) {
    const ours = on.filter((x) => x.formula);
    if (on.length < 3 || ours.length < 2) return "";
    const [name, n] = inputs.map(([k, find]) => [k, ours.filter((x) => find.test(x.formula)).length]).sort((a, b) => b[1] - a[1])[0];
    return n > 1 ? "These are not " + on.length + " separate warnings. " + n + " of them use " + name + "." : "";
  }

  const allowed = (b) => typeof homeChosen === "function" && homeChosen() && !sim && !b?.s.replay && !b?.s.shadow;
  const ready = (b) => allowed(b) && regimeView720.eligible(b);
  function small(data) {
    const list = lights(data), s = summary(list);
    return '<a class="hm-row" href="#' + path + '"><b>Signal board</b><span' + (s.on.length ? ' data-tone="watch"' : "") + ">" + esc(s.title) + "</span><small>" + esc(s.text) + "</small><small></small></a>" +
      '<a data-sb-open href="#' + path + '" tabindex="-1" aria-hidden="true">' + squares(list, true) + "</a>";
  }
  function full(data) {
    const list = lights(data), s = summary(list), shared = overlap(s.on);
    const behind = Object.entries(backdrop).map(([id, [name, states]]) => [name, states[data?.report?.pills?.find((p) => p?.id === id)?.state]]).filter(([, x]) => x).map(([name, [value, basis, tone]]) => ({ name, value, basis, tone }));
    return ui.big({ value: s.title, text: s.text }) + squares(list) +
      '<div data-sb-key><span data-sb-state="on">On now</span><span data-sb-state="recent">Recent or also present</span><span data-sb-state="off">Off</span><span data-sb-state="none">No reading</span></div>' +
      (shared ? ui.soft(shared) : "") + (s.cover ? ui.soft(s.cover) : "") + ui.soft("No say in the target.") +
      (data?.report?.status === "close" ? ui.fold({ key: "board-sources", name: "Sources and dates", value: " ", basis: data.report.secondary === "delayed" ? "Tiingo confirmed the close. Yahoo cross-check delayed." : "Tiingo and Yahoo agree." },
        ui.soft("These readings do not issue alerts or change cooldowns.") + ui.facts(data.report.sources.filter(s => s.day).map(s => [s.symbol, s.source + " · " + ui.day(s.day)]))) : "") +
      (behind.length ? ui.section("Backdrop", behind.map(ui.row).join("")) : "") +
      ui.section("About the board",
        ui.fold({ key: "board-size", name: "What the sizes mean", value: " ", basis: "Bigger squares have stronger evidence" },
          ui.list(["Size compares how often the outcome followed the signal with how often it happens anyway.", "It uses the low end of the likely range, so a signal with few past cases gets less room.",
            "Patterns from the stress radar have the smallest size because their study did not say how many cases it counted.", "Sizes stay put from day to day. They change only when a study changes."])),
        ui.fold({ key: "board-light", name: "What the lights mean", value: " ", basis: "Lit means the signal is on" },
          ui.list(["A square lights when its signal turns on and goes dark when it turns off. Red warns of a fall, green points to a rebound, yellow means bigger swings and blue is about bonds.", "An outline marks a signal that turned off while its study window is still running, or a pattern ranked below the one showing.",
            "The line along the bottom of a dark square grows as the signal nears its own line."])),
        s.pending.length ? ui.fold({ key: "board-pending", name: s.pending.length + (s.pending.length === 1 ? " signal is" : " signals are") + " not live yet", value: " ", basis: s.pending.map((x) => x.name).join(", ") }, ui.soft("HQ does not calculate these yet. Their squares stay striped.")) : "") +
      ui.soft("The studies came with the signals. HQ has not repeated them.") +
      ui.more(ui.link("Market stress radar", "signals/regime"), ui.link("Attention feed", "signals/crossings"), ui.link("Home", "today"));
  }

  // What followed, one dot per past case.
  function cases(x) {
    const s = x.stats, n = s.n_episodes, dots = (k) => '<p data-sb-dots aria-hidden="true">' + Array.from({ length: n }, (_, i) => "<i" + (i < k ? " data-hit" : "") + "></i>").join("") + "</p>";
    const hit = Math.round(n * s.hit_rate_pct / 100), base = Math.round(n * s.base_rate_pct / 100);
    // Most of these studies count the worst moment, not the ending.
    const mean = s.forward_avg_return_pct, even = x.group === "fall" && mean > 0 ? "<p>Even so, the average stock return over the next " + spans[x.config.horizon] + " was " + ui.number(mean, 1) + "%.</p>" : "";
    return ui.section("What followed", "<p>In " + hit + " of " + n + " past cases, " + esc(x.then) + ".</p>", dots(hit), ui.soft("Normally, about " + base + " in " + n + "."), dots(base), even);
  }
  function open(x, data) {
    const day = data?.report?.day || data?.stress?.day, f = x.f, more = [];
    const now = x.state === "on" ? (x.fresh ? "New at the " + ui.day(day) + " close" : x.since ? "On since " + ui.day(x.since) : "On at the " + ui.day(day) + " close")
      : x.state === "recent" ? (x.behind ? "Present, but ranked below " + x.behind : "Off. It last turned on " + ui.day(x.since))
      : x.state === "off" ? "Off at the " + ui.day(day) + " close" : x.pending ? "Not live yet. HQ does not calculate it." : "No reading for this close";
    if (x.pattern) {
      const text = regimeView720.about(x.pattern.state), legs = data?.stress?.legs;
      more.push(ui.section("What it means", "<p>" + esc(text.copy) + "</p>", ui.soft(text.detail)));
      if (legs) more.push(ui.section("Conditions", ui.facts(x.pattern.legs.map((k) => [regimeView720.condition(k), legs[k] === true ? "Yes" : legs[k] === false ? "No" : "Unknown"]))));
    } else {
      more.push(cases(x));
      if (x.half) more.push(ui.section("One of two conditions is met", "<p>The VIX is below the volatility of the last 20 sessions. It turns on if the VIX also rises above the 3-month VIX.</p>"));
      if (x.when) more.push(ui.section("What turns it on", "<p>" + esc(x.when) + "</p>"));
      if (f?.missing?.length) more.push(ui.soft("Waiting for " + f.missing.join(", ") + "."));
      if (f?.status === "ready" && f.levels) more.push(ui.section("How close, last 63 sessions", signalView730.plot(f), ui.soft("Above the dashed line, the signal is on. It starts filling in from the first reading HQ saved.")));
      const facts = [["Studied", x.stats.window.replace("-", " to ")], ["Hit rate", x.stats.hit_rate_pct + "% against " + x.stats.base_rate_pct + "%"], x.stats.p_holm == null ? ["Adjusted p-value, its own track only", String(x.stats.p_holm_track)] : ["Adjusted p-value", String(x.stats.p_holm)]];
      const gains = x.stats.forward_avg_return_pct, over = spans[x.id === "w1_real_yield_dollar_shock" ? 63 : x.config.horizon];
      if (Number.isFinite(gains)) facts.push(["Average " + (x.group === "bond" ? "gold" : "stock") + " return, next " + over, ui.number(gains, 1) + "%"]);
      if (Number.isFinite(x.stats.forward_median_return_pct)) facts.push(["Middle result", ui.number(x.stats.forward_median_return_pct, 1) + "%"]);
      if (x.config.tags?.length) more.push(ui.section("Related patterns", ui.facts(x.config.tags.map((t) => [tagged[t.id] || t.label, t.stats.hits.replace("/", " of ") + (f?.tags?.find((y) => y.id === t.id)?.active === true ? ", on now" : "")])), ui.soft("Past cases that ended the same way. These never light a square.")));
      if (x.config.posture) more.push(ui.section("Desk note", "<p>" + esc(x.config.posture) + "</p>"));
      if (x.left > 0) facts.unshift(["Study window left", x.left + " sessions"]);
      more.push(ui.section("Evidence", ui.facts(facts), ui.fold({ key: "board-rule", name: "Exact rule", value: " ", basis: x.full }, "<code data-sr-formula></code>")));
    }
    dialog(x.name, '<div class="hm-sheet" data-sb-group="' + x.group + '">' + ui.soft(now + ".".slice(now.endsWith(".") ? 1 : 0)) + more.join("") +
      ui.soft("No say in the target." + (x.pattern ? "" : " HQ has not repeated this study.")) + "</div>");
    const rule = document.querySelector("#dialogBody [data-sr-formula]");
    if (rule) rule.textContent = x.formula;
  }

  let last = null;
  const fresh = (b) => last?.day === b.s.day && last.id === b.s.id;
  const blank = () => ({});
  const slot = (b) => allowed(b) ? '<section data-sb="home" aria-label="Signal board">' + small(ready(b) && fresh(b) ? last.data : blank()) + "</section>" : "";
  const page = (b) => ui.page({ view: "matrix", title: "Signal board" },
    '<div data-sb="page">' + full(ready(b) && fresh(b) ? last.data : blank()) + "</div>");
  async function mount(shell, b) {
    const el = shell.querySelector("[data-sb]");
    if (!el) { if (b && ready(b)) await gather(b); return; }
    const show = () => {
      const data = last && fresh(b) && ready(b) ? last.data : blank(), html = el.dataset.sb === "home" ? small(data) : full(data);
      if (el.shown !== html) { const restore = ui.keepOpen(el); el.innerHTML = el.shown = html; restore(); }
      return data;
    };
    el.onclick = (e) => {
      const id = e.target.closest("[data-sb-id]")?.dataset.sbId;
      if (!id) return;
      const data = last && fresh(b) ? last.data : blank();
      open(lights(data).find((x) => x.id === id), data);
    };
    if (!b || !ready(b)) { if (b) show(); return; }
    await gather(b);
    if (el.isConnected && ready(b)) show();
  }
  // The header says "Core verified" until every live signal has a reading.
  // The mark on <html> tells it to look again.
  async function gather(b) {
    const day = b.s.day, [report, stress] = await Promise.all([signalView730.load(day), regimeView720.load(b)]);
    if (!ready(b) || lastBoard?.s.day !== day || lastBoard.s.id !== b.s.id) return;
    last = { day, id: b.s.id, data: { report, stress, records: stress?.status === "Ready" ? regimeView720.observe(stress) : {} } };
    const c = coverage(day);
    document.documentElement.dataset.radar = c.ready + "/" + c.total;
  }
  function coverage(day) {
    if (!(typeof homeChosen === "function" && homeChosen())) return null;
    if (last?.day !== day) return { ready: 0, total: 23, text: "Checking the radar for this close." };
    const s = summary(lights(last.data));
    return { ready: s.read, total: s.read + s.gaps.length, text: s.read ? s.cover : "Radar: 0 of " + s.gaps.length + " ready." };
  }
  return { slot, page, mount, coverage, lights, summary, pack, edge, words, path };
})();
