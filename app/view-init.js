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
  const params = new URLSearchParams(location.search);
  // Guide is the public name of the plain-language view. Its stored key and
  // every existing link stay "client".
  if (params.get("mode") === "guide") {
    params.set("mode", "client");
    try { history.replaceState(history.state, "", location.pathname + "?" + params + location.hash); } catch {}
  }
  const requested = params.get("mode");
  if (/^#more(?:$|\/)/.test(location.hash))
    document.documentElement.dataset.moreLanding = "";
  let saved;
  try {
    saved = localStorage.getItem("hq_view_mode");
  } catch {
    /* The view still works with browser storage disabled. */
  }
  document.documentElement.dataset.viewMode =
    [requested,location.hash==="#sim"?"quant":null,saved].find((v) => v === "client" || v === "quant") || "quant";
  // Existing Home Screen icons can keep launching "/" indefinitely. Remember
  // an installed app's choice without changing the default in browser tabs.
  if (location.pathname === "/" && document.documentElement.dataset.viewMode === "quant" &&
      (window.navigator?.standalone || window.matchMedia?.("(display-mode: standalone)")?.matches)) {
    try {
      const key = "hq_standalone_today";
      const choice = params.get("today");
      if (choice === "home") localStorage.setItem(key, "home");
      else if (choice === "a") localStorage.removeItem(key);
      else if (choice === null && !requested && localStorage.getItem(key) === "home") {
        params.set("today", "home");
        history.replaceState(history.state, "", "/?" + params + location.hash);
      }
    } catch {
      // The explicit install URL also works with browser storage disabled.
    }
  }
  syncHqLayout();
})();

// Default at boot, including existing installed icons. Only explicit debug links
// can address the retired screens. Never inherit them through normal navigation.
function useHome710(choice) {
  return !["a","brief","classic"].includes(choice);
}
function syncHqLayout() {
  const { dataset } = document.documentElement;
  const choice = new URLSearchParams(location.search).get("today");
  if (useHome710(choice))
    dataset.layout = dataset.viewMode === "client" ? "guide" : "home";
  else delete dataset.layout;
}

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
  if (choice === "home") params.set("today", choice); else params.delete("today");
  return params;
}

// Keep actual link destinations ready for middle-click and long-press menus.
function syncHqLinks() {
  setHomeLinks();
  const { viewMode, theme } = document.documentElement.dataset;
  // In-page audience switches and the service worker's offline shell also
  // need to advertise the manifest for the actual view.
  const manifest = document.querySelector('link[rel="manifest"]');
  if (manifest) {
    const href = { home: new URLSearchParams(location.search).get("today")==="home" ? "/new-home.webmanifest" : "/manifest.webmanifest", guide: "/guide.webmanifest" }[document.documentElement.dataset.layout] || "/manifest.webmanifest";
    if (manifest.getAttribute("href") !== href) manifest.setAttribute("href", href);
  }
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
