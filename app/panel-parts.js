// Shared presentation primitives for live readings and archived closes.
const pct = (v, d = 2) => (Number.isFinite(v) ? signed(v, d) + "%" : "—");
const badge = (text, c = "sky") =>
  '<span class="pill ' + c + '">' + esc(text) + "</span>";
const row = (k, v) =>
  '<div class="metric"><span>' +
  esc(k) +
  "</span><strong>" +
  esc(v) +
  "</strong></div>";
function signalCard(title, status, line, primary = "") {
  return (
    '<span class="signal-head"><span class="signal-title">' +
    esc(title) +
    "</span>" +
    status +
    "</span>" +
    (primary ? '<span class="primary-value">' + esc(primary) + "</span>" : "") +
    '<span class="signal-data">' +
    esc(line).replace(/\b(?:\d+-day|\d{4}-\d\d-\d\d)\b/g, '<span class="lookback">$&</span>') +
    (primary ? ' · <span class="core-weight">50% wt</span>' : "") +
    "</span>"
  );
}
const glyph = (path, size = 17) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
  path +
  '"/></svg>';
// Drawer state is independent of both the allocation model and the simulator.
function activeTab() {
  return (
    $("drawerTabs").querySelector('[aria-selected="true"]')?.dataset.tab ||
    "overview"
  );
}
function selectCardTab(tab, resetScroll = false) {
  for (const button of $("drawerTabs").querySelectorAll("[data-tab]")) {
    const selected = button.dataset.tab === tab;
    button.tabIndex = selected ? 0 : -1;
    button.setAttribute("aria-selected", String(selected));
    const content = $(button.getAttribute("aria-controls"));
    content.hidden = !selected;
    content.inert = !selected;
  }
  // Reset the scrollable element itself, even on reselection, and keep
  // the browser from anchoring the previous panel when the chart arrives.
  $("dialogBody").dataset.tab = tab;
  if (resetScroll) $("dialogBody").scrollTop = 0;
}
function openCardTabs() {
  const bar = $("drawerTabs");
  bar.replaceChildren();
  bar.hidden = false;
  const options = [
    ["overview", "Overview"],
    ["research", clientView() ? "Research & History" : "Quant & Backtest"],
  ];
  const buttons = options.map(([id, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.id = id + "Tab";
    button.setAttribute("role", "tab");
    button.dataset.tab = id;
    button.setAttribute("aria-controls", id + "Panel");
    button.onclick = () => {
      selectCardTab(id, true);
    };
    bar.append(button);
    return button;
  });
  bar.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? 1
          : 1 - buttons.indexOf(event.target);
    buttons[next]?.focus();
    buttons[next]?.click();
  };
  selectCardTab(clientView() ? "overview" : "research");
}
const panel = (key, body) =>
  '<div id="' +
  key +
  'Panel" class="card-panel" role="tabpanel" aria-labelledby="' +
  key +
  'Tab" tabindex="0" hidden>' +
  body +
  "</div>";
