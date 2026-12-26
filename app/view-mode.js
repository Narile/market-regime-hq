// A view preference is independent of the model and theme. Keep desk controls
// out of the Client DOM while retaining their own event bindings.
const deskControls = document.createDocumentFragment();
const clientView = () => document.documentElement.dataset.viewMode === "client";
const labTags = { move: "T11", gate: "T65", breadth: "C06" };
function showLabTags() {
  for (const [id, code] of Object.entries(labTags)) {
    const title = $(id).querySelector(".signal-title");
    if (!title) continue;
    const tag = title.querySelector(".lab-tag");
    if (clientView()) tag?.remove();
    else if (!tag)
      title.append(
        Object.assign(document.createElement("span"), {
          className: "lab-tag",
          textContent: code,
        }),
      );
  }
}

function installViewPicker() {
  const slots = Array.from(
    document.querySelectorAll("[data-quant-only]"),
    (node) => {
      const anchor = document.createComment("desk");
      node.before(anchor);
      return { anchor, node };
    },
  );
  const options = document.querySelectorAll(".view-picker [data-view]");
  function apply() {
    const client = clientView();
    for (const { anchor, node } of slots) {
      if (client) deskControls.append(node);
      else anchor.after(node);
    }
    for (const button of options)
      button.setAttribute(
        "aria-pressed",
        String(
          button.dataset.view === document.documentElement.dataset.viewMode,
        ),
      );
    showLabTags();
  }
  for (const button of options)
    button.onclick = () => {
      const choice = button.dataset.view;
      if (choice === document.documentElement.dataset.viewMode) return;
      // Never present a simulated allocation in the client briefing.
      if (choice === "client") {
        if (sim || !$("editor").hidden) reset();
        $("sim").hidden = true;
        $("simToggle").setAttribute("aria-expanded", "false");
      }
      if ($("sheet").open) closeSheet();
      $("drawerTabs").replaceChildren();
      $("dialogBody").replaceChildren();
      $("dialogTitle").textContent = "";
      $("dialogContext").textContent = "";
      document.documentElement.dataset.viewMode = choice;
      apply();
      try {
        localStorage.setItem("hq_view_mode", choice);
      } catch {}
      const url = new URL(location.href);
      url.searchParams.set("mode", choice);
      try {
        history.replaceState(history.state, "", url);
      } catch {}
    };
  apply();
}
function clientContext(v) {
  const label =
    mode === "base_me" ? "Month-End" : "Low-Turnover · Comparison only";
  $("dialogContext").innerHTML =
    (v.warnings.length
      ? '<div class="amber">' +
        esc(
          v.warnings.map((x) => displayWarning(x, waitingForClose)).join(" · "),
        ) +
        "</div>"
      : "") +
    "<b>" +
    esc(label) +
    "</b> · " +
    (v.health.withdraw
      ? "Allocation unavailable"
      : v.decision.share_in_force_pct + "% equity") +
    " · " +
    esc(shortDate(v.inputs.day));
}
async function clientVerification() {
  const id = dialog(
    "Market data",
    '<div id="clientFeeds">' +
      clientFeedText() +
      '</div><div id="receipt" aria-live="polite">Checking the daily record…</div>',
  );
  try {
    const info = await verifiedLedger();
    if (id !== dialogId || !$("sheet").open) return;
    $("receipt").innerHTML =
      head("Daily records", badgeCount(info), "green") +
      para(
        "The digital seals on the saved records match. The latest record is dated " +
          info.latest.reading_date_et +
          ".",
      );
  } catch {
    if (id === dialogId && $("sheet").open)
      $("receipt").innerHTML = para(
        "We could not check the saved records. The price comparison is a separate check.",
      );
  }
}
function badgeCount(info) {
  return info.rows_verified + " of " + info.rows + " verified";
}
function clientFeedText() {
  return eod?.state === "verified"
    ? head("Market close", shortDate(eod.day) + " · Verified", "green") +
        para(
          "Yahoo Finance and Tiingo reported prices for the same trading day across all 12 funds. The price differences were within the allowed limits. Yahoo supplies the market indexes.",
        )
    : para(eodLabel(eod) + ". The two-source check is incomplete.");
}
