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
    [requested, saved].find((v) => v === "client" || v === "quant") || "quant";
})();
