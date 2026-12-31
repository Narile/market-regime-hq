// Ready-made parts for every HQ page. Start here when adding a screen.
// The rules, with a picture of each part, are in docs/DESIGN.md.
//
// Give plain text. Every part escapes it. Only the ...html arguments take
// markup, and that markup should itself come from these parts. A feature built
// this way needs no CSS of its own and follows all four themes.
const hqParts = (() => {
  // tone: "good" passes, "bad" fails, "watch" needs a look. Leave out otherwise.
  const tint = (tone) => (tone ? ' data-tone="' + tone + '"' : "");
  const join = (html) => html.flat().filter(Boolean).join("");

  // Words a person would say. Engine text can hold codes and ISO dates.
  const spoken = [
    [/\bSPY ([+-]?[\d.]+%) vs 200d\b/g, "S&P 500 $1 against its 200-day average"], [/\bRV20 percentile\b/g, "Volatility percentile"],
    [/\bVIX\/VIX3M\b/g, "Volatility curve"], [/\bBreadth (\d)\/(\d)\b/g, "$1 of $2 sectors in an uptrend"],
    [/\bXLI\/XLU 63d\b/g, "Cyclicals over 63 sessions"], [/\bIWM\/SPY 63d\b/g, "Small caps over 63 sessions"], [/\bIWM · /g, "Small-cap prices · "],
    [/\b10Y[−-]3M\b/g, "10-year minus 3-month"], [/\bMOVE (?=[\d.])/g, "Bond volatility "], [/\bDFII10\b/g, "Real yield"],
    [/\bIEF[−-]GLD\b/g, "Bonds and gold"], [/\bSPY[−-]IEF\b/g, "Stocks and bonds"], [/\bSPY[−-]GLD\b/g, "Stocks and gold"],
    [/\bVIX gap vs 756d mean\b/g, "VIX against its 756-session average"], [/\b756-day mean\b/g, "756-session average"],
    [/\bIEF worst-day return · on SPY’s worst day\b/g, "Bonds on the worst stock day"], [/\bIEF mean on the seven worst SPY days\b/g, "Bonds on the seven worst stock days"],
  ];
  // How things are written, whatever they are called.
  const marks = [
    [/\b126D\b/g, "126 sessions"], [/\bDFII10\b/g, "Real yield"], [/\bTerm Prem: /g, "Term premium "], [/ · lag 0 sessions/g, ""], [/ · lag (\d+) sessions?/g, " ($1 behind)"],
    [/\bShare in Force · (\d+)% Equity\b/g, "Equity target $1%"], [/[ \t]*\u3000[ \t\u3000]*([·\/])[ \t]*\u3000[ \t\u3000]*/g, " $1 "], [/>=\s?/g, "at least "], [/\s→\s/g, " to "], [/(^|[\s(])-(?=[\d.])/g, "$1−"],
  ];
  const number = (n, places = 2) => (!Number.isFinite(n) ? "No data" : (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n).toFixed(places));
  const day = (iso, options = { month: "short", day: "numeric" }) =>
    /^\d{4}-\d\d-\d\d$/.test(iso || "") ? new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...options }) : "Unknown";
  // A date outside the year on screen keeps its year.
  const dated = (iso) => day(iso, { month: "short", day: "numeric", ...(iso.slice(0, 4) === (lastBoard?.s.day || iso).slice(0, 4) ? {} : { year: "numeric" }) });
  const change = (list, text) => list.reduce((t, [from, to]) => t.replace(from, to), String(text ?? ""));
  const plainly = (text) => change(marks, text).replace(/\b\d{4}-\d\d-\d\d\b(?!-)/g, dated);
  const words = (text) => plainly(change(spoken, text));

  const cells = ({ name, value = "", basis = "", note = "", tone, noteTone }) =>
    "<b>" + esc(name) + "</b><span" + tint(tone) + ">" + (value === "" ? ovIcon("right", 18) : esc(value)) + "</span><small>" + esc(basis) + "</small><small" + tint(noteTone) + ">" + esc(note) + "</small>";
  const link = (text, path) => '<a class="hm-link" href="#' + esc(path) + '">' + esc(text) + "</a>";

  return {
    number, day, words, link,
    // The whole screen: one plain title, at most one sentence under it.
    page: ({ view, title, intro = "" }, ...html) =>
      '<div class="hm" data-view="' + esc(view) + '"><h2 tabindex="-1">' + esc(title) + "</h2>" + (intro ? '<p class="hm-soft">' + esc(intro) + "</p>" : "") + join(html) + "</div>",
    // The one answer the screen exists to give.
    big: ({ label, value, text = "", tone }) =>
      '<div class="hm-big">' + (label ? "<span>" + esc(label) + "</span>" : "") + "<strong" + tint(tone) + ">" + esc(value) + "</strong>" + (text ? "<p>" + esc(text) + "</p>" : "") + "</div>",
    section: (title, ...html) => '<section class="hm-group"><h3>' + esc(title) + "</h3>" + join(html) + "</section>",
    // A heading with one way onward at its right.
    linked: ({ title, text, to }, ...html) =>
      '<section class="hm-group"><div class="hm-head"><h3>' + esc(title) + '</h3><a class="hm-link" href="#' + esc(to) + '" aria-label="' + esc(title + ", " + text) + '">' + esc(text) + "</a></div>" + join(html) + "</section>",
    columns: (...html) => '<div class="hm-groups">' + join(html) + "</div>",
    // Two lines: name and value, then what it measures and what to compare.
    row: (x) => (x.to ? '<a class="hm-row" href="#' + esc(x.to) + '">' + cells(x) + "</a>"
      : x.tool ? '<button type="button" class="hm-row" data-tool="' + esc(x.tool) + '">' + cells(x) + "</button>" : '<div class="hm-row">' + cells(x) + "</div>"),
    // A reading and how near it is to its line. at: 0 calm, 1 the line, 1.5 the end.
    // other: the second input of a paired test. The key opens its detail.
    gauge: ({ key, at, other, tone, note, ...x }) => '<button type="button" class="hm-row hm-gauge tr-line" data-radar-info="' + esc(key) + '" data-key="' + esc(key) + '" data-score="' + (at ?? "") + '">' +
      cells({ ...x, note, noteTone: tone === "near" ? "" : tone }) + (Number.isFinite(at)?'<span class="hm-track"'+tint(tone)+' aria-hidden="true"><i style="width:' + (100 * at) / 1.5 + '%"></i>' +
      (Number.isFinite(other) ? '<u style="--at:' + (100 * other) / 1.5 + '%"></u>' : "") + "</span>":x.omitTrack?"":'<span class="hm-track" data-empty="true" aria-hidden="true"></span>')+"</button>",
    // The same row, opening in place. Give it a key that never changes.
    fold: (x, ...html) => '<details class="hm-fold" data-fold="' + esc(x.key) + '"><summary class="hm-row">' + cells(x) + "</summary><div>" + join(html) + "</div></details>",
    facts: (rows) => '<dl class="hm-facts">' + rows.map(([k, v, tone]) => "<div><dt>" + esc(k) + "</dt><dd" + tint(tone) + ">" + esc(v) + "</dd></div>").join("") + "</dl>",
    // A short question and its answer, when the answer is a sentence.
    points: (rows) => '<dl class="hm-points">' + rows.map(([k, v]) => "<div><dt>" + esc(k) + "</dt><dd>" + esc(v) + "</dd></div>").join("") + "</dl>",
    list: (items) => '<ul class="hm-list">' + items.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>",
    // Something needs attention. Use sparingly, never as decoration.
    // pulse: only the decline watch's own live states may draw the eye.
    tip: (title, text, to, more, pulse) => '<div class="hm-tip" role="note"' + (pulse ? ' data-pulse="' + esc(pulse) + '"' : "") + '><b>' + esc(title) + "</b><p>" + esc(text) + "</p>" + (to ? link(more, to) : "") + "</div>",
    soft: (text) => '<p class="hm-soft">' + esc(text) + "</p>",
    choices: (name, items) => '<nav class="hm-sets" aria-label="' + esc(name) + '">' + items.map(([text, path, on]) => '<a href="#' + esc(path) + '"' + (on ? ' aria-current="true"' : "") + ">" + esc(text) + "</a>").join("") + "</nav>",
    more: (...html) => '<nav class="hm-more" aria-label="More">' + join(html) + "</nav>",
    // The single main action. One per screen.
    main: (text, { to, tool }) => (tool ? '<button type="button" class="hm-main" data-tool="' + esc(tool) + '">' + esc(text) + "</button>" : '<a class="hm-main" href="#' + esc(to) + '">' + esc(text) + "</a>"),
    // Give an older panel the same dates and minus signs. Text only: its
    // names, markup and inputs stay as they are.
    tidy(node) {
      const walk = node && document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walk?.nextNode()) { const at = walk.currentNode, text = plainly(at.data); if (text !== at.data) at.data = text; }
    },
    // Keep opened rows open when new data redraws the page.
    keepOpen(node) {
      const open = Array.from(node.querySelectorAll(".hm-fold[open]"), (x) => x.dataset.fold);
      return () => { for (const x of node.querySelectorAll(".hm-fold")) if (open.includes(x.dataset.fold)) x.open = true; };
    },
  };
})();
