// Use AbortController for compatibility with older mobile WebViews.
function hqDeadline(ms) {
  if(typeof AbortController!=="function")return undefined;
  const controller=new AbortController();
  setTimeout(()=>controller.abort(),ms);
  return controller.signal;
}

// Resolve the incoming link before rendering the dock. A shared link does
// not overwrite the recipient's preference unless they choose a view.
(() => {
  const requested = new URLSearchParams(location.search).get("mode");
  let saved;
  try {
    saved = localStorage.getItem("hq_view_mode");
  } catch {
    /* The view still works with browser storage disabled. */
  }
  document.documentElement.dataset.viewMode =
    [requested,location.hash==="#sim"?"quant":null,saved].find((v) => v === "client" || v === "quant") || "quant";
  // Client keeps Option A. The Home layout reads Quant-only projections.
  if (new URLSearchParams(location.search).get("today") === "home")
    document.documentElement.dataset.layout = "home";
})();

// Mirror the current view for the read-only research routes. It is a display
// preference, never an identity credential or an owner permission.
function rememberHqView(view) {
  try {
    document.cookie =
      "hq_view_mode=" +
      view +
      "; Path=/; SameSite=Lax; Max-Age=31536000" +
      (location.protocol === "https:" ? "; Secure" : "");
  } catch {}
}
if (!location.pathname.startsWith("/stress-test")) {
  rememberHqView(document.documentElement.dataset.viewMode);
  document.addEventListener("click", (event) => {
    const link = event.target.closest("#stressLink");
    if (!link) return;
    if (document.documentElement.dataset.viewMode === "client") {
      event.preventDefault();
      return;
    }
    rememberHqView("quant");
  });
}

// Dashboard and History detach the entire Quant surface in Client view.
// Anchors preserve the order and event handlers on a switch back to Quant.
function createHqDeskToggle(detached = document.createDocumentFragment()) {
  const slots = Array.from(
    document.querySelectorAll("[data-quant-only]"),
    (node) => {
      const anchor = document.createComment("desk");
      node.before(anchor);
      return { anchor, node };
    },
  );
  return (client) => {
    for (const { anchor, node } of slots) {
      if (client) detached.append(node);
      else anchor.after(node);
    }
  };
}

// Forward only the explicit, read-only Today presentation choice across
// HQ pages. No cookies, API parameters, or retained prices.
function keepTodayView(params) {
  const choice = new URLSearchParams(location.search).get("today");
  if (choice !== null) params.set("today", ["brief", "a", "home"].includes(choice) ? choice : "classic");
  return params;
}

// Keep actual link destinations ready for middle-click and long-press menus.
function syncHqLinks() {
  setHomeLinks();
  const { viewMode, theme } = document.documentElement.dataset;
  for (const link of document.querySelectorAll('a[href^="/files/methodology/"],a[href^="/files/month-end-check.html"]:not([download])')) {
    link.hash = "home-" + viewMode + "-" + theme;
  }
  for (const link of document.querySelectorAll(
    "a#replayLink, a#stressLink, a#labLive, a#returnLive, a#timeMachine, a#auditFiles",
  )) {
    const url = new URL(link.href);
    url.searchParams.set("mode", viewMode);
    url.searchParams.set("theme", theme);
    keepTodayView(url.searchParams);
    link.href = url;
  }
}
document.addEventListener("DOMContentLoaded", syncHqLinks, { once: true });
document.addEventListener("hq-theme-change", syncHqLinks);

// Explicit destination keeps URL overrides without changing saved preferences.
function hqHome(){
  const q=new URLSearchParams({mode:document.documentElement.dataset.viewMode,theme:document.documentElement.dataset.theme});
  return "/?"+keepTodayView(q);
}
function setHomeLinks(){
  for(const a of document.querySelectorAll("[data-home],#auditHome"))a.href=hqHome();
}
document.addEventListener("DOMContentLoaded",()=>{
  setHomeLinks();
  const audit=document.querySelector(".audit-mast");
  if(audit)for(const button of audit.querySelectorAll("[data-view]")){
    const view=button.dataset.view;
    button.setAttribute("aria-pressed",String(document.documentElement.dataset.viewMode===view));
    button.onclick=()=>{
      document.documentElement.dataset.viewMode=view;
      try{localStorage.setItem("hq_view_mode",view)}catch{}
      rememberHqView(view);
      location.assign(hqHome());
    };
  }
});
document.addEventListener("hq-theme-change",setHomeLinks);
document.addEventListener("click",e=>{
  const link=e.target.closest?.("[data-home]");
  if(!link)return;
  link.href=hqHome();
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  // Reloading also clears simulations, historical dates and all local edits.
  document.querySelectorAll("dialog[open]").forEach(d=>d.close());
  if("scrollRestoration" in history)history.scrollRestoration="manual";
  window.scrollTo(0,0);
},true);

// Native dialogs make the backdrop inert. Keep Home available inside them.
function dialogHome(slot){
  const mast=document.querySelector(".mast a.identity");
  if(!mast||!slot||slot.querySelector("[data-home]"))return;
  const link=mast.cloneNode(true);
  link.className="dialog-home";
  link.href=hqHome();
  link.querySelector("h1").replaceWith("Market Regime HQ");
  slot.prepend(link);
}
document.addEventListener("DOMContentLoaded",()=>dialogHome(document.querySelector("#sheet .dialogHeader")));
