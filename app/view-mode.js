// A view preference is independent of the model and theme. Keep desk controls
// out of the Client DOM while retaining their own event bindings.
const deskControls = document.createDocumentFragment();
const clientView = () => document.documentElement.dataset.viewMode === "client";
let cameFromQuant = false;
function installViewPicker() {
  const showDesk = createHqDeskToggle(deskControls);
  const options = document.querySelectorAll(".view-picker [data-view]");
  function apply() {
    const client = clientView();
    showDesk(client);
    syncHqLinks();
    for (const button of options)
      button.setAttribute(
        "aria-pressed",
        String(
          button.dataset.view === document.documentElement.dataset.viewMode,
        ),
      );
  }
  for (const button of options)
    button.onclick = () => {
      const choice = button.dataset.view;
      if (choice === document.documentElement.dataset.viewMode) return;
      // Never present a simulated allocation in the client briefing.
      if (choice === "client") {
        if (sim || !$("editor").hidden) reset();
        mode=liveMode="base_me";
        closePolicy();
        $("sim").hidden = true;
        $("simToggle").setAttribute("aria-expanded", "false");
      }
      if ($("sheet").open) closeSheet();
      $("drawerTabs").replaceChildren();
      $("dialogBody").replaceChildren();
      $("dialogTitle").textContent = "";
      $("dialogContext").textContent = "";
      // Set the address first. The pages below choose their layout from it.
      const url = new URL(location.href), layout = document.documentElement.dataset.layout;
      url.searchParams.set("mode", choice);
      if(choice==="client" && (url.pathname.startsWith("/signals/") || url.pathname==="/sandbox" || url.hash.startsWith("#research/"))){
        url.pathname="/";url.hash="";url.searchParams.delete("model");
      }
      // Return to the Quant page that was left. A visit that began in Guide
      // has none, so it opens New Home.
      if (!url.searchParams.has("today")) {
        let left = cameFromQuant;
        try {
          if (choice === "client") sessionStorage.setItem("hq_quant_default", "yes");
          else left ||= sessionStorage.getItem("hq_quant_default") === "yes";
        } catch {}
        if (choice === "client") cameFromQuant = true;
        else if (layout === "guide" && !left) url.searchParams.set("today", "home");
      }
      // These tabs belong to one layout. Open the other on its first page.
      if (layout && /^#(signals|(today\/)?(what-if|calendar|why|past))$/.test(url.hash)) url.hash = "today";
      try {
        history.replaceState(history.state, "", url);
      } catch {}
      document.documentElement.dataset.viewMode = choice;
      syncHqLayout();
      rememberHqView(choice);
      apply();
      // Repaint from the validated snapshot without a fetch or policy change.
      if (bundle || quarantineReason) render();
      try {
        localStorage.setItem("hq_view_mode", choice);
      } catch {}
    };
  apply();
}
function clientContext(v) {
  $("dialogContext").textContent = (v.health.withdraw?"Target unavailable":v.decision.share_in_force_pct+"% stocks")+
    " · "+briefDate(v.inputs.day)+" · Model only";
}
async function clientVerification() {
  const id = dialog(
    "Market data",
    '<div id="closeIssues"></div><div id="clientFeeds">' +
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
  const verified=eod?.state==="verified"&&eod.day===bundle?.day&&!current?.withheld;
  if(usesPrimary717(eod))return para("Tiingo provides the closing prices. Yahoo checks them when available.")+
    head("Market close",shortDate(eod.day),verified&&confirmedPrimary717(eod)?"green":"amber")+
    para(eodLabel(eod))+closeNote()+para("Interest rates and measures of market nervousness each come from one source.");
  return para("Yahoo Finance reports prices. Tiingo checks them against a second source.")+
    (verified?head("Market close",shortDate(eod.day)+" · Checked","green")+
    para("Prices for the same day were within the allowed limits. The largest difference among the three funds used for the stock target was "+plainNum(eod.max_core_bps/100,7)+"."):
    para(eod?.state==="warning"||bundle?.hold?"The two sources disagree. The latest reading is being checked.":"The second price check is incomplete."))+
    closeNote() + para("Interest rates and measures of market nervousness each come from one source.");
}
